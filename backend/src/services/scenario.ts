import { simulate } from '../engine/engine';
import { evaluateGuardrails } from '../engine/guardrails';
import { LEVERS } from '../engine/levers';
import type { Dataset, GuardrailStatus, Levers, SimResult } from '../engine/types';

export const SUMMARY_KPIS = [
  'total_revenue', 'product_revenue', 'service_revenue', 'total_expenses', 'salaries', 'marketing_spend',
  'rent_utilities', 'hosting', 'gateway_fees', 'profit_before_tax', 'tax', 'net_profit', 'net_margin_pct',
  'closing_subscribers', 'new_subscribers', 'churned_subscribers', 'churn_pct', 'arpu', 'billable_hours',
  'total_heads', 'billable_heads', 'nonbillable_heads', 'utilization_pct', 'rate_per_hour', 'ctc_per_head', 'cac',
] as const;

export const CHART_KPIS = [
  'total_revenue', 'product_revenue', 'service_revenue', 'total_expenses', 'profit_before_tax', 'net_profit',
  'closing_subscribers', 'churn_pct', 'utilization_pct', 'total_heads',
];

export type Summary = Record<string, number>;
export const summarize = (sim: SimResult): Summary =>
  Object.fromEntries(SUMMARY_KPIS.map((k) => [k, sim.fy[k]]));

export const diff = (a: Summary, b: Summary): Summary =>
  Object.fromEntries(Object.keys(b).map((k) => [k, b[k] - a[k]]));

export interface LeverRow {
  id: string; label: string; unit: string; sliderPct: number;
  current: number; scenario: number; absChange: number; pctChange: number;
  /** net-profit change if ONLY this lever were moved (one-at-a-time) */
  netProfitImpact: number; basis: string;
}

export function leverTable(ds: Dataset, levers: Levers, base: SimResult, scen: SimResult): LeverRow[] {
  return LEVERS.map((l) => {
    const kpi = ds.kpis.find((k) => k.id === l.id)!;
    const cur = base.fy[l.id], sc = scen.fy[l.id];
    const solo = (levers[l.id] ?? 0) !== 0 ? simulate(ds, { [l.id]: levers[l.id] }).fy.net_profit - base.fy.net_profit : 0;
    return {
      id: l.id, label: l.label, unit: kpi.unit, sliderPct: (levers[l.id] ?? 0) * 100,
      current: cur, scenario: sc, absChange: sc - cur, pctChange: cur ? ((sc - cur) / cur) * 100 : 0,
      netProfitImpact: solo,
      basis: kpi.fy === 'sum' ? 'FY total' : kpi.fy === 'mean' ? 'FY average' : 'year-end',
    };
  });
}

export function seriesFor(ds: Dataset, base: SimResult, scen: SimResult) {
  return {
    months: ds.months,
    baseline: Object.fromEntries(CHART_KPIS.map((k) => [k, base.monthly[k]])),
    scenario: Object.fromEntries(CHART_KPIS.map((k) => [k, scen.monthly[k]])),
  };
}

export interface RunOutput {
  levers: Levers;
  baseline: Summary;
  scenario: Summary;
  delta: Summary;
  guardrails: GuardrailStatus[];
  baselineGuardrails: GuardrailStatus[];
  leverTable: LeverRow[];
  series: ReturnType<typeof seriesFor>;
  monthlyTable: { month: string; pbt: number; netProfit: number; revenue: number; expenses: number }[];
}

export function runScenario(ds: Dataset, levers: Levers): RunOutput {
  const base = simulate(ds, {});
  const scen = simulate(ds, levers);
  return {
    levers,
    baseline: summarize(base),
    scenario: summarize(scen),
    delta: diff(summarize(base), summarize(scen)),
    guardrails: evaluateGuardrails(ds, scen),
    baselineGuardrails: evaluateGuardrails(ds, base),
    leverTable: leverTable(ds, levers, base, scen),
    series: seriesFor(ds, base, scen),
    monthlyTable: ds.months.map((m, i) => ({
      month: m, revenue: scen.monthly.total_revenue[i], expenses: scen.monthly.total_expenses[i],
      pbt: scen.monthly.profit_before_tax[i], netProfit: scen.monthly.net_profit[i],
    })),
  };
}
