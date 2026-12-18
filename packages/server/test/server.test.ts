import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import type http from 'node:http';
import type {AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {createApp} from '../src/app.ts';
import {HouseholdStore} from '../src/store.ts';

let dir: string;
let server: http.Server;
let base: string;

async function start(): Promise<HouseholdStore> {
  const store = new HouseholdStore(dir, () => '2026-12-15');
  await store.load();
  server = createApp({store, uiDist: path.join(dir, 'no-ui')});
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return store;
}

const post = (route: string, body: unknown, type = 'application/json') =>
  fetch(`${base}${route}`, {method: 'POST', headers: {'content-type': type}, body: JSON.stringify(body)});

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'lifesilo-'));
});

afterEach(async () => {
  await new Promise(resolve => server.close(resolve));
  await rm(dir, {recursive: true, force: true});
});

describe('the server', () => {
  it('upgrades a version 1 record when it loads, and writes version 3 on the next change', async () => {
    const v1 = {version: 1, household: {name: 'Old', people: 1, pets: [], goalDays: 7}, needs: [], products: [], lots: [], log: [], nextId: 1};
    await writeFile(path.join(dir, 'household.json'), JSON.stringify(v1));
    await start();
    expect((await (await fetch(`${base}/api/state`)).json()).state.menu).toEqual({days: 7, slots: []});
    await post('/api/actions', {type: 'setHousehold', people: 2});
    expect(JSON.parse(await readFile(path.join(dir, 'household.json'), 'utf8'))).toMatchObject({version: 3, recipes: []});
  });

  it('answers a health check', async () => {
    await start();
    const res = await fetch(`${base}/api/health`);
    expect([res.status, await res.json()]).toEqual([200, {ok: true}]);
  });

  it('starts an empty household when the data folder has no record', async () => {
    await start();
    const body = await (await fetch(`${base}/api/state`)).json();
    expect(body.today).toBe('2026-12-15');
    expect(body.state.needs).toEqual([]);
  });

  it('applies an action and writes it to the record', async () => {
    await start();
    const res = await post('/api/actions', {type: 'addNeed', need: {name: 'Water', category: 'water', measure: 'L', perDay: 13}});
    expect(res.status).toBe(200);
    const saved = JSON.parse(await readFile(path.join(dir, 'household.json'), 'utf8'));
    expect(saved.needs.map((n: {name: string}) => n.name)).toEqual(['Water']);
  });

  it('answers a refused action with 400 and its reason, and saves nothing', async () => {
    await start();
    const res = await post('/api/actions', {type: 'buy', productId: 1, qty: 2});
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('no product with id 1');
    await expect(readFile(path.join(dir, 'household.json'))).rejects.toThrow();
  });

  it('only takes JSON bodies', async () => {
    await start();
    const res = await post('/api/actions', {type: 'setHousehold', name: 'x'}, 'text/plain');
    expect(res.status).toBe(415);
  });

  it('round-trips a record through export and import', async () => {
    const sample = await readFile(new URL('../../../fixtures/household.json', import.meta.url), 'utf8');
    await start();
    expect((await post('/api/import', JSON.parse(sample))).status).toBe(200);
    const exported = await fetch(`${base}/api/export`);
    expect(exported.headers.get('content-disposition')).toBe('attachment; filename="lifesilo-2026-12-15.json"');
    expect(await exported.json()).toEqual(JSON.parse(sample));
  });

  it('refuses to import a broken record and keeps the one it has', async () => {
    await start();
    await post('/api/actions', {type: 'setHousehold', name: 'Kept'});
    const res = await post('/api/import', {version: 1});
    expect(res.status).toBe(400);
    expect((await res.json()).problems).toContain('household is missing');
    expect((await (await fetch(`${base}/api/state`)).json()).state.household.name).toBe('Kept');
  });

  it('reads the record already in the data folder', async () => {
    const sample = await readFile(new URL('../../../fixtures/household.json', import.meta.url), 'utf8');
    await writeFile(path.join(dir, 'household.json'), sample);
    await start();
    const body = await (await fetch(`${base}/api/state`)).json();
    expect(body.state.household.name).toBe('Adam and Paula');
  });

  it('applies changes one at a time', async () => {
    await start();
    await post('/api/actions', {type: 'addNeed', need: {name: 'Water', category: 'water', measure: 'L'}});
    await post('/api/actions', {type: 'addProduct', product: {needId: 1, name: 'Bottle', size: 1.5}});
    const buys = await Promise.all(Array.from({length: 10}, () => post('/api/actions', {type: 'buy', productId: 2, qty: 1})));
    expect(buys.every(r => r.status === 200)).toBe(true);
    const saved = JSON.parse(await readFile(path.join(dir, 'household.json'), 'utf8'));
    expect(saved.lots).toHaveLength(10);
    expect(new Set(saved.lots.map((l: {id: number}) => l.id)).size).toBe(10);
  });
});
