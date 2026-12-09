import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { get } from "../api";
import { useSession } from "../context";
import { Button, ErrorBox, RoleTag } from "../components/ui";
import { labelFor } from "../components/TopBar";

/*
  Login for one role. Opened from a participant on the supply-chain map
  (?role=distributor&pid=11) or from the top bar (?role=app / ?role=admin).
  The browser only says which role this screen is for; MySQL checks the
  password and the backend decides the role, so a manufacturer's password
  on a distributor screen is refused (ROLE_MISMATCH).
*/
export default function Login() {
  const [params] = useSearchParams();
  const role = params.get("role") || "";
  const pid = params.get("pid") ? Number(params.get("pid")) : null;
  const next = params.get("next") || "/supply-chain";
  const nav = useNavigate();
  const { login, user, logout } = useSession();

  const [targets, setTargets] = useState(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErr, setFieldErr] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { get("/api/auth/login-targets").then(setTargets).catch(setError); }, []);

  const target = useMemo(() => {
    if (!targets) return null;
    if (pid) return targets.participant_workspaces.find((t) => t.participant_id === pid) || null;
    return targets.system_roles.find((t) => t.workspace_type === role) || null;
  }, [targets, role, pid]);

  useEffect(() => { if (target && !username) setUsername(target.login_username); }, [target]); // eslint-disable-line

  const submit = async (e) => {
    e.preventDefault();
    const fe = {};
    if (!username.trim()) fe.username = "Enter the MySQL user name.";
    if (!password) fe.password = "Enter the password.";
    setFieldErr(fe);
    if (Object.keys(fe).length) return;
    setBusy(true);
    setError(null);
    try {
      if (user) await logout();
      await login({
        username: username.trim(),
        password,
        expected_role: target ? target.expected_role : role || undefined,
        expected_participant_id: pid || undefined,
      });
      nav(`${next}${next.includes("?") ? "&" : "?"}workspace=open`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const title = target
    ? (target.name || labelFor(target.workspace_type))
    : (role ? labelFor(role) : "Log in");

  return (
    <div className="wrap" style={{ maxWidth: 520 }}>
      <div className="panel panel-pad" style={{ padding: "28px 28px 24px" }}>
        <p className="muted small" style={{ marginBottom: 6 }}>Logging in to the workspace of</p>
        <h1 style={{ fontSize: "2rem" }}>{title}</h1>
        {target && target.participant_type && (
          <div style={{ marginTop: 8 }}><RoleTag type={target.participant_type} /> <span className="muted small">{target.city}</span></div>
        )}
        {target && (
          <p className="small muted" style={{ marginTop: 12 }}>
            This login can: {target.capabilities.map((c) => c.replace(/_/g, " ")).join(", ")}.
          </p>
        )}
        {targets && !target && (role || pid) && (
          <div className="notice warn" style={{ marginTop: 14 }}>This participant has no login of its own, so it has no workspace. You can still inspect it on the supply-chain map.</div>
        )}

        <form onSubmit={submit} style={{ marginTop: 22 }} noValidate>
          <div className="field">
            <label htmlFor="u">MySQL user name</label>
            <input id="u" className={`input mono ${fieldErr.username ? "bad" : ""}`} value={username}
              onChange={(e) => setUsername(e.target.value)} autoComplete="username" />
            {fieldErr.username && <span className="err">{fieldErr.username}</span>}
          </div>
          <div className="field">
            <label htmlFor="p">Password</label>
            <input id="p" type="password" className={`input ${fieldErr.password ? "bad" : ""}`} value={password}
              onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus />
            {fieldErr.password && <span className="err">{fieldErr.password}</span>}
            <span className="hint">The password from your .env file. MySQL checks it; nothing is stored in the browser.</span>
          </div>
          <ErrorBox error={error} />
          <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
            <Button className="primary" type="submit" busy={busy}>Log in</Button>
            <button type="button" className="btn" onClick={() => nav(-1)}>Cancel</button>
          </div>
        </form>
      </div>
      <p className="small muted" style={{ marginTop: 14 }}>
        Clicking a participant on the map never logs you in by itself: every workspace needs its own password.
      </p>
    </div>
  );
}
