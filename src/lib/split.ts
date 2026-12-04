/**
 * Shared costs: who paid, who it was for, who owes whom, and the fewest payments to settle up.
 * All amounts are whole cents so totals always add up exactly.
 */

export interface Person {
  id: string;
  name: string;
}

export type SplitMode = 'equal' | 'shares' | 'exact';

export interface Expense {
  id: string;
  what: string;
  /** Cents. */
  amount: number;
  date: string;
  paidBy: string;
  mode: SplitMode;
  /** equal: who it's for (value ignored); shares: share counts; exact: cents each. */
  split: Record<string, number>;
  category: string;
}

/** Money handed over to settle up. */
export interface Payment {
  id: string;
  from: string;
  to: string;
  amount: number;
  date: string;
}

export interface Group {
  id: string;
  name: string;
  currency: string;
  people: Person[];
  expenses: Expense[];
  payments: Payment[];
  created: string;
}

/**
 * Who owes what for one expense. Leftover cents from rounding go one each to the people with the largest
 * remainders (ties: in the order given), so the parts always add up to the total.
 */
export function shares(e: Pick<Expense, 'amount' | 'mode' | 'split'>): Record<string, number> {
  const ids = Object.keys(e.split);
  if (!ids.length) return {};
  if (e.mode === 'exact') return { ...e.split };
  const weights = ids.map((id) => (e.mode === 'equal' ? 1 : Math.max(0, e.split[id]!)));
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return {};
  const raw = weights.map((w) => (e.amount * w) / total);
  const out = raw.map(Math.floor);
  let left = e.amount - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i]!++;
    left--;
  }
  return Object.fromEntries(ids.map((id, i) => [id, out[i]!]));
}

/** For an "exact" split, how far the parts are from the total (0 = adds up). */
export const exactGap = (e: Pick<Expense, 'amount' | 'split'>) => e.amount - Object.values(e.split).reduce((a, b) => a + b, 0);

/** Net balance per person: positive = is owed money, negative = owes money. Sums to zero. */
export function balances(g: Group): Record<string, number> {
  const b: Record<string, number> = Object.fromEntries(g.people.map((p) => [p.id, 0]));
  for (const e of g.expenses) {
    b[e.paidBy] = (b[e.paidBy] ?? 0) + e.amount;
    for (const [id, part] of Object.entries(shares(e))) b[id] = (b[id] ?? 0) - part;
  }
  for (const p of g.payments) {
    b[p.from] = (b[p.from] ?? 0) + p.amount;
    b[p.to] = (b[p.to] ?? 0) - p.amount;
  }
  return b;
}

/**
 * The payments that settle everyone, few of them: the biggest debtor pays the biggest creditor, repeatedly.
 * (Finding the absolute minimum is NP-hard; this is never worse than people-1 payments and is what people expect.)
 */
export function settle(bal: Record<string, number>): { from: string; to: string; amount: number }[] {
  const owe = Object.entries(bal)
    .filter(([, v]) => v < 0)
    .map(([id, v]) => ({ id, v: -v }));
  const owed = Object.entries(bal)
    .filter(([, v]) => v > 0)
    .map(([id, v]) => ({ id, v }));
  const out: { from: string; to: string; amount: number }[] = [];
  for (;;) {
    owe.sort((a, b) => b.v - a.v || a.id.localeCompare(b.id));
    owed.sort((a, b) => b.v - a.v || a.id.localeCompare(b.id));
    const d = owe[0];
    const c = owed[0];
    if (!d || !c || d.v === 0 || c.v === 0) break;
    const amount = Math.min(d.v, c.v);
    out.push({ from: d.id, to: c.id, amount });
    d.v -= amount;
    c.v -= amount;
    if (d.v === 0) owe.shift();
    if (c.v === 0) owed.shift();
  }
  return out;
}

/** What each person has spent on the group (their share of everything), for "who's spending what". */
export function spentBy(g: Group): Record<string, number> {
  const s: Record<string, number> = Object.fromEntries(g.people.map((p) => [p.id, 0]));
  for (const e of g.expenses) for (const [id, part] of Object.entries(shares(e))) s[id] = (s[id] ?? 0) + part;
  return s;
}

/** CSV of the expenses, one column per person with their share. */
export function toCsv(g: Group, money: (c: number) => string): string {
  const q = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const name = (id: string) => g.people.find((p) => p.id === id)?.name ?? '?';
  const rows = [['Date', 'What', 'Category', 'Paid by', 'Amount', ...g.people.map((p) => p.name)]];
  for (const e of [...g.expenses].sort((a, b) => a.date.localeCompare(b.date))) {
    const sh = shares(e);
    rows.push([e.date, e.what, e.category, name(e.paidBy), money(e.amount), ...g.people.map((p) => (sh[p.id] ? money(sh[p.id]!) : ''))]);
  }
  for (const p of g.payments) rows.push([p.date, `${name(p.from)} paid ${name(p.to)}`, 'Settle up', name(p.from), money(p.amount), ...g.people.map(() => '')]);
  return rows.map((r) => r.map(q).join(',')).join('\n') + '\n';
}

/** "12.50" or "$1,200" -> cents, or null. */
export function parseMoney(s: string): number | null {
  const clean = s.replace(/[^0-9.]/g, '');
  if (!clean || !/^\d*\.?\d{0,2}$/.test(clean)) return null;
  const n = Math.round(Number(clean) * 100);
  return Number.isFinite(n) ? n : null;
}
