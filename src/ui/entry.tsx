import { useState } from 'react';
import { addDays, prettyDate, today } from '../lib/dates';
import { copyEntries, deleteEntries, itemsFromEntries, refreshFromSource, restoreEntries, saveMeal, sourceChanged, updateEntry } from '../lib/diary';
import type { DiaryEntry, Meal } from '../lib/types';
import { MEAL_LABEL } from '../lib/types';
import { Field, Icon, Sheet, useLive, useSheets, useToast } from './core';
import { MealChips, NutrientTable, PortionSheet } from './food';
import { QuickAddSheet } from './log';

/** Edit one diary entry: amount, meal; copy, delete (with undo), or pull in updated food data. */
export function EntrySheet({ entry }: { entry: DiaryEntry }) {
  const { pop, push } = useSheets();
  const toast = useToast();
  const [changed] = useLive(() => sourceChanged(entry), [entry.id], false);

  const remove = async () => {
    const removed = await deleteEntries([entry.id]);
    pop();
    toast(`Deleted ${entry.snapshot.name}`, { label: 'Undo', run: () => restoreEntries(removed) });
  };

  const extras = (
    <div className="stack" style={{ marginTop: 6 }}>
      {changed && (
        <div className="info small">
          The {entry.kind === 'recipe' ? 'recipe' : 'food'} has been edited since this was logged. This entry keeps the values it was logged with.
          <div style={{ marginTop: 8 }}>
            <button className="btn" onClick={async () => {
              const r = await refreshFromSource(entry);
              if (r) { toast('Entry updated with current data'); pop(); } else toast('Can’t update: the current data can’t be logged in this unit');
            }}>Update this entry to current data</button>
          </div>
        </div>
      )}
      <div className="row wrap">
        <button className="btn grow" onClick={() => push(<CopySheet entries={[entry]} label={entry.snapshot.name} from={entry.date} />)}>Copy to…</button>
        <button className="btn danger grow" onClick={remove}><Icon name="trash" /> Delete</button>
      </div>
      <p className="tiny muted">Logged {new Date(entry.createdAt).toLocaleString('en-AU')}. Changing this entry doesn’t affect other days.</p>
    </div>
  );

  if (entry.kind === 'quick') {
    return (
      <Sheet title="Quick add" footer={<>
        <button className="btn grow" onClick={() => push(<QuickAddSheet ctx={{ date: entry.date, meal: entry.meal }} entry={entry} />)}>Edit values</button>
        <button className="btn danger" onClick={remove}>Delete</button>
      </>}>
        <h2>{entry.snapshot.name}</h2>
        <MoveRow entry={entry} />
        <NutrientTable n={entry.nutrients} detail={false} />
        <div className="row wrap" style={{ marginTop: 10 }}>
          <button className="btn grow" onClick={() => push(<CopySheet entries={[entry]} label={entry.snapshot.name} from={entry.date} />)}>Copy to…</button>
        </div>
      </Sheet>
    );
  }

  return (
    <PortionSheet snapshot={entry.snapshot} title="Edit entry" amount={entry.amount} unit={entry.unit} meal={entry.meal} confirmLabel="Save"
      onConfirm={async (amount, unit, meal) => { await updateEntry(entry, { amount, unit, meal }); pop(); }}>
      {extras}
    </PortionSheet>
  );
}

function MoveRow({ entry }: { entry: DiaryEntry }) {
  const [meal, setMeal] = useState(entry.meal);
  return <div style={{ margin: '10px 0' }}><MealChips meal={meal} onChange={async (m) => { setMeal(m); await updateEntry(entry, { meal: m }); }} /></div>;
}

/** Copy a food or a whole meal to another date (and optionally another meal). */
export function CopySheet({ entries, label, from }: { entries: DiaryEntry[]; label: string; from: string }) {
  const { closeAll } = useSheets();
  const toast = useToast();
  const [date, setDate] = useState(from === today() ? addDays(from, 1) : today());
  const [meal, setMeal] = useState<Meal | 'same'>('same');
  return (
    <Sheet title={`Copy ${label}`} short footer={
      <button className="btn primary block" onClick={async () => {
        const out = await copyEntries(entries, date, meal === 'same' ? undefined : meal);
        closeAll();
        toast(`Copied to ${prettyDate(date)}`, { label: 'Undo', run: () => deleteEntries(out.map((e) => e.id)) });
      }}>Copy {entries.length > 1 ? `${entries.length} items` : ''} to {prettyDate(date)}</button>}>
      <div className="stack">
        <Field label="Date"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
        <div className="row wrap">
          {[-1, 0, 1].map((d) => <button key={d} className="chip" aria-pressed={date === addDays(today(), d)} onClick={() => setDate(addDays(today(), d))}>{prettyDate(addDays(today(), d))}</button>)}
        </div>
        <div className="chips">
          <button className="chip" aria-pressed={meal === 'same'} onClick={() => setMeal('same')}>Same meal</button>
          {(['breakfast', 'lunch', 'dinner', 'snacks'] as Meal[]).map((m) => <button key={m} className="chip" aria-pressed={meal === m} onClick={() => setMeal(m)}>{MEAL_LABEL[m]}</button>)}
        </div>
      </div>
    </Sheet>
  );
}

export function SaveMealSheet({ entries, defaultName }: { entries: DiaryEntry[]; defaultName: string }) {
  const { pop } = useSheets();
  const toast = useToast();
  const [name, setName] = useState(defaultName);
  return (
    <Sheet title="Save as meal" short footer={<button className="btn primary block" disabled={!name.trim()} onClick={async () => {
      await saveMeal(name.trim(), itemsFromEntries(entries)); pop(); toast('Meal saved — find it under Repeat or Foods › Meals');
    }}>Save meal</button>}>
      <div className="stack">
        <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        <div className="small muted">{entries.map((e) => e.snapshot.name).join(', ')}</div>
        <p className="small muted">Each item keeps its own amount, which you can change whenever you log the meal.</p>
      </div>
    </Sheet>
  );
}
