import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { DayStatus, DiaryEntry, Food, Recipe, SavedMeal, TargetPeriod, WeighIn } from './types';

interface Schema extends DBSchema {
  foods: { key: string; value: Food; indexes: { barcode: string; name: string } };
  entries: { key: string; value: DiaryEntry; indexes: { date: string } };
  recipes: { key: string; value: Recipe };
  meals: { key: string; value: SavedMeal };
  targets: { key: string; value: TargetPeriod; indexes: { from: string } };
  weighins: { key: string; value: WeighIn; indexes: { date: string } };
  days: { key: string; value: DayStatus };
  meta: { key: string; value: unknown };
}

export type StoreName = 'foods' | 'entries' | 'recipes' | 'meals' | 'targets' | 'weighins' | 'days' | 'meta';

let dbp: Promise<IDBPDatabase<Schema>> | null = null;
let dbName = 'portion-tracker';

/** Tests use a fresh database per case. */
export function useDatabase(name: string) {
  dbName = name;
  dbp = null;
}

export function db() {
  if (!dbp) {
    dbp = openDB<Schema>(dbName, 1, {
      upgrade(d) {
        const foods = d.createObjectStore('foods', { keyPath: 'id' });
        foods.createIndex('barcode', 'barcodes', { multiEntry: true });
        foods.createIndex('name', 'name');
        d.createObjectStore('entries', { keyPath: 'id' }).createIndex('date', 'date');
        d.createObjectStore('recipes', { keyPath: 'id' });
        d.createObjectStore('meals', { keyPath: 'id' });
        d.createObjectStore('targets', { keyPath: 'id' }).createIndex('from', 'from');
        d.createObjectStore('weighins', { keyPath: 'id' }).createIndex('date', 'date');
        d.createObjectStore('days', { keyPath: 'date' });
        d.createObjectStore('meta');
      },
    });
  }
  return dbp;
}

// ---------- change notifications for the UI ----------
type Listener = () => void;
const listeners = new Set<Listener>();
export function onChange(l: Listener) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function notify() {
  listeners.forEach((l) => l());
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// ---------- generic helpers ----------
export async function put<S extends Exclude<StoreName, 'meta'>>(store: S, value: Schema[S]['value']) {
  await (await db()).put(store, value as never);
  notify();
}
export async function del(store: Exclude<StoreName, 'meta'>, key: string) {
  await (await db()).delete(store, key);
  notify();
}
export async function all<S extends Exclude<StoreName, 'meta'>>(store: S): Promise<Schema[S]['value'][]> {
  return (await db()).getAll(store) as Promise<Schema[S]['value'][]>;
}
export async function get<S extends Exclude<StoreName, 'meta'>>(store: S, key: string): Promise<Schema[S]['value'] | undefined> {
  return (await db()).get(store, key) as Promise<Schema[S]['value'] | undefined>;
}
export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('meta', key)) as T | undefined;
}
export async function setMeta(key: string, value: unknown) {
  await (await db()).put('meta', value, key);
  notify();
}

// ---------- specific queries ----------
export async function entriesOn(date: string): Promise<DiaryEntry[]> {
  const list = await (await db()).getAllFromIndex('entries', 'date', date);
  return list.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}
export async function entriesBetween(from: string, to: string): Promise<DiaryEntry[]> {
  return (await db()).getAllFromIndex('entries', 'date', IDBKeyRange.bound(from, to));
}
export async function foodByBarcode(code: string): Promise<Food | undefined> {
  return (await db()).getFromIndex('foods', 'barcode', code);
}
export async function dayStatus(date: string): Promise<DayStatus | undefined> {
  return (await db()).get('days', date);
}

export async function putMany(store: Exclude<StoreName, 'meta'>, values: unknown[]) {
  const tx = (await db()).transaction(store, 'readwrite');
  await Promise.all([...values.map((v) => tx.store.put(v as never)), tx.done]);
  notify();
}
export async function deleteMany(store: Exclude<StoreName, 'meta'>, keys: string[]) {
  const tx = (await db()).transaction(store, 'readwrite');
  await Promise.all([...keys.map((k) => tx.store.delete(k)), tx.done]);
  notify();
}
