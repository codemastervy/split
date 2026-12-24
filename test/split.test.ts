import { describe, expect, it } from 'vitest';
import { addDue, balances, exactGap, mergeGroup, mergeGroups, nthDate, parseMoney, settle, shares, spentBy, summary, toCsv, unitOf, type Expense, type Group, type Repeat } from '../src/lib/split';
import { validate } from '../src/lib/store';

const ex = (amount: number, paidBy: string, split: Record<string, number>, mode: Expense['mode'] = 'equal'): Expense => ({ id: Math.random().toString(), what: 'x', amount, date: '2026-12-01', paidBy, mode, split, category: 'Food' });
const group = (expenses: Expense[], payments: Group['payments'] = []): Group => ({
  id: 'g',
  name: 'Flat',
  currency: 'NZD',
  people: ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id.toUpperCase() })),
  expenses,
  payments,
  created: '2026-12-01',
});

describe('splitting one expense', () => {
  it('equal splits add up exactly, extra cents going in order', () => {
    expect(shares(ex(1000, 'a', { a: 1, b: 1, c: 1 }))).toEqual({ a: 334, b: 333, c: 333 });
    expect(shares(ex(1001, 'a', { a: 1, b: 1, c: 1 }))).toEqual({ a: 334, b: 334, c: 333 });
  });
  it('by shares (e.g. a couple counts twice)', () => {
    expect(shares(ex(9000, 'a', { a: 2, b: 1 }, 'shares'))).toEqual({ a: 6000, b: 3000 });
    expect(Object.values(shares(ex(10000, 'a', { a: 1, b: 1, c: 1 }, 'shares'))).reduce((x, y) => x + y)).toBe(10000);
  });
  it('exact amounts, and how far off they are', () => {
    const e = ex(5000, 'a', { a: 2000, b: 2500 }, 'exact');
    expect(shares(e)).toEqual({ a: 2000, b: 2500 });
    expect(exactGap(e)).toBe(500);
  });
});

describe('balances and settling up', () => {
  it('nets everything out to zero', () => {
    const g = group([ex(12000, 'a', { a: 1, b: 1, c: 1, d: 1 }), ex(4000, 'b', { a: 1, b: 1 }), ex(900, 'c', { c: 1, d: 1, a: 1 })]);
    const b = balances(g);
    expect(b).toEqual({ a: 12000 - 3000 - 2000 - 300, b: 4000 - 3000 - 2000, c: 900 - 3000 - 300, d: -3000 - 300 });
    expect(Object.values(b).reduce((x, y) => x + y)).toBe(0);
  });
  it('settles with few payments', () => {
    const plan = settle({ a: 6700, b: -1000, c: -2400, d: -3300 });
    expect(plan).toEqual([
      { from: 'd', to: 'a', amount: 3300 },
      { from: 'c', to: 'a', amount: 2400 },
      { from: 'b', to: 'a', amount: 1000 },
    ]);
    expect(settle({ a: 500, b: 500, c: -1000 })).toHaveLength(2);
    expect(settle({ a: 0, b: 0 })).toEqual([]);
  });
  it('recorded payments clear the debt', () => {
    const g = group([ex(2000, 'a', { a: 1, b: 1 })], [{ id: 'p', from: 'b', to: 'a', amount: 1000, date: '2026-12-02' }]);
    expect(balances(g)).toEqual({ a: 0, b: 0, c: 0, d: 0 });
    expect(settle(balances(g))).toEqual([]);
  });
  it('counts what each person spent', () => {
    expect(spentBy(group([ex(1000, 'a', { a: 1, b: 1 })]))).toEqual({ a: 500, b: 500, c: 0, d: 0 });
  });
});

describe('import and export', () => {
  it('reads amounts', () => {
    expect(parseMoney('$1,234.50')).toBe(123450);
    expect(parseMoney('12.345')).toBeNull();
    expect(parseMoney('12,50')).toBe(1250); // not twelve hundred and fifty dollars
    expect(parseMoney('1,200')).toBe(120000);
    expect(parseMoney('NZ$ 8')).toBe(800);
    expect(parseMoney('12.50 + 8 +.5')).toBe(2100);
    for (const bad of ['-5', '1.2.3', '5 or 6', '12,3456', '5 +', 'free', '99999999999999']) expect(parseMoney(bad), bad).toBeNull();
    expect(parseMoney('')).toBeNull();
  });
  it('keeps names from running as spreadsheet formulas', () => {
    expect(toCsv(group([{ ...ex(100, 'a', { a: 1 }), what: '=HYPERLINK("x")' }]), String)).toContain(`"'=HYPERLINK(""x"")"`);
  });
  it('writes a spreadsheet', () => {
    const csv = toCsv({ ...group([{ ...ex(1000, 'a', { a: 1, b: 1 }), what: 'Pizza, large' }]) }, (c) => (c / 100).toFixed(2));
    expect(csv.split('\n')[0]).toBe('Date,What,Category,Paid by,Amount,A,B,C,D');
    expect(csv.split('\n')[1]).toBe('2026-12-01,"Pizza, large",Food,A,10.00,5.00,5.00,,');
  });
});

describe('yen and other money without cents', () => {
  it('splits into whole units', () => {
    expect(unitOf('JPY')).toBe(100);
    expect(unitOf('NZD')).toBe(1);
    const e = ex(100000, 'a', { a: 1, b: 1, c: 1 }); // 1,000 yen
    expect(shares(e, 100)).toEqual({ a: 33400, b: 33300, c: 33300 });
    expect(Object.values(balances({ ...group([e]), currency: 'JPY' })).every((v) => v % 100 === 0)).toBe(true);
    expect(Object.values(shares(ex(100050, 'a', { a: 1, b: 1 }), 100)).reduce((x, y) => x + y)).toBe(100050);
  });
});

describe('repeating expenses', () => {
  const rent = (p: Partial<Repeat> = {}): Repeat => ({ id: 'r', what: 'Rent', amount: 60000, paidBy: 'a', mode: 'equal', split: { a: 1, b: 1 }, category: 'Rent', every: 'month', start: '2026-01-31', next: '2026-02-28', ...p });
  it('keeps to the end of the month without drifting', () => {
    expect([1, 2, 3, 12].map((n) => nthDate('2026-01-31', 'month', n))).toEqual(['2026-02-28', '2026-03-31', '2026-04-30', '2027-01-31']);
    expect(nthDate('2026-12-24', 'fortnight', 1)).toBe('2027-01-07');
  });
  it('adds everything that came due, once', () => {
    const g = addDue({ ...group([]), repeats: [rent()] }, '2026-04-15');
    expect(g.expenses.map((e) => [e.id, e.date])).toEqual([['r@2026-02-28', '2026-02-28'], ['r@2026-03-31', '2026-03-31']]);
    expect(g.repeats![0]!.next).toBe('2026-04-30');
    expect(addDue(g, '2026-04-15')).toBe(g);
  });
  it("doesn't bring back one you deleted, or double up between two phones", () => {
    const start = { ...group([]), repeats: [rent()] };
    expect(addDue({ ...start, gone: { 'r@2026-02-28': 5 } }, '2026-03-01').expenses).toEqual([]);
    const both = mergeGroup(addDue(start, '2026-03-01'), addDue(start, '2026-03-02'));
    expect(both.expenses).toHaveLength(1);
  });
});

describe('putting two copies together', () => {
  const at = (id: string, edited: number, amount = 100): Expense => ({ ...ex(amount, 'a', { a: 1, b: 1 }), id, edited });
  it('keeps what each has added, and the latest change', () => {
    const m = mergeGroup(group([at('1', 1), at('2', 5, 500)]), group([at('1', 1), at('2', 9, 900), at('3', 2)]));
    expect(m.expenses.map((e) => [e.id, e.amount])).toEqual([['1', 100], ['2', 900], ['3', 100]]);
  });
  it('remembers what was deleted, unless it changed afterwards', () => {
    const mine = { ...group([]), gone: { '1': 10, '2': 10 } };
    expect(mergeGroup(mine, group([at('1', 5), at('2', 20)])).expenses.map((e) => e.id)).toEqual(['2']);
    expect(mergeGroup(group([at('1', 5)]), mine).expenses).toEqual([]);
  });
  it('keeps a removed person who still has expenses', () => {
    const mine = { ...group([]), people: [{ id: 'a', name: 'A' }], gone: { b: 10, c: 10 } };
    expect(mergeGroup(mine, group([at('1', 5)])).people.map((p) => p.id)).toEqual(['a', 'b', 'd']);
  });
  it('gives the same totals whoever does it', () => {
    const x = group([at('1', 1), at('2', 5, 500)]);
    const y = { ...group([at('2', 9, 900), at('3', 2)]), gone: { '1': 3 } };
    expect(balances(mergeGroup(x, y))).toEqual(balances(mergeGroup(y, x)));
    expect(mergeGroups([x], [y, { ...y, id: 'other' }]).map((g) => g.id)).toEqual(['g', 'other']);
  });
  it('sums up for the group chat', () => {
    expect(summary(group([ex(1000, 'a', { a: 1, b: 1 })]), (c) => `$${c / 100}`)).toBe('Flat: $10 spent\nB pays A $5');
    expect(summary(group([]), String)).toContain("Everyone's square");
  });
});

describe('backups', () => {
  it('reads what earlier versions saved, unchanged', () => {
    const g = group([ex(1000, 'a', { a: 1, b: 1 })], [{ id: 'p', from: 'b', to: 'a', amount: 500, date: '2026-12-02' }]);
    expect(validate(JSON.parse(JSON.stringify([g])))).toEqual([g]);
  });
  it('fills small gaps but never guesses at money', () => {
    expect(validate([{ ...group([]), currency: 'nope!' }])[0]!.currency).toBe('NZD');
    expect(validate([{ ...group([{ ...ex(1, 'a', { a: 1 }), date: '' }]) }])[0]!.expenses[0]!.date).toBe('2026-12-01');
    for (const amount of [null, '12', 1.5, -100]) expect(() => validate([group([{ ...ex(1, 'a', { a: 1 }), amount: amount as number }])])).toThrow('An amount in Flat is damaged');
    expect(() => validate({})).toThrow("isn't a Split backup");
  });
});
