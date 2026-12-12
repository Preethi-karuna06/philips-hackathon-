import type { ChatResponse, LeverMeta, Levers, OptimizeResponse, SensitivityResponse, SimResponse } from './types';

async function call<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal });
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    throw new Error('Cannot reach the ProfitPilot API. Is the backend running on port 4000?');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  levers: () => call<LeverMeta[]>('/levers'),
  simulate: (levers: Levers, signal?: AbortSignal) => call<SimResponse>('/scenarios/simulate', { levers }, signal),
  sensitivity: (levers: Levers, fromPct: number, toPct: number, stepPct: number) => call<SensitivityResponse>('/scenarios/sensitivity', { levers, fromPct, toPct, stepPct }),
  optimize: (targetNetProfit: number) => call<OptimizeResponse>('/scenarios/optimize', { targetNetProfit }),
  impact: (levers: Levers) => call<{ lever: string; label: string; up: number; down: number; swing: number }[]>('/scenarios/lever-impact', { levers }),
  chat: (message: string, levers: Levers, history: { role: string; content: string }[], sessionId: string) => call<ChatResponse>('/chat', { message, levers, history, sessionId }),
};
