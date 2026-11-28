const fs = require('node:fs/promises');
const { isDeepStrictEqual } = require('node:util');
const { writeFileAtomic } = require('./atomic-write');

const DEFAULT_CONFIG = { isActive: false, systemPrompt: 'Reply casually and briefly, the way I normally text.', allowedChats: [], chatNames: {} };
const JID_PATTERN = /^(?:[1-9]\d{4,19}@s\.whatsapp\.net|[1-9]\d{4,19}(?:-\d{1,20})?@g\.us|[1-9]\d{4,19}@lid)$/;

class ValidationError extends Error {}
const validName = name => typeof name === 'string' && name.trim().length > 0 && name.length <= 100;
function validateConfig(value) {
  const names = value?.chatNames ?? {};
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      typeof value.isActive !== 'boolean' || typeof value.systemPrompt !== 'string' ||
      !value.systemPrompt.trim() || value.systemPrompt.length > 8000 ||
      !Array.isArray(value.allowedChats) || value.allowedChats.length > 1000 ||
      value.allowedChats.some(jid => typeof jid !== 'string' || !JID_PATTERN.test(jid)) ||
      !names || typeof names !== 'object' || Array.isArray(names) || !Object.values(names).every(validName)) {
    throw new ValidationError('Invalid configuration: use a boolean active state, a 1–8000 character prompt, valid WhatsApp chat IDs (maximum 1000), and chat names of 1–100 characters.');
  }
  const allowedChats = [...new Set(value.allowedChats)];
  // Names exist only for connected chats; disconnecting a chat forgets its name.
  const chatNames = Object.fromEntries(allowedChats.filter(jid => Object.hasOwn(names, jid)).map(jid => [jid, names[jid].trim()]));
  return { isActive: value.isActive, systemPrompt: value.systemPrompt.trim(), allowedChats, chatNames };
}

class ConfigStore {
  constructor(filename) {
    this.filename = filename;
    this.value = structuredClone(DEFAULT_CONFIG);
    this.allowedChats = new Set();
    this.revision = 0;
    this.pending = Promise.resolve();
  }
  async load() {
    try {
      this.value = validateConfig(JSON.parse(await fs.readFile(this.filename, 'utf8')));
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('Cannot load config.json; repair it before starting.', { cause: error });
    }
    this.allowedChats = new Set(this.value.allowedChats);
    return this;
  }
  get() { return structuredClone(this.value); }
  allows(jid) { return this.value.isActive && this.allowedChats.has(jid); }
  // Connected regardless of the active switch: messages are logged for summaries even while paused.
  connected(jid) { return this.allowedChats.has(jid); }
  name(jid) { return this.value.chatNames[jid]; }
  update(change) {
    const operation = this.pending.then(async () => {
      const next = validateConfig(change(this.get()));
      if (isDeepStrictEqual(next, this.value)) return this.get();
      await writeFileAtomic(this.filename, `${JSON.stringify(next, null, 2)}\n`);
      // Publish only after the new configuration is safely written.
      this.value = next;
      this.allowedChats = new Set(next.allowedChats);
      this.revision++;
      return this.get();
    });
    this.pending = operation.catch(() => {});
    return operation;
  }
}
module.exports = { ConfigStore, ValidationError, validateConfig, JID_PATTERN };
