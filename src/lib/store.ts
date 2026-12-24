import { useEffect } from 'react';
import { usePersisted } from './persist';
import { addDue, type Every, type Expense, type Group, type Payment, type Repeat, type SplitMode } from './split';

export const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const isDay = (x: unknown): x is string => {
  const m = typeof x === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(x) : null;
  const d = m && new Date(+m[1]!, +m[2]! - 1, +m[3]!);
  return !!m && !!d && d.getMonth() === +m[2]! - 1 && d.getDate() === +m[3]!;
};
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const numbers = (x: unknown) => Object.fromEntries(Object.entries(obj(x)).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]) && e[1] >= 0));
const text = (x: unknown, or: string) => (typeof x === 'string' && x.trim() ? x : or);
const edited = (x: { edited?: unknown }) => (typeof x.edited === 'number' && Number.isFinite(x.edited) ? { edited: x.edited } : {});
function currencyOf(x: unknown): string {
  try {
    new Intl.NumberFormat('en', { style: 'currency', currency: x as string });
    return (x as string).toUpperCase();
  } catch {
    return 'NZD';
  }
}

/** Checks a backup (or what's stored). Small gaps are filled in, but money that can't be read stops it: a silent change to what people owe is worse than an error. */
export function validate(x: unknown): Group[] {
  if (!Array.isArray(x)) throw new Error("That file isn't a Split backup.");
  return (x as Partial<Group>[]).map((g): Group => {
    if (typeof g?.id !== 'string' || !Array.isArray(g.people) || !Array.isArray(g.expenses) || !Array.isArray(g.payments)) throw new Error('A group in that file is damaged.');
    const bad = (what: string): never => {
      throw new Error(`${what} in ${text(g.name, 'a group')} is damaged.`);
    };
    const amount = (n: unknown) => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : bad('An amount'));
    const cost = (e: Partial<Expense> | null): Omit<Expense, 'date'> => {
      if (typeof e?.id !== 'string' || typeof e.paidBy !== 'string') return bad('An expense');
      const mode: SplitMode = e.mode === 'shares' || e.mode === 'exact' ? e.mode : 'equal';
      return { id: e.id, what: text(e.what, 'Expense'), amount: amount(e.amount), paidBy: e.paidBy, mode, split: numbers(e.split), category: text(e.category, 'Other'), ...edited(e) };
    };
    const created = isDay(g.created) ? g.created : todayKey();
    const repeats = (Array.isArray(g.repeats) ? g.repeats : []).filter((r) => isDay(r?.start) && isDay(r.next)).map((r): Repeat => ({ ...cost(r), every: (['week', 'fortnight', 'month'] as Every[]).includes(r.every) ? r.every : 'month', start: r.start, next: r.next }));
    const gone = numbers(g.gone);
    return {
      id: g.id,
      name: text(g.name, 'Group'),
      currency: currencyOf(g.currency),
      people: g.people.map((p) => (typeof p?.id === 'string' ? { id: p.id, name: typeof p.name === 'string' ? p.name : 'Someone', ...edited(p) } : bad('A person'))),
      expenses: (g.expenses as Partial<Expense>[]).map((e) => ({ ...cost(e), date: isDay(e.date) ? e.date : created })),
      payments: (g.payments as Partial<Payment>[]).map((p) => (typeof p?.id === 'string' && typeof p.from === 'string' && typeof p.to === 'string' ? { id: p.id, from: p.from, to: p.to, amount: amount(p.amount), date: isDay(p.date) ? p.date : created, ...edited(p) } : bad('A payment'))),
      created,
      ...edited(g),
      ...(repeats.length ? { repeats } : {}),
      ...(Object.keys(gone).length ? { gone } : {}),
    };
  });
}

const empty = (): Group[] => [];
/** Groups, with repeating expenses added as their day comes. */
export function useGroups() {
  const [groups, setGroups] = usePersisted('split.v1', validate, empty);
  useEffect(() => {
    const run = () =>
      setGroups((gs) => {
        const next = gs.map((g) => addDue(g, todayKey()));
        return next.some((g, i) => g !== gs[i]) ? next : gs;
      });
    run();
    const id = setInterval(run, 60_000);
    document.addEventListener('visibilitychange', run);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', run);
    };
  }, [setGroups, groups]);
  return [groups, setGroups] as const;
}
