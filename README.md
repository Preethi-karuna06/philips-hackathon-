# ProfitPilot — Intelligent CFO Decision Simulator

Philips hackathon solution: an interactive profit what-if tool with guardrails, explanations, price sensitivity, a target-profit planner and an AI CFO Assistant. **All numbers come from one deterministic backend engine** that reproduces the official checkpoint (net profit 1,657.11 → 1,640.36).

* Stack: React + TypeScript + Vite + Recharts · Node + Express + TypeScript · MongoDB Atlas · Groq/Gemini (optional)
* Start here: **[HOW_TO_RUN.md](HOW_TO_RUN.md)** · Assumptions: **[ASSUMPTIONS.md](ASSUMPTIONS.md)** · Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · Demo/Q&A: [docs/JUDGE_PREP.md](docs/JUDGE_PREP.md)
* Tests: `cd backend && npm test` (47 tests incl. checkpoint, rules, optimiser, API, chatbot, DB round-trip)
