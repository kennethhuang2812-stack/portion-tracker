import * as store from './db';
import { addDays, today } from './dates';
import type { DiaryEntry, Food, Recipe, SavedMeal } from './types';

export function tokens(s: string) {
  return s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
}

/** 0 = no match. Higher is better. All query tokens must prefix-match a word in the text. */
export function matchScore(query: string, text: string): number {
  const q = tokens(query);
  if (!q.length) return 1;
  const words = tokens(text);
  let score = 0;
  for (const t of q) {
    const i = words.findIndex((w) => w.startsWith(t));
    if (i < 0) {
      if (!words.some((w) => w.includes(t))) return 0;
      score += 1;
    } else score += i === 0 ? 4 : 2;
  }
  return score + 1 / (1 + words.length / 10);
}

export interface RecentItem {
  key: string;
  kind: 'food' | 'recipe';
  id: string;
  name: string;
  brand?: string;
  lastAmount: number;
  lastUnit: string;
  lastUsed: number;
  uses: number;
  entry: DiaryEntry;
}

/** Foods and recipes used in the last 90 days, newest first. */
export async function recentItems(): Promise<RecentItem[]> {
  const list = await store.entriesBetween(addDays(today(), -90), addDays(today(), 1));
  const map = new Map<string, RecentItem>();
  for (const e of list.sort((a, b) => b.createdAt - a.createdAt)) {
    const id = e.kind === 'recipe' ? e.recipeId : e.foodId;
    if (!id) continue;
    const key = `${e.kind}:${id}`;
    const r = map.get(key);
    if (r) r.uses++;
    else map.set(key, {
      key, kind: e.kind as 'food' | 'recipe', id, name: e.snapshot.name, brand: e.snapshot.brand,
      lastAmount: e.amount, lastUnit: e.unit, lastUsed: e.createdAt, uses: 1, entry: e,
    });
  }
  return [...map.values()].sort((a, b) => b.lastUsed - a.lastUsed);
}

export interface LocalResults {
  meals: SavedMeal[];
  recipes: Recipe[];
  recents: RecentItem[];
  foods: Food[];
}

/** Instant local search: saved meals, recipes, recents, then saved foods (excluding ones already listed as recent). */
export async function searchLocal(query: string): Promise<LocalResults> {
  const [meals, recipes, recents, foods] = await Promise.all([
    store.all('meals'), store.all('recipes'), recentItems(), store.all('foods'),
  ]);
  const rank = <T,>(items: T[], text: (x: T) => string, tiebreak?: (x: T) => number) =>
    items.map((x) => ({ x, s: matchScore(query, text(x)) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s || (tiebreak ? tiebreak(b.x) - tiebreak(a.x) : 0))
      .map((r) => r.x);
  const q = query.trim();
  const recentRanked = q ? rank(recents, (r) => `${r.name} ${r.brand ?? ''}`, (r) => r.uses) : recents;
  const recentFoodIds = new Set(recentRanked.filter((r) => r.kind === 'food').map((r) => r.id));
  return {
    meals: q ? rank(meals, (m) => m.name) : meals.sort((a, b) => b.updatedAt - a.updatedAt),
    recipes: q ? rank(recipes, (r) => r.name) : recipes.sort((a, b) => b.updatedAt - a.updatedAt),
    recents: recentRanked.slice(0, q ? 20 : 15),
    foods: (q ? rank(foods, (f) => `${f.name} ${f.brand ?? ''} ${f.preparation ?? ''} ${(f.barcodes ?? []).join(' ')}`, (f) => (f.favourite ? 1 : 0))
      : foods.filter((f) => f.source !== 'afcd' || f.favourite).sort((a, b) => b.updatedAt - a.updatedAt))
      .filter((f) => !recentFoodIds.has(f.id))
      .slice(0, 40),
  };
}

export function searchFoods(list: Food[], query: string, limit = 30): Food[] {
  if (!query.trim()) return [];
  return list.map((f) => ({ f, s: matchScore(query, `${f.name} ${f.brand ?? ''}`) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || a.f.name.length - b.f.name.length)
    .slice(0, limit)
    .map((r) => r.f);
}
