import * as store from './db';
import { addDays } from './dates';
import { total, type Totals } from './nutrients';
import { portionNutrients, snapshotOf } from './portion';
import { recipeSnapshot } from './recipes';
import type {
  DayState, DiaryEntry, Food, FoodSnapshot, Meal, Nutrients, QtyUnit, Recipe, SavedMeal, SavedMealItem,
} from './types';
import { MEALS } from './types';

const now = () => Date.now();

async function nextOrder(date: string, meal: Meal) {
  const list = (await store.entriesOn(date)).filter((e) => e.meal === meal);
  return list.reduce((m, e) => Math.max(m, e.order), -1) + 1;
}

function calc(snapshot: FoodSnapshot, amount: number, unit: QtyUnit): Nutrients {
  const n = portionNutrients(snapshot, amount, unit);
  if (!n) throw new Error(`Can't log ${snapshot.name} in ${unit} without a known conversion`);
  return n;
}

/** Ensure an online/database food is saved locally so it's searchable and loggable offline. */
export async function saveFood(food: Food): Promise<Food> {
  const existing = await store.get('foods', food.id);
  if (!existing) await store.put('foods', food);
  return existing ?? food;
}

export async function logFood(food: Food, date: string, meal: Meal, amount: number, unit: QtyUnit): Promise<DiaryEntry> {
  await saveFood(food);
  const snapshot = snapshotOf(food);
  const entry: DiaryEntry = {
    id: store.uid(), date, meal, order: await nextOrder(date, meal), kind: 'food', foodId: food.id,
    snapshot, amount, unit, nutrients: calc(snapshot, amount, unit), createdAt: now(), updatedAt: now(),
  };
  await store.put('entries', entry);
  return entry;
}

export async function logRecipe(recipe: Recipe, date: string, meal: Meal, amount: number, unit: QtyUnit): Promise<DiaryEntry> {
  const snapshot = recipeSnapshot(recipe);
  const entry: DiaryEntry = {
    id: store.uid(), date, meal, order: await nextOrder(date, meal), kind: 'recipe', recipeId: recipe.id,
    snapshot, amount, unit, nutrients: calc(snapshot, amount, unit), createdAt: now(), updatedAt: now(),
  };
  await store.put('entries', entry);
  return entry;
}

/** Calories alone, or calories plus whatever macros are known. Unknowns stay unknown. */
export async function quickAdd(date: string, meal: Meal, name: string, nutrients: Nutrients): Promise<DiaryEntry> {
  const clean: Nutrients = {};
  for (const [k, v] of Object.entries(nutrients)) if (typeof v === 'number' && Number.isFinite(v)) clean[k as keyof Nutrients] = v;
  const snapshot: FoodSnapshot = {
    name: name.trim() || 'Quick add', source: 'quick', per: 'serving', nutrients: clean,
    serving: { label: 'entry' }, updatedAt: now(),
  };
  const entry: DiaryEntry = {
    id: store.uid(), date, meal, order: await nextOrder(date, meal), kind: 'quick',
    snapshot, amount: 1, unit: 'serving', nutrients: { ...clean }, createdAt: now(), updatedAt: now(),
  };
  await store.put('entries', entry);
  return entry;
}

/** Change amount/unit/meal/date of ONE entry. Recalculates from the entry's own snapshot. */
export async function updateEntry(entry: DiaryEntry, patch: Partial<Pick<DiaryEntry, 'amount' | 'unit' | 'meal' | 'date' | 'note'>>) {
  const next: DiaryEntry = { ...entry, ...patch, updatedAt: now() };
  if (entry.kind === 'quick' && patch.amount !== undefined) {
    next.nutrients = calc(next.snapshot, next.amount, next.unit);
  } else if (entry.kind !== 'quick') {
    next.nutrients = calc(next.snapshot, next.amount, next.unit);
  }
  if ((patch.meal && patch.meal !== entry.meal) || (patch.date && patch.date !== entry.date)) {
    next.order = await nextOrder(next.date, next.meal);
  }
  await store.put('entries', next);
  return next;
}

/** Replace the quick-add values on an entry. */
export async function updateQuick(entry: DiaryEntry, name: string, nutrients: Nutrients) {
  const snapshot: FoodSnapshot = { ...entry.snapshot, name, nutrients, updatedAt: now() };
  const next: DiaryEntry = { ...entry, snapshot, nutrients: calc(snapshot, entry.amount, entry.unit), updatedAt: now() };
  await store.put('entries', next);
  return next;
}

/**
 * Explicit action: pull the CURRENT food or recipe data into an old entry.
 * Returns null when the source no longer exists or can't be logged at the entry's unit.
 */
export async function refreshFromSource(entry: DiaryEntry): Promise<DiaryEntry | null> {
  let snapshot: FoodSnapshot | null = null;
  if (entry.kind === 'food' && entry.foodId) {
    const f = await store.get('foods', entry.foodId);
    if (f) snapshot = snapshotOf(f);
  } else if (entry.kind === 'recipe' && entry.recipeId) {
    const r = await store.get('recipes', entry.recipeId);
    if (r) snapshot = recipeSnapshot(r);
  }
  if (!snapshot) return null;
  const n = portionNutrients(snapshot, entry.amount, entry.unit);
  if (!n) return null;
  const next = { ...entry, snapshot, nutrients: n, updatedAt: now() };
  await store.put('entries', next);
  return next;
}

/** Is the stored snapshot older than the current source? */
export async function sourceChanged(entry: DiaryEntry): Promise<boolean> {
  if (entry.kind === 'food' && entry.foodId) {
    const f = await store.get('foods', entry.foodId);
    return !!f && f.updatedAt > entry.snapshot.updatedAt;
  }
  if (entry.kind === 'recipe' && entry.recipeId) {
    const r = await store.get('recipes', entry.recipeId);
    return !!r && r.updatedAt > entry.snapshot.updatedAt;
  }
  return false;
}

/** Delete; returns the removed entries so the caller can undo. */
export async function deleteEntries(ids: string[]): Promise<DiaryEntry[]> {
  const removed: DiaryEntry[] = [];
  for (const id of ids) {
    const e = await store.get('entries', id);
    if (e) removed.push(e);
  }
  await store.deleteMany('entries', ids);
  return removed;
}

export async function restoreEntries(entries: DiaryEntry[]) {
  await store.putMany('entries', entries);
}

/** Copy entries (a food or an entire meal) to another date/meal. Copies are independent records. */
export async function copyEntries(entries: DiaryEntry[], toDate: string, toMeal?: Meal): Promise<DiaryEntry[]> {
  const out: DiaryEntry[] = [];
  const orders = new Map<Meal, number>();
  for (const e of [...entries].sort((a, b) => a.order - b.order)) {
    const meal = toMeal ?? e.meal;
    if (!orders.has(meal)) orders.set(meal, await nextOrder(toDate, meal));
    const order = orders.get(meal)!;
    orders.set(meal, order + 1);
    out.push({
      ...structuredClone(e), id: store.uid(), date: toDate, meal, order, createdAt: now(), updatedAt: now(),
    });
  }
  await store.putMany('entries', out);
  return out;
}

export async function repeatMeal(fromDate: string, fromMeal: Meal, toDate: string, toMeal: Meal = fromMeal) {
  const src = (await store.entriesOn(fromDate)).filter((e) => e.meal === fromMeal);
  return copyEntries(src, toDate, toMeal);
}

export interface RepeatCandidate { date: string; meal: Meal; entries: DiaryEntry[]; kcal: number }

/** Recent meals to repeat, newest first, skipping exact duplicates of a meal already shown. */
export async function repeatCandidates(date: string, days = 7): Promise<RepeatCandidate[]> {
  const list = await store.entriesBetween(addDays(date, -days), addDays(date, -1));
  const out: RepeatCandidate[] = [];
  const seen = new Set<string>();
  const dates = [...new Set(list.map((e) => e.date))].sort().reverse();
  for (const d of dates) {
    for (const meal of MEALS) {
      const entries = list.filter((e) => e.date === d && e.meal === meal).sort((a, b) => a.order - b.order);
      if (!entries.length) continue;
      const sig = meal + '|' + entries.map((e) => `${e.snapshot.name}:${e.amount}${e.unit}`).join(',');
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push({ date: d, meal, entries, kcal: entries.reduce((s, e) => s + (e.nutrients.kcal ?? 0), 0) });
    }
  }
  return out;
}

// ---------- saved meals ----------
export function itemsFromEntries(entries: DiaryEntry[]): SavedMealItem[] {
  return entries.map((e) => ({
    kind: e.kind, foodId: e.foodId, recipeId: e.recipeId, snapshot: structuredClone(e.snapshot), amount: e.amount, unit: e.unit,
  }));
}

export async function saveMeal(name: string, items: SavedMealItem[], id?: string): Promise<SavedMeal> {
  const prev = id ? await store.get('meals', id) : undefined;
  const m: SavedMeal = { id: id ?? store.uid(), name, items, createdAt: prev?.createdAt ?? now(), updatedAt: now() };
  await store.put('meals', m);
  return m;
}

/** Log a saved meal: each item becomes its own entry whose amount can be changed independently. */
export async function logSavedMeal(meal: SavedMeal, date: string, slot: Meal, amounts?: number[]): Promise<DiaryEntry[]> {
  let order = await nextOrder(date, slot);
  const out: DiaryEntry[] = [];
  for (const [i, item] of meal.items.entries()) {
    // use the latest food/recipe data for new logs if it still exists
    let snapshot = item.snapshot;
    if (item.kind === 'food' && item.foodId) {
      const f = await store.get('foods', item.foodId);
      if (f) snapshot = snapshotOf(f);
    } else if (item.kind === 'recipe' && item.recipeId) {
      const r = await store.get('recipes', item.recipeId);
      if (r) snapshot = recipeSnapshot(r);
    }
    const amount = amounts?.[i] ?? item.amount;
    const n = portionNutrients(snapshot, amount, item.unit) ?? portionNutrients(item.snapshot, amount, item.unit);
    if (!n) continue;
    out.push({
      id: store.uid(), date, meal: slot, order: order++, kind: item.kind, foodId: item.foodId, recipeId: item.recipeId,
      snapshot, amount, unit: item.unit, nutrients: n, createdAt: now(), updatedAt: now(),
    });
  }
  await store.putMany('entries', out);
  return out;
}

// ---------- day state ----------
export async function setDayComplete(date: string, complete: boolean) {
  await store.put('days', { date, complete, updatedAt: now() });
}

export function dayState(entryCount: number, complete: boolean | undefined): DayState {
  if (complete) return 'complete';
  return entryCount > 0 ? 'partial' : 'unlogged';
}

export function dayTotals(entries: DiaryEntry[]): Totals {
  return total(entries.map((e) => e.nutrients));
}

/** e.g. "112 g protein logged · 1 entry missing protein" */
export function completenessNote(t: Totals, key: 'protein' | 'kcal' | 'carbs' | 'fat' | 'fibre', label: string, unit: string): string | null {
  const m = t.missing[key] ?? 0;
  if (!m) return null;
  const v = Math.round((t.sum[key] ?? 0) * 10) / 10;
  return `${v.toLocaleString('en-AU')} ${unit} ${label} logged · ${m} ${m === 1 ? 'entry' : 'entries'} missing ${label}`;
}
