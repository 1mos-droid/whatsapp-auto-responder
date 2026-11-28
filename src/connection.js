class WhatsAppConnection {
  constructor({ baileys, responder, authPath, logger, onQr, directory = () => [], onContacts = () => {}, onChats = () => {}, now = Date.now, timers = { setTimeout, clearTimeout } }) {
    Object.assign(this, { baileys, responder, authPath, logger, onQr, directory, onContacts, onChats, now, timers });
    this.groups = null;
    this.inbound = Promise.resolve();
    this.state = 'disconnected';
    this.socket = null;
    this.timer = null;
    this.stopped = false;
    this.attempts = 0;
    this.starting = false;
    this.credentials = Promise.resolve();
  }
  status() { return { connection: this.state, reconnectAttempts: this.attempts, ...this.responder.status() }; }
  schedule() {
    if (this.stopped || this.timer) return;
    this.state = 'reconnecting';
    const delay = Math.min(1000 * 2 ** Math.min(this.attempts++, 5), 30000);
    this.timer = this.timers.setTimeout(() => { this.timer = null; void this.connect(); }, delay);
  }
  async connect() {
    if (this.stopped || this.starting || this.socket) return;
    this.starting = true;
    this.state = 'connecting';
    try {
      await this.credentials;
      const { state, saveCreds } = await this.baileys.useMultiFileAuthState(this.authPath);
      if (this.stopped) return;
      const socket = this.baileys.default({ auth: state, logger: this.logger, markOnlineOnConnect: false, syncFullHistory: false });
      this.socket = socket;
      socket.ev.on('creds.update', () => {
        this.credentials = this.credentials.then(saveCreds).catch(() => { this.logger.error('[WhatsApp] Unable to persist credentials. Check auth directory storage.'); });
      });
      // Your chat list and contact names arrive when you link and whenever they change.
      socket.ev.on('messaging-history.set', ({ chats, contacts }) => { this.onContacts(contacts || []); this.onChats(chats || []); });
      socket.ev.on('contacts.upsert', contacts => this.onContacts(contacts));
      socket.ev.on('contacts.update', contacts => this.onContacts(contacts));
      socket.ev.on('chats.upsert', chats => this.onChats(chats));
      socket.ev.on('messages.upsert', event => {
        if (this.socket !== socket || this.state !== 'open') return;
        // Serialized so batches still reach the responder in arrival order after the lookup.
        this.inbound = this.inbound
          .then(() => this.withPhoneIds(socket, event).catch(() => event))
          .then(resolved => { if (this.socket === socket && this.state === 'open') this.responder.enqueue(resolved); })
          .catch(() => { this.logger.error('[WhatsApp] Unable to process incoming messages.'); });
      });
      socket.ev.on('connection.update', update => {
        if (this.stopped || this.socket !== socket) return;
        if (update.qr) { this.state = 'awaiting_qr'; this.onQr(update.qr); }
        if (update.connection === 'open') {
          this.state = 'open';
          this.attempts = 0;
          this.responder.setSocket(socket);
          this.logger.info('[WhatsApp] Connected.');
        }
        if (update.connection === 'close') {
          this.responder.setSocket(null);
          this.socket = null;
          socket.ev.removeAllListeners();
          const code = update.lastDisconnect?.error?.output?.statusCode;
          const reasons = this.baileys.DisconnectReason;
          const terminal = [reasons.loggedOut, reasons.badSession, reasons.connectionReplaced, reasons.multideviceMismatch, reasons.forbidden].filter(value => value !== undefined);
          if (terminal.includes(code)) {
            this.state = code === reasons.loggedOut ? 'logged_out' : 'action_required';
            this.logger.warn(code === reasons.connectionReplaced
              ? '[WhatsApp] Another process took over this session. Stop it, then restart this server.'
              : `[WhatsApp] Saved session was rejected (code ${code}). Stop the server, move ${this.authPath} aside, restart, and scan the new QR code.`);
          } else this.schedule();
        }
      });
    } catch {
      this.logger.error('[WhatsApp] Connection attempt failed. Retrying with backoff.');
      this.schedule();
    } finally { this.starting = false; }
  }
  /** Phone-number IDs for linked IDs (@lid), from WhatsApp's own saved mapping. */
  async phoneIdsFor(socket, lids) {
    const mapping = socket.signalRepository?.lidMapping;
    if (!lids.length || !mapping) return new Map();
    const pairs = await mapping.getPNsForLIDs([...new Set(lids)]) || [];
    return new Map(pairs.filter(pair => pair?.pn?.includes('@s.whatsapp.net')).map(pair => [pair.lid, this.baileys.jidNormalizedUser(pair.pn)]));
  }
  /**
   * WhatsApp often addresses direct chats by linked ID without saying which phone number it belongs to.
   * Fill that in, so a chat connected by phone number still matches.
   */
  async withPhoneIds(socket, event) {
    const unresolved = (event.messages || []).filter(message => message.key?.remoteJid?.endsWith('@lid') && !message.key.remoteJidAlt);
    const phones = await this.phoneIdsFor(socket, unresolved.map(message => message.key.remoteJid));
    if (!phones.size) return event;
    return {
      ...event,
      messages: event.messages.map(message => phones.has(message.key?.remoteJid) && !message.key.remoteJidAlt
        ? { ...message, key: { ...message.key, remoteJidAlt: phones.get(message.key.remoteJid) } } : message),
    };
  }
  /** Chats the owner can connect: every group they belong to, plus people who messaged recently. Null while WhatsApp is not connected. */
  async availableChats() {
    const socket = this.socket;
    if (this.state !== 'open' || !socket) return null;
    if (!this.groups || this.groups.socket !== socket || this.now() - this.groups.at > 300000) {
      const groups = await socket.groupFetchAllParticipating();
      this.groups = { socket, at: this.now(), list: Object.values(groups || {}).map(group => ({ jid: group.id, name: group.subject || 'Unnamed group', kind: 'group' })) };
    }
    // Show each person once, by phone number when WhatsApp knows it, so connecting them matches either ID.
    const entries = this.directory();
    const phones = await this.phoneIdsFor(socket, entries.filter(entry => entry.jid.endsWith('@lid')).map(entry => entry.jid)).catch(() => new Map());
    const people = new Map();
    for (const { jid: id, name } of entries) {
      const jid = phones.get(id) ?? id;
      const known = people.get(jid);
      if (!known) people.set(jid, { jid, name });
      else if (!known.name && name) known.name = name;
    }
    const direct = [...people.values()].map(({ jid, name }) => ({
      jid, kind: 'direct',
      // Linked IDs (@lid) are not phone numbers, so never show them as one.
      name: name || (jid.endsWith('@s.whatsapp.net') ? `+${jid.split('@')[0]}` : 'Unnamed contact'),
    }));
    return [...direct, ...[...this.groups.list].sort((a, b) => a.name.localeCompare(b.name))];
  }
  /** Sends to the owner's own "Message yourself" chat. */
  async notifySelf(text) {
    const socket = this.socket;
    if (this.state !== 'open' || !socket?.user?.id) throw new Error('WhatsApp is not connected');
    await socket.sendMessage(this.baileys.jidNormalizedUser(socket.user.id), { text });
  }
  async stop() {
    this.stopped = true;
    this.state = 'stopped';
    if (this.timer) this.timers.clearTimeout(this.timer);
    this.responder.stop();
    await this.inbound;
    const socket = this.socket;
    this.socket = null;
    if (socket) { socket.ev.removeAllListeners(); await socket.end(new Error('Server shutting down')); }
    await this.credentials;
  }
}
module.exports = { WhatsAppConnection };
