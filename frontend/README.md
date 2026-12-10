# PharmaCounterfeit frontend

React 18, TypeScript and Vite, with Tailwind, Radix (shadcn-style) primitives, Framer Motion,
React Flow, TanStack Query, Zustand and Axios. Every number, node, edge, block and verdict comes
from the FastAPI backend; nothing in the UI is hardcoded.

## Setup

Needs Node 18 or newer, and the FastAPI backend running on port 8000.

```bash
cd frontend
npm install          # first time only
npm run dev          # http://localhost:5173
```

The dev server forwards `/api` and `/health` to `http://127.0.0.1:8000`.

| Setting | Where | What it does |
|---|---|---|
| `API_TARGET` | shell, when running `npm run dev` | Backend the dev server forwards to, for example `API_TARGET=http://192.168.1.20:8000 npm run dev` |
| `VITE_API_BASE` | `frontend/.env.local` | Base URL baked into a production build (`npm run build`). Leave empty when the API is served from the same origin. If set, add that origin to the backend's CORS list. |

Other scripts: `npm run typecheck`, `npm run build`, `npm run preview`.

## Pages

| Route | What it shows |
|---|---|
| `/` | Overview: live snapshot (`/health`, `/api/graph`, `/api/ledger/status`), the two-database diagram, the five-stage flow, and the three launch cards |
| `/login` | Role-bound login. Shows `INVALID_CREDENTIALS`, `ROLE_MISMATCH` and `PARTICIPANT_MISMATCH` from the backend |
| `/supply-chain` | Clustered network graph, the demonstrated pack's route, the journey strip, node and edge inspectors, the docked role workspace, and the admin tamper controls |
| `/ledger` | Simulated hash-linked ledger: the live pack's block chain, the four statuses, the block drawer, the integrity alert, previous deliveries and the full ledger explorer |
| `/verify` | Public pack check: verdict, provenance, the route timeline, the ledger summary, and the exact stage that was tampered with. Never polls, because each check writes a scan log |

The supply chain and ledger pages poll every 3 to 5 seconds while the tab is visible, and refetch
right after every operation.

## Demo walkthrough

Passwords are the MySQL passwords from your `.env`. They are never stored in the browser; the
session token lives in sessionStorage.

1. **Overview**: point out the live counts and the two databases.
2. **Supply Chain**: click Vardhan Life Sciences (p_5), then **Open role workspace**, and log in as `p_5`.
   Optional: first try `p_11` on that screen to show `ROLE_MISMATCH`.
3. **Create batch**: pick a medicine, a batch number such as `VL-DEMO-01`, and one raw material lot. It is created as PENDING.
4. **Logout**, then **Operations Desk** (`app`): **Approve batches**, approve it.
5. **p_5 again**: **Generate packs**, then **Dispatch them** to Sagar Medical Agencies. The route on the graph turns tan and starts moving.
6. **Sagar Medical Agencies** (`p_11`): open the shipment, untick a pack if you want to show a PARTIAL receipt, then **Confirm receipt**.
7. Still as `p_11`: **Send to pharmacy**, tick a pack, dispatch it to Care Plus Chemists. (The Operations Desk can also do this from **Distributor to pharmacy**, as a backup.)
8. **Care Plus Chemists** (`p_23`): confirm receipt, then **Stock and sales**, then **Sell**. Sell the same Pack ID again to show the counterfeit clone alert.
9. **Ledger Explorer**: the pack's blocks appear as each step is sealed. Click a block for its hashes.
10. **Consumer Verify**: check the Pack ID.
11. **System Admin** (`admin`): on Supply Chain, **Simulate tampering**, then **Tamper ledger block**. Show the red alert and the broken link on the Ledger page, and the pinpointed stage on Verify.
12. **Revert tampering**: the alert clears once the backend reports `passed: true`.

As admin, Verify also shows **Reset demo scan count** when the backend runs with `DEMO_MODE=true`.

## Project structure

```
src/
  api/          typed client (client.ts) and one module per domain, plus query hooks
  components/   top bar, stickers, wireframe cubes, pattern layers, ui primitives
  features/     overview, auth, supply-chain (graph, workspaces), ledger, verify
  store/        Zustand session and UI signals
  theme/        palette tokens
  assets/       the two pattern images
```

The role stickers are drawn in SVG (`components/stickers`) in an isometric style, rather than cut
out of the reference sheets.
