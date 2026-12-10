import { get, post } from "./client";
import type { LoginRequest, LoginResponse, LoginTargets, MeResponse } from "./types";

export const authApi = {
  login: (body: LoginRequest) => post<LoginResponse>("/api/auth/login", body),
  me: () => get<MeResponse>("/api/auth/me"),
  logout: () => post<{ ok?: boolean }>("/api/auth/logout"),
  targets: () => get<LoginTargets>("/api/auth/login-targets"),
};
