import { simulate } from '../engine/engine';
import { allPass, evaluateGuardrails } from '../engine/guardrails';
import { LEVERS } from '../engine/levers';
import type { Dataset, Levers } from '../engine/types';

export interface PricePoint {
  pricePct: number; arpu: number; churnPct: number; closingSubscribers: number;
  productRevenue: number; totalRevenue: number; netProfit: number; netMarginPct: number;
  guardrailsPass: boolean; failed: string[];
}

export function priceSweep(ds: Dataset, base: Levers, fromPct = -10, toPct = 40, stepPct = 1) {
  const cfg = LEVERS.find((l) => l.id === 'arpu')!;
  const points: PricePoint[] = [];
  for (let p = fromPct; p <= toPct + 1e-9; p += stepPct) {
    const f = Math.min(cfg.max, Math.max(cfg.min, p / 100));
    const sim = simulate(ds, { ...base, arpu: f });
    const g = evaluateGuardrails(ds, sim);
    points.push({
      pricePct: Math.round(f * 1000) / 10, arpu: sim.fy.arpu, churnPct: sim.fy.churn_pct,
      closingSubscribers: sim.fy.closing_subscribers, productRevenue: sim.fy.product_revenue,
      totalRevenue: sim.fy.total_revenue, netProfit: sim.fy.net_profit, netMarginPct: sim.fy.net_margin_pct,
      guardrailsPass: allPass(g), failed: g.filter((x) => !x.passed).map((x) => x.id),
    });
  }
  const best = (arr: PricePoint[], key: keyof PricePoint) =>
    arr.length ? arr.reduce((a, b) => ((b[key] as number) > (a[key] as number) ? b : a)) : null;
  const zero = points.find((p) => p.pricePct === 0) ?? points[0];
  const safe = points.filter((p) => p.guardrailsPass);

  // contiguous price ranges that beat the "no price change" profit AND respect every guardrail
  const ranges: { fromPct: number; toPct: number }[] = [];
  let open: { fromPct: number; toPct: number } | null = null;
  for (const p of points) {
    const good = p.guardrailsPass && p.netProfit >= zero.netProfit;
    if (good) { if (!open) open = { fromPct: p.pricePct, toPct: p.pricePct }; else open.toPct = p.pricePct; }
    else if (open) { ranges.push(open); open = null; }
  }
  if (open) ranges.push(open);

  const peakNP = best(points, 'netProfit');
  const afterPeak = peakNP ? points.filter((p) => p.pricePct > peakNP.pricePct && p.netProfit <= zero.netProfit)[0] : undefined;
  return {
    points, noChange: zero,
    peakNetProfit: peakNP,
    peakProductRevenue: best(points, 'productRevenue'),
    bestFeasible: best(safe, 'netProfit'),
    profitableRanges: ranges,
    /** first price above the profit peak where profit falls back to (or below) the no-change level */
    breakEvenPricePct: afterPeak?.pricePct ?? null,
    note: 'Other levers are held at the scenario you sent. Higher price is not always better: churn rises with price^4.',
  };
}

/** Tornado: net-profit effect of moving each lever +10% / -10% on its own, around the given scenario. */
export function leverImpact(ds: Dataset, base: Levers = {}, size = 0.1) {
  const ref = simulate(ds, base).fy.net_profit;
  return LEVERS.map((l) => {
    const up = simulate(ds, { ...base, [l.id]: Math.min(l.max, (base[l.id] ?? 0) + size) }).fy.net_profit - ref;
    const down = simulate(ds, { ...base, [l.id]: Math.max(l.min, (base[l.id] ?? 0) - size) }).fy.net_profit - ref;
    return { lever: l.id, label: l.label, up, down, swing: Math.abs(up - down) };
  }).sort((a, b) => b.swing - a.swing);
}
