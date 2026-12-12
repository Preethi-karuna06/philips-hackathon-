# Judge preparation

## The three board answers (from the engine, other levers at baseline unless stated)
1. **Price +8%, marketing −20%, salary +5% (Oct)** → net profit **$1,640.4K vs $1,657.1K (−$16.8K)**: *not* better off. Revenue −$124.7K, expenses −$102.4K. Margin 12.3% still passes, but year-end subscribers fall **4,131 → 3,500 (< 3,900)**, so the bank limit is **violated**. Cause: price +8% raises churn by (1.08)^4 ≈ +36%; marketing −20% cuts new subscribers; the salary raise costs $214.9K.
2. **How far can price go?** Profit peaks at **+15% ($1,780K)** but subscribers fall to 3,382, below the 3,900 limit. The highest price that keeps *every* guardrail is **≈ +4% ($1,715K, 3,946 subscribers)**. Product revenue peaks at +11%, and beyond ≈ +30% a price rise earns less than not raising it. (Subscriber guardrail is the binding constraint, not profit.)
3. **$1,700K?** Only $43K above baseline. Three different guardrail-safe plans: utilisation +1% → $1,716.5K; non-billable headcount −2% → $1,725.5K; price +3% → $1,702.2K (3,993 subscribers). Each is re-validated by the engine.

## 2-minute demo script
1. Dashboard → **Board case** → show net profit, red subscriber guardrail, "Cause and effect" chain (price → churn → subscribers → revenue).
2. Move salary slider: note it applies from October only.
3. **Price explorer** → peak vs safe price, red band = guardrail breach.
4. **Target planner** → 1,700 → three strategies → **Apply**.
5. **CFO Assistant** → "Increase price by 5%" → "Now reduce marketing by 10%" → "Compare with the baseline" → "Which guardrail is violated?"

## Explain-it-in-30-seconds cards
* **Engine**: sliders → elasticities → rounding → clamps → formulas by month in dependency order → FY rule per KPI. Pure TypeScript function; same code for every feature.
* **Why backend, not React**: one source of truth, testable, the AI cannot produce numbers by itself, judges' unseen scenarios hit the same code.
* **Tax**: YTD method, verified against the checkpoint (552.37 / 546.79).
* **Lag**: new subscribers use last month's marketing/CAC; closing subscribers depend on previous closing (that is the self-reference).
* **AI safety**: LLM output is parsed to JSON, validated against the lever whitelist and ranges, computed by the engine, then worded; numbers not found in the facts are rejected.
* **Optimiser**: seeded random search + local refinement, validated by the engine; honest about not being a proven global optimum.
* **Seed**: `npm run seed` drops and rebuilds all collections from the JSON; unique indexes; prints the baseline profit as a self-check.

## Likely questions
| Question | Short answer |
|---|---|
| Why is lower marketing *cheaper* CAC? | That is the JSON rule (elasticity 0.35, same direction). Net effect is still fewer new subscribers because spend falls more than CAC. |
| Why can hiring raise rent? | `rent_utilities` is a step function; above 64 people rent jumps $29K/month. |
| What if a month has a loss? | Guardrail `g_pbt` flags the month; tax uses YTD so it never goes negative in total. |
| How do you know the AI didn't invent numbers? | It never receives permission to calculate; replies with unverified figures are replaced by a template; cards show engine numbers. |
| Why MongoDB collections like that? | Definitions are separate from monthly values, so any KPI is one indexed query and baseline-calculated values sit next to actuals. |
| What would you do next? | Save/share scenarios, per-month levers, uncertainty ranges on elasticities, auth. |

## Know your own code (README rule 4)
Be ready to open: `engine/engine.ts` (`simulate`, `formulaOrder`, `aggregate`), `engine/guardrails.ts`, `services/optimizer.ts`, `services/chat.ts` (`numbersAreVerified`), `db/mongo.ts` (`getDataset`), `scripts/seed.ts`.
