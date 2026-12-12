/** The eight adjustable levers and the ranges the UI/API accept (ASSUMPTION A9). */
export interface LeverConfig {
  id: string;
  label: string;
  group: 'Subscription' | 'Projects' | 'People';
  min: number; // fraction
  max: number; // fraction
  step: number;
  /** may the target-profit optimiser move this lever? (churn is an outcome, not a decision) */
  optimizable: boolean;
  /** relative "pain" per 1% move, used to prefer smaller / cheaper changes in the optimiser */
  effort: number;
}

export const LEVERS: LeverConfig[] = [
  { id: 'arpu', label: 'Subscription price (ARPU)', group: 'Subscription', min: -0.3, max: 0.5, step: 0.01, optimizable: true, effort: 1 },
  { id: 'marketing_spend', label: 'Marketing spend', group: 'Subscription', min: -0.5, max: 0.5, step: 0.01, optimizable: true, effort: 0.6 },
  { id: 'churn_pct', label: 'Monthly churn (direct)', group: 'Subscription', min: -0.5, max: 0.5, step: 0.01, optimizable: false, effort: 1.5 },
  { id: 'billable_heads', label: 'Billable headcount', group: 'People', min: -0.5, max: 0.5, step: 0.01, optimizable: true, effort: 1.2 },
  { id: 'nonbillable_heads', label: 'Non-billable headcount', group: 'People', min: -0.5, max: 0.5, step: 0.01, optimizable: true, effort: 1.2 },
  { id: 'ctc_per_head', label: 'Salary cost per head (from Oct)', group: 'People', min: -0.2, max: 0.3, step: 0.01, optimizable: true, effort: 1.5 },
  { id: 'utilization_pct', label: 'Utilisation', group: 'Projects', min: -0.3, max: 0.3, step: 0.01, optimizable: true, effort: 1 },
  { id: 'rate_per_hour', label: 'Project billing rate', group: 'Projects', min: -0.3, max: 0.5, step: 0.01, optimizable: true, effort: 1 },
];

export const LEVER_IDS = LEVERS.map((l) => l.id);

/** Validate + clean a levers object. Throws a readable error for unknown levers / out-of-range values. */
export function validateLevers(input: unknown): Record<string, number> {
  if (input === undefined || input === null) return {};
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('levers must be an object like {"arpu":0.08}');
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    const cfg = LEVERS.find((l) => l.id === k);
    if (!cfg) throw new Error(`Unknown lever "${k}". Valid levers: ${LEVER_IDS.join(', ')}`);
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Lever "${k}" must be a finite number (fraction, 0.05 = +5%)`);
    if (v < cfg.min - 1e-9 || v > cfg.max + 1e-9)
      throw new Error(`Lever "${k}" = ${(v * 100).toFixed(1)}% is outside the allowed range ${(cfg.min * 100).toFixed(0)}% to ${(cfg.max * 100).toFixed(0)}%`);
    if (v !== 0) out[k] = v;
  }
  return out;
}
