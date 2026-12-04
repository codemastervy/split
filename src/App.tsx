import { useEffect, useRef, useState } from 'react';
import { balances, exactGap, parseMoney, settle, shares, spentBy, toCsv, type Expense, type Group, type SplitMode } from './lib/split';

const KEY = 'split.v1';
const CATEGORIES = ['Food', 'Groceries', 'Rent', 'Power & internet', 'Transport', 'Fun', 'Accommodation', 'Other'];
const btn = 'h-11 rounded-lg px-4 font-medium';
const primary = `${btn} bg-accent text-paper font-semibold`;
const ghost = `${btn} border border-line hover:border-accent`;
const field = 'mt-1 h-11 w-full rounded-lg border border-line bg-paper px-3';
const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const uid = () => crypto.randomUUID();

function validate(x: unknown): Group[] {
  if (!Array.isArray(x)) throw new Error("That file isn't a Split backup.");
  for (const g of x as Group[]) if (typeof g?.id !== 'string' || !Array.isArray(g.people) || !Array.isArray(g.expenses) || !Array.isArray(g.payments)) throw new Error('A group in that file is damaged.');
  return x as Group[];
}
function useGroups() {
  const [groups, setGroups] = useState<Group[]>(() => {
    try {
      return validate(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
    } catch {
      return [];
    }
  });
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(groups));
  }, [groups]);
  return [groups, setGroups] as const;
}
function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function App() {
  const [groups, setGroups] = useGroups();
  const [open, setOpen] = useState<string | null>(null);
  const g = groups.find((x) => x.id === open);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [open]);
  const update = (fn: (g: Group) => Group) => g && setGroups((gs) => gs.map((x) => (x.id === g.id ? fn(x) : x)));
  return (
    <div className="mx-auto max-w-5xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-16 sm:px-6">
      <header className="flex items-center justify-between gap-3 py-4">
        <button onClick={() => setOpen(null)} className="text-3xl font-bold tracking-tight">
          Split
        </button>
        {g && (
          <button onClick={() => setOpen(null)} className="text-sm text-muted hover:text-ink">
            ← All groups
          </button>
        )}
      </header>
      {g ? (
        <GroupPage
          g={g}
          update={update}
          onDelete={() => {
            setGroups((gs) => gs.filter((x) => x.id !== g.id));
            setOpen(null);
          }}
        />
      ) : (
        <Groups groups={groups} setGroups={setGroups} open={setOpen} />
      )}
    </div>
  );
}

function money(g: Pick<Group, 'currency'>) {
  const f = new Intl.NumberFormat(undefined, { style: 'currency', currency: g.currency, currencyDisplay: 'narrowSymbol' });
  return (c: number) => f.format(c / 100);
}

function Groups({ groups, setGroups, open }: { groups: Group[]; setGroups: ReturnType<typeof useGroups>[1]; open: (id: string) => void }) {
  const [making, setMaking] = useState(groups.length === 0);
  const [name, setName] = useState('');
  const [people, setPeople] = useState('');
  const [currency, setCurrency] = useState('NZD');
  const [msg, setMsg] = useState('');
  const create = (g: Group) => {
    setGroups((gs) => [g, ...gs]);
    open(g.id);
  };
  return (
    <div className="space-y-6">
      <ul className="grid gap-3 sm:grid-cols-2">
        {groups.map((g) => {
          const m = money(g);
          const plan = settle(balances(g));
          const total = g.expenses.reduce((s, e) => s + e.amount, 0);
          return (
            <li key={g.id}>
              <button onClick={() => open(g.id)} className="w-full rounded-xl border border-line bg-card p-4 text-left hover:border-accent">
                <h2 className="font-semibold">{g.name}</h2>
                <p className="text-sm text-muted">
                  {g.people.map((p) => p.name).join(', ')} · {m(total)} spent
                </p>
                <p className={`mt-2 text-sm font-medium ${plan.length ? 'text-accent' : 'text-muted'}`}>{plan.length ? `${plan.length} payment${plan.length > 1 ? 's' : ''} to settle up` : 'All square'}</p>
              </button>
            </li>
          );
        })}
      </ul>
      {making ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const names = [...new Set(people.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))];
            if (!name.trim()) return setMsg('Give the group a name.');
            if (names.length < 2) return setMsg('Add at least two people, separated by commas.');
            create({ id: uid(), name: name.trim(), currency, people: names.map((n) => ({ id: uid(), name: n })), expenses: [], payments: [], created: todayKey() });
          }}
          className="max-w-xl space-y-4 rounded-2xl border border-line bg-card p-6"
        >
          <div>
            <h2 className="text-xl font-semibold">New group</h2>
            <p className="text-muted">A flat, a trip, a dinner: anything where people share costs.</p>
          </div>
          <label className="block text-sm font-medium">
            Name
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Flat at 12 Grey St" className={field} />
          </label>
          <label className="block text-sm font-medium">
            People
            <input value={people} onChange={(e) => setPeople(e.target.value)} placeholder="Aroha, Ben, Priya" className={field} />
          </label>
          <label className="block text-sm font-medium">
            Currency
            <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={field}>
              {['NZD', 'AUD', 'USD', 'GBP', 'EUR', 'CAD', 'INR', 'JPY', 'SGD', 'THB', 'FJD'].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          {msg && <p className="text-sm text-late">{msg}</p>}
          <div className="flex flex-wrap gap-2">
            <button className={primary}>Create group</button>
            <button type="button" onClick={() => create(example())} className={ghost}>
              Try an example
            </button>
            {groups.length > 0 && (
              <button type="button" onClick={() => setMaking(false)} className={`${btn} text-muted`}>
                Cancel
              </button>
            )}
          </div>
        </form>
      ) : (
        <button onClick={() => setMaking(true)} className={ghost}>
          + New group
        </button>
      )}
      <section className="flex flex-wrap items-center gap-2 border-t border-line pt-4 text-sm">
        <span className="text-muted">Groups are saved in this browser.</span>
        <button onClick={() => download(`split-backup-${todayKey()}.json`, JSON.stringify(groups), 'application/json')} className="h-9 rounded-lg border border-line px-3">
          Back up
        </button>
        <label className="flex h-9 cursor-pointer items-center rounded-lg border border-line px-3">
          Restore…
          <input
            type="file"
            accept=".json"
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const gs = validate(JSON.parse(await f.text()));
                // groups with the same id are replaced, others added: so a friend's backup merges in
                if (confirm(`Load ${gs.length} groups from this file? Groups you already have with the same name and history are updated.`)) setGroups((cur) => [...gs, ...cur.filter((c) => !gs.some((x) => x.id === c.id))]);
              } catch (err) {
                alert(err instanceof SyntaxError ? "That file isn't a Split backup." : (err as Error).message);
              }
            }}
          />
        </label>
      </section>
    </div>
  );
}

type Tab = 'expenses' | 'balances' | 'stats' | 'settings';

function GroupPage({ g, update, onDelete }: { g: Group; update: (fn: (g: Group) => Group) => void; onDelete: () => void }) {
  const [tab, setTab] = useState<Tab>('expenses');
  const [editing, setEditing] = useState<Expense | 'new' | null>(null);
  const m = money(g);
  const name = (id: string) => g.people.find((p) => p.id === id)?.name ?? 'Someone';
  const bal = balances(g);
  const plan = settle(bal);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">{g.name}</h2>
          <p className="text-muted">{g.people.map((p) => p.name).join(', ')}</p>
        </div>
        <button onClick={() => setEditing('new')} className={primary}>
          + Add expense
        </button>
      </div>
      <nav className="flex gap-1">
        {(['expenses', 'balances', 'stats', 'settings'] as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`h-10 rounded-lg px-3 text-sm font-medium capitalize ${tab === t ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
            {t === 'balances' && plan.length ? `Balances (${plan.length})` : t}
          </button>
        ))}
      </nav>

      {tab === 'expenses' &&
        (g.expenses.length === 0 ? (
          <p className="text-muted">No expenses yet. Add the first one: who paid, how much, and who it was for.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
            {[...g.expenses]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((e) => {
                const n = Object.keys(shares(e)).length;
                return (
                  <li key={e.id}>
                    <button onClick={() => setEditing(e)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper">
                      <span className="w-14 shrink-0 text-sm text-muted">{new Date(`${e.date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{e.what}</span>
                        <span className="text-sm text-muted">
                          {name(e.paidBy)} paid · {n === g.people.length && e.mode === 'equal' ? 'split with everyone' : `for ${n} ${n === 1 ? 'person' : 'people'}`}
                        </span>
                      </span>
                      <span className="font-semibold">{m(e.amount)}</span>
                    </button>
                  </li>
                );
              })}
          </ul>
        ))}

      {tab === 'balances' && (
        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-xl border border-line bg-card p-5">
            <h3 className="font-semibold">Where everyone stands</h3>
            <ul className="mt-3 space-y-2">
              {g.people.map((p) => (
                <li key={p.id} className="flex justify-between">
                  <span>{p.name}</span>
                  <span className={bal[p.id]! > 0 ? 'font-medium text-accent' : bal[p.id]! < 0 ? 'font-medium text-late' : 'text-muted'}>
                    {bal[p.id]! > 0 ? `gets back ${m(bal[p.id]!)}` : bal[p.id]! < 0 ? `owes ${m(-bal[p.id]!)}` : 'square'}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          <section className="rounded-xl border border-line bg-card p-5">
            <h3 className="font-semibold">To settle up</h3>
            {plan.length === 0 ? (
              <p className="mt-2 text-muted">Everyone's square.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {plan.map((t) => (
                  <li key={t.from + t.to} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <b>{name(t.from)}</b> pays <b>{name(t.to)}</b> {m(t.amount)}
                    </span>
                    <button onClick={() => update((x) => ({ ...x, payments: [...x.payments, { id: uid(), ...t, date: todayKey() }] }))} className="h-9 rounded-lg border border-line px-3 text-sm hover:border-accent">
                      Mark paid
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {g.payments.length > 0 && (
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer text-muted">{g.payments.length} payments made</summary>
                <ul className="mt-2 space-y-1">
                  {[...g.payments].reverse().map((p) => (
                    <li key={p.id} className="flex justify-between gap-2">
                      <span>
                        {p.date}: {name(p.from)} → {name(p.to)} {m(p.amount)}
                      </span>
                      <button onClick={() => update((x) => ({ ...x, payments: x.payments.filter((y) => y.id !== p.id) }))} className="text-muted hover:text-late">
                        Undo
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        </div>
      )}

      {tab === 'stats' && <Stats g={g} />}

      {tab === 'settings' && <Settings g={g} update={update} onDelete={onDelete} />}

      <ExpenseDialog
        g={g}
        e={editing}
        onClose={() => setEditing(null)}
        onSave={(e) => {
          update((x) => ({ ...x, expenses: x.expenses.some((y) => y.id === e.id) ? x.expenses.map((y) => (y.id === e.id ? e : y)) : [...x.expenses, e] }));
          setEditing(null);
        }}
        onDelete={(id) => {
          update((x) => ({ ...x, expenses: x.expenses.filter((y) => y.id !== id) }));
          setEditing(null);
        }}
      />
    </div>
  );
}

function Stats({ g }: { g: Group }) {
  const m = money(g);
  const total = g.expenses.reduce((s, e) => s + e.amount, 0);
  const cats = Object.entries(g.expenses.reduce<Record<string, number>>((a, e) => ({ ...a, [e.category]: (a[e.category] ?? 0) + e.amount }), {})).sort((a, b) => b[1] - a[1]);
  const spent = spentBy(g);
  const paid = g.expenses.reduce<Record<string, number>>((a, e) => ({ ...a, [e.paidBy]: (a[e.paidBy] ?? 0) + e.amount }), {});
  const max = Math.max(1, ...cats.map(([, v]) => v));
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="rounded-xl border border-line bg-card p-5">
        <h3 className="font-semibold">{m(total)} in total</h3>
        <ul className="mt-3 space-y-3">
          {cats.map(([c, v]) => (
            <li key={c}>
              <div className="flex justify-between text-sm">
                <span>{c}</span>
                <span>{m(v)}</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-accent-soft">
                <div className="h-2 rounded-full bg-accent" style={{ width: `${(v / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-xl border border-line bg-card p-5">
        <h3 className="font-semibold">By person</h3>
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-1 font-medium" />
              <th className="py-1 text-right font-medium">Paid</th>
              <th className="py-1 text-right font-medium">Their share</th>
            </tr>
          </thead>
          <tbody>
            {g.people.map((p) => (
              <tr key={p.id} className="border-t border-line">
                <td className="py-2">{p.name}</td>
                <td className="py-2 text-right">{m(paid[p.id] ?? 0)}</td>
                <td className="py-2 text-right">{m(spent[p.id] ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Settings({ g, update, onDelete }: { g: Group; update: (fn: (g: Group) => Group) => void; onDelete: () => void }) {
  const [newPerson, setNewPerson] = useState('');
  const used = (id: string) => g.expenses.some((e) => e.paidBy === id || id in e.split) || g.payments.some((p) => p.from === id || p.to === id);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="space-y-3 rounded-xl border border-line bg-card p-5">
        <label className="block text-sm font-medium">
          Group name
          <input value={g.name} onChange={(e) => update((x) => ({ ...x, name: e.target.value }))} className={field} />
        </label>
        <h3 className="pt-2 font-semibold">People</h3>
        <ul className="space-y-2">
          {g.people.map((p) => (
            <li key={p.id} className="flex items-center gap-2">
              <input value={p.name} onChange={(e) => update((x) => ({ ...x, people: x.people.map((y) => (y.id === p.id ? { ...y, name: e.target.value } : y)) }))} className="h-10 flex-1 rounded-lg border border-line bg-paper px-3" aria-label="Name" />
              <button
                disabled={used(p.id)}
                title={used(p.id) ? 'They have expenses or payments in this group' : undefined}
                onClick={() => update((x) => ({ ...x, people: x.people.filter((y) => y.id !== p.id) }))}
                className="h-10 rounded-lg px-3 text-sm text-late disabled:text-muted disabled:opacity-50"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newPerson.trim()) return;
            update((x) => ({ ...x, people: [...x.people, { id: uid(), name: newPerson.trim() }] }));
            setNewPerson('');
          }}
          className="flex gap-2"
        >
          <input value={newPerson} onChange={(e) => setNewPerson(e.target.value)} placeholder="Add someone" className="h-10 flex-1 rounded-lg border border-line bg-paper px-3" />
          <button className="h-10 rounded-lg border border-line px-3 text-sm">Add</button>
        </form>
      </section>
      <section className="space-y-3 rounded-xl border border-line bg-card p-5">
        <h3 className="font-semibold">Share and export</h3>
        <p className="text-sm text-muted">Send the group file to the others so they can load it in their Split (Restore on the home page), or open the spreadsheet in Excel or Google Sheets.</p>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => download(`${g.name}.split.json`, JSON.stringify([g]), 'application/json')} className={ghost}>
            Group file
          </button>
          <button onClick={() => download(`${g.name}.csv`, toCsv(g, (c) => (c / 100).toFixed(2)), 'text/csv')} className={ghost}>
            Spreadsheet (CSV)
          </button>
        </div>
        <button onClick={() => confirm(`Delete ${g.name} and all its expenses?`) && onDelete()} className={`${btn} text-late hover:bg-late-soft`}>
          Delete group
        </button>
      </section>
    </div>
  );
}

function ExpenseDialog({ g, e, onClose, onSave, onDelete }: { g: Group; e: Expense | 'new' | null; onClose: () => void; onSave: (e: Expense) => void; onDelete: (id: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (e && d && !d.open) d.showModal();
    if (!e && d?.open) d.close();
  }, [e]);
  return (
    <dialog ref={ref} onClose={onClose} className="m-auto max-h-[92dvh] w-[min(34rem,calc(100vw-2rem))] rounded-2xl border border-line bg-card p-0 text-ink">
      {e && <ExpenseForm key={e === 'new' ? 'new' : e.id} g={g} e={e === 'new' ? null : e} onSave={onSave} onDelete={onDelete} onClose={onClose} />}
    </dialog>
  );
}

function ExpenseForm({ g, e, onSave, onDelete, onClose }: { g: Group; e: Expense | null; onSave: (e: Expense) => void; onDelete: (id: string) => void; onClose: () => void }) {
  const m = money(g);
  const [what, setWhat] = useState(e?.what ?? '');
  const [amount, setAmount] = useState(e ? (e.amount / 100).toFixed(2) : '');
  const [paidBy, setPaidBy] = useState(e?.paidBy ?? g.people[0]!.id);
  const [date, setDate] = useState(e?.date ?? todayKey());
  const [category, setCategory] = useState(e?.category ?? 'Food');
  const [mode, setMode] = useState<SplitMode>(e?.mode ?? 'equal');
  // per person: included (equal), share count (shares), amount text (exact)
  const [incl, setIncl] = useState<Record<string, boolean>>(() => Object.fromEntries(g.people.map((p) => [p.id, e ? p.id in e.split : true])));
  const [sh, setSh] = useState<Record<string, string>>(() => Object.fromEntries(g.people.map((p) => [p.id, e?.mode === 'shares' ? String(e.split[p.id] ?? 0) : '1'])));
  const [ex, setEx] = useState<Record<string, string>>(() => Object.fromEntries(g.people.map((p) => [p.id, e?.mode === 'exact' && e.split[p.id] !== undefined ? (e.split[p.id]! / 100).toFixed(2) : ''])));
  const [err, setErr] = useState('');
  const cents = parseMoney(amount);
  const split: Record<string, number> =
    mode === 'equal'
      ? Object.fromEntries(g.people.filter((p) => incl[p.id]).map((p) => [p.id, 1]))
      : mode === 'shares'
        ? Object.fromEntries(g.people.filter((p) => Number(sh[p.id]) > 0).map((p) => [p.id, Number(sh[p.id])]))
        : Object.fromEntries(g.people.filter((p) => parseMoney(ex[p.id] ?? '')).map((p) => [p.id, parseMoney(ex[p.id]!)!]));
  const preview = cents ? shares({ amount: cents, mode, split }) : {};
  const gap = mode === 'exact' && cents ? exactGap({ amount: cents, split }) : 0;
  return (
    <form
      onSubmit={(ev) => {
        ev.preventDefault();
        if (!what.trim()) return setErr('What was it for?');
        if (!cents) return setErr('Enter the amount.');
        if (!Object.keys(split).length) return setErr('Pick who it was for.');
        if (gap !== 0) return setErr(`The amounts are ${m(Math.abs(gap))} ${gap > 0 ? 'short of' : 'over'} the total.`);
        onSave({ id: e?.id ?? uid(), what: what.trim(), amount: cents, date, paidBy, mode, split, category });
      }}
      className="space-y-4 p-5"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">{e ? 'Edit expense' : 'New expense'}</h2>
        <button type="button" onClick={onClose} className="px-2 text-muted" aria-label="Close">
          ✕
        </button>
      </div>
      <div className="grid grid-cols-[1fr_8rem] gap-3">
        <label className="text-sm font-medium">
          What for
          <input autoFocus value={what} onChange={(ev) => setWhat(ev.target.value)} placeholder="Groceries" className={field} />
        </label>
        <label className="text-sm font-medium">
          Amount
          <input value={amount} onChange={(ev) => setAmount(ev.target.value)} inputMode="decimal" placeholder="0.00" className={field} />
        </label>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <label className="text-sm font-medium">
          Paid by
          <select value={paidBy} onChange={(ev) => setPaidBy(ev.target.value)} className={field}>
            {g.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          Date
          <input type="date" value={date} onChange={(ev) => setDate(ev.target.value)} className={field} />
        </label>
        <label className="text-sm font-medium">
          Category
          <select value={category} onChange={(ev) => setCategory(ev.target.value)} className={field}>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Split</legend>
        <div className="mb-3 inline-flex rounded-lg border border-line p-1">
          {(['equal', 'shares', 'exact'] as SplitMode[]).map((x) => (
            <button key={x} type="button" onClick={() => setMode(x)} className={`h-9 rounded-md px-3 text-sm ${mode === x ? 'bg-accent text-paper' : ''}`}>
              {x === 'equal' ? 'Equally' : x === 'shares' ? 'By shares' : 'Exact amounts'}
            </button>
          ))}
        </div>
        <ul className="space-y-2">
          {g.people.map((p) => (
            <li key={p.id} className="flex min-h-11 items-center gap-3">
              {mode === 'equal' ? (
                <label className="flex flex-1 items-center gap-3">
                  <input type="checkbox" checked={!!incl[p.id]} onChange={(ev) => setIncl({ ...incl, [p.id]: ev.target.checked })} className="size-5 accent-[var(--color-accent)]" />
                  {p.name}
                </label>
              ) : (
                <>
                  <span className="flex-1">{p.name}</span>
                  {mode === 'shares' ? (
                    <input value={sh[p.id]} onChange={(ev) => setSh({ ...sh, [p.id]: ev.target.value.replace(/[^\d.]/g, '') })} inputMode="decimal" className="h-10 w-20 rounded-lg border border-line bg-paper px-2 text-right" aria-label={`${p.name}'s shares`} />
                  ) : (
                    <input value={ex[p.id]} onChange={(ev) => setEx({ ...ex, [p.id]: ev.target.value })} inputMode="decimal" placeholder="0.00" className="h-10 w-28 rounded-lg border border-line bg-paper px-2 text-right" aria-label={`${p.name}'s amount`} />
                  )}
                </>
              )}
              <span className="w-20 text-right text-sm text-muted">{preview[p.id] ? m(preview[p.id]!) : ''}</span>
            </li>
          ))}
        </ul>
        {mode === 'exact' && cents ? <p className={`mt-2 text-sm ${gap ? 'text-late' : 'text-muted'}`}>{gap === 0 ? 'Adds up.' : `${m(Math.abs(gap))} ${gap > 0 ? 'left to assign' : 'too much'}`}</p> : null}
      </fieldset>
      {err && <p className="text-sm text-late">{err}</p>}
      <div className="flex gap-2">
        <button className={primary}>Save</button>
        {e && (
          <button type="button" onClick={() => confirm(`Delete ${e.what}?`) && onDelete(e.id)} className={`${btn} ml-auto text-late hover:bg-late-soft`}>
            Delete
          </button>
        )}
      </div>
    </form>
  );
}

function example(): Group {
  const [a, b, c] = [uid(), uid(), uid()];
  const day = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const all = { [a]: 1, [b]: 1, [c]: 1 };
  return {
    id: uid(),
    name: 'Queenstown trip',
    currency: 'NZD',
    people: [
      { id: a, name: 'Aroha' },
      { id: b, name: 'Ben' },
      { id: c, name: 'Priya' },
    ],
    expenses: [
      { id: uid(), what: 'Airbnb, 3 nights', amount: 54000, date: day(6), paidBy: a, mode: 'equal', split: all, category: 'Accommodation' },
      { id: uid(), what: 'Petrol', amount: 9650, date: day(6), paidBy: b, mode: 'equal', split: all, category: 'Transport' },
      { id: uid(), what: 'Fergburger', amount: 6870, date: day(5), paidBy: c, mode: 'equal', split: all, category: 'Food' },
      { id: uid(), what: 'Skyline gondola + luge', amount: 21300, date: day(4), paidBy: b, mode: 'exact', split: { [a]: 7100, [b]: 7100, [c]: 7100 }, category: 'Fun' },
      { id: uid(), what: 'Groceries', amount: 8420, date: day(4), paidBy: a, mode: 'shares', split: { [a]: 1, [b]: 2, [c]: 1 }, category: 'Groceries' },
    ],
    payments: [],
    created: day(7),
  };
}
