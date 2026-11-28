export class ApiError extends Error {}

export type Runtime = {
  connection: string;
  sent: number;
  failed: number;
  pending: number;
  skipped: number;
  styleSamples: number;
};
export type Status = {
  isActive: boolean;
  systemPrompt: string;
  allowedChats: string[];
  chatNames: Record<string, string>;
  runtime: Runtime;
};
export type AvailableChat = { jid: string; name: string; kind: 'group' | 'direct'; connected: boolean };
export type Todo = { text: string; done: boolean };
export type Summary = { day: string; generatedAt: number; chats: number; messages: number; summary: string; todos: Todo[] };
export type SummaryResponse = { day: string; summary: Summary | null; days: string[] };
export type Settings = { baseUrl: string; apiKey: string };

export const JID_PATTERN = /^(?:[1-9]\d{4,19}@s\.whatsapp\.net|[1-9]\d{4,19}(?:-\d{1,20})?@g\.us|[1-9]\d{4,19}@lid)$/;

const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

export function parseStatus(json: unknown): Status {
  const value = json as Partial<Status> & { runtime?: Partial<Runtime> };
  if (typeof value?.isActive !== 'boolean' || typeof value.systemPrompt !== 'string' || !Array.isArray(value.allowedChats)) {
    throw new ApiError('The server returned an incompatible status response. Update the server.');
  }
  const runtime: Partial<Runtime> = value.runtime ?? {};
  return {
    isActive: value.isActive,
    systemPrompt: value.systemPrompt,
    allowedChats: value.allowedChats.filter((jid): jid is string => typeof jid === 'string'),
    chatNames: value.chatNames && typeof value.chatNames === 'object' ? value.chatNames : {},
    runtime: {
      connection: typeof runtime.connection === 'string' ? runtime.connection : 'unknown',
      sent: number(runtime.sent),
      failed: number(runtime.failed),
      pending: number(runtime.pending),
      skipped: number(runtime.skipped),
      styleSamples: number(runtime.styleSamples),
    },
  };
}

export function validateServerAddress(baseUrl: string): string | null {
  const match = /^(https?):\/\/([^/?#@\s]+)(\/[^?#\s]*)?$/i.exec(baseUrl.trim());
  return match ? null : 'Enter a valid http:// or https:// server address.';
}

export class ApiClient {
  readonly baseUrl: string;
  constructor(
    readonly settings: Settings,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args),
    private readonly timeoutMs = 15000,
  ) {
    this.baseUrl = settings.baseUrl.trim().replace(/\/+$/, '');
  }

  private async request<T>(path: string, body?: object, timeoutMs = this.timeoutMs): Promise<T> {
    if (!this.settings.apiKey.trim()) throw new ApiError('Set your server address and control API key to connect.');
    const invalid = validateServerAddress(this.baseUrl);
    if (invalid) throw new ApiError(invalid);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await this.fetcher(`${this.baseUrl}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'x-api-key': this.settings.apiKey },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
    } catch {
      throw new ApiError(controller.signal.aborted
        ? 'The server took too long to respond. Refresh to check whether your change was saved.'
        : 'Cannot reach the server. Check its address, network, and whether it is running.');
    } finally {
      clearTimeout(timer);
    }
    if (response.status === 401) throw new ApiError('Access denied. Check your control API key.');
    let data: unknown;
    try { data = await response.json(); } catch {
      throw new ApiError('The server returned an invalid response. Check the server address.');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ApiError('The server returned an invalid response. Check the server address.');
    if (!response.ok) {
      const error = (data as { error?: unknown }).error;
      throw new ApiError(typeof error === 'string' ? error : `Server request failed (${response.status}).`);
    }
    return data as T;
  }

  async status() { return parseStatus(await this.request('/status')); }
  setActive(isActive: boolean) { return this.request<{ isActive: boolean }>('/toggle', { isActive }); }
  savePrompt(newPrompt: string) { return this.request<{ systemPrompt: string }>('/prompt', { newPrompt }); }
  connectChat(jid: string, name?: string) { return this.request<{ allowedChats: string[] }>('/chats/add', name ? { jid, name } : { jid }); }
  disconnectChat(jid: string) { return this.request<{ allowedChats: string[] }>('/chats/remove', { jid }); }
  async availableChats() { return (await this.request<{ chats: AvailableChat[] }>('/chats/available')).chats; }
  summary(day?: string) { return this.request<SummaryResponse>(day ? `/summary?day=${encodeURIComponent(day)}` : '/summary'); }
  // The AI call can take a while for a busy day.
  generateSummary(day: string) { return this.request<SummaryResponse>('/summary/generate', { day }, 60000); }
  setTodo(day: string, index: number, done: boolean) { return this.request<{ summary: Summary }>('/summary/todo', { day, index, done }); }
}
