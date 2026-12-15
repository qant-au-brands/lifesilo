import {describe, expect, it} from 'vitest';
import {ActionError, applyAction, held, needById, RecordError, tickList, validateState} from '../src/index.ts';
import {household, pantry, run, TODAY} from './fixture.ts';

const lot = (s: ReturnType<typeof pantry>, id: number) => s.lots.find(l => l.id === id);

describe('using stock', () => {
  it('takes packs of a product earliest best-before first, undated last', () => {
    const s = run(pantry(), {type: 'use', productId: 5, qty: 2.5});
    expect(lot(s, 9)).toBeUndefined(); // the 2027-03 lot is gone
    expect(lot(s, 11)!.qty).toBe(0.5); // half a tin left of the undated one
    expect(s.log.slice(-2).map(e => [e.kind, e.lotId, e.qty])).toEqual([
      ['use', 9, 2],
      ['use', 11, 0.5],
    ]);
  });

  it('takes an amount of a need across its pack sizes, opening packs as it goes', () => {
    // 10.5 L: the dated bottles (9 L) go first, then 1.5 L out of a 10 L drum.
    const s = run(pantry(), {type: 'useNeed', needId: 1, amount: 10.5});
    expect(lot(s, 8)).toBeUndefined();
    expect(lot(s, 7)!.qty).toBe(1.85);
    expect(held(s, needById(s, 1)!)).toBe(18.5);
  });

  it('refuses to take more than is held and leaves the record as it was', () => {
    const s = pantry();
    expect(() => applyAction(s, {type: 'use', productId: 6, qty: 2}, TODAY)).toThrow(ActionError);
    expect(() => applyAction(s, {type: 'useNeed', needId: 1, amount: 30}, TODAY)).toThrow('only 29 L of Water on hand');
    expect(lot(s, 10)!.qty).toBe(1);
  });
});

describe('corrections and discards are not consumption', () => {
  it('logs a correction with its signed change and its reason', () => {
    const s = run(pantry(), {type: 'correct', lotId: 9, qty: 0, note: 'entered twice'});
    expect(lot(s, 9)).toBeUndefined();
    expect(s.log.at(-1)).toMatchObject({kind: 'correction', qty: -2, note: 'entered twice'});
    expect(s.log.filter(e => e.kind === 'use')).toEqual([]);
  });

  it('needs a reason for a correction', () => {
    expect(() => run(pantry(), {type: 'correct', lotId: 9, qty: 1, note: ' '})).toThrow('a correction note is required');
  });

  it('logs a discard separately from use', () => {
    const s = run(pantry(), {type: 'discard', lotId: 10, qty: 1, note: 'into the dog food'});
    expect(s.log.at(-1)).toMatchObject({kind: 'discard', product: 'Corn kernels 400 g', qty: 1});
  });

  it('keeps the sample household’s mistaken oats entry as a correction', () => {
    const oats = household().log.filter(e => e.product === 'Rolled oats 1 kg');
    expect(oats.map(e => [e.kind, e.qty])).toEqual([
      ['buy', 0.7],
      ['correction', -0.7],
    ]);
  });
});

describe('ticks from the printed list', () => {
  it('removes one pack per ticked box', () => {
    const s = run(pantry(), {type: 'applyTicks', ticks: {'9': 1, '10': 1}});
    expect(lot(s, 9)!.qty).toBe(1);
    expect(lot(s, 10)).toBeUndefined();
    expect(s.log.slice(-2).every(e => e.kind === 'use' && e.note === 'ticked')).toBe(true);
  });

  it('checks every tick before applying any', () => {
    const s = pantry();
    expect(() => applyAction(s, {type: 'applyTicks', ticks: {'9': 1, '10': 2, '99': 1}}, TODAY)).toThrow(
      'nothing changed: lot 10: 2 ticked but only 1 held; lot 99 is not in the record',
    );
    expect(lot(s, 9)!.qty).toBe(2);
  });

  it('reflects the change on the next printed list', () => {
    const s = run(pantry(), {type: 'applyTicks', ticks: {'10': 1}});
    const veg = tickList(s).categories.find(c => c.category === 'food')!.needs[0];
    expect(veg.lines.map(l => l.product.name)).toEqual(['Peas and carrots 400 g', 'Peas and carrots 400 g']);
  });
});

describe('needs, products and the household', () => {
  it('rejects duplicate names, whatever the case', () => {
    expect(() => run(pantry(), {type: 'addNeed', need: {name: 'water', category: 'water', measure: 'L'}})).toThrow('already a need called water');
  });

  it('will not remove a product still held, or a need with products', () => {
    expect(() => run(pantry(), {type: 'removeProduct', id: 2})).toThrow('still held');
    expect(() => run(pantry(), {type: 'removeNeed', id: 4})).toThrow('still has products');
  });

  it('checks best-before dates', () => {
    expect(() => run(pantry(), {type: 'buy', productId: 2, qty: 1, bestBefore: '2027-02-30'})).toThrow('best-before must be');
    expect(() => run(pantry(), {type: 'buy', productId: 2, qty: 1, bestBefore: '2027-13'})).toThrow('best-before must be');
  });

  it('records the price paid on a buy', () => {
    const s = run(pantry(), {type: 'buy', productId: 5, qty: 1, price: 1.1});
    expect(s.products.find(p => p.id === 5)!.price).toBe(1.1);
  });

  it('sets the goal, and only to a whole number of days', () => {
    expect(run(pantry(), {type: 'setHousehold', goalDays: 14}).household.goalDays).toBe(14);
    expect(() => run(pantry(), {type: 'setHousehold', goalDays: 2.5})).toThrow('whole number of days');
  });
});

describe('loading a record', () => {
  it('accepts the sample household', () => {
    expect(household().needs).toHaveLength(35);
  });

  it('lists what is wrong with a broken record', () => {
    const broken = structuredClone(pantry()) as unknown as Record<string, any>;
    broken.lots[0].productId = 404;
    broken.lots[1].bestBefore = 'soon';
    broken.lots[2].id = broken.lots[0].id;
    try {
      validateState(broken);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(RecordError);
      expect((error as RecordError).problems).toEqual([
        'lots[0].productId does not match a product',
        'lots[1].bestBefore must be null, YYYY-MM or YYYY-MM-DD',
        'lots[2]: id 7 is used twice',
      ]);
    }
  });
});
