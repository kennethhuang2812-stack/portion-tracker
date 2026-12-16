import { useEffect, useState } from 'react';
import { loadAfcd } from '../lib/afcd';
import * as store from '../lib/db';
import { prettyDate } from '../lib/dates';
import { fmtG } from '../lib/nutrients';
import { ideaNutrition, ideaToRecipe, loadIdeas, type Idea } from '../lib/ideas';
import type { Food } from '../lib/types';
import { Sheet, useEnergy, useSheets, useToast } from './core';
import { NutrientTable } from './food';

function useIdeas() {
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [afcd, setAfcd] = useState<Food[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    Promise.all([loadIdeas(), loadAfcd()])
      .then(([i, a]) => { if (alive) { setIdeas(i); setAfcd(a); } })
      .catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, []);
  return { ideas, afcd, failed };
}

export function IdeasList() {
  const { ideas, afcd, failed } = useIdeas();
  const { push } = useSheets();
  const e = useEnergy();
  const [tag, setTag] = useState<string | null>(null);
  if (failed) return <p className="muted small" style={{ marginTop: 12 }}>Couldn’t load recipe ideas. Open the app once while online.</p>;
  if (!ideas) return <p className="muted small" style={{ marginTop: 12 }}>Loading ideas…</p>;
  const tags = [...new Set(ideas.flatMap((i) => i.tags))].sort();
  const shown = tag ? ideas.filter((i) => i.tags.includes(tag)) : ideas;
  return (
    <>
      <p className="small muted" style={{ marginTop: 12 }}>New high-protein, high-fibre ideas are added each morning. Nutrition per serving comes from AFCD data for the listed amounts.</p>
      {tags.length > 1 && (
        <div className="chips" style={{ margin: '8px 0' }}>
          <button className="chip" aria-pressed={!tag} onClick={() => setTag(null)}>All ({ideas.length})</button>
          {tags.map((t) => <button key={t} className="chip" aria-pressed={tag === t} onClick={() => setTag(tag === t ? null : t)}>{t}</button>)}
        </div>
      )}
      <div className="list">
        {shown.map((idea) => {
          const n = ideaNutrition(idea, afcd).perServing;
          return (
            <button key={idea.id} className="item" onClick={() => push(<IdeaSheet idea={idea} afcd={afcd} />)}>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="t">{idea.title}</div>
                <div className="small muted num">{e.text(n.kcal)} · P {fmtG(n.protein)} g · Fibre {fmtG(n.fibre)} g per serving</div>
                <div className="tiny muted">Added {prettyDate(idea.added)}{idea.minutes ? ` · ${idea.minutes} min` : ''} · serves {idea.servings}</div>
              </div>
            </button>
          );
        })}
      </div>
    </>
  );
}

export function IdeaSheet({ idea, afcd }: { idea: Idea; afcd: Food[] }) {
  const { pop } = useSheets();
  const toast = useToast();
  const nut = ideaNutrition(idea, afcd);
  return (
    <Sheet title={idea.title} footer={
      <button className="btn primary block" onClick={async () => {
        await store.put('recipes', ideaToRecipe(idea, afcd));
        pop(); toast('Saved to Recipes — log it by serving, or weigh the cooked batch for grams');
      }}>Save to my recipes</button>
    }>
      <div className="stack">
        <p className="small">{idea.why}</p>
        <div className="small muted">Serves {idea.servings}{idea.minutes ? ` · about ${idea.minutes} min` : ''}{idea.tags.length ? ` · ${idea.tags.join(', ')}` : ''}</div>
        <div className="section-title">Per serving</div>
        <NutrientTable n={nut.perServing} detail={false} />
        {nut.unmatched.length > 0 && <p className="tiny muted">Not counted (no AFCD data): {nut.unmatched.join('; ')}.</p>}
        <div className="section-title">Ingredients</div>
        <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{idea.ingredients.map((i, k) => <li key={k}>{i.text}</li>)}</ul>
        <div className="section-title">Method</div>
        <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>{idea.steps.map((s, k) => <li key={k} style={{ marginBottom: 4 }}>{s}</li>)}</ol>
        <div className="section-title">Inspired by</div>
        <ul className="tiny" style={{ margin: 0, paddingLeft: 18 }}>{idea.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.name}</a></li>)}</ul>
      </div>
    </Sheet>
  );
}
