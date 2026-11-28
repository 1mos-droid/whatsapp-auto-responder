const express = require('express');
const cors = require('cors');
const { timingSafeEqual, createHash } = require('node:crypto');
const { ValidationError, JID_PATTERN } = require('./config-store');
const { DAY_PATTERN, dayKey } = require('./chat-log');

function createApp({ store, apiKey, getRuntime = () => ({}), connection, digest, origins = [], logger = console }) {
  if (!apiKey?.trim()) throw new Error('CONTROL_API_KEY is required.');
  const secret = createHash('sha256').update(apiKey).digest();
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    next();
  });
  if (origins.length) app.use(cors({ origin: origins, methods: ['GET', 'POST'], allowedHeaders: ['Content-Type', 'x-api-key'] }));
  app.use((req, res, next) => {
    const supplied = createHash('sha256').update(req.get('x-api-key') || '').digest();
    if (!timingSafeEqual(secret, supplied)) return res.status(401).json({ error: 'Unauthorized. Check the control API key.' });
    next();
  });
  app.use(express.json({ limit: '32kb', strict: true }));
  const body = req => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) throw new ValidationError('A JSON object is required.');
    return req.body;
  };
  app.get('/status', (_req, res) => res.json({ ...store.get(), runtime: getRuntime() }));
  app.post('/toggle', async (req, res) => {
    const input = body(req);
    if (typeof input.isActive !== 'boolean') throw new ValidationError('isActive must be a boolean.');
    const config = await store.update(current => ({ ...current, isActive: input.isActive }));
    res.json({ success: true, isActive: config.isActive });
  });
  app.post('/prompt', async (req, res) => {
    const { newPrompt } = body(req);
    if (typeof newPrompt !== 'string' || !newPrompt.trim() || newPrompt.length > 8000) throw new ValidationError('Prompt must contain 1–8000 characters.');
    const config = await store.update(current => ({ ...current, systemPrompt: newPrompt }));
    res.json({ success: true, systemPrompt: config.systemPrompt });
  });
  for (const action of ['add', 'remove']) {
    app.post(`/chats/${action}`, async (req, res) => {
      const { jid, name } = body(req);
      if (typeof jid !== 'string' || !JID_PATTERN.test(jid)) throw new ValidationError('Enter a valid WhatsApp chat ID, such as 15551234567@s.whatsapp.net.');
      if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 100)) throw new ValidationError('Chat name must contain 1–100 characters.');
      const config = await store.update(current => ({
        ...current,
        allowedChats: action === 'add' ? [...new Set([...current.allowedChats, jid])] : current.allowedChats.filter(id => id !== jid),
        chatNames: action === 'add' && name ? { ...current.chatNames, [jid]: name } : current.chatNames,
      }));
      res.json({ success: true, allowedChats: config.allowedChats, chatNames: config.chatNames });
    });
  }
  app.get('/chats/available', async (_req, res) => {
    let chats;
    try { chats = await connection?.availableChats(); } catch {
      return res.status(502).json({ error: 'WhatsApp did not return your chats. Try again shortly.' });
    }
    if (!chats) return res.status(503).json({ error: 'Connect WhatsApp on the server to browse chats.' });
    const connected = new Set(store.get().allowedChats);
    res.json({ chats: chats.map(chat => ({ ...chat, connected: connected.has(chat.jid) })) });
  });
  const day = value => {
    const result = value ?? dayKey(Date.now());
    if (typeof result !== 'string' || !DAY_PATTERN.test(result)) throw new ValidationError('Day must use YYYY-MM-DD format.');
    return result;
  };
  app.get('/summary', async (req, res) => {
    const selected = day(req.query.day);
    res.json({ day: selected, summary: await digest.get(selected), days: await digest.days() });
  });
  app.post('/summary/generate', async (req, res) => {
    const selected = day(body(req).day);
    let summary;
    try { summary = await digest.generate(selected); } catch {
      logger.error('[API] Summary generation failed.');
      return res.status(502).json({ error: 'The summary could not be generated. Check the AI service and try again.' });
    }
    res.json({ day: selected, summary, days: await digest.days() });
  });
  app.post('/summary/todo', async (req, res) => {
    const input = body(req);
    const selected = day(input.day);
    if (!Number.isInteger(input.index) || input.index < 0 || typeof input.done !== 'boolean') throw new ValidationError('Provide a to-do index and a boolean done state.');
    const summary = await digest.setTodo(selected, input.index, input.done);
    if (!summary) return res.status(404).json({ error: 'That to-do no longer exists. Refresh the summary.' });
    res.json({ day: selected, summary });
  });
  app.use((_req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
  app.use((error, _req, res, _next) => {
    if (error instanceof ValidationError || error.type === 'entity.parse.failed') return res.status(400).json({ error: error instanceof ValidationError ? error.message : 'Invalid JSON body.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
    logger.error('[API] Request failed; nothing was changed.');
    res.status(500).json({ error: 'Unable to read or save data. Check server storage and retry.' });
  });
  return app;
}
module.exports = { createApp };
