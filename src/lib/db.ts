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
      // iOS closes IndexedDB connections when the app is backgrounded ("Connection to Indexed
      // Database server lost"); forget the dead connection so the next call reopens it.
      terminated() { dbp = null; },
      blocking(_cur, _next, ev) { (ev.target as IDBDatabase).close(); dbp = null; },
    }).catch((e) => { dbp = null; throw e; });
  }
  return dbp;
}

/** Run a database call; if the connection has died (iOS), reopen once and retry. */
async function run<T>(fn: (d: IDBPDatabase<Schema>) => Promise<T>): Promise<T> {
  try {
    return await fn(await db());
  } catch (e) {
    const name = (e as DOMException)?.name;
    if (name === 'ConstraintError' || name === 'DataError' || name === 'DataCloneError') throw e;
    try { (await dbp)?.close(); } catch { /* already gone */ }
    dbp = null;
    return fn(await db());
  }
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
  await run((d) => d.put(store, value as never));
  notify();
}
export async function del(store: Exclude<StoreName, 'meta'>, key: string) {
  await run((d) => d.delete(store, key));
  notify();
}
export async function all<S extends Exclude<StoreName, 'meta'>>(store: S): Promise<Schema[S]['value'][]> {
  return run((d) => d.getAll(store)) as Promise<Schema[S]['value'][]>;
}
export async function get<S extends Exclude<StoreName, 'meta'>>(store: S, key: string): Promise<Schema[S]['value'] | undefined> {
  return run((d) => d.get(store, key)) as Promise<Schema[S]['value'] | undefined>;
}
export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await run((d) => d.get('meta', key))) as T | undefined;
}
export async function setMeta(key: string, value: unknown) {
  await run((d) => d.put('meta', value, key));
  notify();
}

// ---------- specific queries ----------
export async function entriesOn(date: string): Promise<DiaryEntry[]> {
  const list = await run((d) => d.getAllFromIndex('entries', 'date', date));
  return list.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}
export async function entriesBetween(from: string, to: string): Promise<DiaryEntry[]> {
  return run((d) => d.getAllFromIndex('entries', 'date', IDBKeyRange.bound(from, to)));
}
export async function foodByBarcode(code: string): Promise<Food | undefined> {
  return run((d) => d.getFromIndex('foods', 'barcode', code));
}
export async function dayStatus(date: string): Promise<DayStatus | undefined> {
  return run((d) => d.get('days', date));
}

export async function putMany(store: Exclude<StoreName, 'meta'>, values: unknown[]) {
  await run(async (d) => {
    const tx = d.transaction(store, 'readwrite');
    await Promise.all([...values.map((v) => tx.store.put(v as never)), tx.done]);
  });
  notify();
}
export async function deleteMany(store: Exclude<StoreName, 'meta'>, keys: string[]) {
  await run(async (d) => {
    const tx = d.transaction(store, 'readwrite');
    await Promise.all([...keys.map((k) => tx.store.delete(k)), tx.done]);
  });
  notify();
}

// Coming back to the app (iOS may have dropped the connection meanwhile): reload what's on screen.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') notify(); });
}
