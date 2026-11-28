import { ApiClient, ApiError, parseStatus, validateServerAddress } from '../src/api';

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
const client = (fetcher: (url: string, init: RequestInit) => Promise<Response>, apiKey = 'secret', timeout?: number) =>
  new ApiClient({ baseUrl: 'https://example.test/', apiKey }, fetcher as typeof fetch, timeout);

test('status requests authenticate and parse runtime with safe defaults', async () => {
  const api = client(async (url, init) => {
    expect(url).toBe('https://example.test/status');
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('secret');
    return json({ isActive: true, systemPrompt: 'Be me.', allowedChats: ['1@g.us'], runtime: { connection: 'open', sent: 4, styleSamples: 9 } });
  });
  const status = await api.status();
  expect(status.runtime).toEqual({ connection: 'open', sent: 4, failed: 0, pending: 0, skipped: 0, styleSamples: 9 });
  expect(status.chatNames).toEqual({});
});
test('writes send explicit JSON bodies', async () => {
  const bodies: unknown[] = [];
  const api = client(async (url, init) => { bodies.push([url.replace('https://example.test', ''), JSON.parse(String(init.body))]); return json({}); });
  await api.setActive(false);
  await api.connectChat('120363123456789@g.us', 'Family');
  await api.setTodo('2026-11-24', 2, true);
  expect(bodies).toEqual([
    ['/toggle', { isActive: false }],
    ['/chats/add', { jid: '120363123456789@g.us', name: 'Family' }],
    ['/summary/todo', { day: '2026-11-24', index: 2, done: true }],
  ]);
});
test('a missing key or invalid address fails before any request', async () => {
  const fetcher = jest.fn();
  await expect(client(fetcher, ' ').status()).rejects.toThrow('control API key');
  await expect(new ApiClient({ baseUrl: 'ftp://x', apiKey: 'k' }, fetcher).status()).rejects.toThrow('valid http');
  expect(fetcher).not.toHaveBeenCalled();
  expect(validateServerAddress('http://192.168.1.20:3000')).toBeNull();
});
test('server, auth, network, timeout, and schema failures become readable messages', async () => {
  await expect(client(() => json({ error: 'Enter a valid chat ID.' }, 400)).connectChat('bad')).rejects.toThrow('Enter a valid chat ID.');
  await expect(client(() => json({}, 401)).status()).rejects.toThrow('Access denied');
  await expect(client(() => Promise.reject(new TypeError('Network request failed'))).status()).rejects.toThrow('Cannot reach');
  await expect(client(() => Promise.resolve(new Response('<html>'))).status()).rejects.toThrow('invalid response');
  await expect(client(() => json({})).status()).rejects.toBeInstanceOf(ApiError);
  const hanging = client((_url, init) => new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted')))), 'k', 5);
  await expect(hanging.setActive(true)).rejects.toThrow('whether your change was saved');
});
test('incompatible status payloads are rejected', () => {
  expect(() => parseStatus({ isActive: 'yes' })).toThrow(ApiError);
});
