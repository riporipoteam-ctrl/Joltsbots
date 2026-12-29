// jolts runs without a server: Firebase Auth + Realtime Database, called straight from the app.
// These are the public web settings of the ripoai-dff5d Firebase project (every client ships
// them); access is controlled by Firebase Auth and the database rules under `jolts/`.
import { type FirebaseApp, getApp, getApps, initializeApp } from "firebase/app";
import * as FirebaseAuth from "firebase/auth";
import { type Auth, getAuth, initializeAuth } from "firebase/auth";
import { type Database, getDatabase } from "firebase/database";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const firebaseConfig = {
  apiKey: "AIzaSyA-4hkATjzLE-nS0eDf09qs_8MWGc_iRPA",
  authDomain: "ripoai-dff5d.firebaseapp.com",
  databaseURL: "https://ripoai-dff5d-default-rtdb.firebaseio.com",
  projectId: "ripoai-dff5d",
  messagingSenderId: "142008911833",
};

/** All jolts data lives under this database root. */
export const JOLTS_ROOT = "jolts";

// Firebase keys contain ':' and '[', which the keychain store does not accept.
const storeKey = (key: string) => `jolts_${key.replace(/[^A-Za-z0-9._-]/g, "_")}`;
const keychainStorage = {
  getItem: (key: string) => SecureStore.getItemAsync(storeKey(key)),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(storeKey(key), value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(storeKey(key)),
};

let app: FirebaseApp | undefined;
let auth: Auth | undefined;
let db: Database | undefined;

export function firebaseApp(): FirebaseApp {
  if (!app) app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  return app;
}

export function firebaseAuth(): Auth {
  if (auth) return auth;
  const a = firebaseApp();
  // The React Native build of firebase/auth exports getReactNativePersistence; the web typings
  // do not declare it, so it is looked up at runtime and sign-in stays in memory without it.
  const rnPersistence = (FirebaseAuth as unknown as Record<string, unknown>)
    .getReactNativePersistence as ((storage: typeof keychainStorage) => FirebaseAuth.Persistence) | undefined;
  if (Platform.OS === "web") {
    // The website keeps sign-in in the browser like any site.
    auth = initializeAuth(a, { persistence: [FirebaseAuth.browserLocalPersistence, FirebaseAuth.inMemoryPersistence] });
    return auth;
  }
  try {
    auth = initializeAuth(a, {
      persistence: rnPersistence ? rnPersistence(keychainStorage) : FirebaseAuth.inMemoryPersistence,
    });
  } catch {
    auth = getAuth(a);
  }
  return auth;
}

export function firebaseDb(): Database {
  if (!db) db = getDatabase(firebaseApp(), firebaseConfig.databaseURL);
  return db;
}
