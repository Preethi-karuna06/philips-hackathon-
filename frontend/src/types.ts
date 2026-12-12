export type Levers = Record<string, number>;
export interface LeverMeta { id: string; label: string; group: string; min: number; max: number; step: number; unit: string; baselineFY: number; effectiveFromMonth: number; optimizable: boolean }
export type Summary = Record<string, number>;
export interface Guardrail { id: string; label: string; passed: boolean; explanation: string; headroom: number; actual: number; limit: number; limitType: 'min' | 'max'; worstMonth?: string; violations: { month: string; value: number }[]; scope: string; kpi: string }
export interface LeverRow { id: string; label: string; unit: string; sliderPct: number; current: number; scenario: number; absChange: number; pctChange: number; netProfitImpact: number; basis: string }
export interface Explanation { bridge: { label: string; value: number }[]; isolated: { lever: string; label: string; netProfitImpact: number }[]; interaction: number; chains: { lever: string; title: string; steps: string[] }[]; headline: string }
export interface SimResponse {
  levers: Levers; baseline: Summary; scenario: Summary; delta: Summary; guardrails: Guardrail[];
  leverTable: LeverRow[]; explanation: Explanation;
  series: { months: string[]; baseline: Record<string, number[]>; scenario: Record<string, number[]> };
  monthlyTable: { month: string; revenue: number; expenses: number; pbt: number; netProfit: number }[];
}
export interface PricePoint { pricePct: number; arpu: number; churnPct: number; closingSubscribers: number; productRevenue: number; totalRevenue: number; netProfit: number; netMarginPct: number; guardrailsPass: boolean; failed: string[] }
export interface SensitivityResponse { points: PricePoint[]; noChange: PricePoint; peakNetProfit: PricePoint | null; peakProductRevenue: PricePoint | null; bestFeasible: PricePoint | null; profitableRanges: { fromPct: number; toPct: number }[]; breakEvenPricePct: number | null; note: string }
export interface Strategy { id: string; name: string; description: string; feasible: boolean; levers: Levers; changes: { lever: string; label: string; pct: number }[]; summary: Summary; delta: Summary; guardrails: Guardrail[]; tradeoffs: { revenueDelta: number; expenseDelta: number; headcountDelta: number; subscribersDelta: number; netMarginPct: number }; note?: string }
export interface OptimizeResponse { targetNetProfit: number; baselineNetProfit: number; targetReachable: boolean; maxSafeNetProfit: number | null; strategies: Strategy[]; method: string }
export type Card =
  | { type: 'metrics'; rows: { label: string; unit: string; baseline: number; scenario: number; delta: number }[] }
  | { type: 'guardrails'; items: { id: string; label: string; passed: boolean; explanation: string; headroom: number }[] }
  | { type: 'strategies'; items: { id: string; name: string; feasible: boolean; changes: { label: string; pct: number }[]; netProfit: number; subscribers: number; guardrailsPass: boolean; levers: Levers }[] }
  | { type: 'impact'; items: { label: string; up: number; down: number }[] }
  | { type: 'bridge'; items: { label: string; value: number }[] };
export interface ChatResponse { reply: string; intent: string; levers: Levers; scenarioChanged: boolean; cards: Card[]; warnings: string[]; needsClarification: boolean; engine: { parser: string; narrator: string } }
