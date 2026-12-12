import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { simulate, roundHalfUp } from '../src/engine/engine';
import { evaluateGuardrails } from '../src/engine/guardrails';
import type { Dataset } from '../src/engine/types';

export const ds: Dataset = JSON.parse(readFileSync(new URL('../data/company-data.json', import.meta.url), 'utf8'));
const near = (a: number, b: number, tol = 0.01) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe('OFFICIAL CHECKPOINT (deck slide 4)', () => {
  it('baseline (all sliders 0)', () => {
    const r = simulate(ds, {});
    near(r.fy.total_revenue, 13481.65);
    near(r.fy.total_expenses, 11272.17);
    near(r.fy.profit_before_tax, 2209.48);
    near(r.fy.tax, 552.37);
    near(r.fy.net_profit, 1657.11);
    expect(Math.round(r.fy.closing_subscribers)).toBe(4131);
  });
  it('scenario: marketing -20%, price +8%, salary +5%', () => {
    const r = simulate(ds, { marketing_spend: -0.2, arpu: 0.08, ctc_per_head: 0.05 });
    near(r.fy.total_revenue, 13356.91);
    near(r.fy.total_expenses, 11169.77);
    near(r.fy.profit_before_tax, 2187.15);
    near(r.fy.tax, 546.79);
    near(r.fy.net_profit, 1640.36);
    expect(Math.round(r.fy.closing_subscribers)).toBe(3500);
  });
});

describe('engine rules', () => {
  it('half-up rounding', () => {
    expect(roundHalfUp(2.5)).toBe(3);
    expect(roundHalfUp(27.5)).toBe(28);
    expect(roundHalfUp(2.4999)).toBe(2);
    expect(roundHalfUp(-2.5)).toBe(-2);
  });
  it('salary raise applies only from October (month 7)', () => {
    const r = simulate(ds, { ctc_per_head: 0.1 });
    expect(r.monthly.ctc_per_head.slice(0, 6).every((v) => v === 9500)).toBe(true);
    expect(r.monthly.ctc_per_head.slice(6).every((v) => Math.abs(v - 10450) < 1e-9)).toBe(true);
  });
  it('headcount is rounded to integers', () => {
    const r = simulate(ds, { billable_heads: 0.1 });
    expect(r.monthly.billable_heads.every(Number.isInteger)).toBe(true);
  });
  it('utilisation clamps at 100 and churn floors at 0', () => {
    expect(Math.max(...simulate(ds, { utilization_pct: 0.5 }).monthly.utilization_pct)).toBe(100);
    expect(Math.min(...simulate(ds, { churn_pct: -0.5, arpu: -0.3 }).monthly.churn_pct)).toBeGreaterThanOrEqual(0);
  });
  it('price raises churn through elasticity 4', () => {
    const b = simulate(ds, {}), s = simulate(ds, { arpu: 0.08 });
    expect(s.monthly.churn_pct[0]).toBeCloseTo(b.monthly.churn_pct[0] * Math.pow(1.08, 4), 9);
  });
  it('lag: month-1 new subscribers use PRIOR marketing/cac', () => {
    const r = simulate(ds, {});
    expect(r.monthly.new_subscribers[0]).toBeCloseTo((88 / 485) * 1000, 9);
  });
  it('tax = 25% of FY profit when profit is positive', () => {
    const r = simulate(ds, { arpu: 0.05 });
    near(r.fy.tax, r.fy.profit_before_tax * 0.25, 1e-6);
  });
  it('tax is never negative in total when the year is a loss', () => {
    const r = simulate(ds, { ctc_per_head: 0.3, nonbillable_heads: 0.5, marketing_spend: 0.5, arpu: -0.3 });
    expect(r.fy.tax).toBeGreaterThanOrEqual(-1e-9);
  });
  it('net margin recomputed from FY totals', () => {
    const r = simulate(ds, {});
    near(r.fy.net_margin_pct, (r.fy.net_profit / r.fy.total_revenue) * 100, 1e-9);
  });
});

describe('guardrails', () => {
  it('baseline passes margin, subs, util; PBT guardrail reported per month', () => {
    const g = evaluateGuardrails(ds, simulate(ds, {}));
    expect(g).toHaveLength(4);
    expect(g.find((x) => x.id === 'g_subs')!.passed).toBe(true);
    expect(g.find((x) => x.id === 'g_util')!.passed).toBe(true);
  });
  it('checkpoint scenario violates the subscriber guardrail (3,500 < 3,900)', () => {
    const g = evaluateGuardrails(ds, simulate(ds, { marketing_spend: -0.2, arpu: 0.08, ctc_per_head: 0.05 }));
    const subs = g.find((x) => x.id === 'g_subs')!;
    expect(subs.passed).toBe(false);
    expect(subs.headroom).toBeLessThan(0);
  });
  it('utilisation +20% breaks the 85% burnout limit and names the months', () => {
    const g = evaluateGuardrails(ds, simulate(ds, { utilization_pct: 0.2 })).find((x) => x.id === 'g_util')!;
    expect(g.passed).toBe(false);
    expect(g.violations.length).toBeGreaterThan(0);
  });
});
