import { describe, it, expect } from 'vitest';
import { ds } from './engine.test';
import { optimize } from '../src/services/optimizer';
import { priceSweep, leverImpact } from '../src/services/sensitivity';
import { explain } from '../src/services/explain';
import { simulate } from '../src/engine/engine';
import { allPass, evaluateGuardrails } from '../src/engine/guardrails';

describe('optimizer', () => {
  it('returns strategies that really reach $1,700K with all guardrails passing', () => {
    const out = optimize(ds, { targetNetProfit: 1700 });
    expect(out.targetReachable).toBe(true);
    const feasible = out.strategies.filter((s) => s.feasible && s.id !== 'max');
    expect(feasible.length).toBeGreaterThanOrEqual(2);
    for (const s of feasible) {
      const sim = simulate(ds, s.levers);           // independent re-validation
      expect(sim.fy.net_profit).toBeGreaterThanOrEqual(1700 - 1e-6);
      expect(allPass(evaluateGuardrails(ds, sim))).toBe(true);
    }
  }, 30000);
  it('is repeatable (same seed -> same plans)', () => {
    const a = optimize(ds, { targetNetProfit: 1700, samples: 300 });
    const b = optimize(ds, { targetNetProfit: 1700, samples: 300 });
    expect(a.strategies.map((s) => s.levers)).toEqual(b.strategies.map((s) => s.levers));
  });
  it('reports unreachable targets honestly', () => {
    const out = optimize(ds, { targetNetProfit: 99999, samples: 200 });
    expect(out.targetReachable).toBe(false);
  });
});

describe('price sweep', () => {
  it('finds an interior profit peak (higher price is not always better)', () => {
    const r = priceSweep(ds, {}, -10, 40, 1);
    expect(r.peakNetProfit!.pricePct).toBeLessThan(40);
    expect(r.noChange.netProfit).toBeCloseTo(1657.11, 2);
  });
});

describe('explain / impact', () => {
  it('bridge sums to the net-profit change', () => {
    const lv = { marketing_spend: -0.2, arpu: 0.08, ctc_per_head: 0.05 };
    const e = explain(ds, lv);
    const total = e.bridge.reduce((a, b) => a + b.value, 0);
    expect(total).toBeCloseTo(1640.36 - 1657.11, 1);
    expect(e.chains.length).toBeGreaterThan(0);
  });
  it('tornado is sorted by swing', () => {
    const t = leverImpact(ds, {});
    expect(t[0].swing).toBeGreaterThanOrEqual(t[t.length - 1].swing);
  });
});
