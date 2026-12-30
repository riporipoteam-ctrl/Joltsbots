// Web stand-in for expo-secure-store. The iPhone build keeps tokens in the Keychain;
// on the web there is no Keychain, so the same API is backed by localStorage.
// Only used for platform === "web" (see metro.config.js).

const PREFIX = "jolts.secure.";

const store = (): Storage | null => {
  try {
    return typeof globalThis !== "undefined" && "localStorage" in globalThis
      ? (globalThis as unknown as { localStorage: Storage }).localStorage
      : null;
  } catch {
    return null;
  }
};

export const AFTER_FIRST_UNLOCK = "AFTER_FIRST_UNLOCK";
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = "AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY";
export const ALWAYS = "ALWAYS";
export const ALWAYS_THIS_DEVICE_ONLY = "ALWAYS_THIS_DEVICE_ONLY";
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = "WHEN_PASSCODE_SET_THIS_DEVICE_ONLY";
export const WHEN_UNLOCKED = "WHEN_UNLOCKED";
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = "WHEN_UNLOCKED_THIS_DEVICE_ONLY";

export async function isAvailableAsync(): Promise<boolean> {
  return store() !== null;
}

export async function getItemAsync(key: string): Promise<string | null> {
  const s = store();
  if (!s) return null;
  try {
    return s.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  const s = store();
  if (!s) return;
  s.setItem(PREFIX + key, String(value));
}

export async function deleteItemAsync(key: string): Promise<void> {
  const s = store();
  if (!s) return;
  s.removeItem(PREFIX + key);
}

export function getItem(key: string): string | null {
  const s = store();
  if (!s) return null;
  try {
    return s.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

export function setItem(key: string, value: string): void {
  const s = store();
  if (!s) return;
  s.setItem(PREFIX + key, String(value));
}

export function getItemSync(key: string): string | null {
  return getItem(key);
}

export function setItemSync(key: string, value: string): void {
  setItem(key, value);
}

export async function canUseBiometricAuthentication(): Promise<boolean> {
  return false;
}

export function isSecureStoreAvailable(): boolean {
  return store() !== null;
}

export default {
  isAvailableAsync,
  getItemAsync,
  setItemAsync,
  deleteItemAsync,
  getItem,
  setItem,
  getItemSync,
  setItemSync,
  canUseBiometricAuthentication,
  isSecureStoreAvailable,
};
