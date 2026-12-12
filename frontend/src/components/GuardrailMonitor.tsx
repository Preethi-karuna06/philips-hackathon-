import { CheckCircle2, ShieldAlert } from 'lucide-react';
import type { Guardrail } from '../types';
import { monthLabel } from '../format';
import { Panel } from './ui';

export function GuardrailMonitor({ guardrails }: { guardrails: Guardrail[] }) {
  const bad = guardrails.filter((g) => !g.passed).length;
  const fmt = (g: Guardrail, v: number) => (g.kpi === 'net_margin_pct' || g.kpi === 'utilization_pct' ? `${v.toFixed(1)}%` : g.kpi === 'profit_before_tax' ? `$${v.toFixed(1)}K` : Math.round(v).toLocaleString('en-US'));
  return (
    <Panel title="Guardrail monitor" hint="The bank's four limits, re-checked on every change"
      right={<span className={`pill ${bad ? 'bad' : 'good'}`}>{bad ? `${bad} violated` : 'All within limits'}</span>}>
      <div className="guards">
        {guardrails.map((g) => (
          <div key={g.id} className={`guard ${g.passed ? 'ok' : 'ko'}`}>
            <div className="guard-i">{g.passed ? <CheckCircle2 size={20} /> : <ShieldAlert size={20} />}</div>
            <div className="guard-b">
              <div className="guard-t">{g.label}</div>
              <div className="guard-m">
                <span><b>{fmt(g, g.actual)}</b> {g.scope === 'every_month' ? `worst month${g.worstMonth ? ` (${monthLabel(g.worstMonth)})` : ''}` : 'full year'}</span>
                <span>limit {g.limitType === 'min' ? '≥' : '≤'} {fmt(g, g.limit)}</span>
                <span className={g.passed ? 'good' : 'bad'}>headroom {g.headroom >= 0 ? '+' : '−'}{fmt(g, Math.abs(g.headroom))}</span>
              </div>
              {!g.passed && <div className="guard-x">{g.explanation}</div>}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}
