import { RotateCcw, Zap } from 'lucide-react';
import type { LeverMeta, Levers } from '../types';
import { byUnit } from '../format';

const BOARD: Levers = { arpu: 0.08, marketing_spend: -0.2, ctc_per_head: 0.05 };

export function LeverPanel({ metas, levers, onChange }: { metas: LeverMeta[]; levers: Levers; onChange: (l: Levers) => void }) {
  const set = (id: string, v: number) => {
    const next = { ...levers };
    if (Math.abs(v) < 1e-9) delete next[id]; else next[id] = Math.round(v * 10000) / 10000;
    onChange(next);
  };
  const groups = ['Subscription', 'Projects', 'People'];
  const active = Object.keys(levers).length;
  return (
    <aside className="levers">
      <div className="levers-h">
        <h2>Scenario builder</h2>
        <div className="row">
          <button className="btn small ghost" title="Board question: price +8%, marketing −20%, salary +5%" onClick={() => onChange(BOARD)}><Zap size={14} /> Board case</button>
          <button className="btn small ghost" onClick={() => onChange({})} disabled={!active}><RotateCcw size={14} /> Reset</button>
        </div>
      </div>
      {groups.map((g) => (
        <div key={g} className="lever-group">
          <h4>{g}</h4>
          {metas.filter((m) => m.group === g).map((m) => {
            const v = levers[m.id] ?? 0;
            const scen = m.unit === 'count' ? Math.round(m.baselineFY * (1 + v)) : m.baselineFY * (1 + v);
            return (
              <div key={m.id} className={`lever ${v ? 'on' : ''}`}>
                <div className="lever-top">
                  <label htmlFor={m.id}>{m.label}</label>
                  <div className="num">
                    <input type="number" step={1} value={Math.round(v * 1000) / 10} min={m.min * 100} max={m.max * 100}
                      onChange={(e) => { const n = parseFloat(e.target.value); if (Number.isFinite(n)) set(m.id, Math.max(m.min, Math.min(m.max, n / 100))); }} />%
                  </div>
                </div>
                <input id={m.id} type="range" min={m.min * 100} max={m.max * 100} step={m.step * 100} value={v * 100}
                  onChange={(e) => set(m.id, parseFloat(e.target.value) / 100)} />
                <div className="lever-sub"><span>{m.id === 'marketing_spend' ? 'FY total' : m.unit === 'count' ? 'year-end' : 'FY avg'} {byUnit(m.unit, m.baselineFY)}</span>
                  <span className={v ? 'strong' : ''}>→ {byUnit(m.unit, scen)}</span></div>
                {m.effectiveFromMonth > 1 && <div className="note">applies from month {m.effectiveFromMonth} (October)</div>}
              </div>
            );
          })}
        </div>
      ))}
    </aside>
  );
}
