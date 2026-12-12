# HOW TO RUN — ProfitPilot

Tested with Node.js 22 (works with Node 20+). Order matters: **database → backend → seed → frontend**.

## 0. Prerequisites
* Node.js 20 or newer: `node --version`
* A free MongoDB Atlas cluster (steps below). No other software is needed.

## 1. MongoDB Atlas (one time, about 5 minutes)
1. Sign in at https://cloud.mongodb.com → **Create** a free **M0** cluster.
2. **Database Access** → add a database user (username + password).
3. **Network Access** → add your current IP (or `0.0.0.0/0` for a hackathon demo only).
4. **Connect → Drivers** → copy the connection string:
   `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority`

## 2. Backend
```bash
cd backend
npm install
cp .env.example .env          # Windows PowerShell: copy .env.example .env
```
Edit `backend/.env` and paste your connection string into `MONGODB_URI` (`.env` is git-ignored; never commit it).
The AI key is **optional**; leave `LLM_PROVIDER=none` and the chatbot still works with its built-in rule parser.
To use an LLM set `LLM_PROVIDER=groq` (or `gemini`) and `LLM_API_KEY=...`.

## 3. Run the tests (no database needed) — proves the engine
```bash
npm test
```
Expected: `47 passed`. This includes the **official checkpoint** (baseline net profit 1,657.11 → scenario 1,640.36, March subscribers 4,131 → 3,500).

## 4. Seed the database (repeatable from scratch)
```bash
npm run seed
```
Expected output:
```
Seeded: 27 KPIs, 324 monthly rows, 4 guardrails.
Baseline net profit from engine: 1657.11 (expected 1657.11)
```
The script **deletes and rebuilds** every ProfitPilot collection, so you can run it as often as you like.

## 5. Start the API
```bash
npm run dev          # or: npm start
```
Check http://localhost:4000/api/health → `{"status":"ok","database":true,...}`

## 6. Frontend (new terminal)
```bash
cd frontend
npm install
npm run dev  
```
Open http://localhost:5173 . The Vite dev server proxies `/api` to `http://localhost:4000`. React never reads `company-data.json`.

## 7. Verify the checkpoint through the API
```bash
curl -s -X POST localhost:4000/api/scenarios/simulate -H "Content-Type: application/json" \
  -d '{"levers":{"marketing_spend":-0.2,"arpu":0.08,"ctc_per_head":0.05}}'
```
Look at `baseline.net_profit` = 1657.11 and `scenario.net_profit` = 1640.36, `scenario.closing_subscribers` ≈ 3500.49.
Or in the UI: click **Board case**.

## 8. Judge demo: schema + one KPI query
In `mongosh "<your connection string>"`:
```js
use profitpilot
show collections
db.kpis.findOne({ id: "net_profit" })                                  // KPI definition
db.kpi_monthly.find({ kpiId: "arpu" }).sort({ monthIndex: 1 })         // one KPI, 12 months
```
Or through the API: `GET http://localhost:4000/api/kpis/arpu`.

## 9. Production-style build of the frontend (optional)
```bash
cd frontend && npm run build        # outputs frontend/dist (do not submit this folder)
```

## Troubleshooting
| Symptom | Fix |
|---|---|
| `MONGODB_URI is not set` | You did not create `backend/.env` (step 2). |
| `Startup failed: ... ENOTFOUND / timed out` | Atlas Network Access does not include your IP. |
| `Database is empty. Run "npm run seed" first.` | Run step 4. |
| UI shows "Cannot reach the ProfitPilot API" | Backend is not running on port 4000 (step 5). |
| Port 4000 busy | Set `PORT=4001` in `.env` and `VITE_API_TARGET=http://localhost:4001` before `npm run dev` in the frontend. |

## What to submit
Zip the folder **without** `node_modules`, `dist`, `.env`.
