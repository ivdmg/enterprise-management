import { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  CalendarDays, ChevronRight, Database, FileStack, FlaskConical, LayoutDashboard,
  Moon, PanelLeftClose, PanelLeftOpen, Settings, Sun, UsersRound, Wallet, Workflow,
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { COMPANY } from './demoData';
import { Overview } from './pages/Overview';
import { Contracts } from './pages/Contracts';
import { Money } from './pages/Money';
import { People } from './pages/People';
import { Processes } from './pages/Processes';
import { Calendar } from './pages/Calendar';
import { Quality } from './pages/Quality';
import { SettingsPage } from './pages/Settings';
import './monitor.css';

export type View = 'overview' | 'contracts' | 'money' | 'people' | 'processes' | 'calendar' | 'quality' | 'settings';

const nav: Array<{ title: string; items: Array<{ id: View; label: string; icon: LucideIcon }> }> = [
  { title: 'Контроль', items: [
    { id: 'overview' as const, label: 'Где горит?', icon: LayoutDashboard },
    { id: 'calendar' as const, label: 'Календарь', icon: CalendarDays },
    { id: 'contracts' as const, label: 'Договоры', icon: FileStack },
  ] },
  { title: 'Ресурсы', items: [
    { id: 'money' as const, label: 'Деньги', icon: Wallet },
    { id: 'people' as const, label: 'Люди и допуски', icon: UsersRound },
    { id: 'processes' as const, label: 'Процессы', icon: Workflow },
  ] },
  { title: 'Данные', items: [
    { id: 'quality' as const, label: 'Источники', icon: Database },
    { id: 'settings' as const, label: 'Настройки', icon: Settings },
  ] },
];

const flat = nav.flatMap(group => group.items);

function readView(): View {
  const hash = window.location.hash.slice(1).split('?')[0];
  return (flat.find(item => item.id === hash)?.id ?? 'overview') as View;
}

export function MonitorApp() {
  const [view, setView] = useState<View>(readView);
  const [sidebar, setSidebar] = useState(true);
  const { isDark, toggle } = useTheme();

  useEffect(() => {
    const sync = () => setSidebar(window.innerWidth > 900);
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);

  useEffect(() => {
    const onChange = () => setView(readView());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const navigate = (next: View) => {
    if (window.location.hash !== `#${next}`) {
      window.location.hash = next;
      setView(next);
      window.scrollTo(0, 0);
    }
    if (window.innerWidth <= 900) setSidebar(false);
  };

  const current = flat.find(item => item.id === view) ?? flat[0];

  return (
    <div className="mon" data-sidebar={sidebar ? 'open' : 'closed'}>
      <header className="mon-topbar">
        <div className="mon-topbar-start">
          <a href="#overview" className="mon-brand" onClick={event => { event.preventDefault(); navigate('overview'); }}>
            <span className="mon-brand-mark"><Workflow size={18} /></span>
            <strong>Система мониторинга</strong>
          </a>
          <span className="mon-current"><ChevronRight size={13} />{current.label}</span>
        </div>
        <div className="mon-topbar-actions">
          <span className="mon-demo"><FlaskConical size={14} />Демо</span>
          <button type="button" className="mon-icon-button" onClick={() => setSidebar(open => !open)}
            title={sidebar ? 'Свернуть меню' : 'Развернуть меню'} aria-label={sidebar ? 'Свернуть меню' : 'Развернуть меню'}>
            {sidebar ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
          </button>
          <button type="button" className="mon-icon-button" onClick={toggle}
            title={isDark ? 'Светлая тема' : 'Тёмная тема'} aria-label={isDark ? 'Светлая тема' : 'Тёмная тема'}>
            {isDark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </header>

      <aside className="mon-sidebar" aria-label="Разделы">
        <nav>
          {nav.map(group => (
            <div className="mon-nav-group" key={group.title}>
              <p>{group.title}</p>
              {group.items.map(({ id, label, icon: Icon }) => (
                <a key={id} href={`#${id}`} aria-current={view === id ? 'page' : undefined}
                  title={label}
                  onClick={event => { event.preventDefault(); navigate(id); }}>
                  <Icon size={18} />
                  <span>{label}</span>
                </a>
              ))}
            </div>
          ))}
        </nav>
        <div className="mon-sidebar-footer">
          <strong>{COMPANY}</strong>
          <small>Демо-данные · 4 источника</small>
        </div>
      </aside>

      <main className="mon-main">
        {view === 'overview' && <Overview onNavigate={navigate} />}
        {view === 'contracts' && <Contracts onNavigate={navigate} />}
        {view === 'money' && <Money onNavigate={navigate} />}
        {view === 'people' && <People onNavigate={navigate} />}
        {view === 'processes' && <Processes onNavigate={navigate} />}
        {view === 'calendar' && <Calendar onNavigate={navigate} />}
        {view === 'quality' && <Quality onNavigate={navigate} />}
        {view === 'settings' && <SettingsPage onNavigate={navigate} />}
      </main>
    </div>
  );
}
