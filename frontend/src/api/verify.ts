import { del, get } from "./client";
import type { Health, VerifyResponse } from "./types";

export const verifyApi = {
  // Each call writes a scan log, so it is only ever made on an explicit submit.
  // The city is required: a sold pack is judged by how far it is checked from where it was sold.
  verify: (serial: string, city: string) =>
    get<VerifyResponse>(`/api/verify/${encodeURIComponent(serial)}`, { city }),
  resetScans: (serial: string) => del<{ deleted?: number }>(`/api/verify/demo/scan-logs/${encodeURIComponent(serial)}`),
  health: () => get<Health>("/health"),
};
