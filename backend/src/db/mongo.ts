import { MongoClient, type Db } from 'mongodb';
import type { Dataset, KpiDef } from '../engine/types';

export interface DataProvider {
  getDataset(): Promise<Dataset>;
  getKpiMonthly(id: string): Promise<{ month: string; monthIndex: number; value: number; source: string }[]>;
  saveRun(doc: Record<string, unknown>): Promise<void>;
  saveChat(doc: Record<string, unknown>): Promise<void>;
  ping(): Promise<boolean>;
}

/** MongoDB-backed provider. Rebuilds the Dataset object from the collections created by the seed script. */
export class MongoProvider implements DataProvider {
  private client: MongoClient;
  private db!: Db;
  private cache?: Dataset;

  constructor(private uri: string, private dbName: string) {
    this.client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
  }

  async connect() {
    await this.client.connect();
    this.db = this.client.db(this.dbName);
  }

  async ping() {
    try { await this.db.command({ ping: 1 }); return true; } catch { return false; }
  }

  async getDataset(): Promise<Dataset> {
    if (this.cache) return this.cache;
    const [meta, rules, kpis, guardrails, actuals] = await Promise.all([
      this.db.collection('meta').findOne({ _id: 'company' as any }),
      this.db.collection('scenario_rules').findOne({ _id: 'rules' as any }),
      this.db.collection('kpis').find({}).sort({ order: 1 }).toArray(),
      this.db.collection('guardrails').find({}).sort({ order: 1 }).toArray(),
      this.db.collection('kpi_monthly').find({ source: 'actual' }).sort({ monthIndex: 1 }).toArray(),
    ]);
    if (!meta || !rules || kpis.length === 0) throw new Error('Database is empty. Run "npm run seed" first.');
    const byKpi = new Map<string, number[]>();
    for (const a of actuals) {
      const arr = byKpi.get(a.kpiId) ?? [];
      arr[a.monthIndex - 1] = a.value;
      byKpi.set(a.kpiId, arr);
    }
    const strip = ({ _id, order, ...rest }: any) => rest;
    const stripId = ({ _id, ...rest }: any) => rest; // scenarioRules has its OWN field called "order" - keep it
    this.cache = {
      company: meta.company, fiscalYear: meta.fiscalYear, months: meta.months,
      scenarioRules: stripId(rules),
      guardrails: guardrails.map(strip),
      kpis: kpis.map((k) => {
        const def = strip(k) as KpiDef;
        if (def.kind === 'input') def.actuals = byKpi.get(def.id);
        return def;
      }),
    };
    return this.cache;
  }

  async getKpiMonthly(id: string) {
    const rows = await this.db.collection('kpi_monthly').find({ kpiId: id }).sort({ monthIndex: 1 }).toArray();
    return rows.map((r) => ({ month: r.month, monthIndex: r.monthIndex, value: r.value, source: r.source }));
  }

  async saveRun(doc: Record<string, unknown>) {
    await this.db.collection('scenario_runs').insertOne({ ...doc, createdAt: new Date() }).catch(() => {});
  }
  async saveChat(doc: Record<string, unknown>) {
    await this.db.collection('chat_history').insertOne({ ...doc, createdAt: new Date() }).catch(() => {});
  }
}

export function mongoFromEnv() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set. Copy backend/.env.example to backend/.env');
  return new MongoProvider(uri, process.env.MONGODB_DB || 'profitpilot');
}

export { MongoClient };
