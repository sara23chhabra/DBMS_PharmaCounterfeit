import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useIntegrity, useSession } from "../context";

const LINKS = [
  { to: "/", label: "Overview", end: true },
  { to: "/supply-chain", label: "Supply chain" },
  { to: "/ledger", label: "Ledger explorer" },
  { to: "/verify", label: "Verify a pack" },
];

export default function TopBar() {
  const { user, logout } = useSession();
  const { report } = useIntegrity();
  const failed = report && report.passed === false;
  const nav = useNavigate();
  const loc = useLocation();

  const goLogin = (role) => nav(`/login?role=${role}&next=${encodeURIComponent(loc.pathname)}`);

  return (
    <header className="topbar">
      <Link to="/" className="wordmark" aria-label="PharmaCounterfeit home">
        <span className="capsule" aria-hidden="true" />
        <b>PharmaCounterfeit</b>
      </Link>
      <nav className="nav" aria-label="Main">
        {LINKS.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end}>
            {l.label}
            {l.to === "/ledger" && failed && <span className="alert-dot" aria-label="Integrity failed" />}
          </NavLink>
        ))}
      </nav>
      <div className="session">
        {user ? (
          <>
            <span className="pill on" title={user.role}>
              <span className="dot" />
              <span>{user.participant_name || labelFor(user.workspace_type)}</span>
              <span className="long mono muted">{user.username}</span>
            </span>
            <button className="btn small" onClick={() => { logout(); }}>Log out</button>
          </>
        ) : (
          <>
            <span className="pill"><span className="dot" />Not logged in</span>
            <button className="btn small" onClick={() => goLogin("app")}>Operations desk</button>
            <button className="btn small" onClick={() => goLogin("admin")}>Admin</button>
          </>
        )}
      </div>
    </header>
  );
}

export function labelFor(type) {
  return {
    admin: "System admin", app: "Operations desk", manufacturer: "Manufacturer",
    distributor: "Distributor", retailer: "Retailer", detection: "Detection analyst",
    ledger: "Ledger service", readonly: "Read-only viewer",
  }[type] || type;
}
