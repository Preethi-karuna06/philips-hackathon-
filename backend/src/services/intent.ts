import { LEVERS } from '../engine/levers';
import { llmComplete, type LlmConfig } from './llm';

export type Intent =
  | 'whatif' | 'compare_baseline' | 'explain_change' | 'lever_importance' | 'target_profit'
  | 'max_profit' | 'guardrails' | 'kpi' | 'price_limit' | 'reset' | 'clarify';

export interface Change { lever: string; value: number; unit: 'pct' | 'count' }
export interface ParsedIntent {
  intent: Intent;
  changes: Change[];
  mode: 'add' | 'set';
  targetNetProfit?: number;
  kpi?: string;
  clarification?: string;
  source: 'llm' | 'rules';
}

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20 };

const LEVER_PATTERNS: [string, RegExp][] = [
  ['nonbillable_heads', /non[-\s]?billable|support staff|overhead (staff|people|employees)/],
  ['billable_heads', /billable|developers?|consultants?|hire|hiring|headcount|employees|people/],
  ['utilization_pct', /utili[sz]ation/],
  ['rate_per_hour', /(billing|hourly|project)\s*rate|rate per hour|\brate\b/],
  ['ctc_per_head', /salar|ctc|raise|pay\b|wages?/],
  ['marketing_spend', /marketing|ad spend|advertis/],
  ['churn_pct', /churn|retention/],
  ['arpu', /price|pricing|arpu|subscription (fee|cost)|per subscriber/],
];

const KPI_SYNONYMS: [string, RegExp][] = [
  ['net_profit', /net profit|bottom line/], ['net_margin_pct', /margin/], ['profit_before_tax', /profit before tax|pbt/],
  ['total_revenue', /total revenue|revenue/], ['total_expenses', /expenses|costs?\b/], ['tax', /\btax\b/],
  ['closing_subscribers', /subscribers|customers/], ['churn_pct', /churn/], ['product_revenue', /product revenue/],
  ['service_revenue', /service revenue|project revenue/], ['salaries', /salaries/], ['hosting', /hosting/],
  ['billable_hours', /billable hours/], ['utilization_pct', /utili[sz]ation/], ['cac', /cac|acquisition cost|cost to acquire/],
];

const num = (s: string) => { const w = WORDS[s.toLowerCase()]; return w ?? parseFloat(s.replace(/,/g, '')); };

/** Deterministic parser: used when no LLM key is set, or when the LLM output is invalid. */
export function parseWithRules(message: string): ParsedIntent {
  const m = message.toLowerCase().replace(/\$/g, '$ ');
  const base = { changes: [] as Change[], mode: 'add' as const, source: 'rules' as const };

  if (/\b(reset|clear|start over|back to baseline)\b/.test(m)) return { ...base, intent: 'reset' };
  if (/(how far|up to what|maximum price|max price|price limit|optimal price|best price)/.test(m)) return { ...base, intent: 'price_limit' };
  if (/(which (business )?lever|biggest effect|most (impact|effect)|most sensitive|what matters most)/.test(m)) return { ...base, intent: 'lever_importance' };
  if (/which strategy|best strategy|highest profit|maximi[sz]e profit|max profit/.test(m)) return { ...base, intent: 'max_profit' };
  if (/(guardrail|violat|breach|within (the )?limits?|bank)/.test(m) && !/(increase|reduce|decrease|raise|cut|hire)/.test(m)) return { ...base, intent: 'guardrails' };
  if (/compare/.test(m) && /baseline|current|original/.test(m)) return { ...base, intent: 'compare_baseline' };
  if (/\bwhy\b/.test(m) && /(profit|revenue|expenses|subscribers|decrease|drop|fall|changed|increase)/.test(m)) return { ...base, intent: 'explain_change' };

  const tgt = m.match(/(?:reach|achieve|hit|get to|target(?:ing)?|make)\D{0,25}\$?\s*([\d,.]+)\s*(k|m)?/);
  if (/(reach|achieve|hit|target|get to)/.test(m) && tgt && !/(increase|reduce|decrease)/.test(m.replace(/reach|achieve/g, ''))) {
    let v = num(tgt[1]); if (tgt[2] === 'm') v *= 1000; else if (!tgt[2] && v > 100000) v /= 1000;
    return { ...base, intent: 'target_profit', targetNetProfit: v };
  }

  // lever changes: split into clauses and look for direction + number + lever
  const clauses = m.split(/,|;|\band\b|\bthen\b|\bbut\b|\balso\b/);
  const changes: Change[] = [];
  for (const raw of clauses) {
    const c = raw.trim();
    if (!c) continue;
    const lever = LEVER_PATTERNS.find(([, re]) => re.test(c))?.[0];
    if (!lever) continue;
    const dirNeg = /(decreas|reduc|cut|lower|drop|down|less|fewer|minus|fire|lay\s?off|trim|shrink)/.test(c) || /(^|\s)-\s*\d/.test(c);
    const dirPos = /(increas|rais|hike|up\b|more|extra|add|hire|grow|plus|higher|boost)/.test(c) || /\+\s*\d/.test(c);
    const pct = c.match(/(\d+(?:\.\d+)?)\s*(%|percent|pct)/);
    const cnt = c.match(/(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)\s+(?:more\s+|extra\s+|additional\s+|new\s+)?(?:billable|non[-\s]?billable|employees?|people|developers?|consultants?|heads?|staff)/);
    let value: number | undefined; let unit: Change['unit'] = 'pct';
    if (pct) value = parseFloat(pct[1]);
    else if (cnt && (lever === 'billable_heads' || lever === 'nonbillable_heads')) { value = num(cnt[1]); unit = 'count'; }
    else { const bare = c.match(/(\d+(?:\.\d+)?)/); if (bare) value = parseFloat(bare[1]); }
    if (value === undefined) continue;
    if (dirNeg && !dirPos) value = -value;
    else if (!dirNeg && !dirPos && !/\+\s*\d/.test(c)) {
      if (!/\bset\b|\bmake\b/.test(m)) continue; // no direction word: ambiguous, ask
    }
    changes.push({ lever, value, unit });
  }
  if (changes.length) {
    return { ...base, intent: 'whatif', changes, mode: /\b(set|make it|change .* to)\b/.test(m) ? 'set' : 'add' };
  }
  if (/(compare|versus|\bvs\b)/.test(m)) return { ...base, intent: 'compare_baseline' };
  for (const [id, re] of KPI_SYNONYMS) if (re.test(m) && /(what|how much|show|tell|current|is my|are my)/.test(m)) return { ...base, intent: 'kpi', kpi: id };
  if (/(profitable|better off|worth it)/.test(m)) return { ...base, intent: 'compare_baseline' };
  return { ...base, intent: 'clarify', clarification: 'I could not tell which lever or change you mean. Try something like "increase price by 5% and reduce marketing by 15%", "hire 5 more billable employees", or "how can I reach $1,700K net profit?"' };
}

const SYSTEM = `You convert a CFO's message into JSON for a financial what-if simulator. You do NOT calculate anything.
Return ONLY a JSON object:
{"intent": one of ["whatif","compare_baseline","explain_change","lever_importance","target_profit","max_profit","guardrails","kpi","price_limit","reset","clarify"],
 "changes": [{"lever": one of ${LEVERS.map((l) => `"${l.id}"`).join(',')}, "value": number, "unit": "pct" | "count"}],
 "mode": "add" | "set",
 "targetNetProfit": number in USD thousands (only for target_profit),
 "kpi": a KPI id (only for intent kpi),
 "clarification": a short question (only for intent clarify)}
Rules: pct values are signed percentages (reduce marketing by 15% => -15). "count" only for billable_heads / nonbillable_heads (hire five => +5, unit count). Salary/raise => ctc_per_head. Price/subscription price => arpu.
"mode":"add" (default) applies on top of the current scenario; "set" only if the user says set/make it X.
If the message is ambiguous or names no valid lever/amount for a what-if, use intent "clarify" with a question. Never invent numbers the user did not say.`;

export async function parseIntent(message: string, history: { role: string; content: string }[], cfg: LlmConfig): Promise<ParsedIntent> {
  const ctx = history.slice(-4).map((h) => `${h.role}: ${h.content}`).join('\n');
  const out = await llmComplete(cfg, SYSTEM, `${ctx ? `Recent conversation:\n${ctx}\n\n` : ''}User message: ${message}`, true);
  if (out) {
    try {
      const j = JSON.parse(out.replace(/```json|```/g, '').trim());
      const valid = ['whatif','compare_baseline','explain_change','lever_importance','target_profit','max_profit','guardrails','kpi','price_limit','reset','clarify'];
      if (valid.includes(j.intent)) {
        const changes: Change[] = (Array.isArray(j.changes) ? j.changes : [])
          .filter((c: any) => LEVERS.some((l) => l.id === c.lever) && typeof c.value === 'number' && Number.isFinite(c.value))
          .map((c: any) => ({ lever: c.lever, value: c.value, unit: c.unit === 'count' ? 'count' : 'pct' }));
        if (j.intent !== 'whatif' || changes.length) {
          return { intent: j.intent, changes, mode: j.mode === 'set' ? 'set' : 'add', targetNetProfit: typeof j.targetNetProfit === 'number' ? j.targetNetProfit : undefined, kpi: typeof j.kpi === 'string' ? j.kpi : undefined, clarification: j.clarification, source: 'llm' };
        }
      }
    } catch { /* fall through to rules */ }
  }
  return parseWithRules(message);
}
