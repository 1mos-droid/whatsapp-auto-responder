import React, { type ReactNode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiClient, type Settings } from '@/api';
import { ResponderProvider } from '@/responder-context';
import { Gate } from '@/app/_layout';
import Home from '@/app/index';
import Chats from '@/app/chats';
import Summary from '@/app/summary';
import Voice from '@/app/voice';

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('expo-router/native-tabs', () => {
  const { Text } = require('react-native');
  const NativeTabs = () => <Text>Tabs ready</Text>;
  NativeTabs.Trigger = Object.assign(() => null, { Label: () => null, Icon: () => null });
  return { NativeTabs };
});
jest.mock('expo-router', () => ({ router: { navigate: jest.fn() } }));

const settings: Settings = { baseUrl: 'http://server.test', apiKey: 'k' };
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const status = (overrides: Record<string, unknown> = {}) => ({
  isActive: false, systemPrompt: 'Be me.', allowedChats: ['120363123456789@g.us'], chatNames: { '120363123456789@g.us': 'Family' },
  runtime: { connection: 'open', sent: 3, pending: 0, failed: 0, skipped: 1, styleSamples: 12 }, ...overrides,
});
const respond = (body: unknown, code = 200) => Promise.resolve(new Response(JSON.stringify(body), { status: code }));
type Handler = (path: string, body?: any) => Promise<Response>;
function harness(handler: Handler, stored: Settings | null = settings) {
  const storage = { load: jest.fn(async () => stored), save: jest.fn(async () => {}) };
  const createClient = (s: Settings) => new ApiClient(s, (async (url: string, init: RequestInit) =>
    handler(url.replace(s.baseUrl, ''), init.body ? JSON.parse(String(init.body)) : undefined)) as typeof fetch);
  const wrap = (children: ReactNode) => (
    <SafeAreaProvider initialMetrics={metrics}>
      <ResponderProvider storage={storage} createClient={createClient}>{children}</ResponderProvider>
    </SafeAreaProvider>
  );
  return { storage, wrap };
}

test('first launch asks for the server, remembers it, then shows the tabs', async () => {
  const { storage, wrap } = harness(() => respond(status()), null);
  await render(wrap(<Gate />));
  await fireEvent.changeText(await screen.findByLabelText('Server address'), 'http://server.test');
  await fireEvent.changeText(screen.getByLabelText('Control API key'), 'k');
  await fireEvent.press(screen.getByRole('button', { name: 'Connect' }));
  expect(await screen.findByText('Tabs ready', {}, { timeout: 5000 })).toBeTruthy(); // First test also pays for a cold transform cache.
  expect(storage.save).toHaveBeenCalledWith(settings);
});
test('home shows connection, counters, connected chats and learned voice', async () => {
  const { wrap } = harness(() => respond(status()));
  await render(wrap(<Home />));
  expect(await screen.findByText('WhatsApp connected')).toBeTruthy();
  expect(screen.getByLabelText('3 sent')).toBeTruthy();
  expect(screen.getByText('Family')).toBeTruthy();
  expect(screen.getByText(/Learned from 12 of your recent texts/)).toBeTruthy();
});
test('the switch locks until the server confirms the new state', async () => {
  let active = false;
  let release!: () => void;
  const { wrap } = harness((path, body) => {
    if (path === '/toggle') { active = body.isActive; return new Promise(resolve => { release = () => resolve(new Response(JSON.stringify({ isActive: active }))); }); }
    return respond(status({ isActive: active }));
  });
  await render(wrap(<Home />));
  await fireEvent(await screen.findByLabelText('Auto-reply'), 'valueChange', true);
  expect(screen.getByLabelText('Auto-reply').props.disabled).toBe(true);
  await act(async () => { release(); });
  expect(await screen.findByText('Auto-reply is on')).toBeTruthy();
  expect(screen.getByLabelText('Auto-reply').props.value).toBe(true);
});
test('connecting a group from the picker sends its name', async () => {
  const requests: unknown[] = [];
  const { wrap } = harness((path, body) => {
    if (path === '/chats/available') return respond({ chats: [{ jid: '120363999999999@g.us', name: 'Work', kind: 'group', connected: false }] });
    if (path === '/chats/add') { requests.push(body); return respond({ allowedChats: [] }); }
    return respond(status());
  });
  await render(wrap(<Chats />));
  await fireEvent.press(await screen.findByRole('button', { name: 'Connect a chat' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Connect Work' }));
  expect(requests).toEqual([{ jid: '120363999999999@g.us', name: 'Work' }]);
});
test('summary shows to-dos and ticks them off', async () => {
  const summary = { day: '2026-11-24', generatedAt: Date.now(), chats: 1, messages: 5, summary: 'Ann asked for the report.', todos: [{ text: 'Send Ann the report', done: false }] };
  const { wrap } = harness((path, body) => {
    if (path.startsWith('/summary/todo')) return respond({ summary: { ...summary, todos: [{ ...summary.todos[0], done: body.done }] } });
    if (path.startsWith('/summary')) return respond({ day: summary.day, summary, days: [summary.day] });
    return respond(status());
  });
  await render(wrap(<Summary />));
  expect(await screen.findByText('Ann asked for the report.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Send Ann the report' }));
  expect(await screen.findByText('0 of 1 left')).toBeTruthy();
});
test('unsaved instruction drafts survive leaving the tab', async () => {
  const { wrap } = harness(() => respond(status()));
  const view = await render(wrap(<Voice />));
  await fireEvent.changeText(await screen.findByLabelText('Instructions'), 'My draft');
  await view.rerender(wrap(<Home />));
  await view.rerender(wrap(<Voice />));
  expect(await screen.findByDisplayValue('My draft')).toBeTruthy();
});
test('auth failures explain the problem and offer recovery', async () => {
  const { wrap } = harness(() => respond({}, 401));
  await render(wrap(<Home />));
  expect(await screen.findByText('Access denied. Check your control API key.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
});
test('a failed status check does not disable the switch', async () => {
  let fail = false;
  let onAppState: ((state: string) => void) | undefined;
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, handler: (state: string) => void) => {
    onAppState = handler;
    return { remove() {} };
  }) as typeof AppState.addEventListener);
  const { wrap } = harness(() => (fail ? Promise.reject(new TypeError('Network request failed')) : respond(status())));
  await render(wrap(<Home />));
  expect(await screen.findByText('WhatsApp connected')).toBeTruthy();
  fail = true;
  await act(async () => { onAppState?.('active'); }); // Same background check the 20-second poll runs.
  expect(await screen.findByText(/Cannot reach the server/)).toBeTruthy();
  expect(screen.getByLabelText('Auto-reply').props.disabled).toBe(false);
  spy.mockRestore();
});
