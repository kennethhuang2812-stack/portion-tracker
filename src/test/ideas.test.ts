import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { afcdToFood } from '../lib/afcd';
import { ideaNutrition, ideaToRecipe, validateIdeas, type IdeasDoc } from '../lib/ideas';

const afcdDoc = JSON.parse(readFileSync('public/data/afcd.json', 'utf8'));
const afcd = afcdDoc.foods.map(afcdToFood);
const ideas: IdeasDoc = JSON.parse(readFileSync('public/data/ideas.json', 'utf8'));

describe('recipe ideas catalogue', () => {
  it('public/data/ideas.json is valid', () => {
    const ids = new Set<string>(afcdDoc.foods.map((f: { id: string }) => f.id));
    expect(validateIdeas(ideas, ids)).toEqual([]);
  });

  it('every idea has real protein and fibre per serving', () => {
    for (const idea of ideas.ideas) {
      const n = ideaNutrition(idea, afcd).perServing;
      expect(n.protein, idea.id).toBeGreaterThan(0);
      expect(n.fibre, idea.id).toBeGreaterThan(0);
      expect(n.kcal, idea.id).toBeGreaterThan(50);
    }
  });

  it('turns an idea into a recipe logged by serving', () => {
    const idea = ideas.ideas[0];
    const r = ideaToRecipe(idea, afcd);
    expect(r.servings).toBe(idea.servings);
    expect(r.ingredients.length).toBe(idea.ingredients.filter((i) => i.afcd).length);
    expect(r.notes).toContain('1. ');
  });

  it('flags bad entries', () => {
    const bad = { ideas: [{ id: 'X', added: 'today', title: '', servings: 0, tags: [], steps: [], sources: [{ name: 'a', url: 'http://x' }], ingredients: [{ text: 'a', afcd: 'NOPE' }] }] };
    expect(validateIdeas(bad, new Set()).length).toBeGreaterThan(5);
  });
});
