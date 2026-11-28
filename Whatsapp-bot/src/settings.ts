import * as SecureStore from 'expo-secure-store';
import type { Settings } from './api';

const KEY = 'responder.connection';

// The control key unlocks your WhatsApp responder, so it lives in the platform keychain, not plain storage.
export async function loadSettings(): Promise<Settings | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    const value = raw ? JSON.parse(raw) : null;
    return typeof value?.baseUrl === 'string' && typeof value?.apiKey === 'string' ? value : null;
  } catch {
    return null;
  }
}
export const saveSettings = (settings: Settings) => SecureStore.setItemAsync(KEY, JSON.stringify(settings));
export const clearSettings = () => SecureStore.deleteItemAsync(KEY);
