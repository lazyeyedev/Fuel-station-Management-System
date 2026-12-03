import { create } from "zustand";

import {
  ApiError,
  getAuthStatus,
  getMe,
  getToken,
  login,
  setToken,
  setUnauthorizedHandler,
  setupAdmin,
  type AuthUser,
} from "../api";

export type AuthStatus =
  | "checking" // asking the server who we are
  | "offline" // server could not be reached
  | "needs-setup" // brand-new install: no administrator yet
  | "signed-out"
  | "signed-in";

interface AuthStore {
  status: AuthStatus;
  user: AuthUser | null;
  error: string;
  busy: boolean;

  init: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  createAdmin: (
    fullName: string,
    email: string,
    password: string
  ) => Promise<void>;
  signOut: () => void;

  /** After a password change: keep using the new token and user details */
  setSession: (token: string, user: AuthUser) => void;
}

function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

// React StrictMode runs effects twice in development; share one request
let initInFlight: Promise<void> | null = null;

export const useAuthStore = create<AuthStore>((set) => ({
  status: "checking",
  user: null,
  error: "",
  busy: false,

  init: () => {
    if (initInFlight) return initInFlight;

    set({ status: "checking", error: "" });

    initInFlight = (async () => {
      try {
        // Already signed in on this device: go straight to "who am I" (one
        // round trip instead of two on every app start)
        if (getToken()) {
          try {
            const user = await getMe();
            set({ status: "signed-in", user });
            return;
          } catch (err) {
            if (!(err instanceof ApiError && err.status === 401)) throw err;
            setToken(null); // expired or switched off: fall through to the checks below
          }
        }

        const { needsSetup } = await getAuthStatus();
        set({ status: needsSetup ? "needs-setup" : "signed-out", user: null });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          set({ status: "signed-out", user: null });
        } else {
          set({
            status: "offline",
            error: messageOf(err, "Cannot reach the server."),
          });
        }
      } finally {
        initInFlight = null;
      }
    })();

    return initInFlight;
  },

  signIn: async (email, password) => {
    set({ busy: true, error: "" });

    try {
      const { token, user } = await login(email, password);
      setToken(token);
      set({ status: "signed-in", user, busy: false });
    } catch (err) {
      set({ error: messageOf(err, "Could not sign in"), busy: false });
    }
  },

  createAdmin: async (fullName, email, password) => {
    set({ busy: true, error: "" });

    try {
      const { token, user } = await setupAdmin({ fullName, email, password });
      setToken(token);
      set({ status: "signed-in", user, busy: false });
    } catch (err) {
      set({
        error: messageOf(err, "Could not create the account"),
        busy: false,
      });
    }
  },

  setSession: (token, user) => {
    setToken(token);
    set({ status: "signed-in", user, error: "" });
  },

  signOut: () => {
    setToken(null);
    // A full reload also clears every in-memory store, so the next person
    // to sign in on this computer never sees the previous person's data.
    window.location.assign("/");
  },
}));

// If the server rejects our token mid-session, send the user back to sign-in
setUnauthorizedHandler(() => {
  useAuthStore.setState({
    status: "signed-out",
    user: null,
    error: "Your session has ended. Please sign in again.",
  });
});
