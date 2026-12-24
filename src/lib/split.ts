/**
 * Shared costs: who paid, who it was for, who owes whom, and the fewest payments to settle up.
 * All amounts are whole cents so totals always add up exactly.
 */

export interface Person {
  id: string;
  name: string;
  edited?: number;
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
  /** When it was last changed (ms), so two copies of a group can be put together. */
  edited?: number;
}

/** Money handed over to settle up. */
export interface Payment {
  id: string;
  from: string;
  to: string;
  amount: number;
  date: string;
  edited?: number;
}

export type Every = 'week' | 'fortnight' | 'month';
/** An expense that adds itself: rent, power, the internet bill. */
export interface Repeat extends Omit<Expense, 'date'> {
  every: Every;
  /** The first date, which sets the day of the month. */
  start: string;
  /** The next one still to add. */
  next: string;
}

export interface Group {
  id: string;
  name: string;
  currency: string;
  people: Person[];
  expenses: Expense[];
  payments: Payment[];
  created: string;
  repeats?: Repeat[];
  /** Id -> when it was deleted, so it stays deleted when copies are put together. */
  gone?: Record<string, number>;
  /** When the name was last changed. */
  edited?: number;
}

/** The smallest amount that can be paid, in hundredths: 1 for cents, 100 for yen. */
export function unitOf(currency: string): number {
  return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits === 0 ? 100 : 1;
}

/**
 * Who owes what for one expense. Leftover cents from rounding go one each to the people with the largest
 * remainders (ties: in the order given), so the parts always add up to the total.
 */
export function shares(e: Pick<Expense, 'amount' | 'mode' | 'split'>, unit = 1): Record<string, number> {
  const ids = Object.keys(e.split);
  if (!ids.length) return {};
  if (e.mode === 'exact') return { ...e.split };
  const weights = ids.map((id) => (e.mode === 'equal' ? 1 : Math.max(0, e.split[id]!)));
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return {};
  const raw = weights.map((w) => (e.amount * w) / total / unit);
  const out = raw.map((r) => Math.floor(r) * unit);
  let left = e.amount - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    const add = Math.min(unit, left);
    out[i]! += add;
    left -= add;
  }
  return Object.fromEntries(ids.map((id, i) => [id, out[i]!]));
}

/** For an "exact" split, how far the parts are from the total (0 = adds up). */
export const exactGap = (e: Pick<Expense, 'amount' | 'split'>) => e.amount - Object.values(e.split).reduce((a, b) => a + b, 0);

/** Net balance per person: positive = is owed money, negative = owes money. Sums to zero. */
export function balances(g: Group): Record<string, number> {
  const unit = unitOf(g.currency);
  const b: Record<string, number> = Object.fromEntries(g.people.map((p) => [p.id, 0]));
  for (const e of g.expenses) {
    b[e.paidBy] = (b[e.paidBy] ?? 0) + e.amount;
    for (const [id, part] of Object.entries(shares(e, unit))) b[id] = (b[id] ?? 0) - part;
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
  for (const e of g.expenses) for (const [id, part] of Object.entries(shares(e, unitOf(g.currency)))) s[id] = (s[id] ?? 0) + part;
  return s;
}

/** CSV of the expenses, one column per person with their share. */
export function toCsv(g: Group, money: (c: number) => string): string {
  // a name starting with = or @ would run as a formula in a spreadsheet
  const q = (raw: string) => {
    const s = /^[=+@\t\r]|^-(?!\d)/.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const name = (id: string) => g.people.find((p) => p.id === id)?.name ?? '?';
  const rows = [['Date', 'What', 'Category', 'Paid by', 'Amount', ...g.people.map((p) => p.name)]];
  for (const e of [...g.expenses].sort((a, b) => a.date.localeCompare(b.date))) {
    const sh = shares(e, unitOf(g.currency));
    rows.push([e.date, e.what, e.category, name(e.paidBy), money(e.amount), ...g.people.map((p) => (sh[p.id] ? money(sh[p.id]!) : ''))]);
  }
  for (const p of g.payments) rows.push([p.date, `${name(p.from)} paid ${name(p.to)}`, 'Settle up', name(p.from), money(p.amount), ...g.people.map(() => '')]);
  return rows.map((r) => r.map(q).join(',')).join('\n') + '\n';
}

/** "12.50", "$1,200", "12,50" or "12.50 + 8" -> cents, or null if it isn't clearly an amount. */
export function parseMoney(s: string): number | null {
  if (s.includes('+')) {
    const parts = s.split('+').map(parseMoney);
    return parts.every((p) => p !== null) ? parts.reduce<number>((a, b) => a + b!, 0) : null;
  }
  let t = s.trim().replace(/^[^\d.,-]{0,3}\s*/, '').replace(/[\s'’]/g, '');
  if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.'); // 12,50
  else if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(t)) t = t.replace(/,/g, ''); // 1,200.50
  if (!/^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(t)) return null;
  const n = Math.round(Number(t) * 100);
  return Number.isSafeInteger(n) && n < 1e12 ? n : null;
}

const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** The nth date after `start`. The 31st becomes the last day of a shorter month, without drifting afterwards. */
export function nthDate(start: string, every: Every, n: number): string {
  const [y, m, d] = start.split('-').map(Number) as [number, number, number];
  if (every !== 'month') return key(new Date(y, m - 1, d + n * (every === 'week' ? 7 : 14)));
  return key(new Date(y, m - 1 + n, Math.min(d, new Date(y, m + n, 0).getDate())));
}
export function nextAfter(r: Pick<Repeat, 'start' | 'every'>, after: string): string {
  let n = 0;
  while (nthDate(r.start, r.every, n) <= after) n++;
  return nthDate(r.start, r.every, n);
}

/** Add every repeating expense that has come due. The id comes from the date, so two people's copies add the same one, not two. */
export function addDue(g: Group, today: string): Group {
  if (!g.repeats?.some((r) => r.next <= today)) return g;
  const have = new Set(g.expenses.map((e) => e.id));
  const added: Expense[] = [];
  const repeats = g.repeats.map((r) => {
    let next = r.next;
    for (let i = 0; next <= today && i < 520; i++) {
      const { every: _e, start: _s, next: _n, ...e } = r;
      const id = `${r.id}@${next}`;
      if (!have.has(id) && !g.gone?.[id]) added.push({ ...e, id, date: next });
      next = nextAfter(r, next);
    }
    return { ...r, next };
  });
  return { ...g, repeats, expenses: [...g.expenses, ...added] };
}

type Thing = { id: string; edited?: number };
function mergeList<T extends Thing>(mine: T[], theirs: T[], gone: Record<string, number>): T[] {
  const out = new Map(mine.map((x) => [x.id, x]));
  for (const t of theirs) {
    const m = out.get(t.id);
    if (!m || (t.edited ?? 0) > (m.edited ?? 0)) out.set(t.id, t);
  }
  return [...out.values()].filter((x) => !(gone[x.id]! > (x.edited ?? 0)));
}

/** Put two copies of a group together: everything either has added, the latest version of anything changed, and nothing deleted. */
export function mergeGroup(mine: Group, theirs: Group): Group {
  const gone = { ...theirs.gone };
  for (const [id, at] of Object.entries(mine.gone ?? {})) gone[id] = Math.max(at, gone[id] ?? 0);
  const expenses = mergeList(mine.expenses, theirs.expenses, gone);
  const payments = mergeList(mine.payments, theirs.payments, gone);
  const repeats = mergeList(mine.repeats ?? [], theirs.repeats ?? [], gone);
  // someone removed on one copy stays if the other copy has given them an expense
  const inUse = new Set([...expenses, ...repeats].flatMap((e) => [e.paidBy, ...Object.keys(e.split)]).concat(payments.flatMap((p) => [p.from, p.to])));
  const people = mergeList<Person & Thing>(mine.people, theirs.people, Object.fromEntries(Object.entries(gone).filter(([id]) => !inUse.has(id))));
  const top = (theirs.edited ?? 0) > (mine.edited ?? 0) ? theirs : mine;
  return { ...mine, name: top.name, edited: top.edited, people, expenses, payments, ...(repeats.length ? { repeats } : {}), ...(Object.keys(gone).length ? { gone } : {}) };
}
export function mergeGroups(mine: Group[], theirs: Group[]): Group[] {
  const ids = new Set(mine.map((g) => g.id));
  return [...mine.map((g) => theirs.filter((t) => t.id === g.id).reduce(mergeGroup, g)), ...theirs.filter((t) => !ids.has(t.id))];
}

/** A message for the group chat. */
export function summary(g: Group, money: (c: number) => string): string {
  const name = (id: string) => g.people.find((p) => p.id === id)?.name ?? 'Someone';
  const plan = settle(balances(g));
  const total = g.expenses.reduce((s, e) => s + e.amount, 0);
  return [`${g.name}: ${money(total)} spent`, ...(plan.length ? plan.map((t) => `${name(t.from)} pays ${name(t.to)} ${money(t.amount)}`) : ["Everyone's square."])].join('\n');
}
