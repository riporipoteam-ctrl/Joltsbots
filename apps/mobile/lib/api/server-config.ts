/** Shared by connection settings and reporting before the full API module can load. */
export const API_BASE_STORAGE_KEY = "rakazo.api_base";
export const LOCAL_API = "http://127.0.0.1:3100";
/** jolts answers its API on the device (lib/jolts/server.ts); this origin is never contacted. */
export const JOLTS_API_BASE = "https://jolts.local";
export const DEFAULT_API = JOLTS_API_BASE;
