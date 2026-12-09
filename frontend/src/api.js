// The only place the browser talks to the backend.
// Every call goes through the FastAPI server (/api/...): the browser never
// connects to MySQL or MongoDB, and never decides a verdict or a block itself.

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details || {};
  }
}

let token = null;
try { token = sessionStorage.getItem("pc_token"); } catch { token = null; }

export function setToken(t) {
  token = t;
  try {
    if (t) sessionStorage.setItem("pc_token", t);
    else sessionStorage.removeItem("pc_token");
  } catch { /* private mode: keep it in memory only */ }
}
export function getToken() { return token; }

export async function request(method, path, body) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "BACKEND_UNREACHABLE", "Can't reach the backend. Is the API running on port 8000?");
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const e = data && data.error;
    if (e) throw new ApiError(res.status, e.code, e.message, e.details);
    throw new ApiError(res.status, `HTTP_${res.status}`, "The backend returned an unexpected error.");
  }
  return data;
}

export const get = (p) => request("GET", p);
export const post = (p, b = {}) => request("POST", p, b);
export const del = (p) => request("DELETE", p);

export const qs = (params) => {
  const s = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") s.set(k, String(v));
  });
  const str = s.toString();
  return str ? `?${str}` : "";
};
