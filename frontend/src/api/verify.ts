import { del, get } from "./client";
import type { Health, VerifyResponse } from "./types";

export const verifyApi = {
  // Each call writes a scan log, so it is only ever made on an explicit submit.
  verify: (serial: string, city?: string) =>
    get<VerifyResponse>(`/api/verify/${encodeURIComponent(serial)}`, city ? { city } : undefined),
  resetScans: (serial: string) => del<{ deleted?: number }>(`/api/verify/demo/scan-logs/${encodeURIComponent(serial)}`),
  health: () => get<Health>("/health"),
};
