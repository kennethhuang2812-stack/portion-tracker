import * as store from '../lib/db';
import { addDays, prettyDate, today } from '../lib/dates';
import { completenessNote, dayState, dayTotals, deleteEntries, repeatMeal, restoreEntries, setDayComplete } from '../lib/diary';
import { fmt, fmtG } from '../lib/nutrients';
import { unitLabel } from '../lib/portion';
import { allTargets, targetFor, GOAL_LABEL } from '../lib/targets';
import type { DiaryEntry, Meal } from '../lib/types';
import { MEALS, MEAL_LABEL } from '../lib/types';
import { Icon, Sheet, useEnergy, useLive, useSheets, useToast } from './core';
import { CopySheet, EntrySheet, SaveMealSheet } from './entry';
import { LogSheet } from './log';

export function guessMeal(d = new Date()): Meal {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h < 10.5) return 'breakfast';
  if (h < 15) return 'lunch';
  if (h >= 17 && h < 21.5) return 'dinner';
  return 'snacks';
}

export function Today({ date, setDate, goTo }: { date: string; setDate: (d: string) => void; goTo: (tab: string) => void }) {
  const [data] = useLive(async () => {
    const [entries, status, targets, yest] = await Promise.all([
      store.entriesOn(date), store.dayStatus(date), allTargets(), store.entriesOn(addDays(date, -1)),
    ]);
    return { entries, complete: !!status?.complete, target: targetFor(targets, date), yest };
  }, [date], { entries: [] as DiaryEntry[], complete: false, target: undefined, yest: [] as DiaryEntry[] });
  const { push } = useSheets();
  const toast = useToast();
  const e = useEnergy();

  const t = dayTotals(data.entries);
  const tgt = data.target;
  const state = dayState(data.entries.length, data.complete);
  const kcal = t.sum.kcal ?? 0;
  const protein = t.sum.protein ?? 0;
  const notes = [
    completenessNote(t, 'kcal', 'energy', 'kcal') && `${t.missing.kcal} ${t.missing.kcal === 1 ? 'entry' : 'entries'} missing energy`,
    completenessNote(t, 'protein', 'protein', 'g'),
  ].filter(Boolean) as string[];
  const pct = (v: number, target?: number) => (target ? Math.min(100, (v / target) * 100) : 0);

  return (
    <div className="screen">
      <div className="datebar">
        <button className="iconbtn" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}><Icon name="left" /></button>
        <div className="title">
          {prettyDate(date)}
          <span className={`badge ${state}`}>{state === 'complete' ? 'Complete' : state === 'partial' ? 'In progress' : 'Not logged'}</span>
          <input type="date" value={date} aria-label="Choose date" onChange={(ev) => ev.target.value && setDate(ev.target.value)} />
        </div>
        <button className="iconbtn" aria-label="Next day" onClick={() => setDate(addDays(date, 1))}><Icon name="right" /></button>
      </div>
      {date !== today() && <div className="center"><button className="btn ghost" onClick={() => setDate(today())}>Back to today</button></div>}

      <section className="card" aria-label="Daily totals">
        <div className="hero">
          <div>
            <div className="label">Energy</div>
            <div className="big num">{e.num(kcal)}</div>
            <div className="small muted num">{tgt?.kcal ? `of ${e.text(tgt.kcal)} · ${kcal <= tgt.kcal ? `${e.num(tgt.kcal - kcal)} left` : `${e.num(kcal - tgt.kcal)} over`}` : e.unit}</div>
            <div className={`bar${tgt?.kcal && kcal > tgt.kcal ? ' over' : ''}`}><div style={{ width: `${pct(kcal, tgt?.kcal)}%` }} /></div>
          </div>
          <div>
            <div className="label">Protein</div>
            <div className="big num" style={{ color: 'var(--protein)' }}>{fmt(protein)} g</div>
            <div className="small muted num">{tgt?.protein ? `of ${fmt(tgt.protein)} g · ${protein < tgt.protein ? `${fmt(tgt.protein - protein)} g to go` : 'target met'}` : 'logged'}</div>
            <div className="bar protein"><div style={{ width: `${pct(protein, tgt?.protein)}%` }} /></div>
          </div>
        </div>
        <div className="minis">
          {(['carbs', 'fat', 'fibre'] as const).map((k) => (
            <div key={k}>
              <div className="tiny muted bold" style={{ textTransform: 'uppercase' }}>{k === 'carbs' ? 'Carbs' : k === 'fat' ? 'Fat' : 'Fibre'}</div>
              <div className="v num">{fmtG(t.sum[k] ?? 0)}{tgt?.[k] ? <span className="muted small"> / {fmt(tgt[k])}</span> : ''} g</div>
              {t.missing[k] ? <div className="tiny" style={{ color: 'var(--warn)' }}>{t.missing[k]} missing</div> : null}
            </div>
          ))}
        </div>
        {notes.map((n) => <div key={n} className="note">{n}</div>)}
        {!tgt && <div className="small muted" style={{ marginTop: 10 }}>No targets set. <button className="btn ghost" style={{ minHeight: 0, padding: 0 }} onClick={() => goTo('settings')}>Set your targets</button></div>}
        {tgt && <div className="tiny muted" style={{ marginTop: 8 }}>{GOAL_LABEL[tgt.goal]} targets from {prettyDate(tgt.from)}</div>}
      </section>

      {MEALS.map((meal) => {
        const list = data.entries.filter((x) => x.meal === meal);
        const mt = dayTotals(list);
        const yList = data.yest.filter((x) => x.meal === meal);
        return (
          <section key={meal} className="card meal" aria-label={MEAL_LABEL[meal]}>
            <div className="row between">
              <h2>{MEAL_LABEL[meal]}</h2>
              <div className="row" style={{ gap: 4 }}>
                {list.length > 0 && <span className="small muted num">{e.text(mt.sum.kcal)} · {fmt(mt.sum.protein)} g P</span>}
                {list.length > 0 && <button className="iconbtn" aria-label={`${MEAL_LABEL[meal]} options`} onClick={() => push(<MealMenu date={date} meal={meal} entries={list} />)}><Icon name="more" /></button>}
                <button className="iconbtn" aria-label={`Add to ${MEAL_LABEL[meal]}`} style={{ color: 'var(--accent)' }} onClick={() => push(<LogSheet date={date} meal={meal} />)}><Icon name="plus" /></button>
              </div>
            </div>
            {list.map((x) => (
              <button key={x.id} className="entry" onClick={() => push(<EntrySheet entry={x} />)}>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="name ellipsis">{x.snapshot.name}</div>
                  <div className="small muted ellipsis">
                    {x.kind === 'quick' ? 'Quick add' : `${fmt(x.amount, 1)} ${unitLabel(x.snapshot, x.unit, x.amount)}`}
                    {x.snapshot.brand ? ` · ${x.snapshot.brand}` : ''}{x.snapshot.preparation ? ` · ${x.snapshot.preparation}` : ''}
                  </div>
                </div>
                <div className="kcal">
                  <div className="bold">{e.num(x.nutrients.kcal)}</div>
                  <div className="tiny" style={{ color: x.nutrients.protein === undefined ? 'var(--warn)' : 'var(--muted)' }}>{x.nutrients.protein === undefined ? 'P ?' : `P ${fmtG(x.nutrients.protein)}`}</div>
                </div>
              </button>
            ))}
            {list.length === 0 && (
              yList.length > 0 ? (
                <button className="btn block" style={{ marginTop: 8, justifyContent: 'flex-start' }} onClick={async () => {
                  const out = await repeatMeal(addDays(date, -1), meal, date);
                  toast(`Repeated yesterday’s ${MEAL_LABEL[meal].toLowerCase()}`, { label: 'Undo', run: () => deleteEntries(out.map((o) => o.id)) });
                }}>
                  <Icon name="repeat" /> <span className="ellipsis">Repeat yesterday · {yList.map((y) => y.snapshot.name).join(', ')}</span>
                </button>
              ) : <div className="empty">Nothing logged</div>
            )}
          </section>
        );
      })}

      <div className="card">
        {state === 'complete' ? (
          <div className="row between">
            <div><div className="bold">Day complete</div><div className="small muted">Counted in your weekly averages.</div></div>
            <button className="btn" onClick={() => setDayComplete(date, false)}>Reopen</button>
          </div>
        ) : (
          <>
            <button className="btn primary block" disabled={!data.entries.length} onClick={() => { setDayComplete(date, true); toast(`${prettyDate(date)} marked complete`); }}>
              <Icon name="check" /> Mark day complete
            </button>
            <p className="tiny muted" style={{ marginTop: 6 }}>Only complete days count toward intake averages on Progress, so partly logged days don’t drag them down.</p>
          </>
        )}
      </div>
    </div>
  );
}

function MealMenu({ date, meal, entries }: { date: string; meal: Meal; entries: DiaryEntry[] }) {
  const { replace, pop } = useSheets();
  const toast = useToast();
  return (
    <Sheet title={MEAL_LABEL[meal]} short>
      <div className="list">
        <button className="item" onClick={() => replace(<CopySheet entries={entries} label={MEAL_LABEL[meal].toLowerCase()} from={date} />)}>Copy whole meal to another day…</button>
        <button className="item" onClick={() => replace(<SaveMealSheet entries={entries} defaultName={`${MEAL_LABEL[meal]} ${prettyDate(date).toLowerCase()}`} />)}>Save as a meal…</button>
        <button className="item" style={{ color: 'var(--danger)' }} onClick={async () => {
          const removed = await deleteEntries(entries.map((x) => x.id));
          pop();
          toast(`Cleared ${MEAL_LABEL[meal].toLowerCase()}`, { label: 'Undo', run: () => restoreEntries(removed) });
        }}>Delete all {entries.length} items</button>
      </div>
    </Sheet>
  );
}
