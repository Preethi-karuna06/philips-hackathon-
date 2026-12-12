import { simulate } from '../engine/engine';
import { LEVERS } from '../engine/levers';
import type { Dataset, Levers } from '../engine/types';

const k1 = (x: number) => `${x >= 0 ? '+' : '−'}$${Math.abs(x).toFixed(1)}K`;
const n0 = (x: number) => Math.round(x).toLocaleString('en-US');
const pc = (x: number) => `${(x * 100 >= 0 ? '+' : '−')}${Math.abs(x * 100).toFixed(1)}%`;

export interface Explanation {
  /** profit bridge: contribution of every P&L line to the change in net profit (all from the engine) */
  bridge: { label: string; value: number }[];
  /** each lever on its own, and the interaction left over when they are combined */
  isolated: { lever: string; label: string; netProfitImpact: number }[];
  interaction: number;
  chains: { lever: string; title: string; steps: string[] }[];
  headline: string;
}

export function explain(ds: Dataset, levers: Levers): Explanation {
  const base = simulate(ds, {});
  const sc = simulate(ds, levers);
  const dNP = sc.fy.net_profit - base.fy.net_profit;
  const d = (k: string) => sc.fy[k] - base.fy[k];

  const active = LEVERS.filter((l) => (levers[l.id] ?? 0) !== 0);
  const isolated = active.map((l) => ({
    lever: l.id, label: l.label,
    netProfitImpact: simulate(ds, { [l.id]: levers[l.id] }).fy.net_profit - base.fy.net_profit,
  }));
  const interaction = dNP - isolated.reduce((a, b) => a + b.netProfitImpact, 0);

  const bridge = [
    { label: 'Product revenue', value: d('product_revenue') },
    { label: 'Service revenue', value: d('service_revenue') },
    { label: 'Salaries', value: -d('salaries') },
    { label: 'Marketing', value: -d('marketing_spend') },
    { label: 'Rent & utilities', value: -d('rent_utilities') },
    { label: 'Hosting', value: -d('hosting') },
    { label: 'Payment fees', value: -d('gateway_fees') },
    { label: 'Tax', value: -d('tax') },
  ];

  const chains: Explanation['chains'] = [];
  const L = (id: string) => levers[id] ?? 0;

  if (L('arpu')) chains.push({
    lever: 'arpu', title: `Price ${pc(L('arpu'))}`,
    steps: [
      `Average price $${base.fy.arpu.toFixed(2)} → $${sc.fy.arpu.toFixed(2)}`,
      `Churn reacts (elasticity 4): average monthly churn ${base.fy.churn_pct.toFixed(2)}% → ${sc.fy.churn_pct.toFixed(2)}%`,
      `Year-end subscribers ${n0(base.fy.closing_subscribers)} → ${n0(sc.fy.closing_subscribers)} (${n0(d('closing_subscribers'))})`,
      `Product revenue ${k1(d('product_revenue'))} (more per subscriber, fewer subscribers)`,
      `Payment fees ${k1(-d('gateway_fees'))}, hosting ${k1(-d('hosting'))}`,
    ],
  });
  if (L('marketing_spend')) chains.push({
    lever: 'marketing_spend', title: `Marketing ${pc(L('marketing_spend'))}`,
    steps: [
      `Marketing spend $${base.fy.marketing_spend.toFixed(0)}K → $${sc.fy.marketing_spend.toFixed(0)}K (${k1(-d('marketing_spend'))} profit effect)`,
      `Cost to acquire a subscriber reacts (elasticity 0.35): average $${base.fy.cac.toFixed(0)} → $${sc.fy.cac.toFixed(0)}`,
      `New subscribers ${n0(base.fy.new_subscribers)} → ${n0(sc.fy.new_subscribers)} (acquisition uses previous month's spend and CAC)`,
      `Year-end subscribers ${n0(base.fy.closing_subscribers)} → ${n0(sc.fy.closing_subscribers)}; product revenue ${k1(d('product_revenue'))}`,
    ],
  });
  if (L('billable_heads') || L('utilization_pct') || L('rate_per_hour')) chains.push({
    lever: 'projects', title: 'Project engine (billable people / utilisation / rate)',
    steps: [
      `Billable hours ${n0(base.fy.billable_hours)} → ${n0(sc.fy.billable_hours)}`,
      `Billing rate $${base.fy.rate_per_hour.toFixed(0)} → $${sc.fy.rate_per_hour.toFixed(0)}`,
      `Service revenue ${k1(d('service_revenue'))}`,
      L('billable_heads') ? `Billable people at year end ${base.fy.billable_heads} → ${sc.fy.billable_heads}; salaries ${k1(-d('salaries'))}` : '',
    ].filter(Boolean),
  });
  if (L('nonbillable_heads') || L('billable_heads')) {
    const rentChanged = Math.abs(d('rent_utilities')) > 1e-9;
    chains.push({
      lever: 'headcount', title: 'Headcount cost',
      steps: [
        `Total people at year end ${base.fy.total_heads} → ${sc.fy.total_heads}`,
        `Salaries ${k1(-d('salaries'))}`,
        rentChanged ? `Rent & utilities step changed: ${k1(-d('rent_utilities'))} (office tier depends on total people)` : 'Rent & utilities tier unchanged',
      ],
    });
  }
  if (L('ctc_per_head')) chains.push({
    lever: 'ctc_per_head', title: `Salary ${pc(L('ctc_per_head'))} from October`,
    steps: [
      `Applies to months 7–12 only (Oct–Mar); average salary cost per head $${base.fy.ctc_per_head.toFixed(0)} → $${sc.fy.ctc_per_head.toFixed(0)}`,
      `Loaded salaries (×1.2) ${k1(-d('salaries'))} on profit before tax`,
    ],
  });
  if (L('churn_pct')) chains.push({
    lever: 'churn_pct', title: `Churn ${pc(L('churn_pct'))}`,
    steps: [
      `Average churn ${base.fy.churn_pct.toFixed(2)}% → ${sc.fy.churn_pct.toFixed(2)}%`,
      `Year-end subscribers ${n0(base.fy.closing_subscribers)} → ${n0(sc.fy.closing_subscribers)}; product revenue ${k1(d('product_revenue'))}`,
    ],
  });

  const headline = active.length === 0
    ? 'No levers changed: this is the baseline plan.'
    : `Net profit ${k1(dNP)} vs baseline (revenue ${k1(d('total_revenue'))}, expenses ${k1(d('total_expenses'))}, tax ${k1(-d('tax'))}).`;

  return { bridge, isolated, interaction, chains, headline };
}
