import { useEffect, useRef, useState } from 'react';
import { Bot, Send, Sparkles, User } from 'lucide-react';
import { api } from '../api';
import type { Card, Levers } from '../types';
import { byUnit, deltaByUnit, k, n0, sk } from '../format';

interface Msg { role: 'user' | 'assistant'; content: string; cards?: Card[]; note?: string; error?: boolean }
const SUGGEST = [
  'What happens if I increase the subscription price by 10%?',
  'Increase price by 5% and reduce marketing by 15%. Is it profitable?',
  'What happens if I hire five more billable employees?',
  'Which guardrail is violated in my current scenario?',
  'Why did my net profit decrease?',
  'Which business lever has the biggest effect on profit?',
  'How can I reach $1,700K net profit?',
  'How far can I push price?',
  'Compare my current scenario with the baseline.',
];
const sessionId = Math.random().toString(36).slice(2);

export function ChatPanel({ levers, onLevers }: { levers: Levers; onLevers: (l: Levers) => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([{ role: 'assistant', content: 'Hi, I am your CFO Assistant. Ask a what-if in plain English and I will run it through the financial engine. I never calculate numbers myself, so every figure is verified. Follow-ups build on your current scenario.' }]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, busy]);

  const send = async (m: string) => {
    if (!m.trim() || busy) return;
    const history = msgs.filter((x) => !x.error).slice(-6).map((x) => ({ role: x.role, content: x.content }));
    setMsgs((c) => [...c, { role: 'user', content: m }]); setText(''); setBusy(true);
    try {
      const r = await api.chat(m, levers, history, sessionId);
      if (r.scenarioChanged) onLevers(r.levers);
      setMsgs((c) => [...c, { role: 'assistant', content: r.reply, cards: r.cards, note: [r.scenarioChanged && r.intent === 'whatif' ? 'Scenario updated in the builder' : '', ...r.warnings, `parsed by ${r.engine.parser}, worded by ${r.engine.narrator}`].filter(Boolean).join(' · ') }]);
    } catch (e: any) {
      setMsgs((c) => [...c, { role: 'assistant', content: e.message, error: true }]);
    } finally { setBusy(false); }
  };

  return (
    <div className="chat">
      <div className="chat-log">
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.role} ${m.error ? 'err' : ''}`}>
            <div className="avatar">{m.role === 'user' ? <User size={16} /> : <Bot size={16} />}</div>
            <div className="bubble"><p>{m.content}</p>{m.cards?.map((c, j) => <CardView key={j} card={c} onApply={onLevers} />)}{m.note && <div className="note">{m.note}</div>}</div>
          </div>
        ))}
        {busy && <div className="msg assistant"><div className="avatar"><Bot size={16} /></div><div className="bubble typing"><span /><span /><span /></div></div>}
        <div ref={end} />
      </div>
      <div className="suggest">{SUGGEST.map((s) => <button key={s} className="chip btn-chip" onClick={() => send(s)}><Sparkles size={12} /> {s}</button>)}</div>
      <form className="chat-in" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Increase price by 5% and cut marketing by 10%" maxLength={500} />
        <button className="btn" disabled={busy || !text.trim()}><Send size={16} /> Send</button>
      </form>
    </div>
  );
}

function CardView({ card, onApply }: { card: Card; onApply: (l: Levers) => void }) {
  if (card.type === 'metrics') return (
    <table className="mini-t"><thead><tr><th></th><th>Baseline</th><th>Scenario</th><th>Change</th></tr></thead>
      <tbody>{card.rows.map((r) => <tr key={r.label}><td>{r.label}</td><td className="mono">{byUnit(r.unit, r.baseline)}</td><td className="mono">{byUnit(r.unit, r.scenario)}</td><td className="mono">{deltaByUnit(r.unit, r.delta)}</td></tr>)}</tbody></table>
  );
  if (card.type === 'guardrails') return (
    <ul className="g-list">{card.items.map((g) => <li key={g.id} className={g.passed ? 'good' : 'bad'}>{g.passed ? '✓' : '✗'} {g.label}<small>{g.explanation}</small></li>)}</ul>
  );
  if (card.type === 'strategies') return (
    <div className="mini-strats">{card.items.map((s) => (
      <div key={s.id} className="mini-strat"><b>{s.name}</b> <span className={s.guardrailsPass ? 'good' : 'bad'}>{s.guardrailsPass ? '✓ limits' : '✗ limits'}</span>
        <div className="chips">{s.changes.map((c) => <span key={c.label} className="chip">{c.label} {c.pct >= 0 ? '+' : ''}{c.pct.toFixed(0)}%</span>)}</div>
        <div className="small">{k(s.netProfit)} · {n0(s.subscribers)} subs <button className="btn small" onClick={() => onApply(s.levers)}>Apply</button></div></div>))}</div>
  );
  if (card.type === 'impact') return (
    <table className="mini-t"><thead><tr><th>Lever</th><th>+10%</th><th>−10%</th></tr></thead><tbody>{card.items.map((i) => <tr key={i.label}><td>{i.label}</td><td className="mono">{sk(i.up)}</td><td className="mono">{sk(i.down)}</td></tr>)}</tbody></table>
  );
  return <table className="mini-t"><tbody>{card.items.map((i) => <tr key={i.label}><td>{i.label}</td><td className={`mono ${i.value >= 0 ? 'good' : 'bad'}`}>{sk(i.value)}</td></tr>)}</tbody></table>;
}
