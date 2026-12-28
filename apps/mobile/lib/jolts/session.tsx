import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from "firebase/auth";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { firebaseAuth } from "./firebase";
import { saveProfile } from "./store";

type Session = { user: User | null; ready: boolean };
const SessionContext = createContext<Session>({ user: null, ready: false });

export function JoltsSessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ user: null, ready: false });
  useEffect(
    () =>
      onAuthStateChanged(firebaseAuth(), (user) => {
        setSession({ user, ready: true });
        if (user) void saveProfile(user.uid, user.email).catch(() => undefined);
      }),
    [],
  );
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export const useJoltsSession = () => useContext(SessionContext);

export const signInWithEmail = (email: string, password: string) =>
  signInWithEmailAndPassword(firebaseAuth(), email.trim(), password);
export const signUpWithEmail = (email: string, password: string) =>
  createUserWithEmailAndPassword(firebaseAuth(), email.trim(), password);
export const resetPassword = (email: string) => sendPasswordResetEmail(firebaseAuth(), email.trim());
export const signOutJolts = () => signOut(firebaseAuth());

/** Firebase error codes in plain words. */
export function authErrorText(error: unknown): string {
  const code = (error as { code?: string })?.code ?? "";
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found"))
    return "Email or password is wrong.";
  if (code.includes("email-already-in-use")) return "That email already has an account. Sign in instead.";
  if (code.includes("weak-password")) return "Use a password of at least 6 characters.";
  if (code.includes("invalid-email")) return "That email address doesn't look right.";
  if (code.includes("network")) return "No connection. Check your network.";
  if (code.includes("too-many-requests")) return "Too many tries. Wait a moment.";
  if (code.includes("operation-not-allowed")) return "Email sign-in is not enabled for this jolts project.";
  return "Something went wrong. Please try again.";
}
