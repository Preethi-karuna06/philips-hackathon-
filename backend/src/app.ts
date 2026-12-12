import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import type { DataProvider } from './db/mongo';
import { simulate } from './engine/engine';
import { LEVERS, validateLevers } from './engine/levers';
import { evaluateGuardrails } from './engine/guardrails';
import type { Levers } from './engine/types';
import { runScenario, summarize } from './services/scenario';
import { explain } from './services/explain';
import { priceSweep, leverImpact } from './services/sensitivity';
import { optimize, PROFILES } from './services/optimizer';
import { handleChat } from './services/chat';
import { llmFromEnv, type LlmConfig } from './services/llm';

class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }
const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);

export function createApp(provider: DataProvider, llm: LlmConfig = llmFromEnv()) {
  const app = express();
  app.use(cors({ origin: process.env.CORS_ORIGIN?.split(',') ?? true }));
  app.use(express.json({ limit: '100kb' }));

  const levers = (v: unknown): Levers => {
    try { return validateLevers(v); } catch (e: any) { throw new HttpError(400, e.message); }
  };

  app.get('/api/health', wrap(async (_req, res) => {
    const db = await provider.ping();
    res.status(db ? 200 : 503).json({ status: db ? 'ok' : 'database unreachable', database: db, llm: llm.provider, time: new Date().toISOString() });
  }));

  /** list of KPIs (definitions + baseline full-year value) */
  app.get('/api/kpis', wrap(async (_req, res) => {
    const ds = await provider.getDataset();
    const base = simulate(ds, {});
    res.json(ds.kpis.map((k) => ({ id: k.id, label: k.label, kind: k.kind, unit: k.unit, goodWhen: k.goodWhen, fy: k.fy, lever: !!k.lever, baselineFY: base.fy[k.id] })));
  }));

  /** one KPI: definition + monthly values straight from MongoDB (kpi_monthly) */
  app.get('/api/kpis/:id', wrap(async (req, res) => {
    const ds = await provider.getDataset();
    const k = ds.kpis.find((x) => x.id === req.params.id);
    if (!k) throw new HttpError(404, `Unknown KPI "${req.params.id}"`);
    const { actuals, ...def } = k;
    res.json({ ...def, monthly: await provider.getKpiMonthly(k.id) });
  }));

  app.get('/api/levers', wrap(async (_req, res) => {
    const ds = await provider.getDataset();
    const base = simulate(ds, {});
    res.json(LEVERS.map((l) => ({ ...l, unit: ds.kpis.find((k) => k.id === l.id)!.unit, baselineFY: base.fy[l.id], effectiveFromMonth: ds.kpis.find((k) => k.id === l.id)!.effectiveFromMonth ?? 1 })));
  }));

  app.get('/api/baseline', wrap(async (_req, res) => {
    const ds = await provider.getDataset();
    const out = runScenario(ds, {});
    res.json({ company: ds.company, fiscalYear: ds.fiscalYear, months: ds.months, summary: out.scenario, guardrails: out.guardrails, series: out.series });
  }));

  app.get('/api/guardrails', wrap(async (_req, res) => {
    const ds = await provider.getDataset();
    res.json({ definitions: ds.guardrails, baselineStatus: evaluateGuardrails(ds, simulate(ds, {})) });
  }));

  app.post('/api/scenarios/simulate', wrap(async (req, res) => {
    const ds = await provider.getDataset();
    const lv = levers(req.body?.levers);
    const run = runScenario(ds, lv);
    const explanation = explain(ds, lv);
    void provider.saveRun({ levers: lv, netProfit: run.scenario.net_profit, guardrailsPass: run.guardrails.every((g) => g.passed) });
    res.json({ ...run, explanation });
  }));

  app.post('/api/scenarios/compare', wrap(async (req, res) => {
    const ds = await provider.getDataset();
    const list = req.body?.scenarios;
    if (!Array.isArray(list) || list.length < 1 || list.length > 6) throw new HttpError(400, 'scenarios must be an array of 1–6 items: [{ "name": "A", "levers": {...} }]');
    const base = summarize(simulate(ds, {}));
    res.json({
      baseline: base,
      scenarios: list.map((s: any, i: number) => {
        const lv = levers(s?.levers);
        const sim = simulate(ds, lv);
        const g = evaluateGuardrails(ds, sim);
        const sum = summarize(sim);
        return { name: s?.name ?? `Scenario ${i + 1}`, levers: lv, summary: sum, delta: Object.fromEntries(Object.keys(sum).map((k) => [k, sum[k] - base[k]])), guardrails: g, guardrailsPass: g.every((x) => x.passed) };
      }),
    });
  }));

  app.post('/api/scenarios/sensitivity', wrap(async (req, res) => {
    const ds = await provider.getDataset();
    const { fromPct = -10, toPct = 40, stepPct = 1 } = req.body ?? {};
    if (![fromPct, toPct, stepPct].every(Number.isFinite) || stepPct <= 0 || toPct < fromPct || (toPct - fromPct) / stepPct > 400) throw new HttpError(400, 'fromPct/toPct/stepPct must be numbers, step > 0, at most 400 points');
    const { arpu: _ignored, ...rest } = levers(req.body?.levers);
    res.json(priceSweep(ds, rest, fromPct, toPct, stepPct));
  }));

  app.post('/api/scenarios/lever-impact', wrap(async (req, res) => {
    const ds = await provider.getDataset();
    res.json(leverImpact(ds, levers(req.body?.levers), 0.1));
  }));

  app.post('/api/scenarios/optimize', wrap(async (req, res) => {
    const ds = await provider.getDataset();
    const target = req.body?.targetNetProfit ?? 1700;
    if (typeof target !== 'number' || !Number.isFinite(target) || target < 0 || target > 100000) throw new HttpError(400, 'targetNetProfit must be a number in USD thousands (e.g. 1700)');
    res.json({ ...optimize(ds, { targetNetProfit: target }), profiles: PROFILES.map((p) => ({ id: p.id, name: p.name, levers: p.levers })) });
  }));

  app.post('/api/chat', wrap(async (req, res) => {
    const ds = await provider.getDataset();
    if (typeof req.body?.message !== 'string') throw new HttpError(400, 'message (string) is required');
    const out = await handleChat(ds, { message: req.body.message, levers: levers(req.body.levers), history: Array.isArray(req.body.history) ? req.body.history.slice(-8) : [] }, llm);
    void provider.saveChat({ sessionId: req.body.sessionId ?? 'anon', message: req.body.message, reply: out.reply, intent: out.intent, levers: out.levers });
    res.json(out);
  }));

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof HttpError ? err.status : err?.type === 'entity.parse.failed' ? 400 : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Internal server error: ' + (err?.message ?? 'unknown') : err.message });
  });
  return app;
}
