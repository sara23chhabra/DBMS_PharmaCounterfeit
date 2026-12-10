import axios, { AxiosError } from "axios";
import type { ApiErrorBody } from "./types";

// One axios instance for the whole app. The Vite dev server proxies /api and
// /health to FastAPI. VITE_API_BASE can point the built app at another host.
export const http = axios.create({
  baseURL: import.meta.env.VITE_API_BASE || "",
  timeout: 60_000,
});

let token: string | null = null;
export function setAuthToken(t: string | null) {
  token = t;
}
http.interceptors.request.use((cfg) => {
  if (token) cfg.headers.set("Authorization", `Bearer ${token}`);
  return cfg;
});

/** Every failed call becomes an ApiError carrying the backend's error code. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: Record<string, unknown> | null = null,
  ) {
    super(message);
  }
}

http.interceptors.response.use(
  (r) => r,
  (err: AxiosError<ApiErrorBody | { detail?: unknown }>) => {
    if (!err.response) {
      return Promise.reject(
        new ApiError(0, "BACKEND_UNREACHABLE", "The backend is not answering. Start the FastAPI server on port 8000 and try again."),
      );
    }
    const body = err.response.data as ApiErrorBody & { detail?: unknown };
    if (body && "error" in body && body.error) {
      return Promise.reject(new ApiError(err.response.status, body.error.code, body.error.message, body.error.details ?? null));
    }
    const msg = typeof body?.detail === "string" ? body.detail : `Request failed with status ${err.response.status}.`;
    return Promise.reject(new ApiError(err.response.status, "HTTP_" + err.response.status, msg));
  },
);

export const get = <T>(url: string, params?: Record<string, unknown>) => http.get<T>(url, { params }).then((r) => r.data);
export const post = <T>(url: string, body?: unknown) => http.post<T>(url, body).then((r) => r.data);
export const del = <T>(url: string) => http.delete<T>(url).then((r) => r.data);
