export type Ref = { kpi: string; lag?: number; sign?: number } | { const: number };

export interface KpiDef {
  id: string;
  label: string;
  kind: 'input' | 'formula';
  unit: string;
  goodWhen: 'up' | 'down' | 'neutral';
  fy: 'sum' | 'last' | 'mean' | 'recompute';
  lever?: boolean;
  prior?: number;
  actuals?: number[];
  integer?: boolean;
  max?: number;
  min?: number;
  effectiveFromMonth?: number;
  // formula fields
  op?: 'ratio' | 'product' | 'sum' | 'step' | 'ytd_tax';
  scale?: number;
  num?: { kpi: string; lag?: number };
  den?: { kpi: string; lag?: number };
  factors?: Ref[];
  inputs?: { kpi: string; lag?: number; sign: number }[];
  on?: { kpi: string };
  inclusive?: boolean;
  steps?: { upTo: number | null; value: number }[];
  base?: string;
  rate?: number;
}

export interface ScenarioRules {
  reactsTo: { source: string; target: string; elasticity: number }[];
  order: string[];
  fyRule: Record<string, string>;
}

export interface GuardrailDef {
  id: string;
  label: string;
  kpi: string;
  scope: 'year' | 'every_month';
  min?: number;
  max?: number;
}

export interface Dataset {
  company: string;
  fiscalYear: string;
  months: string[];
  kpis: KpiDef[];
  scenarioRules: ScenarioRules;
  guardrails: GuardrailDef[];
}

/** slider values are fractions: 0.05 = +5% */
export type Levers = Partial<Record<string, number>>;

export interface SimResult {
  levers: Levers;
  monthly: Record<string, number[]>;
  fy: Record<string, number>;
}

export interface GuardrailStatus {
  id: string;
  label: string;
  kpi: string;
  scope: 'year' | 'every_month';
  limit: number;
  limitType: 'min' | 'max';
  actual: number; // year value, or the worst month
  worstMonth?: string;
  headroom: number; // >= 0 passes
  passed: boolean;
  violations: { month: string; value: number }[];
  explanation: string;
}
