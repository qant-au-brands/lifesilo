# LifeSilo

LifeSilo is a home emergency preparedness tool. It keeps a household's store of food, water and
other supplies, from garbage bags to batteries, and answers three questions:

1. **What do we hold, and how long would it last?** Days of cover, need by need.
2. **What do we buy next?** The shortfall against a goal of so many days.
3. **What do we eat, and in what order?** A menu checked against the stock, and every dated
   pack used earliest best-before first.

The idea is that the store is the household's own supermarket. You take from it for ordinary
cooking and the weekly shop buys back what you took, so nothing is stored and forgotten.

It runs on your own machine with no account and no internet connection, because the time you
need it is the time the power or the network is down. The whole record is one JSON file.

## What Works Today

- **Needs and products.** A need is what the household has to hold, in one measure: Water in
  litres, Rice in grams, Tinned vegetables in tins. A product is what you actually buy, with its
  size in that measure: a 1.5 L bottle counts as 1.5 of Water, a 10 L container as 10. Any
  product counts toward its need, so buying a different size never leaves the list asking for
  more.
- **A goal in days of cover.** Each need with a daily use is targeted at that use times the goal,
  rounded up to a whole unit. A need with no daily use keeps a fixed target. Every view can be
  shown at another goal as a what-if, and a what-if is never saved. Every target and shortfall
  says which goal it is for.
- **Lots.** Each purchase is a lot with an optional best-before date (`YYYY-MM` or
  `YYYY-MM-DD`; a month-only date is good to the end of that month). Stock is used earliest
  best-before first, undated last. Using an amount of a need ("15 L of water") takes it across
  every product, opening packs as needed.
- **A log that tells use from corrections.** Buys, uses, corrections (with a reason, never
  counted as use) and discards (thrown out, given away) are separate kinds of entry.
- **A printable tick list.** One box per pack on hand, named by the product it actually is, in
  the order to use it. Tick boxes on paper as packs are taken, tick the same boxes on screen,
  and apply them. Every tick is checked before any is applied.
- **Recipes and a menu.** A recipe is a meal made from needs, each in the need's own measure
  (half a tin is 0.5), with the meals it suits. Only a recipe marked as an emergency meal can go
  on the menu; others are kept as ordinary recipes. The menu places emergency meals in a cycle of
  days that repeats, by breakfast, lunch, dinner and snacks. Changes to the cycle are a draft until
  Calculate Inventory saves them. Two builds fill the whole cycle: from the stock held now, leaving
  a meal empty once nothing left covers it, or for the best variety whatever the stock, so the
  shopping list shows what that menu needs. Both use each recipe as rarely as they can and keep
  meals that share needs off the same and neighbouring days. A recipe made from what is left of
  another (the rest of a loaf) always takes the next meal it suits after that recipe, whether the
  cycle is built or edited by hand, so nothing goes stale. A need the menu uses takes its
  daily use from the menu, so the menu and the targets cannot disagree; other needs (water,
  pets, household) keep the daily use you give them. The menu is checked against the stock: how many cycles each need covers, and the
  first meal it would go short at. Eating a meal takes every ingredient from the stock in
  best-before order, or changes nothing if any is short.
- **A buying plan over several shops.** What is short at the goal, priority 1 first, bought as
  whole packs of one product per need: the cheapest per unit of its measure, or the largest pack
  when nothing has a price. The packs are split evenly over the number of shops you choose, or
  each shop is filled up to a budget; a pack dearer than the budget gets a shop to itself, and a
  pack with no price costs nothing in the totals.
- **Export and import** of the whole record as JSON. An import is checked in full and refused,
  with every problem listed, if anything in it is wrong.

## Running It

Node 22 or later.

```sh
npm install
npm run sample     # copies the sample household into data/ (refuses to overwrite)
npm start          # builds the interface, then serves it on http://127.0.0.1:4820/
npm run dev        # the same server with the interface reloading as you edit
npm test
npm run typecheck
npm run build
```

The record is `household.json` in the data folder: `data/` in this folder unless
`LIFESILO_DATA` names another. With no record there the app starts an empty household.
`LIFESILO_PORT` changes the port. The server listens on 127.0.0.1 unless `LIFESILO_HOST` names
another address, and it has no login.

## Run in a Container

The image holds the server and the built interface. It listens on port 4820 inside the
container and keeps the record in `/data`, so one port and one volume are all a home server or
an offline box needs to give it.

```sh
docker compose up -d       # builds the image and serves http://127.0.0.1:4820/
```

Or without compose:

```sh
docker build -t lifesilo .
docker run -d -p 127.0.0.1:4820:4820 -v lifesilo-data:/data --restart unless-stopped lifesilo
```

The record survives restarts and rebuilds in the volume. To start from the sample household, open
Household and import `fixtures/household.json`. The port is published on 127.0.0.1 only; to reach
it from the other devices in the house, publish `4820:4820` instead. There is no login, so do that
only on a network you trust. The server runs as the image's `node` user and takes ownership of
`/data` when it starts, so a host folder created by root can be mounted there too.

## The Sample Household

`fixtures/household.json` is a real household's record: two people, two large dogs and two
cats, at a 7-day goal, after one week of use in December 2026, with the week of meals it was
planned around. Its food figures come from that menu; water, pet food and household figures are
the household's own estimates. It has no prices and no best-before dates yet. The tests use it for
known values: at 7 days it is short of 33 L of water, 800 g of arepa flour and one pack of coffee
or tea, and the menu goes short of arepa flour at the first breakfast.

## Layout

| Path | What it holds |
|---|---|
| `packages/core` | The record's types, every change as an action (`actions.ts`), stock sums (`stock.ts`), the views (`views.ts`), the menu and its check (`menu.ts`), the buying plan (`plan.ts`) and the import check (`validate.ts`). No I/O. |
| `packages/server` | The local HTTP server and the record on disk (`store.ts`). |
| `packages/ui` | The React interface, one file per tab. It calls the core's view functions itself. |
| `fixtures` | The sample household. |
| `scripts` | `load-sample.ts`, behind `npm run sample`. |
| `Dockerfile`, `compose.yaml` | The container image and a compose file to run it. |

Every change goes through `applyAction(state, action, today)` in the core. It works on a copy
and throws an `ActionError` without changing anything if the action cannot be made. The server
applies actions one at a time and writes the record to a temporary file before renaming it into
place.

### The API

| Route | What it does |
|---|---|
| `GET /api/health` | `{"ok": true}` while the server is up |
| `GET /api/state` | The record and today's date |
| `POST /api/actions` | Applies one action (JSON); 400 with the reason if refused |
| `GET /api/export` | The record as a download |
| `POST /api/import` | Replaces the record after checking it; 400 with every problem if it fails |

POST bodies must be `application/json`. A record saved by an older version is upgraded when it
is loaded or imported.

## Not Yet

Planned, and left out of this first version on purpose:

- Medicines and first aid, with expiry dates and what each person takes.
- Shelf-life guidance for common items.
- Barcode entry.
- Installing it as an offline web app.

## Licence

MIT. See [LICENSE](./LICENSE).
