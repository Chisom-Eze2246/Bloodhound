import type { Flag } from '../lib/types';

const LABEL: Record<Flag | 'cancelled', [string, string]> = {
  unused: ['Unused', 'pill-unused'],
  forgotten: ['Forgotten', 'pill-forgotten'],
  priceup: ['Price ↑', 'pill-priceup'],
  cancelled: ['Cancelled', 'pill-cancelled'],
};

export function Pill({ flag, extra }: { flag: Flag | 'cancelled'; extra?: string }) {
  const [label, cls] = LABEL[flag];
  return <span className={`pill ${cls}`}>{extra ? `${label} ${extra}` : label}</span>;
}
