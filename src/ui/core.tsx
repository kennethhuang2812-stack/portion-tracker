import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { getMeta, onChange, setMeta } from '../lib/db';
import { fmt, kcalToKj } from '../lib/nutrients';

// ---------- live queries ----------
/** Run an async query and re-run it whenever the local database changes. */
export function useLive<T>(fn: () => Promise<T>, deps: unknown[], initial: T): [T, boolean] {
  const [state, setState] = useState<{ v: T; loaded: boolean }>({ v: initial, loaded: false });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    let alive = true;
    const run = () => fnRef.current().then((v) => alive && setState({ v, loaded: true })).catch((e) => console.error(e));
    run();
    const off = onChange(run);
    return () => { alive = false; off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return [state.v, state.loaded];
}

// ---------- sheets ----------
interface SheetApi {
  push: (node: ReactNode) => void;
  pop: () => void;
  replace: (node: ReactNode) => void;
  closeAll: () => void;
}
const SheetCtx = createContext<SheetApi>(null as never);
export const useSheets = () => useContext(SheetCtx);

export function SheetHost({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<{ id: number; node: ReactNode }[]>([]);
  const idRef = useRef(0);
  const api: SheetApi = {
    push: useCallback((node) => setStack((s) => [...s, { id: ++idRef.current, node }]), []),
    pop: useCallback(() => setStack((s) => s.slice(0, -1)), []),
    replace: useCallback((node) => setStack((s) => [...s.slice(0, -1), { id: ++idRef.current, node }]), []),
    closeAll: useCallback(() => setStack([]), []),
  };
  useEffect(() => {
    document.body.style.overflow = stack.length ? 'hidden' : '';
  }, [stack.length]);
  return (
    <SheetCtx.Provider value={api}>
      {children}
      {stack.map((s, i) => (
        <div key={s.id} style={{ display: i === stack.length - 1 ? 'block' : 'none' }}>
          <div className="scrim" onClick={api.pop} />
          {s.node}
        </div>
      ))}
    </SheetCtx.Provider>
  );
}

export function Sheet({ title, children, footer, short, onClose, left }: {
  title: ReactNode; children: ReactNode; footer?: ReactNode; short?: boolean; onClose?: () => void; left?: ReactNode;
}) {
  const { pop } = useSheets();
  return (
    <div className={`sheet${short ? ' short' : ''}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
      <div className="sheet-head">
        {left}
        <h2>{title}</h2>
        <button className="iconbtn" aria-label="Close" onClick={onClose ?? pop}><Icon name="close" /></button>
      </div>
      <div className="sheet-body">{children}</div>
      {footer && <div className="sheet-foot">{footer}</div>}
    </div>
  );
}

// ---------- toast with optional undo ----------
interface ToastMsg { id: number; text: string; action?: { label: string; run: () => void } }
const ToastCtx = createContext<(text: string, action?: ToastMsg['action']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastHost({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const timer = useRef<number>(0);
  const show = useCallback((text: string, action?: ToastMsg['action']) => {
    window.clearTimeout(timer.current);
    const m = { id: Date.now(), text, action };
    setMsg(m);
    timer.current = window.setTimeout(() => setMsg((cur) => (cur?.id === m.id ? null : cur)), action ? 7000 : 3000);
  }, []);
  // Never fail silently: any save or load that throws shows a message.
  useEffect(() => {
    const onErr = (ev: PromiseRejectionEvent) => {
      const r = ev.reason as { name?: string; message?: string } | undefined;
      if (r?.name === 'AbortError') return;
      show(`Something went wrong: ${r?.message || r?.name || 'unknown error'}. Close and reopen the app, then try again.`);
    };
    window.addEventListener('unhandledrejection', onErr);
    return () => window.removeEventListener('unhandledrejection', onErr);
  }, [show]);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && (
        <div className="toast" role="status">
          <span className="grow">{msg.text}</span>
          {msg.action && <button onClick={() => { msg.action!.run(); setMsg(null); }}>{msg.action.label}</button>}
        </div>
      )}
    </ToastCtx.Provider>
  );
}

// ---------- preferences ----------
export interface Prefs { energy: 'kcal' | 'kJ' }
const PrefsCtx = createContext<{ prefs: Prefs; setPrefs: (p: Prefs) => void }>({ prefs: { energy: 'kcal' }, setPrefs: () => {} });
export const usePrefs = () => useContext(PrefsCtx);

export function PrefsHost({ children }: { children: ReactNode }) {
  const [prefs, set] = useState<Prefs>({ energy: 'kcal' });
  useEffect(() => { getMeta<Prefs>('prefs').then((p) => p && set({ ...p, energy: p.energy === 'kJ' ? 'kJ' : 'kcal' })); }, []);
  const setPrefs = (p: Prefs) => { set(p); setMeta('prefs', p); };
  return <PrefsCtx.Provider value={{ prefs, setPrefs }}>{children}</PrefsCtx.Provider>;
}

/** Display energy in the preferred unit (stored as kcal; converted with 1 kcal = 4.184 kJ). */
export function useEnergy() {
  const { prefs } = usePrefs();
  return {
    unit: prefs.energy,
    value: (kcal?: number) => (kcal === undefined ? undefined : prefs.energy === 'kJ' ? kcalToKj(kcal) : kcal),
    text: (kcal?: number) => (kcal === undefined ? '—' : `${fmt(prefs.energy === 'kJ' ? kcalToKj(kcal) : kcal)} ${prefs.energy}`),
    num: (kcal?: number) => fmt(kcal === undefined ? undefined : prefs.energy === 'kJ' ? kcalToKj(kcal) : kcal),
  };
}

// ---------- icons (original, simple line icons) ----------
const PATHS: Record<string, string> = {
  today: 'M4 6h16M4 6v13a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6M8 3v4M16 3v4M8 12h3M8 16h6',
  foods: 'M5 11h14a7 7 0 0 1-14 0ZM12 4c0 2-2 2-2 4M15 5c0 1.5-1.5 1.5-1.5 3M9 5.5c0 1.2-1 1.5-1 2.5',
  progress: 'M4 19h16M6 15l4-5 3 3 5-7',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.3 3h-4l-.4 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.4-1a7 7 0 0 0 2 1.2l.4 2.7h4l.4-2.6a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4',
  scan: 'M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M7 9v6M10 9v6M13 9v6M16 9v6',
  repeat: 'M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4',
  camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1ZM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z',
  close: 'M6 6l12 12M18 6 6 18',
  back: 'M15 5l-7 7 7 7',
  chev: 'M9 5l7 7-7 7',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12l5 5 9-10',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3Z',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
};
export function Icon({ name, filled }: { name: keyof typeof PATHS | string; filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] ?? ''} />
    </svg>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <div className="tiny muted" style={{ marginTop: 4 }}>{hint}</div>}
    </label>
  );
}

/** Numeric text input that keeps the raw string while typing (iOS decimal keypad). */
export function NumInput({ value, onChange, placeholder, autoFocus, ariaLabel, integer }: {
  value: string; onChange: (s: string) => void; placeholder?: string; autoFocus?: boolean; ariaLabel?: string; integer?: boolean;
}) {
  return (
    <input
      type="text" inputMode={integer ? 'numeric' : 'decimal'} pattern={integer ? '[0-9]*' : '[0-9]*[.,]?[0-9]*'}
      value={value} placeholder={placeholder} autoFocus={autoFocus} aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, ''))}
      onFocus={(e) => e.target.select()}
    />
  );
}

export const numStr = (v: number | undefined) => (v === undefined ? '' : String(Math.round(v * 1000) / 1000));
