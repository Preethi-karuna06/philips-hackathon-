import { simulate } from '../engine/engine';
import type { Dataset } from '../engine/types';

/** Pure function: turns company-data.json into the documents for every collection (used by the seed script and tests). */
export function buildSeedDocs(raw: any) {
  const ds = raw as Dataset;
  const base = simulate(ds, {});
  const monthly: any[] = [];
  for (const k of raw.kpis) {
    if (k.kind !== 'input') continue;
    k.actuals.forEach((value: number, i: number) =>
      monthly.push({ kpiId: k.id, month: raw.months[i], monthIndex: i + 1, value, source: 'actual' }));
  }
  for (const k of ds.kpis.filter((k) => k.kind === 'formula'))
    base.monthly[k.id].forEach((value, i) =>
      monthly.push({ kpiId: k.id, month: ds.months[i], monthIndex: i + 1, value, source: 'baseline-calc' }));
  return {
    meta: { _id: 'company', company: raw.company, fiscalYear: raw.fiscalYear, months: raw.months, currencyNote: raw.currencyNote, monthIndexNote: raw.monthIndexNote },
    rules: { _id: 'rules', ...raw.scenarioRules },
    guardrails: raw.guardrails.map((g: any, i: number) => ({ ...g, order: i })),
    kpis: raw.kpis.map(({ actuals, ...def }: any, i: number) => ({ ...def, order: i })),
    monthly,
    baselineNetProfit: base.fy.net_profit,
  };
}
