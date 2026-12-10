import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { setAuthToken } from "@/api/client";
import type { SessionUser } from "@/api/types";

interface SessionState {
  token: string | null;
  user: SessionUser | null;
  setSession: (token: string, user: SessionUser) => void;
  setUser: (user: SessionUser) => void;
  clear: () => void;
}

// The token lives in sessionStorage: it is gone when the tab closes, and no
// password is ever stored. MySQL checks the credentials at login.
export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      setSession: (token, user) => {
        setAuthToken(token);
        set({ token, user });
      },
      setUser: (user) => set({ user }),
      clear: () => {
        setAuthToken(null);
        set({ token: null, user: null });
      },
    }),
    {
      name: "pc_session",
      storage: createJSONStorage(() => {
        try {
          return sessionStorage;
        } catch {
          return { getItem: () => null, setItem: () => {}, removeItem: () => {} };
        }
      }),
      onRehydrateStorage: () => (state) => setAuthToken(state?.token ?? null),
    },
  ),
);

export const isAdmin = (u: SessionUser | null) => u?.role === "role_admin";
export const isDesk = (u: SessionUser | null) => u?.role === "role_app" || u?.role === "role_admin";
