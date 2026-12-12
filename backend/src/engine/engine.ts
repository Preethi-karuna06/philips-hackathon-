import type { Dataset, KpiDef, Levers, SimResult, Ref } from './types';

/** Half-up rounding (2.5 -> 3, -2.5 -> -2). The epsilon protects against 27.499999999 style float noise. */
export const roundHalfUp = (x: number) => Math.floor(x + 0.5 + 1e-9);

const isConst = (r: Ref): r is { const: number } => 'const' in r;

/**
 * Pure financial engine. No I/O, no database, no HTTP.
 * Follows scenarioRules.order exactly:
 *  1 sliders -> 2 reactsTo -> 3 integer rounding -> 4 clamps -> 5 formulas month by month
 */
export function simulate(ds: Dataset, levers: Levers = {}): SimResult {
  const N = ds.months.length;
  const byId = new Map(ds.kpis.map((k) => [k.id, k]));
  const values: Record<string, number[]> = {};
  const inputs = ds.kpis.filter((k) => k.kind === 'input');

  // 1. SLIDERS: multiply every month from effectiveFromMonth (default 1) onwards
  for (const k of inputs) {
    const eff = k.effectiveFromMonth ?? 1;
    const s = levers[k.id] ?? 0;
    values[k.id] = k.actuals!.map((a, i) => (i + 1 >= eff ? a * (1 + s) : a));
  }

  // 2. reactsTo: target_month *= (source_scenario / source_actual) ** elasticity
  for (const r of ds.scenarioRules.reactsTo) {
    const actual = byId.get(r.source)!.actuals!;
    values[r.target] = values[r.target].map(
      (v, i) => v * Math.pow(values[r.source][i] / actual[i], r.elasticity),
    );
  }

  // 3. integer rounding (half up)  4. clamps (max, min, churn floor 0)
  for (const k of inputs) {
    if (k.integer) values[k.id] = values[k.id].map(roundHalfUp);
    if (k.max !== undefined) values[k.id] = values[k.id].map((v) => Math.min(v, k.max!));
    if (k.min !== undefined) values[k.id] = values[k.id].map((v) => Math.max(v, k.min!));
    if (k.id === 'churn_pct') values[k.id] = values[k.id].map((v) => Math.max(0, v));
  }

  // 5. formulas, month by month, in dependency order
  const order = formulaOrder(ds.kpis);
  for (const id of order) values[id] = new Array(N).fill(0);

  // 'prior' = value of month 0, read by lag references. Not touched by sliders.
  const read = (id: string, month: number, lag = 0): number => {
    const t = month - lag;
    if (t < 1) {
      const p = byId.get(id)?.prior;
      if (p === undefined) throw new Error(`KPI ${id} has no prior value for month ${t}`);
      return p;
    }
    return values[id][t - 1];
  };

  for (let m = 1; m <= N; m++) {
    for (const id of order) {
      const k = byId.get(id)!;
      values[id][m - 1] = evalFormula(k, m, read, values);
    }
  }

  return { levers, monthly: values, fy: aggregate(ds, values) };
}

function evalFormula(
  k: KpiDef,
  m: number,
  read: (id: string, month: number, lag?: number) => number,
  values: Record<string, number[]>,
): number {
  const scale = k.scale ?? 1;
  switch (k.op) {
    case 'ratio':
      return (read(k.num!.kpi, m, k.num!.lag) / read(k.den!.kpi, m, k.den!.lag)) * scale;
    case 'product':
      return (
        k.factors!.reduce((acc, f) => acc * (isConst(f) ? f.const : read(f.kpi, m, f.lag)), 1) * scale
      );
    case 'sum':
      return k.inputs!.reduce((acc, i) => acc + i.sign * read(i.kpi, m, i.lag), 0);
    case 'step': {
      const x = read(k.on!.kpi, m);
      const step = k.steps!.find((s) => s.upTo === null || (k.inclusive ? x <= s.upTo : x < s.upTo));
      return step!.value;
    }
    case 'ytd_tax': {
      // Tax is charged on year-to-date profit. Monthly tax = tax due on YTD profit - tax already booked.
      // If YTD profit is negative, tax due is 0 (no negative tax).
      const ytd = values[k.base!].slice(0, m).reduce((a, b) => a + b, 0);
      const booked = values[k.id].slice(0, m - 1).reduce((a, b) => a + b, 0);
      return Math.max(0, ytd * k.rate!) - booked;
    }
    default:
      throw new Error(`Unsupported op ${k.op} on ${k.id}`);
  }
}

/** Topological order of formula KPIs using only same-month (lag 0) dependencies. */
export function formulaOrder(kpis: KpiDef[]): string[] {
  const formulas = kpis.filter((k) => k.kind === 'formula');
  const ids = new Set(formulas.map((k) => k.id));
  const deps = (k: KpiDef): string[] => {
    const out: string[] = [];
    const add = (id: string, lag = 0) => ids.has(id) && lag === 0 && id !== k.id && out.push(id);
    k.num && add(k.num.kpi, k.num.lag);
    k.den && add(k.den.kpi, k.den.lag);
    k.factors?.forEach((f) => !isConst(f) && add(f.kpi, f.lag));
    k.inputs?.forEach((i) => add(i.kpi, i.lag));
    k.on && add(k.on.kpi);
    k.base && add(k.base);
    return out;
  };
  const result: string[] = [];
  const state = new Map<string, 1 | 2>();
  const visit = (k: KpiDef) => {
    if (state.get(k.id) === 2) return;
    if (state.get(k.id) === 1) throw new Error(`Circular dependency at ${k.id}`);
    state.set(k.id, 1);
    deps(k).forEach((d) => visit(formulas.find((f) => f.id === d)!));
    state.set(k.id, 2);
    result.push(k.id);
  };
  formulas.forEach(visit);
  return result;
}

/** Financial-year value of every KPI using its `fy` rule. */
export function aggregate(ds: Dataset, values: Record<string, number[]>): Record<string, number> {
  const fy: Record<string, number> = {};
  const recompute: KpiDef[] = [];
  for (const k of ds.kpis) {
    const v = values[k.id];
    if (k.fy === 'sum') fy[k.id] = v.reduce((a, b) => a + b, 0);
    else if (k.fy === 'last') fy[k.id] = v[v.length - 1];
    else if (k.fy === 'mean') fy[k.id] = v.reduce((a, b) => a + b, 0) / v.length;
    else recompute.push(k);
  }
  for (const k of recompute) {
    if (k.op !== 'ratio') throw new Error(`Cannot recompute ${k.id}`);
    fy[k.id] = (fy[k.num!.kpi] / fy[k.den!.kpi]) * (k.scale ?? 1);
    // monthly series for a recompute KPI (net margin) is also handy for charts
    values[k.id] = values[k.num!.kpi].map((n, i) => (n / values[k.den!.kpi][i]) * (k.scale ?? 1));
  }
  return fy;
}
