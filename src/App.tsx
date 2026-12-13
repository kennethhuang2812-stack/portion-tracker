import { useEffect, useState } from 'react';
import { today } from './lib/dates';
import { Icon, PrefsHost, SheetHost, ToastHost, useSheets } from './ui/core';
import { Foods } from './ui/Foods';
import { LogSheet, QuickAddSheet, RepeatSheet, ScanSheet } from './ui/log';
import { Progress } from './ui/Progress';
import { Settings } from './ui/Settings';
import { PhotoSheet } from './ui/photo';
import { guessMeal, Today } from './ui/Today';

const TABS = [
  { id: 'today', label: 'Today', icon: 'today' },
  { id: 'foods', label: 'Foods', icon: 'foods' },
  { id: 'progress', label: 'Progress', icon: 'progress' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
] as const;
type Tab = (typeof TABS)[number]['id'];

const tabFromHash = (): Tab => {
  const h = location.hash.replace(/^#\/?/, '').split('?')[0];
  return (TABS.find((t) => t.id === h)?.id ?? 'today') as Tab;
};

function Shell() {
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [date, setDate] = useState(today());
  const { push } = useSheets();

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // If the app stays open past midnight, move "Today" to the new local date.
  useEffect(() => {
    let shown = today();
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      const now = today();
      if (now !== shown) { setDate((d) => (d === shown ? now : d)); shown = now; }
    };
    document.addEventListener('visibilitychange', check);
    const t = window.setInterval(check, 60000);
    return () => { document.removeEventListener('visibilitychange', check); window.clearInterval(t); };
  }, []);

  const go = (t: string) => { location.hash = `/${t}`; setTab(t as Tab); window.scrollTo(0, 0); };
  const ctx = { date, meal: guessMeal() };

  return (
    <div className="app">
      <main>
        {tab === 'today' && <Today date={date} setDate={setDate} goTo={go} />}
        {tab === 'foods' && <Foods date={date} meal={ctx.meal} />}
        {tab === 'progress' && <Progress />}
        {tab === 'settings' && <Settings />}
      </main>

      {tab === 'today' && (
        <div className="actionbar" role="toolbar" aria-label="Log food">
          <button onClick={() => push(<RepeatSheet ctx={ctx} />)}><Icon name="repeat" />Repeat</button>
          <button className="primary" onClick={() => push(<LogSheet date={date} meal={ctx.meal} />)}><Icon name="search" />Search</button>
          <button onClick={() => push(<PhotoSheet date={date} meal={ctx.meal} />)}><Icon name="camera" />Photo</button>
          <button onClick={() => push(<ScanSheet date={date} meal={ctx.meal} />)}><Icon name="scan" />Scan</button>
          <button onClick={() => push(<QuickAddSheet ctx={ctx} />)}><Icon name="bolt" />Quick add</button>
        </div>
      )}

      <nav className="tabbar" aria-label="Main">
        {TABS.map((t) => (
          <button key={t.id} aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
            <Icon name={t.icon} />{t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <PrefsHost>
      <ToastHost>
        <SheetHost>
          <Shell />
        </SheetHost>
      </ToastHost>
    </PrefsHost>
  );
}
