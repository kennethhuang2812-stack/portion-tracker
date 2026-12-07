/**
 * Open Food Facts (https://openfoodfacts.org) — database licensed under the ODbL,
 * individual contents under the Database Contents Licence. Only the barcode or search
 * term needed for a request is sent.
 */
import { kjToKcal } from './nutrients';
import type { Basis, Food, Nutrients, ServingDef } from './types';

const FIELDS = [
  'code', 'product_name', 'product_name_en', 'brands', 'quantity', 'product_quantity_unit',
  'serving_size', 'serving_quantity', 'serving_quantity_unit', 'nutrition_data_per', 'nutriments',
].join(',');

type Raw = Record<string, unknown> & { nutriments?: Record<string, unknown> };

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};

function readNutrients(nm: Record<string, unknown>, suffix: '_100g' | '_serving'): { n: Nutrients; kj?: number; kcalLabel?: number } {
  const g = (k: string) => num(nm[k + suffix]);
  const kj = g('energy-kj') ?? (nm['energy_unit'] === 'kJ' ? g('energy') : undefined);
  const kcalLabel = g('energy-kcal');
  const n: Nutrients = {};
  const kcal = kj !== undefined ? kjToKcal(kj) : kcalLabel;
  if (kcal !== undefined) n.kcal = Math.round(kcal * 100) / 100;
  const map: [keyof Nutrients, string, number][] = [
    ['protein', 'proteins', 1], ['carbs', 'carbohydrates', 1], ['fat', 'fat', 1], ['fibre', 'fiber', 1],
    ['sugars', 'sugars', 1], ['satFat', 'saturated-fat', 1], ['sodium', 'sodium', 1000],
    ['potassium', 'potassium', 1000], ['calcium', 'calcium', 1000], ['iron', 'iron', 1000],
    ['magnesium', 'magnesium', 1000], ['zinc', 'zinc', 1000], ['vitC', 'vitamin-c', 1000],
    ['cholesterol', 'cholesterol', 1000], ['caffeine', 'caffeine', 1000], ['alcohol', 'alcohol', 1],
  ];
  for (const [key, off, mult] of map) {
    const v = g(off);
    if (v !== undefined) n[key] = Math.round(v * mult * 1000) / 1000;
  }
  return { n, kj, kcalLabel };
}

const isLiquid = (p: Raw) => {
  const u = String(p.product_quantity_unit ?? '').toLowerCase();
  if (u === 'ml' || u === 'l') return true;
  return /\b\d+(?:[.,]\d+)?\s*(ml|l|litre|liter)s?\b/i.test(String(p.quantity ?? ''));
};

export function offToFood(p: Raw): Food | null {
  const code = String(p.code ?? '');
  const nm = p.nutriments ?? {};
  const name = String(p.product_name || p.product_name_en || '').trim();
  if (!code) return null;
  const per100 = readNutrients(nm, '_100g');
  const perServ = readNutrients(nm, '_serving');
  const has = (x: { n: Nutrients }) => Object.keys(x.n).length > 0;
  const servQty = num(p.serving_quantity);
  const servUnit = String(p.serving_quantity_unit ?? 'g').toLowerCase();
  const liquid = isLiquid(p);

  let per: Basis;
  let chosen: ReturnType<typeof readNutrients>;
  if (has(per100)) { per = liquid ? 'mL100' : 'g100'; chosen = per100; }
  else if (has(perServ)) { per = 'serving'; chosen = perServ; }
  else return null;

  const serving: ServingDef | undefined = servQty
    ? { label: String(p.serving_size || 'serving'), ...(servUnit === 'ml' ? { mL: servQty } : { g: servQty }) }
    : undefined;
  // A per-100 mL food with a gram serving can't be converted without density: drop the serving.
  const safeServing = serving && ((per === 'mL100' && serving.g !== undefined) || (per === 'g100' && serving.mL !== undefined)) ? undefined : serving;

  const now = Date.now();
  return {
    id: `off:${code}`,
    name: name || `Product ${code}`,
    brand: String(p.brands ?? '').split(',')[0].trim() || undefined,
    source: 'off',
    sourceRef: code,
    barcodes: [code],
    per,
    nutrients: chosen.n,
    serving: safeServing,
    label: {
      energyUnit: chosen.kj !== undefined ? 'kJ' : 'kcal',
      energy: chosen.kj ?? chosen.kcalLabel,
      basis: per,
      basisText: per === 'serving' ? `per serving${p.serving_size ? ` (${p.serving_size})` : ''}` : per === 'mL100' ? 'per 100 mL' : 'per 100 g',
      values: { ...chosen.n },
    },
    createdAt: now,
    updatedAt: now,
  };
}

export class LookupError extends Error {
  constructor(message: string, readonly kind: 'offline' | 'notfound' | 'network') { super(message); }
}

async function getJson(url: string, timeoutMs = 12000): Promise<unknown> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new LookupError('You’re offline', 'offline');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    if (res.status === 404) throw new LookupError('Not found', 'notfound');
    if (!res.ok) throw new LookupError(`Open Food Facts returned ${res.status}`, 'network');
    return await res.json();
  } catch (e) {
    if (e instanceof LookupError) throw e;
    throw new LookupError('Couldn’t reach Open Food Facts', 'network');
  } finally {
    clearTimeout(t);
  }
}

export async function lookupBarcode(code: string): Promise<Food> {
  const data = (await getJson(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`)) as { status?: number; product?: Raw };
  if (!data || data.status !== 1 || !data.product) throw new LookupError('Barcode not in Open Food Facts', 'notfound');
  const food = offToFood({ ...data.product, code });
  if (!food) throw new LookupError('Product found but it has no nutrition information', 'notfound');
  return food;
}

export async function searchOff(term: string): Promise<Food[]> {
  const q = encodeURIComponent(term.trim());
  const data = (await getJson(
    `https://au.openfoodfacts.org/cgi/search.pl?search_terms=${q}&search_simple=1&action=process&json=1&page_size=25&fields=${FIELDS}`,
  )) as { products?: Raw[] };
  return (data.products ?? []).map(offToFood).filter((f): f is Food => !!f);
}

export const isValidBarcode = (s: string) => /^\d{6,14}$/.test(s.trim());
