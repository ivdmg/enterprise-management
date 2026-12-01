import { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  CalendarDays, ChevronRight, Database, FileStack, FlaskConical, LayoutDashboard,
  Moon, PanelLeftClose, PanelLeftOpen, Settings, Sun, UsersRound, Wallet, Workflow,
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { COMPANY, contracts, employees, tasks } from './demoData';
import { Overview } from './pages/Overview';
import { Contracts } from './pages/Contracts';
import { Money } from './pages/Money';
import { People } from './pages/People';
import { Processes } from './pages/Processes';
import { Calendar } from './pages/Calendar';
import { Quality } from './pages/Quality';
import { SettingsPage } from './pages/Settings';
import '@/workspace.css';
import './monitor.css';

export type View = 'overview' | 'contracts' | 'money' | 'people' | 'processes' | 'calendar' | 'quality' | 'settings';

const groups: Array<{ title: string; items: Array<{ id: View; label: string; icon: LucideIcon }> }> = [
  { title: 'Контроль', items: [
    { id: 'overview', label: 'Где горит?', icon: LayoutDashboard },
    { id: 'calendar', label: 'Календарь', icon: CalendarDays },
    { id: 'contracts', label: 'Договоры', icon: FileStack },
  ] },
  { title: 'Ресурсы', items: [
    { id: 'money', label: 'Деньги', icon: Wallet },
    { id: 'people', label: 'Люди и допуски', icon: UsersRound },
    { id: 'processes', label: 'Процессы', icon: Workflow },
  ] },
  { title: 'Данные', items: [
    { id: 'quality', label: 'Источники', icon: Database },
    { id: 'settings', label: 'Настройки', icon: Settings },
  ] },
];

const flat = groups.flatMap(group => group.items);
const topTabs = flat.filter(item => item.id !== 'calendar' && item.id !== 'settings');
const attention: Partial<Record<View, number>> = {
  contracts: contracts.filter(contract => contract.status === 'Просрочен').length,
  people: employees.filter(employee => employee.documents.some(document => document.status !== 'ok')).length,
  processes: tasks.filter(task => task.status === 'Просрочено').length,
};

function readView(): View {
  const hash = window.location.hash.slice(1).split('?')[0];
  return (flat.find(item => item.id === hash)?.id ?? 'overview') as View;
}

export function MonitorApp() {
  const [view, setView] = useState<View>(readView);
  const [sidebar, setSidebar] = useState(false);
  const { isDark, toggle } = useTheme();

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
    if (window.innerWidth <= 800) setSidebar(false);
  };

  const current = flat.find(item => item.id === view) ?? flat[0];

  return (
    <div className="workspace" data-showcase data-sidebar={sidebar ? 'open' : 'closed'}>
      <header className="workspace-topbar">
        <div className="workspace-topbar-strip">
          <div className="workspace-topbar-start">
            <a href="#overview" className="workspace-brand" aria-label="Система мониторинга предприятия — обзор"
              onClick={event => { event.preventDefault(); navigate('overview'); }}>
              <span className="workspace-brand-mark"><Workflow size={18} /></span>
              <strong>Система мониторинга предприятия</strong>
            </a>
            <span className="workspace-current"><ChevronRight size={13} />{current.label}</span>
          </div>
          <div className="workspace-topbar-actions">
            <span className="workspace-demo"><FlaskConical size={14} />Демо</span>
            <button type="button" className="workspace-icon-button workspace-mobile-menu" onClick={() => setSidebar(open => !open)}
              title={sidebar ? 'Свернуть меню' : 'Развернуть меню'} aria-label={sidebar ? 'Свернуть меню' : 'Развернуть меню'}>
              {sidebar ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
            </button>
            <button type="button" className="workspace-icon-button" onClick={toggle}
              title={isDark ? 'Светлая тема' : 'Тёмная тема'} aria-label={isDark ? 'Светлая тема' : 'Тёмная тема'}>
              {isDark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </div>
        <nav className="workspace-tabs" aria-label="Быстрый доступ к разделам">
          <div className="workspace-tabs-title"><strong>Панель руководителя</strong></div>
          {topTabs.map(({ id, label }) => (
            <a key={id} href={`#${id}`} aria-current={view === id ? 'page' : undefined}
              onClick={event => { event.preventDefault(); navigate(id); }}>{label}</a>
          ))}
        </nav>
      </header>

      <aside id="workspace-sidebar" className="workspace-sidebar" aria-label="Навигация">
        <div className="workspace-sidebar-head">
          <button id="workspace-menu-toggle" type="button" className="workspace-icon-button"
            aria-controls="workspace-sidebar" aria-expanded={sidebar}
            aria-label={sidebar ? 'Свернуть разделы' : 'Развернуть разделы'}
            title={sidebar ? 'Свернуть разделы' : 'Развернуть разделы'}
            onClick={() => setSidebar(open => !open)}>
            {sidebar ? <PanelLeftClose size={19} aria-hidden="true" /> : <PanelLeftOpen size={19} aria-hidden="true" />}
          </button>
        </div>
        <nav aria-label="Разделы">
          {groups.map(group => (
            <div className="workspace-nav-group" key={group.title}>
              <p>{group.title}</p>
              {group.items.map(({ id, label, icon: Icon }) => {
                const count = attention[id] ?? 0;
                return (
                  <a key={id} href={`#${id}`} aria-current={view === id ? 'page' : undefined}
                    aria-label={label} title={count ? `${label} · требуют внимания: ${count}` : label}
                    onClick={event => { event.preventDefault(); navigate(id); }}>
                    <Icon size={18} /><span>{label}</span>
                    {count > 0 && <small className="workspace-attention-count" data-severity={id === 'people' || id === 'processes' ? 'high' : 'normal'} aria-hidden="true">{count}</small>}
                  </a>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>

      <main className="workspace-main" data-view={view}>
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
