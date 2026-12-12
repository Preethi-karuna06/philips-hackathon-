# Architecture

```
React + TS (Vite, Recharts)  ──/api──▶  Express + TS  ──▶  MongoDB Atlas
 dashboard, builder, price,              routes → services → pure engine      kpis, kpi_monthly,
 planner, chat                           (no I/O in the engine)               scenario_rules, guardrails,
                                                    │                         scenario_runs, chat_history
                                                    └──▶ Groq / Gemini (optional; language only)
```

## Folder structure
```
profitpilot/
├─ HOW_TO_RUN.md  ASSUMPTIONS.md  README.md
├─ postman/ProfitPilot.postman_collection.json
├─ docs/ARCHITECTURE.md  JUDGE_PREP.md
├─ backend/
│  ├─ data/company-data.json          ← the source of truth, read ONLY by the seed script
│  ├─ src/
│  │  ├─ engine/   types.ts engine.ts guardrails.ts levers.ts   (pure functions)
│  │  ├─ services/ scenario.ts explain.ts sensitivity.ts optimizer.ts intent.ts llm.ts chat.ts
│  │  ├─ db/       mongo.ts seedData.ts
│  │  ├─ scripts/  seed.ts
│  │  ├─ app.ts (routes)  server.ts
│  └─ tests/       engine, services, api (+chatbot), mongo round-trip
└─ frontend/src/   App.tsx api.ts components/{LeverPanel,KpiCards,Dashboard,GuardrailMonitor,PriceExplorer,TargetPlanner,ChatPanel}.tsx
```

## Why this shape
* **The engine is a pure function** `simulate(dataset, levers) → monthly + FY values`. It knows nothing about HTTP or Mongo, so it is fast (~0.1 ms per run), unit-testable, and reused by the dashboard, price sweep, optimiser, explainer and chatbot. One engine = one set of numbers everywhere.
* **The dataset is data-driven.** The engine interprets the `op` of each formula KPI (`ratio`, `product`, `sum`, `step`, `ytd_tax`) and orders formulas by dependency (topological sort, lag references excluded), so nothing about the 27 KPIs is hard-coded.
* **The database holds the specification**, the API rebuilds a `Dataset` object from it (cached), and the engine runs on that. Judges can change a value in MongoDB, restart, and see the model change.

## Engine order (matches `scenarioRules.order`)
1. sliders (× from `effectiveFromMonth`) → 2. reactsTo elasticities → 3. integer rounding (half up) → 4. clamps → 5. formulas month by month → FY aggregation (`sum/last/mean/recompute`).

## MongoDB schema
| Collection | Docs | Contents |
|---|---|---|
| `meta` | 1 | company, fiscalYear, months |
| `scenario_rules` | 1 | reactsTo, order, lag, fyRule |
| `kpis` | 27 | one definition per KPI (kind, unit, fy rule, formula spec, prior…) — unique index on `id` |
| `kpi_monthly` | 324 | `{kpiId, month, monthIndex, value, source}`; `source` = `actual` (inputs from JSON) or `baseline-calc` (engine) — unique index on `{kpiId, monthIndex}` |
| `guardrails` | 4 | id, kpi, scope, min/max |
| `scenario_runs`, `chat_history` | runtime | simulation log, chat log |

Relationship: `kpi_monthly.kpiId → kpis.id`. Query one KPI: `db.kpi_monthly.find({kpiId:"arpu"}).sort({monthIndex:1})` or `GET /api/kpis/arpu`.
Why not embed the 12 values in each KPI document? A separate monthly collection lets you query/aggregate by month and mix actual and calculated values without rewriting the definitions.

## REST API
| Endpoint | Purpose | Body → response |
|---|---|---|
| `GET /api/health` | liveness + DB + LLM mode | → `{status, database, llm}` |
| `GET /api/kpis` · `/api/kpis/:id` | KPI list; one KPI + 12 monthly rows from MongoDB | → defs + baseline FY |
| `GET /api/levers` | the 8 levers with ranges and baseline values | → lever metadata |
| `GET /api/baseline` | baseline summary, guardrails, series | |
| `GET /api/guardrails` | guardrail definitions + baseline status | |
| `POST /api/scenarios/simulate` | full-year result for a lever set | `{levers:{arpu:0.08}}` → baseline, scenario, delta, guardrails, leverTable, explanation, series |
| `POST /api/scenarios/compare` | 1–6 named scenarios side by side | `{scenarios:[{name,levers}]}` |
| `POST /api/scenarios/sensitivity` | price sweep + peaks + safe range | `{levers, fromPct, toPct, stepPct}` |
| `POST /api/scenarios/lever-impact` | ±10% tornado per lever | `{levers}` |
| `POST /api/scenarios/optimize` | strategies reaching a profit target | `{targetNetProfit:1700}` |
| `POST /api/chat` | CFO Assistant | `{message, levers, history}` → reply, new levers, cards |

All inputs are validated (unknown lever / out-of-range → HTTP 400 with a readable message). The UI shows loading and error states for every call.

## Chatbot flow
user text → **intent + lever JSON** (LLM, or rule parser fallback) → backend **validates** (names, ranges) → **engine** simulates → **guardrail engine** checks → LLM **words** the verified facts (number guard) → UI shows text + verified cards (tables, guardrails, strategies with "Apply"). Unclear input → clarification question, never a guess.
