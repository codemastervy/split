# Split

Share costs with flatmates, on a trip, or after a dinner, and see who owes whom.

**[Open the app](https://codemastervy.github.io/split/)**. It's the full app, not a demo: nothing to sign up for, and everything you enter is saved in your browser on your device.

<p>
  <img src="docs/screenshots/laptop.png" alt="split on a laptop" width="49%">
  <img src="docs/screenshots/laptop-2.png" alt="Another split screen on a laptop" width="49%">
</p>
<p align="center"><img src="docs/screenshots/phone.png" alt="split on a phone" width="280"></p>

- **Groups** with any number of people and their own currency (yen and others without cents split into whole units).
- **Split each expense** equally (between everyone or some), by shares (a couple counts as two), or by exact amounts, with a live preview and a check that the amounts add up. Rounding is done to the cent, so totals always match. Type sums like `12.50 + 8` as the amount.
- **Repeats:** rent, power or internet can add themselves every week, fortnight or month.
- **Balances:** who gets money back and who owes, plus the few payments that settle everyone (the biggest debts go first). Mark them paid, record a part payment, or undo, and share who owes what in the group chat.
- **Stats:** spending by category and month, and what each person paid against their share.
- **Share:** send the group file to the others to load into their Split. Both copies are put together, so everyone can add expenses and swap files. Or export a spreadsheet (CSV).
- Works on phones and laptops, light and dark mode, and without a connection. Everything is stored in your browser; back up and restore as a file.

## Sync across devices (optional, not switched on)

A Cloudflare Worker with passkey sign-in and a D1 database is ready in `worker/`, and the app side is in `src/cloud/`. It stays off until you deploy the Worker and set one repo variable. See [docs/CLOUD.md](docs/CLOUD.md).

## Run it

```sh
npm install
npm run dev      # http://localhost:5173
npm test
npm run build    # static files in dist/
```
