/**
 * Repeatable seed: wipes the PROFITPILOT collections and rebuilds them from data/company-data.json.
 *   npm run seed
 * Collections:
 *   meta            1 doc   company, fiscal year, month list
 *   scenario_rules  1 doc   reactsTo, order, lag, fyRule
 *   kpis            27 docs one KPI definition each (formula spec lives here)
 *   kpi_monthly     27x12   one doc per KPI per month. source='actual' (inputs from JSON) or 'baseline-calc' (engine)
 *   guardrails      4 docs
 *   scenario_runs / chat_history  written by the API at run time (cleared by the seed)
 */
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { mongoFromEnv } from '../db/mongo';
import { buildSeedDocs } from '../db/seedData';

const file = new URL('../../data/company-data.json', import.meta.url);
const raw = JSON.parse(readFileSync(file, 'utf8'));

async function main() {
  const p = mongoFromEnv();
  await p.connect();
  // @ts-expect-error reach the private db handle for the seed only
  const db = p.db;

  for (const c of ['meta', 'scenario_rules', 'kpis', 'kpi_monthly', 'guardrails', 'scenario_runs', 'chat_history'])
    await db.collection(c).deleteMany({});

  const docs = buildSeedDocs(raw);
  await db.collection('meta').insertOne(docs.meta as any);
  await db.collection('scenario_rules').insertOne(docs.rules as any);
  await db.collection('guardrails').insertMany(docs.guardrails);
  await db.collection('kpis').insertMany(docs.kpis);   // definitions only; monthly values live in kpi_monthly
  await db.collection('kpi_monthly').insertMany(docs.monthly);
  const monthly = docs.monthly;
  const base = { fy: { net_profit: docs.baselineNetProfit } };

  await db.collection('kpi_monthly').createIndex({ kpiId: 1, monthIndex: 1 }, { unique: true });
  await db.collection('kpis').createIndex({ id: 1 }, { unique: true });
  await db.collection('chat_history').createIndex({ sessionId: 1, createdAt: 1 });

  console.log(`Seeded: ${raw.kpis.length} KPIs, ${monthly.length} monthly rows, ${raw.guardrails.length} guardrails.`);
  console.log(`Baseline net profit from engine: ${base.fy.net_profit.toFixed(2)} (expected 1657.11)`);
  process.exit(0);
}
main().catch((e) => { console.error('Seed failed:', e.message); process.exit(1); });
