/**
 * Recipe ideas: a growing catalogue in public/data/ideas.json, added to by a daily research task.
 * Ingredients point at AFCD foods by id so the nutrition comes from FSANZ data, not from a guess.
 * An ingredient without an AFCD id stays unknown and the totals say so.
 */
import { uid } from './db';
import { snapshotOf } from './portion';
import { recipeTotals, type RecipeTotals } from './recipes';
import type { Food, Recipe, RecipeIngredient } from './types';

export interface IdeaIngredient {
  /** shown to the person, e.g. "200 g chicken breast, diced" */
  text: string;
  /** AFCD food id, e.g. "F002222" (or "F002222-ml" for a per-100 mL entry) */
  afcd?: string;
  /** grams in the whole recipe (mL for a per-100 mL AFCD entry) */
  g?: number;
}

export interface Idea {
  id: string;
  /** date it was added, YYYY-MM-DD */
  added: string;
  title: string;
  /** one or two sentences on why it's a good protein/fibre pick */
  why: string;
  servings: number;
  minutes?: number;
  tags: string[];
  ingredients: IdeaIngredient[];
  steps: string[];
  /** where the idea came from (the recipe is rewritten, not copied) */
  sources: { name: string; url: string }[];
}

export interface IdeasDoc { ideas: Idea[] }

let cache: Promise<Idea[]> | null = null;

export function loadIdeas(): Promise<Idea[]> {
  if (!cache) {
    cache = fetch(`${import.meta.env.BASE_URL}data/ideas.json`)
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<IdeasDoc>; })
      .then((d) => [...d.ideas].sort((a, b) => b.added.localeCompare(a.added) || a.title.localeCompare(b.title)))
      .catch((e) => { cache = null; throw e; });
  }
  return cache;
}

function ingredientOf(ing: IdeaIngredient, byId: Map<string, Food>): RecipeIngredient | null {
  if (!ing.afcd || !ing.g) return null;
  const food = byId.get(`afcd:${ing.afcd}`);
  if (!food) return null;
  return { foodId: food.id, snapshot: snapshotOf(food), amount: ing.g, unit: food.per === 'mL100' ? 'mL' : 'g' };
}

export interface IdeaNutrition {
  /** per serving */
  perServing: RecipeTotals['nutrients'];
  /** ingredients without AFCD data, so their nutrients aren't counted */
  unmatched: string[];
  incomplete: RecipeTotals['incomplete'];
}

export function ideaNutrition(idea: Idea, afcd: Food[]): IdeaNutrition {
  const byId = new Map(afcd.map((f) => [f.id, f]));
  const unmatched: string[] = [];
  const ingredients: RecipeIngredient[] = [];
  for (const ing of idea.ingredients) {
    const r = ingredientOf(ing, byId);
    if (r) ingredients.push(r); else unmatched.push(ing.text);
  }
  const t = recipeTotals({ ingredients });
  const perServing: RecipeTotals['nutrients'] = {};
  for (const [k, v] of Object.entries(t.nutrients)) perServing[k as keyof typeof perServing] = v! / idea.servings;
  return { perServing, unmatched, incomplete: t.incomplete };
}

/** Turn an idea into one of the person's own recipes (logged by serving). */
export function ideaToRecipe(idea: Idea, afcd: Food[]): Recipe {
  const byId = new Map(afcd.map((f) => [f.id, f]));
  const ingredients = idea.ingredients.map((i) => ingredientOf(i, byId)).filter((x): x is RecipeIngredient => !!x);
  const missing = idea.ingredients.filter((i) => !ingredientOf(i, byId)).map((i) => i.text);
  const now = Date.now();
  const notes = [
    ...idea.steps.map((s, i) => `${i + 1}. ${s}`),
    missing.length ? `Not counted (no AFCD match): ${missing.join('; ')}` : '',
    `From recipe ideas, ${idea.added}. Weigh the cooked batch and enter it for exact portions.`,
  ].filter(Boolean).join('\n');
  return { id: uid(), name: idea.title, ingredients, servings: idea.servings, notes, createdAt: now, updatedAt: now };
}

/** Checks the catalogue file. Returns a list of problems (empty = valid). */
export function validateIdeas(doc: unknown, afcdIds: Set<string>): string[] {
  const errs: string[] = [];
  const ideas = (doc as IdeasDoc)?.ideas;
  if (!Array.isArray(ideas)) return ['ideas must be an array'];
  const ids = new Set<string>();
  const titles = new Set<string>();
  ideas.forEach((x, i) => {
    const at = `ideas[${i}] (${x?.id ?? '?'})`;
    if (!x || typeof x.id !== 'string' || !/^[a-z0-9-]+$/.test(x.id)) errs.push(`${at}: id must be lowercase-kebab`);
    if (ids.has(x.id)) errs.push(`${at}: duplicate id`);
    ids.add(x.id);
    const t = String(x.title ?? '').trim().toLowerCase();
    if (!t) errs.push(`${at}: title missing`);
    if (titles.has(t)) errs.push(`${at}: duplicate title`);
    titles.add(t);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.added ?? '')) errs.push(`${at}: added must be YYYY-MM-DD`);
    if (!x.why) errs.push(`${at}: why missing`);
    if (!(Number.isInteger(x.servings) && x.servings >= 1 && x.servings <= 20)) errs.push(`${at}: servings 1–20`);
    if (!Array.isArray(x.tags)) errs.push(`${at}: tags must be an array`);
    if (!Array.isArray(x.steps) || x.steps.length === 0) errs.push(`${at}: steps missing`);
    if (!Array.isArray(x.sources) || x.sources.length === 0) errs.push(`${at}: at least one source`);
    else for (const s of x.sources) if (!s?.name || !/^https:\/\//.test(s?.url ?? '')) errs.push(`${at}: source needs name and https url`);
    if (!Array.isArray(x.ingredients) || x.ingredients.length === 0) { errs.push(`${at}: ingredients missing`); return; }
    let matched = 0;
    for (const ing of x.ingredients) {
      if (!ing?.text) errs.push(`${at}: ingredient text missing`);
      if (ing.afcd !== undefined) {
        if (!afcdIds.has(ing.afcd)) errs.push(`${at}: unknown AFCD id ${ing.afcd}`);
        if (!(typeof ing.g === 'number' && ing.g > 0 && ing.g <= 3000)) errs.push(`${at}: ${ing.afcd} needs g (1–3000)`);
        matched++;
      }
    }
    if (matched / x.ingredients.length < 0.6) errs.push(`${at}: fewer than 60% of ingredients have AFCD data`);
  });
  return errs;
}

