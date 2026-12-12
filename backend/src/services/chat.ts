import { simulate } from '../engine/engine';
import { LEVERS, validateLevers } from '../engine/levers';
import type { Dataset, GuardrailStatus, Levers } from '../engine/types';
import { explain } from './explain';
import { llmComplete, type LlmConfig } from './llm';
import { parseIntent, type Change, type ParsedIntent } from './intent';
import { optimize } from './optimizer';
import { leverImpact, priceSweep } from './sensitivity';
import { runScenario, summarize, type Summary } from './scenario';

export interface ChatRequest { message: string; levers?: Levers; history?: { role: 'user' | 'assistant'; content: string }[] }
export interface ChatResponse {
  reply: string;
  intent: string;
  /** the scenario AFTER this message (the UI should adopt it) */
  levers: Levers;
  scenarioChanged: boolean;
  cards: Card[];
  warnings: string[];
  needsClarification: boolean;
  engine: { parser: 'llm' | 'rules'; narrator: 'llm' | 'template' };
}
export type Card =
  | { type: 'metrics'; rows: { label: string; unit: string; baseline: number; scenario: number; delta: number }[] }
  | { type: 'guardrails'; items: { id: string; label: string; passed: boolean; explanation: string; headroom: number }[] }
  | { type: 'strategies'; items: { id: string; name: string; feasible: boolean; changes: { label: string; pct: number }[]; netProfit: number; subscribers: number; guardrailsPass: boolean; levers: Levers }[] }
  | { type: 'impact'; items: { label: string; up: number; down: number }[] }
  | { type: 'bridge'; items: { label: string; value: number }[] };

const money = (x: number) => `$${x.toLocaleString('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}K`;
const signedMoney = (x: number) => `${x >= 0 ? '+' : '−'}${money(Math.abs(x))}`;
const n0 = (x: number) => Math.round(x).toLocaleString('en-US');
const label = (id: string) => LEVERS.find((l) => l.id === id)?.label ?? id;
const pctTxt = (f: number) => `${f >= 0 ? '+' : '−'}${Math.abs(f * 100).toFixed(1).replace(/\.0$/, '')}%`;

const METRICS: [string, string][] = [
  ['total_revenue', 'Total revenue'], ['total_expenses', 'Total expenses'], ['profit_before_tax', 'Profit before tax'],
  ['tax', 'Tax'], ['net_profit', 'Net profit'], ['net_margin_pct', 'Net margin'], ['closing_subscribers', 'Year-end subscribers'],
];
const UNIT: Record<string, string> = { net_margin_pct: 'pct', closing_subscribers: 'count' };

function metricsCard(b: Summary, s: Summary): Card {
  return { type: 'metrics', rows: METRICS.map(([k, l]) => ({ label: l, unit: UNIT[k] ?? 'usd_k', baseline: b[k], scenario: s[k], delta: s[k] - b[k] })) };
}
const guardCard = (g: GuardrailStatus[]): Card => ({ type: 'guardrails', items: g.map((x) => ({ id: x.id, label: x.label, passed: x.passed, explanation: x.explanation, headroom: x.headroom })) });
const guardText = (g: GuardrailStatus[]) => {
  const bad = g.filter((x) => !x.passed);
  return bad.length === 0 ? 'All four guardrails pass.' : `Guardrail(s) violated: ${bad.map((x) => `${x.label} — ${x.explanation}`).join(' ')}`;
};
const leversText = (lv: Levers) => {
  const e = Object.entries(lv).filter(([, v]) => v);
  return e.length ? e.map(([k, v]) => `${label(k)} ${pctTxt(v as number)}`).join(', ') : 'no changes (baseline)';
};

function applyChanges(ds: Dataset, current: Levers, changes: Change[], mode: 'add' | 'set'): Levers {
  const baseSim = simulate(ds, {});
  const next: Levers = { ...current };
  const notes: string[] = [];
  for (const c of changes) {
    let f = c.unit === 'pct' ? c.value / 100 : 0;
    if (c.unit === 'count') {
      // "hire N people": convert to a % of today's average headcount of that group (see ASSUMPTIONS A10)
      const avg = baseSim.monthly[c.lever].reduce((a, b) => a + b, 0) / baseSim.monthly[c.lever].length;
      f = Math.round((c.value / avg) * 10000) / 10000;
      notes.push(`${c.value >= 0 ? '+' : ''}${c.value} people ≈ ${(f * 100).toFixed(1)}% of average headcount`);
    }
    const old = next[c.lever] ?? 0;
    next[c.lever] = mode === 'set' ? f : Math.round(((1 + old) * (1 + f) - 1) * 10000) / 10000;
  }
  return next;
}

/** Reject any LLM wording that contains a number (>= 100) not present in the verified facts. */
function numbersAreVerified(text: string, facts: unknown): boolean {
  const allowed: number[] = [];
  JSON.stringify(facts, (_, v) => { if (typeof v === 'number') allowed.push(v); return v; });
  const found = (text.match(/\d[\d,]*\.?\d*/g) ?? []).map((s) => parseFloat(s.replace(/,/g, ''))).filter((x) => x >= 100);
  return found.every((x) => allowed.some((a) => Math.abs(Math.abs(a) - x) <= Math.max(0.6, Math.abs(x) * 0.006)));
}

const NARRATOR = `You are "CFO Assistant". Explain the VERIFIED results in FACTS to a CFO in plain, confident English, max 110 words.
Hard rules: use ONLY numbers that appear in FACTS (you may round). Never calculate, estimate or invent figures, formulas, guardrail results or recommendations beyond FACTS. Mention any violated guardrail clearly. No markdown tables.`;

export async function handleChat(ds: Dataset, req: ChatRequest, llm: LlmConfig): Promise<ChatResponse> {
  const message = (req.message ?? '').toString().trim().slice(0, 600);
  if (!message) throw new Error('message is required');
  const current = validateLevers(req.levers ?? {});
  const history = req.history ?? [];
  const parsed: ParsedIntent = await parseIntent(message, history, llm);

  const res: ChatResponse = {
    reply: '', intent: parsed.intent, levers: current, scenarioChanged: false, cards: [], warnings: [],
    needsClarification: false, engine: { parser: parsed.source, narrator: 'template' },
  };
  let facts: unknown = {};
  let text = '';

  switch (parsed.intent) {
    case 'whatif': {
      const proposed = applyChanges(ds, current, parsed.changes, parsed.mode);
      let valid: Levers;
      try { valid = validateLevers(proposed); } catch (e: any) {
        res.needsClarification = true; res.intent = 'clarify';
        res.reply = `I can't apply that: ${e.message}. Please give a value inside the allowed range.`;
        return res;
      }
      const run = runScenario(ds, valid);
      res.levers = valid; res.scenarioChanged = true;
      res.cards = [metricsCard(run.baseline, run.scenario), guardCard(run.guardrails)];
      const better = run.delta.net_profit >= 0;
      const stacked = Object.keys(current).length > 0 && parsed.mode === 'add' ? 'Applied on top of your current scenario. ' : '';
      text = `${stacked}Scenario: ${leversText(valid)}. Net profit would be ${money(run.scenario.net_profit)} (${signedMoney(run.delta.net_profit)} vs baseline ${money(run.baseline.net_profit)}), so you are ${better ? 'better' : 'worse'} off on profit. ` +
        `Revenue ${signedMoney(run.delta.total_revenue)}, expenses ${signedMoney(run.delta.total_expenses)}, year-end subscribers ${n0(run.scenario.closing_subscribers)} (${run.delta.closing_subscribers >= 0 ? '+' : ''}${n0(run.delta.closing_subscribers)}), net margin ${run.scenario.net_margin_pct.toFixed(2)}%. ${guardText(run.guardrails)}`;
      facts = { scenario: leversText(valid), baseline: run.baseline, result: run.scenario, delta: run.delta, guardrails: run.guardrails.map((g) => ({ label: g.label, passed: g.passed, explanation: g.explanation })) };
      break;
    }
    case 'compare_baseline': {
      const run = runScenario(ds, current);
      res.cards = [metricsCard(run.baseline, run.scenario), guardCard(run.guardrails)];
      text = Object.keys(current).length === 0
        ? 'Your current scenario has no changes, so it equals the baseline. Net profit is ' + money(run.baseline.net_profit) + '. Try a what-if first, e.g. "increase price by 5%".'
        : `Current scenario (${leversText(current)}) vs baseline: net profit ${money(run.scenario.net_profit)} vs ${money(run.baseline.net_profit)} (${signedMoney(run.delta.net_profit)}), revenue ${signedMoney(run.delta.total_revenue)}, expenses ${signedMoney(run.delta.total_expenses)}, year-end subscribers ${n0(run.scenario.closing_subscribers)} vs ${n0(run.baseline.closing_subscribers)}. ${guardText(run.guardrails)}`;
      facts = { scenario: leversText(current), baseline: run.baseline, result: run.scenario, delta: run.delta, guardrails: run.guardrails.map((g) => ({ label: g.label, passed: g.passed, explanation: g.explanation })) };
      break;
    }
    case 'explain_change': {
      if (!Object.keys(current).length) {
        res.needsClarification = true;
        res.reply = 'There is nothing to explain yet: your current scenario equals the baseline. Apply a change first (for example "reduce marketing by 20%") and I will explain what moved profit.';
        return res;
      }
      const ex = explain(ds, current);
      res.cards = [{ type: 'bridge', items: ex.bridge }];
      const top = [...ex.bridge].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 3);
      text = `${ex.headline} Biggest movers: ${top.map((t) => `${t.label} ${signedMoney(t.value)}`).join(', ')}. ` +
        ex.chains.map((c) => `${c.title}: ${c.steps.slice(0, 3).join('; ')}.`).join(' ');
      facts = { headline: ex.headline, bridge: ex.bridge, isolated: ex.isolated, chains: ex.chains };
      break;
    }
    case 'lever_importance': {
      const t = leverImpact(ds, current, 0.1);
      res.cards = [{ type: 'impact', items: t.map((x) => ({ label: x.label, up: x.up, down: x.down })) }];
      text = `Ranking by net-profit swing for a ±10% move on each lever (one at a time, around your current scenario): ` +
        t.slice(0, 4).map((x, i) => `${i + 1}. ${x.label} (+10% → ${signedMoney(x.up)}, −10% → ${signedMoney(x.down)})`).join('; ') + '.';
      facts = { ranking: t.map((x) => ({ lever: x.label, plus10: x.up, minus10: x.down })) };
      break;
    }
    case 'guardrails': {
      const run = runScenario(ds, current);
      res.cards = [guardCard(run.guardrails)];
      text = `For ${leversText(current)}: ${guardText(run.guardrails)}`;
      facts = { scenario: leversText(current), guardrails: run.guardrails.map((g) => ({ label: g.label, passed: g.passed, explanation: g.explanation, headroom: g.headroom })) };
      break;
    }
    case 'price_limit': {
      const { arpu: _drop, ...rest } = current;
      const sw = priceSweep(ds, rest, -10, 40, 1);
      let safeMax = 0;
      for (const p of sw.points.filter((p) => p.pricePct >= 0)) { if (p.guardrailsPass) safeMax = p.pricePct; else break; }
      const pk = sw.peakNetProfit!, nc = sw.noChange;
      text = `Profit peaks at a ${pk.pricePct}% price increase (${money(pk.netProfit)} vs ${money(nc.netProfit)} with no change), then falls as churn rises with price^4. ` +
        `But the year-end subscriber guardrail (≥ 3,900) limits a safe increase to about ${safeMax}%. ` +
        (sw.breakEvenPricePct ? `Beyond roughly ${sw.breakEvenPricePct}% the extra price earns you less than not raising it at all.` : '');
      facts = { peakPricePct: pk.pricePct, peakNetProfit: pk.netProfit, noChangeNetProfit: nc.netProfit, safeMaxPct: safeMax, breakEvenPct: sw.breakEvenPricePct };
      break;
    }
    case 'target_profit':
    case 'max_profit': {
      const target = parsed.targetNetProfit ?? 1700;
      const out = optimize(ds, { targetNetProfit: target });
      const list = out.strategies.filter((s) => s.feasible);
      res.cards = [{ type: 'strategies', items: list.map((s) => ({ id: s.id, name: s.name, feasible: s.feasible, changes: s.changes.map((c) => ({ label: c.label, pct: c.pct })), netProfit: s.summary.net_profit, subscribers: s.summary.closing_subscribers, guardrailsPass: s.guardrails.every((g) => g.passed), levers: s.levers })) }];
      const ranked = parsed.intent === 'max_profit' ? [...list].sort((a, b) => b.summary.net_profit - a.summary.net_profit) : list;
      text = list.length === 0
        ? `I could not find a plan reaching ${money(target)} while keeping every guardrail within the allowed lever ranges.`
        : `${parsed.intent === 'max_profit' ? 'Best guardrail-safe strategies' : `Ways to reach ${money(target)}`} (each re-checked by the simulation engine): ` +
          ranked.slice(0, 3).map((s) => `${s.name}: ${s.changes.map((c) => `${c.label} ${c.pct >= 0 ? '+' : ''}${c.pct.toFixed(0)}%`).join(', ')} → net profit ${money(s.summary.net_profit)}, subscribers ${n0(s.summary.closing_subscribers)}`).join(' | ') + '. Click "Apply" on a card to load it.';
      facts = { target, baselineNetProfit: out.baselineNetProfit, strategies: ranked.slice(0, 3).map((s) => ({ name: s.name, changes: s.changes, netProfit: s.summary.net_profit, subscribers: s.summary.closing_subscribers })) };
      break;
    }
    case 'kpi': {
      const k = ds.kpis.find((x) => x.id === parsed.kpi);
      if (!k) { res.needsClarification = true; res.reply = 'Which KPI do you mean? For example: net profit, total revenue, year-end subscribers, churn, net margin.'; return res; }
      const b = simulate(ds, {}), s = simulate(ds, current);
      const fmt = (x: number) => (k.unit === 'usd_k' ? money(x) : k.unit === 'pct' ? `${x.toFixed(2)}%` : k.unit === 'usd' ? `$${x.toFixed(2)}` : n0(x));
      text = `${k.label} (full year, ${k.fy === 'sum' ? 'total' : k.fy === 'last' ? 'year-end' : k.fy === 'mean' ? 'average' : 'recomputed from FY totals'}): ${fmt(s.fy[k.id])}` + (Object.keys(current).length ? ` in your current scenario vs ${fmt(b.fy[k.id])} baseline.` : ' (baseline).');
      facts = { kpi: k.label, scenario: s.fy[k.id], baseline: b.fy[k.id] };
      break;
    }
    case 'reset':
      res.levers = {}; res.scenarioChanged = true;
      res.reply = 'Scenario reset to the baseline plan.';
      return res;
    default:
      res.needsClarification = true;
      res.reply = parsed.clarification || 'Could you rephrase? For example: "increase price by 5%", "hire 5 billable employees", "which guardrail is violated?" or "how can I reach $1,700K?"';
      return res;
  }

  res.reply = text;
  const narrated = await llmComplete(llm, NARRATOR, `FACTS:\n${JSON.stringify(facts)}\n\nUser question: ${message}`, false);
  if (narrated && numbersAreVerified(narrated, { facts, text })) { res.reply = narrated.trim(); res.engine.narrator = 'llm'; }
  if (narrated && res.engine.narrator === 'template') res.warnings.push('AI wording contained an unverified number, so the verified template answer is shown.');
  return res;
}

export { summarize };
