import { describe, expect, it } from 'vitest';
import * as store from '../lib/db';
import { addDays } from '../lib/dates';
import {
  completenessNote, dayTotals, deleteEntries, logFood, logRecipe, quickAdd, repeatMeal, restoreEntries,
  setDayComplete, updateEntry, copyEntries, refreshFromSource,
} from '../lib/diary';
import { foodFromLabel, resolveBarcode } from '../lib/foods';
import { LookupError, offToFood } from '../lib/off';
import { basisFactor, portionNutrients, unitOptions } from '../lib/portion';
import { intakeAverage, rollingAverage, dailyWeights, summariseDays } from '../lib/progress';
import { recipeSnapshot, recipeTotals } from '../lib/recipes';
import { applyImport, exportBackup, planImport } from '../lib/backup';
import { setTargets, targetFor, allTargets } from '../lib/targets';
import type { Food, Recipe } from '../lib/types';

const D = '2026-12-07';
const Y = addDays(D, -1);

function food(p: Partial<Food> & Pick<Food, 'name' | 'per' | 'nutrients'>): Food {
  return { id: store.uid(), source: 'user', createdAt: 1, updatedAt: 1, ...p };
}

describe('portion calculations', () => {
  it('80 kcal / 10 g protein per 100 g logs as 140 kcal and 17.5 g protein at 175 g', async () => {
    const f = food({ name: 'Test food', per: 'g100', nutrients: { kcal: 80, protein: 10 } });
    expect(portionNutrients(f, 175, 'g')).toEqual({ kcal: 140, protein: 17.5 });
    const e = await logFood(f, D, 'lunch', 175, 'g');
    expect(e.nutrients.kcal).toBe(140);
    expect(e.nutrients.protein).toBe(17.5);
    expect((await store.entriesOn(D))[0].nutrients).toEqual({ kcal: 140, protein: 17.5 });
  });

  it('a per-100 mL label logs in mL without assuming the same number of grams', () => {
    const milk = food({ name: 'Milk', per: 'mL100', nutrients: { kcal: 64, protein: 3.4 } });
    expect(portionNutrients(milk, 250, 'mL')).toEqual({ kcal: 160, protein: 8.5 });
    expect(basisFactor(milk, 250, 'g')).toBeNull();
    expect(unitOptions(milk).map((u) => u.unit)).toEqual(['mL']);
    // with a known density (e.g. 1.03 g/mL) grams become available and are converted properly
    const withDensity = { ...milk, density: 1.03 };
    expect(basisFactor(withDensity, 103, 'g')).toBeCloseTo(1, 6);
  });

  it('per-serving labels convert by the label serving size only', () => {
    const bar = food({ name: 'Bar', per: 'serving', serving: { label: '1 bar', g: 40 }, nutrients: { kcal: 200, protein: 20 } });
    expect(portionNutrients(bar, 2, 'serving')).toEqual({ kcal: 400, protein: 40 });
    expect(portionNutrients(bar, 20, 'g')).toEqual({ kcal: 100, protein: 10 });
    expect(basisFactor(bar, 20, 'mL')).toBeNull();
  });

  it('kJ labels are preserved and converted with 4.184', () => {
    const f = foodFromLabel({ name: 'Oats', basis: 'g100', energyUnit: 'kJ', energy: 1548, values: { protein: 11 } });
    expect(f.label?.energy).toBe(1548);
    expect(f.label?.energyUnit).toBe('kJ');
    expect(f.nutrients.kcal).toBeCloseTo(1548 / 4.184, 1);
  });
});

describe('recipes', () => {
  it('a 1,200 g cooked recipe with 1,800 kcal logs 450 kcal for a 300 g portion', async () => {
    const a = food({ name: 'A', per: 'g100', nutrients: { kcal: 300, protein: 10 } });
    const b = food({ name: 'B', per: 'g100', nutrients: { kcal: 100, protein: 5 } });
    const r: Recipe = {
      id: 'r1', name: 'Curry', createdAt: 1, updatedAt: 1, cookedWeightG: 1200,
      ingredients: [
        { foodId: a.id, snapshot: a, amount: 500, unit: 'g' }, // 1500 kcal
        { foodId: b.id, snapshot: b, amount: 300, unit: 'g' }, // 300 kcal
      ],
    };
    expect(recipeTotals(r).nutrients.kcal).toBe(1800);
    const snap = recipeSnapshot(r);
    expect(portionNutrients(snap, 300, 'g')?.kcal).toBe(450);
    const e = await logRecipe(r, D, 'dinner', 300, 'g');
    expect(e.nutrients.kcal).toBe(450);
  });

  it('editing a recipe does not change historical logs until explicitly refreshed', async () => {
    const a = food({ name: 'A', per: 'g100', nutrients: { kcal: 150 } });
    const r: Recipe = { id: 'r2', name: 'Stew', createdAt: 1, updatedAt: 1, cookedWeightG: 1000, ingredients: [{ snapshot: a, amount: 1000, unit: 'g' }] };
    await store.put('recipes', r);
    const e = await logRecipe(r, Y, 'dinner', 200, 'g');
    expect(e.nutrients.kcal).toBe(300);
    await store.put('recipes', { ...r, cookedWeightG: 500, updatedAt: 2 });
    expect((await store.get('entries', e.id))!.nutrients.kcal).toBe(300);
    const refreshed = await refreshFromSource((await store.get('entries', e.id))!);
    expect(refreshed!.nutrients.kcal).toBe(600);
  });
});

describe('repeat meals', () => {
  it('repeating yesterday’s lunch and changing one ingredient leaves yesterday untouched', async () => {
    const rice = food({ name: 'Rice, white, cooked', per: 'g100', nutrients: { kcal: 157.5, protein: 3.1 } });
    const chicken = food({ name: 'Chicken breast, cooked', per: 'g100', nutrients: { kcal: 165, protein: 31 } });
    await logFood(rice, Y, 'lunch', 150, 'g');
    await logFood(chicken, Y, 'lunch', 200, 'g');
    const yBefore = await store.entriesOn(Y);

    const copies = await repeatMeal(Y, 'lunch', D);
    expect(copies).toHaveLength(2);
    const todayRice = copies.find((c) => c.snapshot.name.startsWith('Rice'))!;
    const updated = await updateEntry(todayRice, { amount: 220 });
    expect(updated.nutrients.kcal).toBeCloseTo(346.5, 4);

    const yAfter = await store.entriesOn(Y);
    expect(yAfter).toEqual(yBefore);
    expect(yAfter.find((e) => e.snapshot.name.startsWith('Rice'))!.amount).toBe(150);
    const t = await store.entriesOn(D);
    expect(t.map((e) => e.amount).sort()).toEqual([200, 220]);
  });

  it('delete + undo, move between meals, copy to another date', async () => {
    const f = food({ name: 'Yoghurt', per: 'g100', nutrients: { kcal: 60, protein: 10 } });
    const e = await logFood(f, D, 'breakfast', 200, 'g');
    const removed = await deleteEntries([e.id]);
    expect(await store.entriesOn(D)).toHaveLength(0);
    await restoreEntries(removed);
    expect(await store.entriesOn(D)).toHaveLength(1);
    const moved = await updateEntry(e, { meal: 'snacks' });
    expect(moved.meal).toBe('snacks');
    await copyEntries([moved], addDays(D, 1));
    expect(await store.entriesOn(addDays(D, 1))).toHaveLength(1);
    expect(await store.entriesOn(D)).toHaveLength(1);
  });
});

describe('unknown nutrients', () => {
  it('a calories-only entry leaves protein unknown and flags the daily protein total', async () => {
    const f = food({ name: 'Chicken', per: 'g100', nutrients: { kcal: 165, protein: 31 } });
    await logFood(f, D, 'lunch', 200, 'g'); // 62 g
    await logFood(food({ name: 'Shake', per: 'serving', serving: { label: 'scoop' }, nutrients: { kcal: 200, protein: 50 } }), D, 'snacks', 1, 'serving');
    const q = await quickAdd(D, 'dinner', 'Restaurant dinner', { kcal: 850 });
    expect(q.nutrients.protein).toBeUndefined();
    expect('protein' in q.nutrients).toBe(false);
    const t = dayTotals(await store.entriesOn(D));
    expect(t.sum.protein).toBe(112);
    expect(t.missing.protein).toBe(1);
    expect(t.sum.kcal).toBe(1380);
    expect(completenessNote(t, 'protein', 'protein', 'g')).toBe('112 g protein logged · 1 entry missing protein');
    expect(completenessNote(t, 'kcal', 'kcal', 'kcal')).toBeNull();
  });
});

describe('progress', () => {
  it('an unlogged day contributes no zero values to the weekly intake average', async () => {
    const f = food({ name: 'X', per: 'g100', nutrients: { kcal: 100, protein: 10 } });
    const start = '2026-11-30'; // Monday
    await logFood(f, start, 'lunch', 2000, 'g'); // 2000 kcal
    await logFood(f, addDays(start, 1), 'lunch', 3000, 'g'); // 3000 kcal
    await logFood(f, addDays(start, 2), 'lunch', 500, 'g'); // partial day, not complete
    await setDayComplete(start, true);
    await setDayComplete(addDays(start, 1), true);
    await setTargets(start, { goal: 'gain', kcal: 2800, protein: 250 });
    const days = summariseDays(start, addDays(start, 6), await store.all('entries'), await store.all('days'), await allTargets());
    expect(days.filter((d) => d.state === 'unlogged')).toHaveLength(4);
    const avg = intakeAverage(days);
    expect(avg.kcal).toBe(2500);
    expect(avg.completeDays).toBe(2);
    expect(avg.partialDays).toBe(1);
    expect(avg.unloggedDays).toBe(4);
    expect(avg.proteinHit).toBe(1); // 200 g misses 250, 300 g hits
    expect(avg.proteinHitOf).toBe(2);
  });

  it('seven-day rolling average uses raw weigh-ins from the last 7 calendar days', () => {
    const w = [80, 81, 79, 80, 82].map((kg, i) => ({ id: String(i), date: addDays('2026-12-01', i), kg, createdAt: i }));
    const r = rollingAverage(dailyWeights(w));
    expect(r[0]).toEqual({ date: '2026-12-03', avg: 80, n: 3 });
    expect(r.at(-1)!.avg).toBeCloseTo(80.4, 6);
  });

  it('targets change from a chosen date', async () => {
    await setTargets('2026-11-01', { goal: 'maintain', kcal: 2500, protein: 150 });
    await setTargets('2026-12-01', { goal: 'gain', kcal: 2800, protein: 170 });
    const t = await allTargets();
    expect(targetFor(t, '2026-11-30')?.kcal).toBe(2500);
    expect(targetFor(t, '2026-12-05')?.kcal).toBe(2800);
    expect(targetFor(t, '2026-10-01')).toBeUndefined();
  });
});

describe('barcodes', () => {
  it('an unknown barcode can be saved manually and is recognised on the next scan, offline', async () => {
    const code = '9300000000017';
    const notFound = async () => { throw new LookupError('Barcode not in Open Food Facts', 'notfound'); };
    const first = await resolveBarcode(code, notFound);
    expect(first.status).toBe('missing');

    const f = foodFromLabel({
      name: 'Protein yoghurt', brand: 'Local Dairy', barcode: code, basis: 'serving',
      serving: { label: 'tub', g: 170 }, energyUnit: 'kJ', energy: 520, values: { protein: 15, fat: 0.4, carbs: 9 },
    });
    await store.put('foods', f);

    const offline = async () => { throw new LookupError('You’re offline', 'offline'); };
    let calls = 0;
    const spy = async (c: string) => { calls++; return offline(); };
    const second = await resolveBarcode(code, spy as never);
    expect(second.status).toBe('local');
    expect(calls).toBe(0);
    if (second.status === 'local') {
      expect(second.food.name).toBe('Protein yoghurt');
      expect(portionNutrients(second.food, 85, 'g')?.protein).toBe(7.5);
    }
  });

  it('maps an Open Food Facts liquid product as per 100 mL with kJ preserved', () => {
    const f = offToFood({
      code: '123456789', product_name: 'Milk', brands: 'Dairy Co', quantity: '2 L', serving_quantity: 250, serving_quantity_unit: 'ml',
      nutriments: { 'energy-kj_100g': 268, 'proteins_100g': 3.4, 'fat_100g': 3.6, 'sodium_100g': 0.044 },
    })!;
    expect(f.per).toBe('mL100');
    expect(f.label?.energy).toBe(268);
    expect(f.nutrients.sodium).toBe(44);
    expect(portionNutrients(f, 1, 'serving')?.protein).toBe(8.5);
    expect(basisFactor(f, 100, 'g')).toBeNull();
  });
});

describe('backup', () => {
  it('export and restore preserves entries, recipes, targets and weigh-ins without duplication', async () => {
    const f = food({ name: 'Oats', per: 'g100', nutrients: { kcal: 370, protein: 11 } });
    await logFood(f, D, 'breakfast', 60, 'g');
    await quickAdd(D, 'snacks', 'Coffee', { kcal: 90 });
    await store.put('recipes', { id: 'r', name: 'Chilli', createdAt: 1, updatedAt: 1, cookedWeightG: 2000, ingredients: [{ snapshot: f, amount: 100, unit: 'g' }] });
    await setTargets('2026-12-01', { goal: 'gain', kcal: 2900, protein: 170 });
    await store.put('weighins', { id: 'w1', date: D, kg: 78.4, createdAt: 1 });
    await setDayComplete(D, true);

    const backup = JSON.stringify(await exportBackup());
    const before = await exportBackup();

    // restore twice into the same DB: nothing duplicates
    const plan = await planImport(backup);
    expect(plan.counts.entries).toEqual({ total: 2, new: 0, updated: 0, unchanged: 2 });
    await applyImport(plan);
    await applyImport(await planImport(backup));
    const after = await exportBackup();
    expect(after.data).toEqual(before.data);

    // restore into an empty database (new device)
    store.useDatabase('fresh-device-' + Date.now());
    const plan2 = await planImport(backup);
    expect(plan2.counts.entries.new).toBe(2);
    await applyImport(plan2);
    await applyImport(await planImport(backup));
    const restored = await exportBackup();
    expect(restored.data.entries).toHaveLength(2);
    expect(restored.data.recipes).toHaveLength(1);
    expect(restored.data.targets).toHaveLength(1);
    expect(restored.data.weighins).toEqual([{ id: 'w1', date: D, kg: 78.4, createdAt: 1 }]);
    expect(restored.data).toEqual(before.data);
  });

  it('rejects an invalid backup before modifying anything', async () => {
    await store.put('weighins', { id: 'w1', date: D, kg: 80, createdAt: 1 });
    const bad = JSON.stringify({ app: 'portion-tracker', version: 1, data: { weighins: [{ id: 'w2', date: 'nope', kg: 80 }] } });
    await expect(planImport(bad)).rejects.toThrow(/weighins #1/);
    await expect(planImport('{oops')).rejects.toThrow(/JSON/);
    expect(await store.all('weighins')).toHaveLength(1);
  });
});
