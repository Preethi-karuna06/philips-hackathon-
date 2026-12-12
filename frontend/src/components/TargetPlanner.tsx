import { useState } from 'react';
import { CheckCircle2, ShieldAlert, Target } from 'lucide-react';
import { api } from '../api';
import type { Levers, OptimizeResponse } from '../types';
import { k, n0, pct, sk, sn0 } from '../format';
import { ErrorBox, Loading, Panel } from './ui';

export function TargetPlanner({ onApply }: { onApply: (l: Levers) => void }) {
  const [target, setTarget] = useState(1700);
  const [data, setData] = useState<OptimizeResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const run = () => { setLoading(true); setErr(''); api.optimize(target).then(setData).catch((e) => setErr(e.message)).finally(() => setLoading(false)); };

  return (
    <div className="stack">
      <Panel title="Target profit planner" hint="Searches combinations of levers, then re-validates every plan with the same engine and guardrails">
        <div className="row wrap">
          <label className="inline big-in">Net profit target <span>$</span><input type="number" value={target} onChange={(e) => setTarget(+e.target.value)} /><span>K</span></label>
          <button className="btn" onClick={run} disabled={loading || !(target > 0)}><Target size={16} /> Find strategies</button>
        </div>
        {err && <ErrorBox message={err} onRetry={run} />}
        {loading && <Loading text="Searching thousands of lever combinations…" />}
      </Panel>
      {data && !loading && (
        <>
          <div className={`banner ${data.targetReachable ? 'good' : 'bad'}`}>
            {data.targetReachable ? `${k(data.targetNetProfit, 0)} is reachable inside every guardrail. Baseline is ${k(data.baselineNetProfit)}.` : `${k(data.targetNetProfit, 0)} could not be reached inside the allowed ranges and guardrails.`}
            {data.maxSafeNetProfit != null && <> Highest guardrail-safe profit found (levers ±15%): <b>{k(data.maxSafeNetProfit)}</b>.</>}
          </div>
          <div className="strategies">
            {data.strategies.map((s) => (
              <div key={s.id} className={`strategy ${s.feasible ? '' : 'infeasible'}`}>
                <div className="strategy-h"><h3>{s.name}</h3>{s.guardrails.every((g) => g.passed) ? <span className="pill good"><CheckCircle2 size={14} /> within limits</span> : <span className="pill bad"><ShieldAlert size={14} /> breaks limits</span>}</div>
                <p className="muted small">{s.description}</p>
                {s.feasible ? (<>
                  <div className="chips">{s.changes.map((c) => <span key={c.lever} className="chip">{c.label} <b>{c.pct >= 0 ? '+' : '−'}{Math.abs(c.pct).toFixed(0)}%</b></span>)}</div>
                  <div className="big-num">{k(s.summary.net_profit)}<small> net profit ({sk(s.delta.net_profit)})</small></div>
                  <table className="mini-t"><tbody>
                    <tr><td>Revenue</td><td className="mono">{sk(s.tradeoffs.revenueDelta)}</td></tr>
                    <tr><td>Expenses</td><td className="mono">{sk(s.tradeoffs.expenseDelta)}</td></tr>
                    <tr><td>Headcount (year end)</td><td className="mono">{sn0(s.tradeoffs.headcountDelta)}</td></tr>
                    <tr><td>Subscribers (year end)</td><td className="mono">{n0(s.summary.closing_subscribers)} ({sn0(s.tradeoffs.subscribersDelta)})</td></tr>
                    <tr><td>Net margin</td><td className="mono">{pct(s.tradeoffs.netMarginPct)}</td></tr>
                  </tbody></table>
                  <button className="btn small" onClick={() => onApply(s.levers)}>Apply to scenario</button>
                </>) : <p className="bad">{s.note}</p>}
              </div>
            ))}
          </div>
          <p className="muted small">{data.method}</p>
        </>
      )}
    </div>
  );
}
