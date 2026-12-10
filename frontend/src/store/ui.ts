import { create } from "zustand";

// Short-lived visual signals: which graph nodes should bounce after an
// operation, and whether the workspace panel is docked open.
interface UiState {
  bounces: Record<string, number>;
  bounce: (ids: (string | number | null | undefined)[]) => void;
  restoredAt: number | null;
  setRestoredAt: (t: number | null) => void;
  workspaceOpen: boolean;
  setWorkspaceOpen: (v: boolean) => void;
}
export const useUi = create<UiState>((set) => ({
  bounces: {},
  bounce: (ids) =>
    set((s) => {
      const next = { ...s.bounces };
      ids.forEach((id) => {
        if (id === null || id === undefined) return;
        const key = typeof id === "number" ? `p_${id}` : id;
        next[key] = Date.now();
      });
      return { bounces: next };
    }),
  restoredAt: null,
  setRestoredAt: (t) => set({ restoredAt: t }),
  workspaceOpen: false,
  setWorkspaceOpen: (v) => set({ workspaceOpen: v }),
}));
