import { AlertTriangle, Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';

export const Loading = ({ text = 'Calculating…' }: { text?: string }) => (
  <div className="state"><Loader2 className="spin" size={18} /> {text}</div>
);
export const ErrorBox = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
  <div className="state error"><AlertTriangle size={18} /> <span>{message}</span>{onRetry && <button className="btn small" onClick={onRetry}>Retry</button>}</div>
);
export const Panel = ({ title, hint, children, right }: { title: string; hint?: string; children: ReactNode; right?: ReactNode }) => (
  <section className="panel">
    <header className="panel-h"><div><h3>{title}</h3>{hint && <p className="hint">{hint}</p>}</div>{right}</header>
    {children}
  </section>
);
