export const k = (x: number, d = 1) => `$${x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}K`;
export const sk = (x: number, d = 1) => `${x >= 0 ? '+' : '−'}${k(Math.abs(x), d)}`;
export const n0 = (x: number) => Math.round(x).toLocaleString('en-US');
export const sn0 = (x: number) => `${x >= 0 ? '+' : '−'}${n0(Math.abs(x))}`;
export const pct = (x: number, d = 1) => `${x.toFixed(d)}%`;
export const spct = (x: number, d = 1) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(d)}%`;
export function byUnit(unit: string, x: number) {
  if (unit === 'usd_k') return k(x);
  if (unit === 'pct') return pct(x, 2);
  if (unit === 'usd') return `$${x.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  return n0(x);
}
export function deltaByUnit(unit: string, x: number) {
  if (unit === 'usd_k') return sk(x);
  if (unit === 'pct') return `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(2)} pp`;
  if (unit === 'usd') return `${x >= 0 ? '+' : '−'}$${Math.abs(x).toFixed(2)}`;
  return sn0(x);
}
export const monthLabel = (m: string) => new Date(m + '-01').toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
