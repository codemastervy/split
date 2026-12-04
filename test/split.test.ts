import { describe, expect, it } from 'vitest';
import { balances, exactGap, parseMoney, settle, shares, spentBy, toCsv, type Expense, type Group } from '../src/lib/split';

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
    expect(parseMoney('')).toBeNull();
  });
  it('writes a spreadsheet', () => {
    const csv = toCsv({ ...group([{ ...ex(1000, 'a', { a: 1, b: 1 }), what: 'Pizza, large' }]) }, (c) => (c / 100).toFixed(2));
    expect(csv.split('\n')[0]).toBe('Date,What,Category,Paid by,Amount,A,B,C,D');
    expect(csv.split('\n')[1]).toBe('2026-12-01,"Pizza, large",Food,A,10.00,5.00,5.00,,');
  });
});
