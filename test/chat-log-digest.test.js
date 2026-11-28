const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { ChatLog, dayKey } = require('../src/chat-log');
const { Digest, parseSummary } = require('../src/digest');
const chat = '15551234567@s.whatsapp.net';
const quiet = { error() {}, info() {} };
async function tmp(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'responder-data-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}
test('the log survives restarts, skips damaged lines, and prunes days past retention', async t => {
  const dir = await tmp(t);
  const now = Date.now();
  const old = dayKey(now - 10 * 86400000);
  await fs.writeFile(path.join(dir, `${old}.jsonl`), '{}\n');
  const log = await new ChatLog({ dir, logger: quiet }).load();
  log.record({ chat, from: 'them', name: 'Ann', text: 'hi', at: now });
  log.record({ chat, from: 'me', text: 'hey!!', at: now });
  await log.flush();
  await fs.appendFile(path.join(dir, `${dayKey(now)}.jsonl`), '{"partial":');
  const reloaded = await new ChatLog({ dir, logger: quiet }).load();
  assert.deepEqual(reloaded.recent(chat, 5).map(entry => entry.text), ['hi', 'hey!!']);
  assert.equal(reloaded.sampleCount, 1);
  assert.deepEqual(await fs.readdir(dir), [`${dayKey(now)}.jsonl`]);
  assert.equal((await fs.stat(path.join(dir, `${dayKey(now)}.jsonl`))).mode & 0o777, 0o600);
});
test('style samples prefer this chat and fill from your other connected chats', async t => {
  const log = new ChatLog({ dir: await tmp(t), logger: quiet });
  for (const [where, text] of [['a', 'a1'], ['b', 'b1'], ['a', 'a2'], ['b', 'b2']]) log.record({ chat: where, from: 'me', text, at: Date.now() });
  assert.deepEqual(log.ownSamples('a', 3), ['b2', 'a1', 'a2']);
  assert.deepEqual(log.ownSamples('a', 2), ['a1', 'a2']);
  await log.flush();
});
test('summary parsing tolerates code fences and rejects malformed output', () => {
  assert.deepEqual(parseSummary('```json\n{"summary":"Ann asked about Friday.","todos":["Reply to Ann", 4]}\n```'), { summary: 'Ann asked about Friday.', todos: [{ text: 'Reply to Ann', done: false }] });
  assert.throws(() => parseSummary('not json'));
  assert.throws(() => parseSummary('{"summary":"x"}'));
});
async function digestFixture(t, overrides = {}) {
  const root = await tmp(t);
  const log = await new ChatLog({ dir: path.join(root, 'chats'), logger: quiet }).load();
  const calls = [];
  const digest = new Digest({ log, dir: path.join(root, 'summaries'), logger: quiet, names: () => 'Ann', complete: async prompt => { calls.push(prompt); return '{"summary":"Ann wants the report.","todos":["Send Ann the report","Call mum"]}'; }, ...overrides });
  return { log, digest, calls };
}
test('a day with no chats is summarized without calling the AI', async t => {
  const { digest, calls } = await digestFixture(t);
  const result = await digest.generate();
  assert.equal(result.messages, 0); assert.deepEqual(result.todos, []); assert.equal(calls.length, 0);
});
test('daily summaries read the whole day, label auto-replies, and keep to-do ticks across regeneration', async t => {
  const { log, digest, calls } = await digestFixture(t);
  log.record({ chat, from: 'them', name: 'Ann', text: 'can you send the report?', at: Date.now() });
  log.record({ chat, from: 'bot', text: 'sure, later today', at: Date.now() });
  await log.flush();
  const day = dayKey(Date.now());
  const result = await digest.generate(day);
  assert.equal(calls[0].json, true);
  assert.match(calls[0].user, /## Ann\n.*Ann: can you send the report\?\n.*Auto-reply \(sent as me\): sure, later today/);
  assert.equal(result.todos.length, 2);
  assert.equal((await digest.setTodo(day, 1, true)).todos[1].done, true);
  assert.equal(await digest.setTodo(day, 9, true), null);
  const again = await digest.generate(day);
  assert.deepEqual(again.todos.map(todo => todo.done), [false, true]);
  assert.deepEqual(await digest.days(), [day]);
  assert.match(digest.format(again), /To do:\n• Send Ann the report\n• Call mum/);
});
test('the scheduler runs at the configured local time, delivers, and reschedules', async t => {
  const timers = [];
  const delivered = [];
  const at = new Date(); at.setHours(20, 0, 0, 0);
  const { log, digest } = await digestFixture(t, { time: '21:30', now: () => at.getTime(), deliver: async text => { delivered.push(text); }, timers: { setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.at(-1); }, clearTimeout() {} } });
  log.record({ chat, from: 'them', text: 'hi', at: at.getTime() });
  await log.flush();
  digest.start();
  assert.equal(timers[0].ms, 90 * 60000);
  await timers[0].fn();
  assert.match(delivered[0], /Daily chat summary/);
  assert.equal(timers.length, 2);
  await digest.stop();
  assert.throws(() => new Digest({ time: '9pm' }), /HH:MM/);
});
test('the chat directory learns synced contacts and chats, prefers address-book names, and survives restarts', async t => {
  const dir = await tmp(t);
  const log = await new ChatLog({ dir, logger: quiet }).load();
  log.noteChat('15551234567@s.whatsapp.net', 'annie 🌸'); // WhatsApp profile name from a message
  log.noteContacts([
    { id: '15551234567@s.whatsapp.net', name: 'Ann Smith' }, // Address book wins
    { id: '15557654321@s.whatsapp.net', notify: 'Bob' },
    { id: '998877665544@lid', phoneNumber: '15550001111@s.whatsapp.net', name: 'Cara' },
    { id: '120363123456789@g.us', name: 'A group is not a person' },
  ]);
  log.noteChat('15557654321@s.whatsapp.net', 'Robert'); // A profile name never replaces a known name
  log.noteChats([{ id: '15557654321@s.whatsapp.net', conversationTimestamp: 1700000000 }]);
  assert.deepEqual(log.directory().map(entry => [entry.jid, entry.name]), [
    ['15557654321@s.whatsapp.net', 'Bob'], // Most recent chat first
    ['15551234567@s.whatsapp.net', 'Ann Smith'],
    ['15550001111@s.whatsapp.net', 'Cara'],
  ]);
  await log.flush();
  const reloaded = await new ChatLog({ dir, logger: quiet }).load();
  assert.equal(reloaded.directory().length, 3);
  assert.equal((await fs.stat(path.join(dir, 'directory.json'))).mode & 0o777, 0o600);
});
