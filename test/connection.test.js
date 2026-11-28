const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { WhatsAppConnection } = require('../src/connection');
function fixture() {
  const sockets = []; const timers = [];
  const responder = { socket: null, setSocket(s) { this.socket = s; }, status: () => ({}), enqueue() {}, stop() { this.socket = null; } };
  const baileys = {
    useMultiFileAuthState: async () => ({ state: {}, saveCreds: async () => {} }),
    default: () => { const socket = { ev: new EventEmitter(), end() {} }; sockets.push(socket); return socket; },
    DisconnectReason: { loggedOut: 401, connectionReplaced: 440, badSession: 500, forbidden: 403, restartRequired: 515 },
  };
  const connection = new WhatsAppConnection({ baileys, responder, authPath: '/unused', onQr() {}, logger: { info() {}, warn() {}, error() {} }, timers: { setTimeout: (fn, ms) => { const timer = { fn, ms }; timers.push(timer); return timer; }, clearTimeout: timer => { timer.cleared = true; } } });
  return { connection, sockets, timers, responder, baileys };
}
test('connection allows only one socket, retries on close, and resets backoff on open', async () => {
  const { connection, sockets, timers, responder } = fixture();
  await Promise.all([connection.connect(), connection.connect()]);
  assert.equal(sockets.length, 1);
  sockets[0].ev.emit('connection.update', { connection: 'open' });
  assert.equal(responder.socket, sockets[0]);
  sockets[0].ev.emit('connection.update', { connection: 'close' });
  assert.equal(responder.socket, null); assert.equal(timers.length, 1); assert.equal(timers[0].ms, 1000);
  timers[0].fn(); await new Promise(setImmediate);
  assert.equal(sockets.length, 2);
  sockets[1].ev.emit('connection.update', { connection: 'open' });
  assert.equal(connection.attempts, 0);
  await connection.stop();
});
test('setup failure retries; shutdown cancels pending reconnection', async () => {
  const { connection, baileys, timers } = fixture();
  baileys.useMultiFileAuthState = async () => { throw new Error('temporary storage issue'); };
  await connection.connect();
  assert.equal(timers.length, 1); assert.equal(connection.state, 'reconnecting');
  await connection.stop(); assert.equal(timers[0].cleared, true);
  timers[0].fn(); assert.equal(connection.state, 'stopped');
});
for (const code of [401, 440, 500, 403]) {
  test(`terminal session code ${code} does not reconnect in a loop`, async () => {
    const { connection, sockets, timers } = fixture();
    await connection.connect();
    sockets[0].ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: code } } } });
    assert.equal(timers.length, 0);
    assert.ok(['logged_out', 'action_required'].includes(connection.state));
    await connection.stop();
  });
}
test('available chats combine recent contacts with all groups, and self-notes go to your own chat', async () => {
  const { connection, sockets, baileys } = fixture();
  baileys.jidNormalizedUser = id => id.replace(/:\d+@/, '@');
  connection.directory = () => [{ jid: '15551234567@s.whatsapp.net', name: 'Ann' }, { jid: '15557654321@s.whatsapp.net' }, { jid: '998877665544@lid' }];
  assert.equal(await connection.availableChats(), null);
  await connection.connect();
  const sent = [];
  let fetches = 0;
  Object.assign(sockets[0], { user: { id: '15550000000:3@s.whatsapp.net' }, sendMessage: async (...args) => { sent.push(args); }, groupFetchAllParticipating: async () => { fetches++; return { 'b@g.us': { id: 'b@g.us', subject: 'Work' }, 'a@g.us': { id: 'a@g.us', subject: 'Family' } }; } });
  sockets[0].ev.emit('connection.update', { connection: 'open' });
  const synced = [];
  connection.onContacts = contacts => synced.push(['contacts', contacts.length]);
  connection.onChats = chats => synced.push(['chats', chats.length]);
  sockets[0].ev.emit('messaging-history.set', { chats: [{}, {}], contacts: [{}] });
  sockets[0].ev.emit('contacts.upsert', [{}]);
  assert.deepEqual(synced, [['contacts', 1], ['chats', 2], ['contacts', 1]]);
  const chats = await connection.availableChats();
  await connection.availableChats();
  assert.deepEqual(chats.map(chat => chat.name), ['Ann', '+15557654321', 'Unnamed contact', 'Family', 'Work']);
  assert.equal(fetches, 1, 'group list is cached');
  await connection.notifySelf('summary');
  assert.deepEqual(sent[0], ['15550000000@s.whatsapp.net', { text: 'summary' }]);
  await connection.stop();
});
test('linked-ID messages get their phone-number ID, so phone-connected chats match', async () => {
  const { connection, sockets, responder, baileys } = fixture();
  baileys.jidNormalizedUser = id => id.replace(/:\d+@/, '@');
  const delivered = [];
  responder.enqueue = event => delivered.push(event);
  await connection.connect();
  sockets[0].signalRepository = { lidMapping: { getPNsForLIDs: async lids => lids.filter(lid => lid === '209693708402784@lid').map(lid => ({ lid, pn: '233509362813:0@s.whatsapp.net' })) } };
  sockets[0].ev.emit('connection.update', { connection: 'open' });
  sockets[0].ev.emit('messages.upsert', { type: 'notify', messages: [
    { key: { remoteJid: '209693708402784@lid', id: 'a' } },
    { key: { remoteJid: '111111111111111@lid', id: 'b' } },
    { key: { remoteJid: '209693708402784@lid', remoteJidAlt: '15551234567@s.whatsapp.net', id: 'c' } },
  ] });
  sockets[0].ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { remoteJid: '120363123456789@g.us', id: 'd' } }] });
  await connection.inbound;
  assert.deepEqual(delivered.map(event => event.messages.map(message => message.key.remoteJidAlt)), [
    ['233509362813@s.whatsapp.net', undefined, '15551234567@s.whatsapp.net'], // Never overrides an ID WhatsApp supplied
    [undefined],
  ]);
  connection.directory = () => [{ jid: '209693708402784@lid', name: 'Hal' }, { jid: '233509362813@s.whatsapp.net' }];
  sockets[0].groupFetchAllParticipating = async () => ({});
  assert.deepEqual(await connection.availableChats(), [{ jid: '233509362813@s.whatsapp.net', name: 'Hal', kind: 'direct' }]);
  await connection.stop();
});
