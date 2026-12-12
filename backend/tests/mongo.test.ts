import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildSeedDocs } from '../src/db/seedData';
import { MongoProvider } from '../src/db/mongo';
import { simulate } from '../src/engine/engine';

const raw = JSON.parse(readFileSync(new URL('../data/company-data.json', import.meta.url), 'utf8'));

/** Minimal fake of the bits of the Mongo driver MongoProvider uses, filled with the seed documents. */
function fakeDb(docs: ReturnType<typeof buildSeedDocs>) {
  const cols: Record<string, any[]> = {
    meta: [docs.meta], scenario_rules: [docs.rules], guardrails: docs.guardrails, kpis: docs.kpis, kpi_monthly: docs.monthly,
  };
  const matches = (d: any, q: any) => Object.entries(q).every(([k, v]) => d[k] === v);
  return {
    collection: (n: string) => ({
      findOne: async (q: any) => (cols[n] ?? []).find((d) => matches(d, q)) ?? null,
      find: (q: any) => {
        let rows = (cols[n] ?? []).filter((d) => matches(d, q));
        const c: any = { sort: (s: any) => { const [k, dir] = Object.entries(s)[0] as [string, number]; rows = [...rows].sort((a, b) => (a[k] - b[k]) * dir); return c; }, toArray: async () => rows };
        return c;
      },
    }),
  };
}

describe('MongoProvider round trip (seed docs -> Dataset)', () => {
  const docs = buildSeedDocs(raw);
  const p: any = new MongoProvider('mongodb://x', 'x');
  p.db = fakeDb(docs);

  it('seed documents cover all 27 KPIs x 12 months', () => {
    expect(docs.kpis).toHaveLength(27);
    expect(docs.monthly).toHaveLength(27 * 12);
    expect(docs.guardrails).toHaveLength(4);
  });
  it('rebuilt dataset equals the original JSON and reproduces the checkpoint', async () => {
    const ds = await p.getDataset();
    expect(ds.kpis).toEqual(raw.kpis);
    expect(ds.scenarioRules).toEqual(raw.scenarioRules);   // includes rules.order
    expect(ds.guardrails).toEqual(raw.guardrails);
    expect(simulate(ds, { marketing_spend: -0.2, arpu: 0.08, ctc_per_head: 0.05 }).fy.net_profit).toBeCloseTo(1640.36, 2);
  });
  it('single-KPI query returns 12 ordered months', async () => {
    const rows = await p.getKpiMonthly('net_profit');
    expect(rows).toHaveLength(12);
    expect(rows.map((r: any) => r.monthIndex)).toEqual([1,2,3,4,5,6,7,8,9,10,11,12]);
  });
});
