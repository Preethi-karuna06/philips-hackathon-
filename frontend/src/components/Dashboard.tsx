import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';
import type { Levers, SimResponse } from '../types';
import { byUnit, deltaByUnit, monthLabel, sk } from '../format';
import { KpiCards } from './KpiCards';
import { GuardrailMonitor } from './GuardrailMonitor';
import { Panel } from './ui';

const SERIES: [string, string, string][] = [
  ['net_profit', 'Net profit', 'usd_k'], ['profit_before_tax', 'Profit before tax', 'usd_k'], ['total_revenue', 'Total revenue', 'usd_k'],
  ['total_expenses', 'Total expenses', 'usd_k'], ['closing_subscribers', 'Subscribers', 'count'], ['churn_pct', 'Monthly churn', 'pct'],
  ['utilization_pct', 'Utilisation', 'pct'], ['total_heads', 'Headcount', 'count'],
];
const C = { ink: '#14213d', teal: '#0f766e', red: '#b42318', brass: '#a16207', grid: '#e4ddcf' };

export function Dashboard({ data, levers }: { data: SimResponse; levers: Levers }) {
  const [sel, setSel] = useState('net_profit');
  const [impact, setImpact] = useState<{ label: string; up: number; down: number }[]>([]);
  useEffect(() => { api.impact(levers).then(setImpact).catch(() => setImpact([])); }, [JSON.stringify(levers)]);

  const unit = SERIES.find((s) => s[0] === sel)![2];
  const chart = data.series.months.map((m, i) => ({ m: monthLabel(m), Baseline: data.series.baseline[sel][i], Scenario: data.series.scenario[sel][i] }));
  const ex = data.explanation;
  const bridge = [...ex.bridge, { label: 'Net profit change', value: data.delta.net_profit }];

  return (
    <div className="stack">
      <KpiCards baseline={data.baseline} scenario={data.scenario} delta={data.delta} />
      <div className="grid2">
        <Panel title="Month by month" hint="Baseline vs your scenario"
          right={<select value={sel} onChange={(e) => setSel(e.target.value)}>{SERIES.map((s) => <option key={s[0]} value={s[0]}>{s[1]}</option>)}</select>}>
          <ResponsiveContainer width="100%" height={280}>
            <ComposedChart data={chart} margin={{ left: 0, right: 12, top: 8 }}>
              <CartesianGrid stroke={C.grid} vertical={false} />
              <XAxis dataKey="m" tick={{ fontSize: 12 }} /><YAxis tick={{ fontSize: 12 }} width={56} domain={['auto', 'auto']} />
              <Tooltip formatter={(v: number) => byUnit(unit, v)} /><Legend />
              {sel === 'profit_before_tax' && <ReferenceLine y={0} stroke={C.red} strokeDasharray="4 4" />}
              <Line type="monotone" dataKey="Baseline" stroke="#8b8574" strokeWidth={2} dot={false} strokeDasharray="5 4" />
              <Line type="monotone" dataKey="Scenario" stroke={C.teal} strokeWidth={3} dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </Panel>
        <GuardrailMonitor guardrails={data.guardrails} />
      </div>

      <div className="grid2">
        <Panel title="Why did profit move?" hint="Every P&L line's effect on net profit (all from the engine)">
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={bridge} layout="vertical" margin={{ left: 20, right: 24 }}>
              <CartesianGrid stroke={C.grid} horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 12 }} /><YAxis type="category" dataKey="label" width={120} tick={{ fontSize: 12 }} />
              <Tooltip formatter={(v: number) => sk(v)} /><ReferenceLine x={0} stroke={C.ink} />
              <Bar dataKey="value">{bridge.map((b, i) => <Cell key={i} fill={i === bridge.length - 1 ? C.ink : b.value >= 0 ? C.teal : C.red} />)}</Bar>
            </BarChart>
          </ResponsiveContainer>
        </Panel>
        <Panel title="Cause and effect" hint={ex.headline}>
          {ex.chains.length === 0 ? <p className="muted">Move a lever to see the chain of effects, e.g. price → churn → subscribers → revenue.</p> : (
            <div className="chains">
              {ex.chains.map((c) => (
                <div key={c.lever} className="chain"><b>{c.title}</b><ol>{c.steps.map((s, i) => <li key={i}>{s}</li>)}</ol></div>
              ))}
              {ex.isolated.length > 1 && (
                <p className="muted small">Each lever alone: {ex.isolated.map((i) => `${i.label} ${sk(i.netProfitImpact)}`).join(' · ')}. Interaction between levers: {sk(ex.interaction)}.</p>
              )}
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Lever detail" hint="Current vs scenario; profit impact is each lever moved on its own">
        <div className="scroll"><table>
          <thead><tr><th>Lever</th><th>Slider</th><th>Current</th><th>Scenario</th><th>Change</th><th>% change</th><th>Net profit impact</th></tr></thead>
          <tbody>{data.leverTable.map((r) => (
            <tr key={r.id} className={r.sliderPct ? 'hl' : ''}>
              <td>{r.label}<small> · {r.basis}</small></td><td className="mono">{r.sliderPct ? `${r.sliderPct > 0 ? '+' : ''}${r.sliderPct.toFixed(1)}%` : '—'}</td>
              <td className="mono">{byUnit(r.unit, r.current)}</td><td className="mono">{byUnit(r.unit, r.scenario)}</td>
              <td className="mono">{deltaByUnit(r.unit, r.absChange)}</td><td className="mono">{r.pctChange.toFixed(1)}%</td>
              <td className={`mono ${r.netProfitImpact > 0 ? 'good' : r.netProfitImpact < 0 ? 'bad' : ''}`}>{r.sliderPct ? sk(r.netProfitImpact) : '—'}</td>
            </tr>))}</tbody>
        </table></div>
      </Panel>

      <div className="grid2">
        <Panel title="Which lever matters most?" hint="Net-profit swing for ±10% on each lever, around your scenario">
          <ResponsiveContainer width="100%" height={290}>
            <BarChart data={impact} layout="vertical" margin={{ left: 20, right: 24 }}>
              <CartesianGrid stroke={C.grid} horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 12 }} /><YAxis type="category" dataKey="label" width={170} tick={{ fontSize: 11 }} />
              <Tooltip formatter={(v: number) => sk(v)} /><ReferenceLine x={0} stroke={C.ink} /><Legend />
              <Bar dataKey="up" name="+10%" fill={C.teal} /><Bar dataKey="down" name="−10%" fill={C.brass} />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
        <Panel title="Monthly profit table" hint="Profit before tax must never be negative">
          <div className="scroll"><table>
            <thead><tr><th>Month</th><th>Revenue</th><th>Expenses</th><th>Before tax</th><th>Net</th></tr></thead>
            <tbody>{data.monthlyTable.map((r) => (
              <tr key={r.month} className={r.pbt < 0 ? 'hl-bad' : ''}><td>{monthLabel(r.month)}</td><td className="mono">{r.revenue.toFixed(1)}</td><td className="mono">{r.expenses.toFixed(1)}</td>
                <td className={`mono ${r.pbt < 0 ? 'bad' : ''}`}>{r.pbt.toFixed(1)}</td><td className="mono">{r.netProfit.toFixed(1)}</td></tr>))}</tbody>
          </table></div>
        </Panel>
      </div>
    </div>
  );
}
