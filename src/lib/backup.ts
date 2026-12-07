import * as store from './db';
import { kcalToKj } from './nutrients';
import type { DayStatus, DiaryEntry, Food, Recipe, SavedMeal, TargetPeriod, WeighIn } from './types';
import { MEALS } from './types';

export const BACKUP_APP = 'portion-tracker';
export const BACKUP_VERSION = 1;

export interface Backup {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  data: {
    foods: Food[];
    entries: DiaryEntry[];
    recipes: Recipe[];
    meals: SavedMeal[];
    targets: TargetPeriod[];
    weighins: WeighIn[];
    days: DayStatus[];
  };
}

const STORES = ['foods', 'entries', 'recipes', 'meals', 'targets', 'weighins', 'days'] as const;
type BStore = (typeof STORES)[number];

export async function exportBackup(): Promise<Backup> {
  const data = Object.fromEntries(await Promise.all(STORES.map(async (s) => [s, await store.all(s)]))) as Backup['data'];
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), data };
}

const isDate = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isStr = (s: unknown) => typeof s === 'string' && s.length > 0;
const isNum = (n: unknown) => typeof n === 'number' && Number.isFinite(n);
const isObj = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o);

const validators: Record<BStore, (r: Record<string, unknown>) => string | null> = {
  foods: (r) => (!isStr(r.id) ? 'id' : !isStr(r.name) ? 'name' : !['g100', 'mL100', 'serving'].includes(r.per as string) ? 'per' : !isObj(r.nutrients) ? 'nutrients' : null),
  entries: (r) => (!isStr(r.id) ? 'id' : !isDate(r.date) ? 'date' : !MEALS.includes(r.meal as never) ? 'meal' : !isNum(r.amount) ? 'amount'
    : !isObj(r.snapshot) ? 'snapshot' : !isObj(r.nutrients) ? 'nutrients' : null),
  recipes: (r) => (!isStr(r.id) ? 'id' : !isStr(r.name) ? 'name' : !Array.isArray(r.ingredients) ? 'ingredients' : null),
  meals: (r) => (!isStr(r.id) ? 'id' : !isStr(r.name) ? 'name' : !Array.isArray(r.items) ? 'items' : null),
  targets: (r) => (!isStr(r.id) ? 'id' : !isDate(r.from) ? 'from' : null),
  weighins: (r) => (!isStr(r.id) ? 'id' : !isDate(r.date) ? 'date' : !isNum(r.kg) || (r.kg as number) <= 0 ? 'kg' : null),
  days: (r) => (!isDate(r.date) ? 'date' : typeof r.complete !== 'boolean' ? 'complete' : null),
};

export interface ImportPlan {
  backup: Backup;
  counts: Record<BStore, { total: number; new: number; updated: number; unchanged: number }>;
}

/** Parse and validate WITHOUT touching stored data. Throws with a readable message if invalid. */
export async function planImport(text: string): Promise<ImportPlan> {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('This file isn’t valid JSON.'); }
  if (!isObj(raw) || raw.app !== BACKUP_APP) throw new Error('This isn’t a Portion backup file.');
  if (!isNum(raw.version) || (raw.version as number) > BACKUP_VERSION) throw new Error(`Unsupported backup version ${String(raw.version)}.`);
  if (!isObj(raw.data)) throw new Error('Backup has no data section.');
  const data = raw.data as Record<string, unknown>;
  const counts = {} as ImportPlan['counts'];
  for (const s of STORES) {
    const list = data[s] ?? [];
    if (!Array.isArray(list)) throw new Error(`“${s}” should be a list.`);
    const seen = new Set<string>();
    list.forEach((r, i) => {
      if (!isObj(r)) throw new Error(`${s} #${i + 1} isn’t a record.`);
      const bad = validators[s](r);
      if (bad) throw new Error(`${s} #${i + 1} has an invalid “${bad}”.`);
      const key = String(s === 'days' ? r.date : r.id);
      if (seen.has(key)) throw new Error(`${s} contains a duplicate record (${key}).`);
      seen.add(key);
    });
    const existing = new Map((await store.all(s)).map((r) => [String(s === 'days' ? (r as DayStatus).date : (r as { id: string }).id), JSON.stringify(r)]));
    let n = 0, u = 0, same = 0;
    for (const r of list as Record<string, unknown>[]) {
      const key = String(s === 'days' ? r.date : r.id);
      const ex = existing.get(key);
      if (ex === undefined) n++; else if (ex === JSON.stringify(r)) same++; else u++;
    }
    counts[s] = { total: list.length, new: n, updated: u, unchanged: same };
    data[s] = list;
  }
  return { backup: raw as unknown as Backup, counts };
}

/**
 * Apply a validated backup. Records are keyed by id (days by date), so importing the same
 * backup twice never duplicates anything. mode 'replace' clears existing data first.
 */
export async function applyImport(plan: ImportPlan, mode: 'merge' | 'replace' = 'merge') {
  const d = await store.db();
  const tx = d.transaction([...STORES], 'readwrite');
  const ops: Promise<unknown>[] = [];
  for (const s of STORES) {
    const os = tx.objectStore(s);
    if (mode === 'replace') ops.push(os.clear());
    for (const r of plan.backup.data[s] ?? []) ops.push(os.put(r as never));
  }
  await Promise.all([...ops, tx.done]);
  store.notify();
}

const csvCell = (v: unknown) => {
  if (v === undefined || v === null) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function exportCsv(): Promise<string> {
  const [entries, days] = await Promise.all([store.all('entries'), store.all('days')]);
  const complete = new Map(days.map((d) => [d.date, d.complete]));
  const head = ['date', 'day_status', 'meal', 'food', 'brand', 'preparation', 'source', 'amount', 'unit',
    'kcal', 'kJ', 'protein_g', 'carbs_g', 'fat_g', 'fibre_g', 'sugars_g', 'sat_fat_g', 'sodium_mg'];
  const rows = entries
    .sort((a, b) => a.date.localeCompare(b.date) || MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal) || a.order - b.order)
    .map((e) => {
      const n = e.nutrients;
      const r1 = (v?: number) => (v === undefined ? '' : Math.round(v * 10) / 10);
      return [e.date, complete.get(e.date) ? 'complete' : 'partial', e.meal, e.snapshot.name, e.snapshot.brand, e.snapshot.preparation,
        e.snapshot.source, e.amount, e.unit.startsWith('unit:') ? e.snapshot.units?.[Number(e.unit.slice(5))]?.label : e.unit,
        r1(n.kcal), n.kcal === undefined ? '' : Math.round(kcalToKj(n.kcal)), r1(n.protein), r1(n.carbs), r1(n.fat), r1(n.fibre),
        r1(n.sugars), r1(n.satFat), r1(n.sodium)].map(csvCell).join(',');
    });
  return [head.join(','), ...rows].join('\n') + '\n';
}

export function download(filename: string, text: string, type: string) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
