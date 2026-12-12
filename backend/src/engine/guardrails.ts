import type { Dataset, GuardrailStatus, SimResult } from './types';

const fmt = (x: number, unit: string) =>
  unit === 'pct' ? `${x.toFixed(2)}%` : unit === 'usd_k' ? `$${x.toFixed(1)}K` : Math.round(x).toLocaleString('en-US');

export function evaluateGuardrails(ds: Dataset, sim: SimResult): GuardrailStatus[] {
  return ds.guardrails.map((g) => {
    const unit = ds.kpis.find((k) => k.id === g.kpi)!.unit;
    const limitType = g.min !== undefined ? 'min' : 'max';
    const limit = (g.min ?? g.max)!;
    const ok = (v: number) => (limitType === 'min' ? v >= limit : v <= limit);
    const room = (v: number) => (limitType === 'min' ? v - limit : limit - v);

    if (g.scope === 'year') {
      const actual = sim.fy[g.kpi];
      const passed = ok(actual);
      return {
        id: g.id, label: g.label, kpi: g.kpi, scope: g.scope, limit, limitType, actual,
        headroom: room(actual), passed, violations: [],
        explanation: passed
          ? `${fmt(actual, unit)} vs ${limitType === 'min' ? 'minimum' : 'maximum'} ${fmt(limit, unit)}.`
          : `Full-year value ${fmt(actual, unit)} is ${limitType === 'min' ? 'below the minimum' : 'above the maximum'} of ${fmt(limit, unit)}.`,
      };
    }
    const series = sim.monthly[g.kpi];
    const violations = series
      .map((value, i) => ({ month: ds.months[i], value }))
      .filter((p) => !ok(p.value));
    const worstIdx = series.reduce(
      (w, v, i) => ((limitType === 'min' ? v < series[w] : v > series[w]) ? i : w), 0);
    const actual = series[worstIdx];
    return {
      id: g.id, label: g.label, kpi: g.kpi, scope: g.scope, limit, limitType, actual,
      worstMonth: ds.months[worstIdx], headroom: room(actual), passed: violations.length === 0, violations,
      explanation: violations.length === 0
        ? `Worst month is ${ds.months[worstIdx]} at ${fmt(actual, unit)} (limit ${fmt(limit, unit)}).`
        : `${violations.length} month(s) break the limit of ${fmt(limit, unit)}: ` +
          violations.map((v) => `${v.month} (${fmt(v.value, unit)})`).join(', ') + '.',
    };
  });
}

export const allPass = (g: GuardrailStatus[]) => g.every((x) => x.passed);
