const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Responder, buildPrompt } = require('../src/responder');
const { ChatLog } = require('../src/chat-log');
const jid = '15551234567@s.whatsapp.net';
const other = '15557654321@s.whatsapp.net';
const third = '15550001111@s.whatsapp.net';
const group = '120363123456789@g.us';
const message = (id, extra = {}) => ({ key: { remoteJid: jid, id }, message: { conversation: id }, ...extra });
const own = (id, text, chat = jid) => ({ key: { remoteJid: chat, id, fromMe: true }, message: { conversation: text } });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
// Fake inference answers with the newest message it was shown, proving what context it received.
const lastTheirs = prompt => prompt.user.split('\n').filter(line => /^(?:Them|\w+): /.test(line) && !line.startsWith('You: ')).at(-1)?.replace(/^\w+: /, '');
function fixture(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'responder-log-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sent = [];
  const presence = [];
  const prompts = [];
  const config = { isActive: true, systemPrompt: 'Be kind.', allowedChats: [jid, other, third, group], chatNames: {} };
  const store = { revision: 0, get: () => config, allows: id => config.isActive && config.allowedChats.includes(id), connected: id => config.allowedChats.includes(id), name: id => config.chatNames[id] };
  const socket = { sendPresenceUpdate: async (...args) => { presence.push(args); }, sendMessage: async (...args) => { sent.push(args); } };
  const log = new ChatLog({ dir, logger: { error() {} } });
  let ids = 0;
  const responder = new Responder({
    store, log, delay: async () => {}, logger: { error() {} }, newMessageId: () => `BOT${++ids}`,
    ...options,
    generate: async prompt => { prompts.push(prompt); return options.generate ? options.generate(prompt) : `Reply ${lastTheirs(prompt)}`; },
  });
  responder.setSocket(socket);
  return { responder, socket, config, store, sent, presence, prompts, log };
}

test('a burst of messages gets one reply that reads all of them; duplicates are suppressed', async t => {
  const { responder, sent, prompts } = fixture(t);
  responder.enqueue({ type: 'notify', messages: [message('one'), message('two'), message('one')] });
  await responder.idle();
  assert.deepEqual(sent.map(([, content]) => content.text), ['Reply two']);
  assert.match(prompts[0].user, /Them: one\nThem: two/);
  responder.enqueue({ type: 'notify', messages: [message('three')] });
  await responder.idle();
  assert.equal(responder.status().sent, 2);
});
test('the prompt reads their last three texts plus what you said, and learns from your own texts only', async t => {
  const { responder, prompts, log } = fixture(t);
  responder.enqueue({ type: 'notify', messages: [message('a1'), own('m1', 'lol ok'), message('a2'), message('a3'), message('a4')] });
  await responder.idle();
  const { user, system } = prompts.at(-1);
  assert.doesNotMatch(user, /a1/);
  assert.match(user, /You: lol ok\nThem: a2\nThem: a3\nThem: a4/);
  assert.match(system, /- lol ok/);
  assert.doesNotMatch(system, /Reply a4/, 'auto-replies are never used as style examples');
  assert.deepEqual(log.recent(jid, 10).map(entry => entry.from), ['them', 'me', 'them', 'them', 'them', 'bot']);
});
test('auto-reply echoes are not mistaken for the owner typing', async t => {
  const { responder, log } = fixture(t);
  responder.enqueue({ type: 'notify', messages: [message('one')] });
  await responder.idle();
  responder.enqueue({ type: 'append', messages: [own('BOT1', 'Reply one')] });
  assert.equal(log.sampleCount, 0);
  assert.equal(log.recent(jid, 10).length, 2);
});
test('when the owner replies themselves, the pending auto-reply is cancelled', async t => {
  const gate = deferred();
  const { responder, sent } = fixture(t, { generate: () => gate.promise });
  responder.enqueue({ type: 'notify', messages: [message('one')] });
  responder.enqueue({ type: 'notify', messages: [own('mine', 'on my way')] });
  gate.resolve('Hello'); await responder.idle();
  assert.equal(sent.length, 0);
  assert.equal(responder.status().skipped, 1);
});
test('groups quote the message being answered and show who said what; direct chats do not quote', async t => {
  const { responder, sent, prompts, config } = fixture(t);
  config.chatNames[group] = 'Family';
  responder.enqueue({ type: 'notify', messages: [message('hey all', { key: { remoteJid: group, id: 'g1', participant: other }, pushName: 'Ann' })] });
  responder.enqueue({ type: 'notify', messages: [message('direct')] });
  await responder.idle();
  assert.match(prompts[0].user, /^Group: Family/);
  assert.match(prompts[0].user, /Ann: hey all/);
  assert.ok(sent.find(([to]) => to === group)[2].quoted);
  assert.equal(sent.find(([to]) => to === jid)[2].quoted, undefined);
});
test('connected chats are logged while paused but never answered; other chats are never logged', async t => {
  const { responder, sent, config, log } = fixture(t);
  config.isActive = false;
  responder.enqueue({ type: 'notify', messages: [message('paused'), message('stranger', { key: { remoteJid: '15559999999@s.whatsapp.net', id: 's' }, pushName: 'Sam' })] });
  await responder.idle();
  assert.equal(sent.length, 0);
  assert.equal(log.recent(jid, 5).length, 1);
  assert.equal(log.recent('15559999999@s.whatsapp.net', 5).length, 0);
  assert.deepEqual(log.directory().map(chat => chat.name), ['Sam', undefined]);
});
test('history, own messages, nonconnected chats, empty content and stale messages never generate replies', async t => {
  const { responder, sent } = fixture(t);
  responder.enqueue({ type: 'append', messages: [message('history')] });
  responder.enqueue({ type: 'notify', messages: [
    {}, own('own', 'own'),
    message('stranger', { key: { remoteJid: 'status@broadcast', id: 'x' } }),
    message('image', { message: { imageMessage: {} } }),
    message('old', { messageTimestamp: 1 }), message('large', { message: { conversation: 'x'.repeat(16001) } }),
  ] });
  await responder.idle(); assert.equal(sent.length, 0);
});
for (const mode of ['pause', 'remove', 'revision', 'disconnect']) {
  test(`${mode} during generation cancels the pending reply`, async t => {
    const gate = deferred();
    const { responder, config, store, sent } = fixture(t, { generate: () => gate.promise });
    responder.enqueue({ type: 'notify', messages: [message('one')] });
    if (mode === 'pause') config.isActive = false;
    if (mode === 'remove') config.allowedChats = [];
    if (mode === 'revision') store.revision++;
    if (mode === 'disconnect') responder.setSocket(null);
    gate.resolve('Hello'); await responder.idle(); assert.equal(sent.length, 0);
  });
}
test('pausing during typing cancels send and clears composing presence', async t => {
  let config;
  const fx = fixture(t, { delay: async () => { config.isActive = false; } });
  config = fx.config;
  fx.responder.enqueue({ type: 'notify', messages: [message('one')] });
  await fx.responder.idle();
  assert.equal(fx.sent.length, 0);
  assert.deepEqual(fx.presence.map(([state]) => state), ['composing', 'paused']);
});
test('AI failures send no fallback text and do not block the next reply', async t => {
  const { responder, sent } = fixture(t, { generate: prompt => { if (lastTheirs(prompt) === 'one') throw new Error('API down'); return 'Recovered'; } });
  responder.enqueue({ type: 'notify', messages: [message('one')] });
  await responder.idle();
  responder.enqueue({ type: 'notify', messages: [message('two')] });
  await responder.idle(); assert.equal(sent.length, 1); assert.equal(responder.status().failed, 1);
});
test('blank completions are never sent; speaker labels are stripped', async t => {
  const { responder, sent } = fixture(t, { generate: prompt => lastTheirs(prompt) === 'one' ? '   ' : 'You: sure' });
  responder.enqueue({ type: 'notify', messages: [message('one')] });
  await responder.idle(); assert.equal(sent.length, 0); assert.equal(responder.status().failed, 1);
  responder.enqueue({ type: 'notify', messages: [message('two')] });
  await responder.idle(); assert.equal(sent[0][1].text, 'sure');
});
test('presence errors do not discard replies; send errors are contained', async t => {
  const { responder, socket, sent } = fixture(t);
  socket.sendPresenceUpdate = async () => { throw new Error('presence failed'); };
  responder.enqueue({ type: 'notify', messages: [message('one')] });
  await responder.idle(); assert.equal(sent.length, 1);
  socket.sendMessage = async () => { throw new Error('send failed'); };
  responder.enqueue({ type: 'notify', messages: [message('two')] });
  await responder.idle(); assert.equal(responder.status().failed, 1);
});
test('global concurrency and backlog stay bounded while separate chats progress', async t => {
  const gate = deferred(); let count = 0;
  const { responder } = fixture(t, { concurrency: 2, maxPending: 3, generate: async () => { count++; await gate.promise; return 'hi'; } });
  const to = (chat, id) => message(id, { key: { remoteJid: chat, id } });
  responder.enqueue({ type: 'notify', messages: [to(jid, 'one'), to(other, 'two'), to(third, 'three'), to(group, 'overflow')] });
  assert.equal(count, 2); assert.equal(responder.status().pending, 3); assert.equal(responder.status().skipped, 1);
  gate.resolve(); await responder.idle(); assert.equal(count, 3);
});
test('a dropped overflow message does not cancel the reply that will read it', async t => {
  const { responder, sent, prompts } = fixture(t, { maxPending: 1 });
  responder.enqueue({ type: 'notify', messages: [message('one'), message('two')] });
  await responder.idle();
  assert.equal(sent.length, 1);
  assert.match(prompts[0].user, /Them: one\nThem: two/);
});
test('same IDs from different group participants are distinct messages', async t => {
  const { responder, sent, log } = fixture(t);
  responder.enqueue({ type: 'notify', messages: ['a', 'b'].map(participant => message('same', { key: { remoteJid: group, id: 'same', participant } })) });
  await responder.idle();
  assert.equal(log.recent(group, 5).filter(entry => entry.from === 'them').length, 2);
  assert.equal(sent.length, 1);
});
test('queued work expires instead of sending old replies', async t => {
  let time = Date.now();
  const { responder, sent } = fixture(t, { now: () => time, delay: async () => { time += 120001; } });
  responder.enqueue({ type: 'notify', messages: [message('one')] });
  await responder.idle(); assert.equal(sent.length, 0); assert.equal(responder.status().skipped, 1);
});
test('installed Baileys normalizes wrapped and extended live text', async t => {
  const { normalizeMessageContent } = await import('@whiskeysockets/baileys');
  const { responder, sent } = fixture(t, { normalize: normalizeMessageContent });
  responder.enqueue({ type: 'notify', messages: [message('wrapped', { message: { ephemeralMessage: { message: { conversation: 'wrapped text' } } } })] });
  await responder.idle();
  responder.enqueue({ type: 'notify', messages: [message('extended', { message: { extendedTextMessage: { text: 'extended text' } } })] });
  await responder.idle();
  assert.deepEqual(sent.map(([, content]) => content.text), ['Reply wrapped text', 'Reply extended text']);
});
test('verified direct-chat alternate IDs match the phone allowlist and suppress replay', async t => {
  const { responder, sent } = fixture(t);
  responder.enqueue({ type: 'notify', messages: [message('same', { key: { remoteJid: '998877665544@lid', remoteJidAlt: jid, id: 'same' } }), message('same')] });
  await responder.idle();
  assert.equal(sent.length, 1); assert.equal(sent[0][0], '998877665544@lid');
});
test('removing an allowed alternate ID cancels pending direct replies', async t => {
  const gate = deferred();
  const { responder, config, sent } = fixture(t, { generate: () => gate.promise });
  responder.enqueue({ type: 'notify', messages: [message('one', { key: { remoteJid: '998877665544@lid', remoteJidAlt: jid, id: 'one' } })] });
  config.allowedChats = [];
  gate.resolve('Hello'); await responder.idle(); assert.equal(sent.length, 0);
});
test('a group never inherits permission from an alternate direct chat ID', async t => {
  const { responder, sent, config } = fixture(t);
  config.allowedChats = [jid];
  responder.enqueue({ type: 'notify', messages: [message('one', { key: { remoteJid: group, remoteJidAlt: jid, participantAlt: jid, id: 'one' } })] });
  await responder.idle(); assert.equal(sent.length, 0);
});
test('prompt without owner examples still asks for a short, natural reply', () => {
  const { system, user } = buildPrompt({ instructions: 'Be me.', chatName: 'Ann', group: false, history: [{ from: 'them', text: 'hi' }], samples: [] });
  assert.match(system, /no examples/);
  assert.match(user, /Chat with: Ann[\s\S]*Them: hi/);
});
test('failure logs explain the cause without message text', () => {
  const { failureReason } = require('../src/responder');
  assert.equal(failureReason(Object.assign(new Error('401 {...}'), { status: 401, error: { error: { message: 'Invalid API Key' } } })), 'HTTP 401: Invalid API Key');
  assert.equal(failureReason(new Error('Connection Closed')), 'Connection Closed');
});
