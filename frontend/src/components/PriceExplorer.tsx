import { useEffect, useState } from 'react';
import { CartesianGrid, ComposedChart, Legend, Line, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';
import type { Levers, SensitivityResponse } from '../types';
import { k, n0, pct, spct } from '../format';
import { ErrorBox, Loading, Panel } from './ui';

export function PriceExplorer({ levers, onApply }: { levers: Levers; onApply: (priceFraction: number) => void }) {
  const [data, setData] = useState<SensitivityResponse | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState<[number, number]>([-10, 40]);
  const load = () => {
    setLoading(true); setErr('');
    api.sensitivity(levers, range[0], range[1], 1).then(setData).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  };
  const { arpu: _a, ...others } = levers;
  useEffect(load, [JSON.stringify(others), range[0], range[1]]);

  if (err) return <ErrorBox message={err} onRetry={load} />;
  if (!data) return <Loading text="Sweeping prices…" />;

  // contiguous guardrail-failing price bands for shading
  const bands: { a: number; b: number }[] = [];
  let open: { a: number; b: number } | null = null;
  for (const p of data.points) {
    if (!p.guardrailsPass) { if (!open) open = { a: p.pricePct, b: p.pricePct }; else open.b = p.pricePct; } else if (open) { bands.push(open); open = null; }
  }
  if (open) bands.push(open);

  const pk = data.peakNetProfit, bf = data.bestFeasible, nc = data.noChange;
  const sel = (p: typeof pk) => p && (
    <div className="insight-v">{spct(p.pricePct, 0)} <small>→ ${p.arpu.toFixed(2)}/month</small></div>
  );
  return (
    <div className="stack">
      <div className="insights">
        <div className="insight good"><div className="insight-l">Best price within all limits</div>{bf ? <>{sel(bf)}<div className="insight-d">Net profit {k(bf.netProfit)} · {n0(bf.closingSubscribers)} subscribers · margin {pct(bf.netMarginPct)}</div>
          <button className="btn small" onClick={() => onApply(bf.pricePct / 100)}>Apply to scenario</button></> : <div className="insight-d">No price in range keeps every guardrail.</div>}</div>
        <div className="insight"><div className="insight-l">Profit peak (ignoring limits)</div>{sel(pk)}<div className="insight-d">{pk && `Net profit ${k(pk.netProfit)} but ${n0(pk.closingSubscribers)} subscribers`}</div></div>
        <div className="insight"><div className="insight-l">Revenue peak (product)</div>{sel(data.peakProductRevenue)}<div className="insight-d">Beyond this, more price means less product revenue</div></div>
        <div className="insight bad"><div className="insight-l">Price stops paying off</div><div className="insight-v">{data.breakEvenPricePct != null ? `≈ ${spct(data.breakEvenPricePct, 0)}` : '—'}</div><div className="insight-d">Where profit falls back to today’s level ({k(nc.netProfit)})</div></div>
      </div>

      <Panel title="Net profit vs subscription price" hint="Red bands break at least one guardrail. Other levers stay at your current scenario."
        right={<div className="row"><label className="inline">from <input className="mini" type="number" value={range[0]} onChange={(e) => setRange([Math.max(-30, +e.target.value), range[1]])} />%</label>
          <label className="inline">to <input className="mini" type="number" value={range[1]} onChange={(e) => setRange([range[0], Math.min(50, +e.target.value)])} />%</label></div>}>
        {loading && <div className="overlay"><Loading /></div>}
        <ResponsiveContainer width="100%" height={340}>
          <ComposedChart data={data.points} margin={{ left: 4, right: 12, top: 8 }}>
            <CartesianGrid stroke="#e4ddcf" vertical={false} />
            {bands.map((b, i) => <ReferenceArea key={i} x1={b.a} x2={b.b} fill="#b42318" fillOpacity={0.09} yAxisId="l" />)}
            <XAxis dataKey="pricePct" type="number" domain={[range[0], range[1]]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 12 }} />
            <YAxis yAxisId="l" tick={{ fontSize: 12 }} width={56} domain={['auto', 'auto']} tickFormatter={(v) => `$${v}K`} /><YAxis yAxisId="r" orientation="right" tick={{ fontSize: 12 }} width={56} domain={[0, 'auto']} tickFormatter={(v) => n0(v)} />
            <Tooltip labelFormatter={(v) => `Price ${spct(+v, 0)}`} formatter={(v: number, n) => (n === 'Subscribers' ? n0(v) : k(v))} />
            <Legend />
            <ReferenceLine yAxisId="l" y={nc.netProfit} stroke="#8b8574" strokeDasharray="4 4" label={{ value: 'today', fontSize: 11, position: 'insideTopLeft' }} />
            <ReferenceLine yAxisId="r" y={3900} stroke="#b42318" strokeDasharray="2 3" label={{ value: '3,900 subs', fontSize: 11, fill: '#b42318', position: 'insideBottomRight' }} />
            <Line yAxisId="l" dataKey="netProfit" name="Net profit" stroke="#0f766e" strokeWidth={3} dot={false} />
            <Line yAxisId="r" dataKey="closingSubscribers" name="Subscribers" stroke="#a16207" strokeWidth={2} dot={false} strokeDasharray="5 4" />
            {pk && <ReferenceDot yAxisId="l" x={pk.pricePct} y={pk.netProfit} r={6} fill="#0f766e" stroke="#fff" />}
            {bf && <ReferenceDot yAxisId="l" x={bf.pricePct} y={bf.netProfit} r={6} fill="#14213d" stroke="#fff" />}
          </ComposedChart>
        </ResponsiveContainer>
      </Panel>

      <Panel title="Price table" hint="Every row is a full-year simulation by the backend engine">
        <div className="scroll tall"><table>
          <thead><tr><th>Price</th><th>ARPU</th><th>Avg churn</th><th>Subscribers</th><th>Product rev.</th><th>Total rev.</th><th>Net profit</th><th>Margin</th><th>Limits</th></tr></thead>
          <tbody>{data.points.filter((p) => p.pricePct % 2 === 0).map((p) => (
            <tr key={p.pricePct} className={p.pricePct === bf?.pricePct ? 'hl' : p.guardrailsPass ? '' : 'hl-bad'}>
              <td className="mono">{spct(p.pricePct, 0)}</td><td className="mono">${p.arpu.toFixed(2)}</td><td className="mono">{p.churnPct.toFixed(2)}%</td><td className="mono">{n0(p.closingSubscribers)}</td>
              <td className="mono">{k(p.productRevenue)}</td><td className="mono">{k(p.totalRevenue)}</td><td className="mono">{k(p.netProfit)}</td><td className="mono">{pct(p.netMarginPct)}</td>
              <td>{p.guardrailsPass ? <span className="good">✓ all pass</span> : <span className="bad">✗ {p.failed.join(', ')}</span>}</td></tr>))}</tbody>
        </table></div>
      </Panel>
    </div>
  );
}
