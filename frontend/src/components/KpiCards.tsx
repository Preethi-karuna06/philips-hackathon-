import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { Summary } from '../types';
import { byUnit, deltaByUnit } from '../format';

const CARDS: { id: string; label: string; unit: string; good: 'up' | 'down'; big?: boolean }[] = [
  { id: 'net_profit', label: 'Net profit', unit: 'usd_k', good: 'up', big: true },
  { id: 'total_revenue', label: 'Total revenue', unit: 'usd_k', good: 'up' },
  { id: 'total_expenses', label: 'Total expenses', unit: 'usd_k', good: 'down' },
  { id: 'profit_before_tax', label: 'Profit before tax', unit: 'usd_k', good: 'up' },
  { id: 'tax', label: 'Tax', unit: 'usd_k', good: 'down' },
  { id: 'net_margin_pct', label: 'Net margin', unit: 'pct', good: 'up' },
  { id: 'closing_subscribers', label: 'Year-end subscribers', unit: 'count', good: 'up' },
];

export function KpiCards({ baseline, scenario, delta }: { baseline: Summary; scenario: Summary; delta: Summary }) {
  return (
    <div className="cards">
      {CARDS.map((c) => {
        const d = delta[c.id];
        const flat = Math.abs(d) < 0.005;
        const good = c.good === 'up' ? d > 0 : d < 0;
        return (
          <div key={c.id} className={`card ${c.big ? 'big' : ''}`}>
            <div className="card-l">{c.label}</div>
            <div className="card-v">{byUnit(c.unit, scenario[c.id])}</div>
            <div className={`card-d ${flat ? 'flat' : good ? 'good' : 'bad'}`}>
              {flat ? <Minus size={14} /> : d > 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
              {flat ? 'same as baseline' : deltaByUnit(c.unit, d)}
            </div>
            <div className="card-b">Baseline {byUnit(c.unit, baseline[c.id])}</div>
          </div>
        );
      })}
    </div>
  );
}
