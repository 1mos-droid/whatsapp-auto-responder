const fs = require('node:fs/promises');
const path = require('node:path');
const { writeFileAtomic } = require('./atomic-write');

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const pad = value => String(value).padStart(2, '0');
// Local calendar day: summaries follow the operator's own "end of day".
const dayKey = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const PER_CHAT = 50;
const OWN_SAMPLES = 60;
const DIRECTORY = 3000;
const isDirectJid = jid => typeof jid === 'string' && /^\d+@(?:s\.whatsapp\.net|lid)$/.test(jid);
const toNumber = value => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : 0; };

/**
 * Conversation log for connected chats only.
 * Entries: { chat, from: 'them' | 'me' | 'bot', name?, text, at }.
 * Kept in memory for reply context and appended to one private JSONL file per local day for summaries.
 */
class ChatLog {
  constructor({ dir, now = Date.now, retentionDays = 7, logger = console }) {
    Object.assign(this, { dir, now, retentionDays, logger });
    this.chats = new Map();
    this.own = [];
    this.known = new Map();
    this.pending = Promise.resolve();
    this.directoryTimer = null;
  }
  get directoryFile() { return path.join(this.dir, 'directory.json'); }
  file(day) { return path.join(this.dir, `${day}.jsonl`); }
  async load() {
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    const cutoff = dayKey(this.now() - this.retentionDays * 86400000);
    for (const name of await fs.readdir(this.dir)) {
      const day = name.slice(0, -'.jsonl'.length);
      if (name.endsWith('.jsonl') && DAY_PATTERN.test(day) && day < cutoff) await fs.unlink(path.join(this.dir, name)).catch(() => {});
    }
    try {
      const saved = JSON.parse(await fs.readFile(this.directoryFile, 'utf8'));
      if (Array.isArray(saved)) for (const entry of saved) if (isDirectJid(entry?.jid)) this.known.set(entry.jid, { jid: entry.jid, name: typeof entry.name === 'string' ? entry.name.slice(0, 100) : undefined, lastSeen: toNumber(entry.lastSeen) });
    } catch (error) { if (error.code !== 'ENOENT') this.logger.error('[ChatLog] Ignoring an unreadable chat directory; it will be rebuilt.'); }
    // Rebuild reply context after a restart from the last two days.
    for (const day of [dayKey(this.now() - 86400000), dayKey(this.now())]) for (const entry of await this.entries(day)) this.remember(entry);
    return this;
  }
  remember(entry) {
    const list = this.chats.get(entry.chat) || [];
    list.push(entry);
    if (list.length > PER_CHAT) list.shift();
    this.chats.set(entry.chat, list);
    if (entry.from === 'me') {
      this.own.push(entry);
      if (this.own.length > OWN_SAMPLES) this.own.shift();
    }
  }
  record(entry) {
    const clean = { chat: entry.chat, from: entry.from, ...(entry.name ? { name: String(entry.name).slice(0, 100) } : {}), text: entry.text, at: entry.at };
    this.remember(clean);
    const line = `${JSON.stringify(clean)}\n`;
    this.pending = this.pending
      .then(() => fs.appendFile(this.file(dayKey(clean.at)), line, { mode: 0o600 }))
      .catch(() => { this.logger.error('[ChatLog] Unable to write the conversation log. Check data directory storage.'); });
    return clean;
  }
  recent(chat, count) { return (this.chats.get(chat) || []).slice(-count); }
  /** The operator's own texts, preferring this chat, newest last. Auto-replies are excluded so the style never drifts toward the bot. */
  ownSamples(chat, count) {
    const here = this.own.filter(entry => entry.chat === chat);
    const elsewhere = this.own.filter(entry => entry.chat !== chat);
    const fill = count - Math.min(here.length, count);
    return [...(fill > 0 ? elsewhere.slice(-fill) : []), ...here.slice(-count)].map(entry => entry.text);
  }
  get sampleCount() { return this.own.length; }
  async entries(day) {
    if (!DAY_PATTERN.test(day)) return [];
    let raw;
    try { raw = await fs.readFile(this.file(day), 'utf8'); } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
    const entries = [];
    for (const line of raw.split('\n')) {
      try {
        const entry = JSON.parse(line);
        if (typeof entry?.chat === 'string' && typeof entry.text === 'string' && ['them', 'me', 'bot'].includes(entry.from) && Number.isFinite(entry.at)) entries.push(entry);
      } catch { /* Skip blank or partially written lines. */ }
    }
    return entries;
  }
  /**
   * People you can connect in the app's chat picker: IDs, names, and last activity only, never message content.
   * Address-book names win over WhatsApp profile names; a profile name only fills a gap.
   */
  noteChat(jid, name, { lastSeen, addressBook = false } = {}) {
    if (!isDirectJid(jid)) return;
    const known = this.known.get(jid);
    const label = typeof name === 'string' && name.trim() ? name.trim().slice(0, 100) : undefined;
    const entry = {
      jid,
      name: (addressBook ? label : known?.name ?? label) ?? known?.name,
      lastSeen: Math.max(known?.lastSeen ?? 0, lastSeen ?? 0),
    };
    this.known.set(jid, entry);
    if (this.known.size > DIRECTORY) {
      const oldest = [...this.known.values()].reduce((a, b) => (b.lastSeen < a.lastSeen ? b : a));
      this.known.delete(oldest.jid);
    }
    this.saveDirectory();
  }
  /** Contacts and chats that WhatsApp syncs on linking and as they change. */
  noteContacts(contacts = []) {
    for (const contact of contacts) {
      // Prefer the phone-number ID when WhatsApp tells us both, and drop the duplicate linked ID.
      const phone = isDirectJid(contact?.phoneNumber) && contact.phoneNumber.endsWith('@s.whatsapp.net') ? contact.phoneNumber : null;
      const jid = phone ?? contact?.id;
      if (phone && contact.id !== phone && this.known.has(contact.id)) {
        const duplicate = this.known.get(contact.id);
        this.known.delete(contact.id);
        this.noteChat(phone, duplicate.name, { lastSeen: duplicate.lastSeen });
      }
      if (contact?.name) this.noteChat(jid, contact.name, { addressBook: true });
      else this.noteChat(jid, contact?.notify || contact?.verifiedName);
    }
  }
  noteChats(chats = []) {
    for (const chat of chats) this.noteChat(chat?.id, chat?.name, { lastSeen: toNumber(chat?.conversationTimestamp) * 1000 });
  }
  directory() {
    // Recently active first, then everyone else alphabetically.
    return [...this.known.values()].sort((a, b) => (b.lastSeen - a.lastSeen) || (a.name ?? '\uffff').localeCompare(b.name ?? '\uffff'));
  }
  saveDirectory() {
    if (this.directoryTimer) return;
    // Syncing can deliver thousands of contacts at once; write them in one batch.
    this.directoryTimer = setTimeout(() => {
      this.directoryTimer = null;
      const snapshot = `${JSON.stringify([...this.known.values()])}\n`;
      this.pending = this.pending.then(() => writeFileAtomic(this.directoryFile, snapshot))
        .catch(() => { this.logger.error('[ChatLog] Unable to save the chat directory. Check data directory storage.'); });
    }, 1000);
    this.directoryTimer.unref?.();
  }
  flush() {
    if (this.directoryTimer) {
      clearTimeout(this.directoryTimer);
      this.directoryTimer = null;
      const snapshot = `${JSON.stringify([...this.known.values()])}\n`;
      this.pending = this.pending.then(() => writeFileAtomic(this.directoryFile, snapshot)).catch(() => {});
    }
    return this.pending;
  }
}
module.exports = { ChatLog, dayKey, DAY_PATTERN };
