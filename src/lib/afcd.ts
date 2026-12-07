/**
 * Australian Food Composition Database (AFCD) Release 3 — © Food Standards Australia New Zealand,
 * CC BY 4.0. Converted by scripts/import_afcd.py into public/data/afcd.json.
 */
import { kjToKcal } from './nutrients';
import type { Basis, Food, Nutrients } from './types';

interface AfcdRow { id: string; name: string; per: Basis; n: Record<string, number>; density?: number }
interface AfcdDoc { foods: AfcdRow[]; source: string; licence: string; attribution: string }

let cache: Promise<Food[]> | null = null;

const PREP = /\b(raw|uncooked|cooked|boiled|steamed|baked|fried|grilled|roasted|stir-fried|microwaved|dried|dry|canned|drained|prepared|poached|mashed|toasted|fresh|frozen)\b/i;

export function prepFromName(name: string): string | undefined {
  const m = name.match(PREP);
  return m ? m[1].toLowerCase() : undefined;
}

export function afcdToFood(r: AfcdRow): Food {
  const { kj, ...rest } = r.n;
  const nutrients: Nutrients = { ...(rest as Nutrients) };
  if (typeof kj === 'number') nutrients.kcal = Math.round(kjToKcal(kj) * 100) / 100;
  return {
    id: `afcd:${r.id}`,
    name: r.name,
    preparation: prepFromName(r.name),
    source: 'afcd',
    sourceRef: r.id.replace(/-ml$/, ''),
    per: r.per,
    nutrients,
    density: r.density,
    label: typeof kj === 'number' ? { energyUnit: 'kJ', energy: kj, basis: r.per, values: { ...nutrients } } : undefined,
    createdAt: 0,
    updatedAt: 0,
  };
}

export function loadAfcd(): Promise<Food[]> {
  if (!cache) {
    const url = `${import.meta.env.BASE_URL}data/afcd.json`;
    cache = fetch(url)
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<AfcdDoc>; })
      .then((d) => d.foods.map(afcdToFood))
      .catch((e) => { cache = null; throw e; });
  }
  return cache;
}
