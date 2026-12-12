import { useEffect, useRef, useState } from 'react';
import { Gauge, LineChart, MessageSquare, Target } from 'lucide-react';
import { api } from './api';
import type { LeverMeta, Levers, SimResponse } from './types';
import { LeverPanel } from './components/LeverPanel';
import { Dashboard } from './components/Dashboard';
import { PriceExplorer } from './components/PriceExplorer';
import { TargetPlanner } from './components/TargetPlanner';
import { ChatPanel } from './components/ChatPanel';
import { ErrorBox, Loading } from './components/ui';

type Tab = 'dash' | 'price' | 'target' | 'chat';
const TABS: { id: Tab; label: string; icon: JSX.Element }[] = [
  { id: 'dash', label: 'Dashboard', icon: <Gauge size={16} /> },
  { id: 'price', label: 'Price explorer', icon: <LineChart size={16} /> },
  { id: 'target', label: 'Target planner', icon: <Target size={16} /> },
  { id: 'chat', label: 'CFO Assistant', icon: <MessageSquare size={16} /> },
];

export default function App() {
  const [tab, setTab] = useState<Tab>('dash');
  const [metas, setMetas] = useState<LeverMeta[]>([]);
  const [levers, setLevers] = useState<Levers>({});
  const [data, setData] = useState<SimResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const ctl = useRef<AbortController | null>(null);

  useEffect(() => { api.levers().then(setMetas).catch((e) => setError(e.message)); }, []);

  // re-simulate (debounced) whenever the levers change; old requests are cancelled
  const key = JSON.stringify(levers);
  useEffect(() => {
    setLoading(true);
    const t = setTimeout(() => {
      ctl.current?.abort();
      ctl.current = new AbortController();
      api.simulate(levers, ctl.current.signal)
        .then((d) => { setData(d); setError(''); setLoading(false); })
        .catch((e) => { if (e.name !== 'AbortError') { setError(e.message); setLoading(false); } });
    }, 200);
    return () => clearTimeout(t);
  }, [key]);

  const retry = () => { setError(''); setLevers({ ...levers }); api.levers().then(setMetas).catch(() => {}); };
  const violated = data?.guardrails.filter((g) => !g.passed).length ?? 0;

  return (
    <div className="shell">
      <header className="top">
        <div className="brand"><span className="logo">P</span><div><h1>ProfitPilot</h1><p>CFO decision simulator · FY2025-26</p></div></div>
        <nav>{TABS.map((t) => <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>{t.icon}{t.label}</button>)}</nav>
        {data && <div className={`status ${violated ? 'bad' : 'good'}`}>{violated ? `${violated} guardrail${violated > 1 ? 's' : ''} violated` : 'Within all limits'}</div>}
      </header>
      <div className="body">
        {metas.length > 0 && <LeverPanel metas={metas} levers={levers} onChange={setLevers} />}
        <main>
          {error && <ErrorBox message={error} onRetry={retry} />}
          {!data && !error && <Loading text="Loading baseline…" />}
          {data && (
            <div className={loading ? 'dim' : ''}>
              {tab === 'dash' && <Dashboard data={data} levers={levers} />}
              {tab === 'price' && <PriceExplorer levers={levers} onApply={(f) => setLevers({ ...levers, arpu: f })} />}
              {tab === 'target' && <TargetPlanner onApply={(l) => { setLevers(l); setTab('dash'); }} />}
              {tab === 'chat' && <ChatPanel levers={levers} onLevers={setLevers} />}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
