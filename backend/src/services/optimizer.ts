import { simulate } from '../engine/engine';
import { allPass, evaluateGuardrails } from '../engine/guardrails';
import { LEVERS } from '../engine/levers';
import type { Dataset, GuardrailStatus, Levers } from '../engine/types';
import { diff, summarize, type Summary } from './scenario';

/**
 * TRANSPARENT SEARCH (no black box):
 *  1. Sample many random lever combinations on a 1% grid (seeded PRNG -> repeatable results)
 *     plus a sweep of every single lever.
 *  2. EVERY candidate is evaluated with the same simulate() + guardrail code used everywhere else.
 *  3. Keep candidates with net profit >= target AND all four guardrails passing.
 *  4. Pick the cheapest one (smallest weighted total change) and polish it by walking each lever toward 0
 *     while it stays feasible ("local refinement").
 *  5. Repeat for several strategy "profiles" so the CFO sees genuinely different options.
 */

export interface Profile { id: string; name: string; description: string; levers: string[]; goal: 'target' | 'max' }

export const PROFILES: Profile[] = [
  { id: 'minimal', name: 'Smallest change', description: 'Any lever may move; finds the least total change that reaches the target.', levers: LEVERS.filter((l) => l.optimizable).map((l) => l.id), goal: 'target' },
  { id: 'pricing', name: 'Pricing & marketing led', description: 'Only price and marketing move.', levers: ['arpu', 'marketing_spend'], goal: 'target' },
  { id: 'cost', name: 'Cost control', description: 'Marketing, headcount and salary cost only; price is untouched.', levers: ['marketing_spend', 'nonbillable_heads', 'billable_heads', 'ctc_per_head'], goal: 'target' },
  { id: 'services', name: 'Services growth', description: 'Project engine only: billable people, utilisation and billing rate.', levers: ['billable_heads', 'utilization_pct', 'rate_per_hour'], goal: 'target' },
  { id: 'max', name: 'Highest safe profit', description: 'Maximises net profit while all guardrails pass, with every lever limited to ±15% (may exceed the target).', levers: LEVERS.filter((l) => l.optimizable).map((l) => l.id), goal: 'max' },
];

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const cfgOf = (id: string) => LEVERS.find((l) => l.id === id)!;
const cost = (lv: Levers, ids: string[]) => ids.reduce((s, id) => s + Math.abs(lv[id] ?? 0) * 100 * cfgOf(id).effort, 0);
const snap = (x: number) => Math.round(x * 100) / 100;
/** "Highest safe profit" is limited to realistic moves (ASSUMPTION A12); target plans use the full allowed ranges. */
export const MAX_PROFILE_CAP = 0.15;
const bounds = (id: string, cap: number) => { const c = cfgOf(id); return { lo: Math.max(c.min, -cap), hi: Math.min(c.max, cap) }; };

export interface Strategy {
  id: string; name: string; description: string; feasible: boolean;
  levers: Levers; changes: { lever: string; label: string; pct: number }[];
  summary: Summary; delta: Summary; guardrails: GuardrailStatus[];
  tradeoffs: { revenueDelta: number; expenseDelta: number; headcountDelta: number; subscribersDelta: number; netMarginPct: number };
  effortScore: number; note?: string;
}

export interface OptimizeOptions { targetNetProfit: number; base?: Levers; samples?: number; seed?: number; maxStrategies?: number }

export function optimize(ds: Dataset, opts: OptimizeOptions) {
  const { targetNetProfit, base = {}, samples = 2500, seed = 42 } = opts;
  const baseSim = simulate(ds, {});
  const baseSummary = summarize(baseSim);
  let evaluations = 0;

  const evalLv = (lv: Levers) => {
    evaluations++;
    const sim = simulate(ds, lv);
    const g = evaluateGuardrails(ds, sim);
    return { sim, g, ok: allPass(g), np: sim.fy.net_profit };
  };

  const strategies: Strategy[] = [];
  for (const profile of PROFILES) {
    const rand = rng(seed + profile.id.length * 101);
    const cap = profile.goal === 'max' ? MAX_PROFILE_CAP : Infinity;
    const fixed: Levers = {};
    for (const l of LEVERS) if (!profile.levers.includes(l.id) && base[l.id]) fixed[l.id] = base[l.id];

    const candidates: Levers[] = [{}];
    // single-lever sweeps
    for (const id of profile.levers) {
      const b = bounds(id, cap);
      for (let v = b.lo; v <= b.hi + 1e-9; v += 0.01) candidates.push({ [id]: snap(v) });
    }
    // random combinations (smaller moves are more likely: r^2 shaping)
    for (let i = 0; i < samples; i++) {
      const lv: Levers = {};
      for (const id of profile.levers) {
        if (rand() < 0.55) continue;
        const b = bounds(id, cap);
        const r = rand() * rand();
        lv[id] = snap(rand() < 0.5 ? r * b.lo : r * b.hi);
      }
      candidates.push(lv);
    }

    const better = (a: { np: number; c: number }, b: { np: number; c: number } | null) =>
      !b || (profile.goal === 'max' ? a.np > b.np : a.c < b.c);

    let best: { lv: Levers; np: number; c: number } | null = null;
    for (const cand of candidates) {
      const lv = { ...fixed, ...cand };
      const r = evalLv(lv);
      if (!r.ok) continue;
      if (profile.goal === 'target' && r.np < targetNetProfit) continue;
      const entry = { lv, np: r.np, c: cost(lv, profile.levers) };
      if (better(entry, best)) best = entry;
    }

    if (best) {
      // local refinement
      let cur0: { lv: Levers; np: number; c: number } = best;
      let improved = true;
      while (improved) {
        improved = false;
        for (const id of profile.levers) {
          const cur = cur0.lv[id] ?? 0;
          for (const step of [0.01, -0.01]) {
            const nv = snap(cur + step);
            const b = bounds(id, cap);
            if (nv < b.lo - 1e-9 || nv > b.hi + 1e-9) continue;
            const lv: Levers = { ...cur0.lv, [id]: nv };
            if (nv === 0) delete lv[id];
            const r = evalLv(lv);
            if (!r.ok || (profile.goal === 'target' && r.np < targetNetProfit)) continue;
            const entry = { lv, np: r.np, c: cost(lv, profile.levers) };
            if (profile.goal === 'max' ? entry.np > cur0.np + 1e-6 : entry.c < cur0.c - 1e-9) { cur0 = entry; improved = true; }
          }
        }
      }
      best = cur0;
    }

    const finalLv = best ? best.lv : fixed;
    const sim = simulate(ds, finalLv);
    const g = evaluateGuardrails(ds, sim);
    const summary = summarize(sim);
    const feasible = !!best;
    strategies.push({
      id: profile.id, name: profile.name, description: profile.description, feasible,
      levers: Object.fromEntries(Object.entries(finalLv).filter(([, v]) => v)) as Levers,
      changes: Object.entries(finalLv).filter(([, v]) => v).map(([lever, v]) => ({ lever, label: cfgOf(lever).label, pct: (v as number) * 100 })),
      summary, delta: diff(baseSummary, summary), guardrails: g,
      tradeoffs: {
        revenueDelta: summary.total_revenue - baseSummary.total_revenue,
        expenseDelta: summary.total_expenses - baseSummary.total_expenses,
        headcountDelta: summary.total_heads - baseSummary.total_heads,
        subscribersDelta: summary.closing_subscribers - baseSummary.closing_subscribers,
        netMarginPct: summary.net_margin_pct,
      },
      effortScore: best ? best.c : 0,
      note: feasible ? undefined : profile.goal === 'max' ? 'No guardrail-safe plan found.' : `No combination within the allowed ranges reaches $${targetNetProfit}K while keeping every guardrail.`,
    });
  }

  // de-duplicate identical plans, feasible first, then lowest effort
  const seen = new Set<string>();
  const unique = strategies.filter((s) => {
    const key = JSON.stringify(s.levers);
    if (seen.has(key) && s.feasible) return false;
    seen.add(key);
    return true;
  });
  unique.sort((a, b) => Number(b.feasible) - Number(a.feasible) || (a.id === 'max' ? 1 : 0) - (b.id === 'max' ? 1 : 0) || a.effortScore - b.effortScore);

  const max = strategies.find((s) => s.id === 'max')!;
  return {
    targetNetProfit, baselineNetProfit: baseSummary.net_profit,
    targetReachable: strategies.some((s) => s.feasible && s.id !== 'max') || (max.feasible && max.summary.net_profit >= targetNetProfit),
    maxSafeNetProfit: max.feasible ? max.summary.net_profit : null,
    strategies: unique.slice(0, opts.maxStrategies ?? 5),
    method: `Seeded random search (${samples} samples per profile + single-lever sweeps) on a 1% grid, every candidate validated by the same simulation and guardrail engine, then local refinement. ${evaluations} simulations run.`,
  };
}
