// Optional interface preferences only. Never use this fallback for payment
// request IDs, receipts, credentials, or other data that must survive a restart.
const localFallback = new Map<string, string>();
const sessionFallback = new Map<string, string>();

function read(key: string, fallback: string | null, session: boolean): string | null {
  const memory = session ? sessionFallback : localFallback;
  try {
    if (typeof window === 'undefined') return memory.get(key) ?? fallback;
    const value = (session ? window.sessionStorage : window.localStorage).getItem(key);
    if (value !== null) memory.set(key, value);
    else memory.delete(key);
    return value ?? fallback;
  } catch { return memory.get(key) ?? fallback; }
}

function write(key: string, value: string | null, session: boolean): boolean {
  const memory = session ? sessionFallback : localFallback;
  if (value === null) memory.delete(key); else memory.set(key, value);
  try {
    if (typeof window === 'undefined') return false;
    const storage = session ? window.sessionStorage : window.localStorage;
    if (value === null) storage.removeItem(key); else storage.setItem(key, value);
    return true;
  } catch { return false; }
}

export const getPreference = (key: string, fallback: string | null = null) => read(key, fallback, false);
export const setPreference = (key: string, value: string) => write(key, value, false);
export const removePreference = (key: string) => write(key, null, false);
export const getSessionPreference = (key: string, fallback: string | null = null) => read(key, fallback, true);
export const setSessionPreference = (key: string, value: string) => write(key, value, true);
export const removeSessionPreference = (key: string) => write(key, null, true);
