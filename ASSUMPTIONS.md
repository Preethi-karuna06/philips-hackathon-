# ASSUMPTIONS — ambiguities found in the data and how we decided

Everything below was **tested against the official checkpoint** (baseline net profit 1,657.11 → 1,640.36) unless marked *(design)*.

| # | Ambiguity | Decision | Evidence |
|---|---|---|---|
| A1 | "March subscribers" in the deck | Closing subscribers of **month 12 (Mar 2026)** = FY value of `closing_subscribers` (`fy: last`). Shown rounded: 4,131 / 3,500. Subscribers are **not** rounded inside the model. | Matches checkpoint |
| A2 | Does `prior` (month 0) change with sliders? | **No.** Month 1 lag reads prior as given (marketing 88, CAC 485, subscribers 3,000). | Checkpoint |
| A3 | `effectiveFromMonth: 7` | Salary slider applies to months 7–12 (Oct 2025–Mar 2026) only; months 1–6 stay 9,500. | Spec + checkpoint |
| A4 | reactsTo base | `scenario_month / actual_month` (not `prior`), per month, **after** sliders. Months before a slider's start get ratio 1. Direction follows the JSON: **lower marketing lowers CAC** (×0.8^0.35); higher price raises churn (×1.08^4 ≈ +36%). | Checkpoint |
| A5 | What is rounded | Only KPIs flagged `integer` (headcounts), half-up (`floor(x+0.5)`, with a 1e-9 float guard). | Spec |
| A6 | Clamps | `utilization_pct` max 100 (data); churn floor 0. The 85% limit is a **guardrail, not a clamp**, so a plan can exceed 85% and be flagged. | Spec |
| A7 | `ytd_tax` | Monthly tax = max(0, 25% × YTD profit before tax) − tax already booked. With positive profit FY tax = 25% × FY PBT (552.37 / 546.79 ✔). If YTD profit is negative, tax is 0. A loss month after taxed months produces a negative monthly tax (refund), the only consistent reading of "year-to-date". | Checkpoint |
| A8 | Full-year rules | Exactly per `fyRule`: churn/ARPU/utilisation/rate/salary = **mean** (yearly churn is *not* a sum), headcount & subscribers = **last**, money = **sum**, net margin = **recomputed** from FY net profit ÷ FY revenue. | Spec |
| A9 | Slider ranges (not in the data) *(design)* | ±50% for most levers; price −30%..+50%; salary −20%..+30%; utilisation ±30%; rate −30%..+50%. Out-of-range input returns HTTP 400. | Design |
| A10 | Headcount sliders are fractions, but the CFO thinks in people *(design)* | The slider multiplies and rounds each month. Chat "hire N" is converted to N ÷ average current headcount (e.g. +5 billable = +14.1%), giving exactly +5 in every month for the baseline. | Test `hire five` |
| A11 | Guardrail edges | Inclusive: margin ≥ 10, PBT ≥ 0 each month, subscribers ≥ 3,900 at month 12, utilisation ≤ 85 each month. Headroom = distance to the limit (worst month for monthly rules). | Spec |
| A12 | Optimiser *(design)* | Transparent seeded random search on a 1% grid + single-lever sweeps + local refinement; every plan re-validated by the same engine. Churn is an outcome, not a decision, so it is not searched. "Highest safe profit" is limited to ±15% per lever. Heuristic: finds good plans, not a proven global optimum. | Tests |
| A13 | Rent steps are cliffs | `inclusive: true`: ≤50 heads → 54, 51–64 → 68, >64 → 97 ($K/month). Baseline peaks at 64 people, so **the 65th person raises rent by $29K a month**. The explainer flags rent-tier changes. | Engine |
| A14 | Units & constants | `usd_k` vs `usd` handled via each formula's `scale`; 160 hours/month and ×1.2 salary load are constants from the JSON, not invented. | JSON |
| A15 | Lag / self reference | Month *t* new subscribers use marketing and CAC of month *t−1*; closing subscribers = previous closing + new − churned (churned uses previous closing × churn%). | JSON |
| A16 | Chatbot *(design)* | LLM only (1) turns text into validated JSON and (2) words the verified result. A reply containing a number (≥100) that is not in the engine facts is discarded and the template answer is shown. Follow-ups stack on the current scenario (same lever compounds: +5% then +3% = +8.15%); "set" or "reset" replaces. No LLM key → rule parser. | Tests |
