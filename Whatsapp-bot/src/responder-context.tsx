import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { ApiClient, type Settings, type Status } from './api';
import * as secureSettings from './settings';

export type Storage = { load: () => Promise<Settings | null>; save: (settings: Settings) => Promise<void> };
const defaultStorage: Storage = { load: secureSettings.loadSettings, save: secureSettings.saveSettings };
const POLL_MS = 20000;

type Responder = {
  settings: Settings | null | undefined;
  client: ApiClient | null;
  status: Status | null;
  error: string | null;
  loading: boolean;
  busy: boolean;
  locked: boolean;
  editing: boolean;
  setEditing: (editing: boolean) => void;
  draft: string | null;
  setDraft: (draft: string | null) => void;
  toastText: string | null;
  toast: (message: string) => void;
  refresh: (background?: boolean) => Promise<void>;
  run: (action: () => Promise<unknown>, success: string) => Promise<boolean>;
  connect: (settings: Settings) => Promise<string | null>;
};
const Context = createContext<Responder | null>(null);

export function useResponder() {
  const value = useContext(Context);
  if (!value) throw new Error('useResponder must be used inside ResponderProvider');
  return value;
}

export function ResponderProvider({ children, storage = defaultStorage, createClient = settings => new ApiClient(settings) }: {
  children: ReactNode; storage?: Storage; createClient?: (settings: Settings) => ApiClient;
}) {
  const [settings, setSettings] = useState<Settings | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);
  const busyRef = useRef(false);
  const generation = useRef(0);
  const client = useMemo(() => (settings ? createClient(settings) : null), [settings, createClient]);

  useEffect(() => { storage.load().then(setSettings, () => setSettings(null)); }, [storage]);

  const toast = useCallback((message: string) => setToastText(message), []);
  useEffect(() => {
    if (!toastText) return;
    const timer = setTimeout(() => setToastText(null), 3500);
    return () => clearTimeout(timer);
  }, [toastText]);

  const refresh = useCallback(async (background = false) => {
    if (!client || busyRef.current) return;
    const current = ++generation.current;
    if (!background) setLoading(true);
    try {
      const next = await client.status();
      if (current !== generation.current) return;
      setStatus(next);
      setError(null);
    } catch (e) {
      if (current === generation.current) setError((e as Error).message);
    } finally {
      // Always clear this refresh's own spinner, even if a newer request superseded it.
      if (!background) setLoading(false);
    }
  }, [client]);

  // First load for each server. It shows as loading because there is no status or error yet.
  useEffect(() => {
    if (!client) return;
    const current = ++generation.current;
    client.status().then(
      next => { if (current === generation.current) { setStatus(next); setError(null); } },
      (e: Error) => { if (current === generation.current) setError(e.message); },
    );
  }, [client]);

  useEffect(() => {
    if (!client || editing) return;
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(true); }, POLL_MS);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refresh(true); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [client, editing, refresh]);

  // Writes lock every control until the server confirms, then re-read the saved state.
  const run = useCallback(async (action: () => Promise<unknown>, success: string) => {
    if (busyRef.current) return false;
    busyRef.current = true; setBusy(true);
    let ok = false;
    try { await action(); ok = true; toast(success); } catch (e) { toast((e as Error).message); } finally {
      busyRef.current = false; setBusy(false);
    }
    await refresh(true);
    return ok;
  }, [refresh, toast]);

  const connect = useCallback(async (next: Settings) => {
    try { await createClient(next).status(); } catch (e) { return (e as Error).message; }
    try { await storage.save(next); } catch { toast('Connected, but this device could not remember the settings.'); }
    // Forget the previous server's state and ignore any of its responses still in flight.
    generation.current++;
    setStatus(null); setDraft(null); setError(null);
    setSettings(next); setEditing(false);
    return null;
  }, [createClient, storage, toast]);

  const loading = refreshing || (!!client && !status && !error);
  const value: Responder = {
    settings, client, status, error, loading, busy, // Only an in-flight save locks controls. A slow or failed status check must not grey them out;
    // a write that can't reach the server reports why.
    locked: busy, editing, setEditing,
    draft, setDraft, toastText, toast, refresh, run, connect,
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
