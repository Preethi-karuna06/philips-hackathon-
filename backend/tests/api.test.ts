import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import { createApp } from '../src/app';
import { simulate } from '../src/engine/engine';
import type { DataProvider } from '../src/db/mongo';
import type { Dataset } from '../src/engine/types';

const ds: Dataset = JSON.parse(readFileSync(new URL('../data/company-data.json', import.meta.url), 'utf8'));
const stub: DataProvider = {
  getDataset: async () => ds,
  getKpiMonthly: async (id) => (simulate(ds, {}).monthly[id] ?? []).map((value, i) => ({ month: ds.months[i], monthIndex: i + 1, value, source: 'stub' })),
  saveRun: async () => {}, saveChat: async () => {}, ping: async () => true,
};
const app = createApp(stub, { provider: 'none', apiKey: '', model: '' });
const CP = { marketing_spend: -0.2, arpu: 0.08, ctc_per_head: 0.05 };

describe('REST API', () => {
  it('health', async () => { expect((await request(app).get('/api/health')).body.status).toBe('ok'); });
  it('simulate reproduces the official checkpoint', async () => {
    const r = await request(app).post('/api/scenarios/simulate').send({ levers: CP });
    expect(r.status).toBe(200);
    expect(r.body.baseline.net_profit).toBeCloseTo(1657.11, 2);
    expect(r.body.scenario.net_profit).toBeCloseTo(1640.36, 2);
    expect(Math.round(r.body.scenario.closing_subscribers)).toBe(3500);
    expect(r.body.guardrails.find((g: any) => g.id === 'g_subs').passed).toBe(false);
  });
  it('rejects unknown levers and out-of-range values with 400', async () => {
    expect((await request(app).post('/api/scenarios/simulate').send({ levers: { bogus: 0.1 } })).status).toBe(400);
    expect((await request(app).post('/api/scenarios/simulate').send({ levers: { arpu: 5 } })).status).toBe(400);
  });
  it('single KPI query', async () => {
    const r = await request(app).get('/api/kpis/net_profit');
    expect(r.body.monthly).toHaveLength(12);
    expect((await request(app).get('/api/kpis/nope')).status).toBe(404);
  });
  it('compare + optimize + sensitivity', async () => {
    const c = await request(app).post('/api/scenarios/compare').send({ scenarios: [{ name: 'CP', levers: CP }, { name: 'none', levers: {} }] });
    expect(c.body.scenarios).toHaveLength(2);
    const o = await request(app).post('/api/scenarios/optimize').send({ targetNetProfit: 1700 });
    expect(o.body.targetReachable).toBe(true);
    const s = await request(app).post('/api/scenarios/sensitivity').send({});
    expect(s.body.points.length).toBeGreaterThan(10);
  }, 30000);
});

describe('chatbot (rule parser, no LLM key)', () => {
  const chat = (message: string, levers = {}) => request(app).post('/api/chat').send({ message, levers }).then((r) => r.body);
  it('"increase price by 10%" runs the engine', async () => {
    const r = await chat('What happens if I increase the subscription price by 10%?');
    expect(r.levers.arpu).toBeCloseTo(0.1);
    const truth = simulate(ds, { arpu: 0.1 }).fy.net_profit;
    expect(r.reply).toContain(truth.toLocaleString('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 }));
  });
  it('multi-lever and follow-up compounding', async () => {
    const a = await chat('Increase price by 5% and reduce marketing by 15%. Is it profitable?');
    expect(a.levers).toMatchObject({ arpu: 0.05, marketing_spend: -0.15 });
    const b = await chat('Now reduce marketing by 10%', a.levers);
    expect(b.levers.arpu).toBeCloseTo(0.05);
    expect(b.levers.marketing_spend).toBeCloseTo(0.85 * 0.9 - 1, 3);
  });
  it('hire five billable employees', async () => {
    const r = await chat('What happens if I hire five more billable employees?');
    expect(r.levers.billable_heads).toBeGreaterThan(0.1);
    const sim = simulate(ds, r.levers);
    expect(sim.monthly.billable_heads[11]).toBe(42);
  });
  it('salary from October', async () => {
    const r = await chat('What is the effect of a 5% salary increase from October?');
    expect(r.levers.ctc_per_head).toBeCloseTo(0.05);
  });
  it('guardrails, target, lever importance, reset, clarification', async () => {
    expect((await chat('Which guardrail is violated in my current scenario?', CP_L())).reply).toMatch(/subscribers/i);
    const t = await chat('How can I reach $1,700K net profit?');
    expect(t.cards[0].type).toBe('strategies');
    expect((await chat('Which business lever has the biggest effect on profit?')).intent).toBe('lever_importance');
    expect((await chat('Which strategy gives higher profit while keeping all guardrails satisfied?')).intent).toBe('max_profit');
    expect((await chat('reset')).levers).toEqual({});
    expect((await chat('make it better')).needsClarification).toBe(true);
  }, 30000);
});
function CP_L() { return { marketing_spend: -0.2, arpu: 0.08, ctc_per_head: 0.05 }; }
