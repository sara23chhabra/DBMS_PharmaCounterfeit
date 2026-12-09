# Frontend (React + Vite)

Needs Node 18 or newer, and the FastAPI backend running on port 8000.

```bash
cd frontend
npm install        # first time only
npm run dev        # opens on http://localhost:5173
```

The dev server forwards `/api` and `/health` to `http://127.0.0.1:8000`.
To point it elsewhere: `API_TARGET=http://host:port npm run dev`.

## Pages
- `/` overview, with a live snapshot and the demonstrated pack's 5 stages
- `/supply-chain` interactive network, role workspaces, admin tamper / revert
- `/ledger` simulated hash-linked ledger: this pack, previous deliveries, full ledger
- `/verify` public pack check with the verdict and the exact tampered stage

No passwords are stored. Each login is checked by MySQL, and the session token lives in sessionStorage.
