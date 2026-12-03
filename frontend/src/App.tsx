import { PageHeader } from '@/components/PageHeader';
import type { RenderWorkspaceHeader } from '@/components/WorkspacePageHeader';
import { useNavigate } from 'react-router-dom';
import { DataLoading } from '@/components/DataLoading';
import { FieldBeam } from '@/components/FieldBeam';
import { Bell, CalendarDays, CircleUserRound, Database, FileStack, LayoutDashboard, ListChecks, LoaderCircle, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Settings, Sun, Wallet, Workflow, FolderOpen, Search, FlaskConical, ChevronRight, UsersRound, Plus } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { AuthPage } from '@/features/auth/AuthPage';
import { contractNotices, CustomerTendersTab, type TenderView } from '@/features/dashboard/CustomerTendersTab';
import { FileUploadModal } from '@/features/files/FileUploadModal';
import { AccountantUploadModal } from '@/features/files/AccountantUploadModal';
import { MappingDrawer } from '@/features/files/MappingDrawer';
import { AlertsDrawer, isContractPenalty, type WorkspaceNotice } from '@/features/alerts/AlertsDrawer';
import { apiClient, clearSectionData } from '@/api/client';
import { demoMode } from '@/api/mode';
import { Modal } from '@/components/Modal';
import type { CompanyModule } from '@/features/company/ClientRoot';
import type { Alert, DriveSyncStatus } from '@/types';
import './workspace.css';

const sections = [
  { title: 'Контроль', items: [
    { id: 'summary', label: 'Обзор', icon: LayoutDashboard, description: 'Сводка по финансам, срокам и документам.' },
    { id: 'calendar', label: 'Календарь', icon: CalendarDays, description: 'Сроки договоров, платежей, документов и поручений.' },
    { id: 'registry', label: 'Контракты', icon: FileStack, description: 'Реестр контрактов, сроки исполнения и контроль документов.' },
  ] },
  { title: 'Ресурсы', items: [
    { id: 'finance', label: 'Финансы', icon: Wallet, description: 'Движение денег, поступления и расходы.' },
    { id: 'engineers', label: 'Документы инженеров', icon: UsersRound, description: 'Удостоверения, допуски и сроки действия.' },
    { id: 'tasks', label: 'Процессы', icon: ListChecks, description: 'Поручения, сроки и ответственные.' },
  ] },
  { title: 'Данные', items: [
    { id: 'files', label: 'Файлы и папки', icon: FolderOpen, description: 'Папки и документы компании.' },
    { id: 'settings', label: 'Настройки', icon: Settings, description: 'Профиль компании и настройки интеграций.' },
  ] },
] as const;

const navigation = sections.flatMap(group => [...group.items]);
type Section = typeof navigation[number]['id'];
const moduleIds: Record<Section, string> = {
  summary: 'overview', calendar: 'calendar', registry: 'contracts', engineers: 'engineer_documents',
  finance: 'finance', tasks: 'tasks', files: 'files', settings: 'settings',
};
const OverviewTaskModal = lazy(() => import('@/features/tasks/TaskForm').then(module => ({ default: module.NewTaskModal })));
const QuickActions = lazy(() => import('@/components/QuickActions'));
const loadSection = {
  calendar: () => import('@/features/dashboard/CalendarTab').then(module => ({ default: module.CalendarTab })),
  engineers: () => import('@/features/dashboard/EngineerDocumentsTab').then(module => ({ default: module.EngineerDocumentsTab })),
  finance: () => import('@/features/dashboard/FinanceTab').then(module => ({ default: module.FinanceTab })),
  tasks: () => import('@/features/tasks/TasksTab').then(module => ({ default: module.TasksTab })),
  files: () => import('@/features/files/FilesTab').then(module => ({ default: module.FilesTab })),
  settings: () => import('@/features/settings/SettingsTab').then(module => ({ default: module.SettingsTab })),
};
const CalendarTab = lazy(loadSection.calendar);
const EngineerDocumentsTab = lazy(loadSection.engineers);
const FinanceTab = lazy(loadSection.finance);
const TasksTab = lazy(loadSection.tasks);
const FilesTab = lazy(loadSection.files);
const SettingsTab = lazy(loadSection.settings);
const prefetchOrder: readonly Section[] = ['registry', 'calendar', 'summary', 'finance', 'engineers', 'tasks', 'files', 'settings'];

function prefetchSection(view: Section, canEdit: boolean, showDrive: boolean) {
  switch (view) {
    case 'summary': return Promise.allSettled([apiClient.getCustomerTenders(), apiClient.getFinanceData('month')]);
    case 'registry': return Promise.allSettled([apiClient.getCustomerTenders()]);
    case 'calendar': return Promise.allSettled([loadSection.calendar()]);
    case 'engineers': return Promise.allSettled(canEdit && !demoMode ? [loadSection.engineers(), apiClient.getEngineerDocuments()] : []);
    case 'finance': return Promise.allSettled([loadSection.finance(), apiClient.getFinanceData('month')]);
    case 'tasks': return Promise.allSettled([loadSection.tasks(), apiClient.getTasks()]);
    case 'files': return Promise.allSettled([loadSection.files(), apiClient.getFiles(), ...(showDrive ? [apiClient.getDriveCatalog()] : [])]);
    case 'settings': return Promise.allSettled([loadSection.settings(), apiClient.getTelegramSettings()]);
  }
}
const formatSync = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Astrakhan' });

function readSection(): Section {
  const hash = window.location.hash.slice(1).split('?')[0];
  if (hash === 'monitoring') return 'registry';
  return navigation.find(item => item.id === hash)?.id ?? 'summary';
}

interface AppProps {
  allowedModules?: readonly CompanyModule[];
  companyBase?: string;
  requestedModule?: string;
}

export default function App({ allowedModules, companyBase, requestedModule }: AppProps) {
  const { user, tokens, isAuthenticated, isLoading, logout, companyProfile } = useAuth();
  const { isDark, toggle } = useTheme();
  const [legacyView, setView] = useState(readSection);
  const allowedSections = allowedModules && new Map(allowedModules.map(module => [module.id, module]));
  const routerNavigate = useNavigate();
  const isAllowed = (id: Section) => !allowedSections || (id === 'calendar'
    ? (['registry', 'finance', 'engineers', 'tasks'] as const).some(source => allowedSections.has(moduleIds[source]))
    : allowedSections.has(moduleIds[id]));
  const menuSections = navigation.filter(item => isAllowed(item.id));
  const requestedView = navigation.find(item => moduleIds[item.id] === requestedModule)?.id;
  const view = companyBase
    ? requestedModule ? requestedView : window.location.hash ? legacyView : menuSections[0]?.id
    : legacyView;
  const hasView = !!view && isAllowed(view);
  const activeView = view ?? 'summary';
  const linkTo = (id: Section) => companyBase ? `${companyBase}/m/${moduleIds[id]}` : `#${id}`;
  const [sidebar, setSidebar] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [manualSync, setManualSync] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [sync, setSync] = useState<DriveSyncStatus | null>(null);
  const [showAlerts, setShowAlerts] = useState<'all' | 'penalties' | null>(null);
  const [systemAlertCount, setSystemAlertCount] = useState(0);
  const [noticeGroups, setNoticeGroups] = useState<Partial<Record<WorkspaceNotice['section'], WorkspaceNotice[]>>>({});
  const [noticeTarget, setNoticeTarget] = useState<{ section: Section; record: string }>();
  const [overviewTask, setOverviewTask] = useState(false);
  const notices = Object.values(noticeGroups).flat().sort((a, b) => Number(Boolean(b.critical)) - Number(Boolean(a.critical)));
  const alertCount = systemAlertCount + notices.length;
  const [penalties, setPenalties] = useState<number | null>(null);
  const [upload, setUpload] = useState<'file' | 'accounting' | null>(null);
  const [mapping, setMapping] = useState<{ id: string; name: string } | null>(null);
  const [version, setVersion] = useState(0);
  const watchEngineers = !demoMode && isAllowed('engineers') && (user?.role === 'manager' || user?.role === 'admin');
  const watchContracts = isAllowed('registry');
  const watchTasks = isAllowed('tasks');
  const canWrite = (id: Section) => allowedSections
    ? !!allowedSections.get(moduleIds[id])?.permissions.includes(moduleIds[id] + '.write')
    : user?.role === 'admin' || user?.role === 'manager';
  const canEdit = canWrite(activeView);
  const canManageFiles = canWrite('files');
  const showDrive = !companyBase && canManageFiles && !demoMode && sync?.drive_mode !== 'mock';
  const currentView = useRef(activeView);
  const currentToken = useRef(tokens?.access_token);
  const prefetchRun = useRef<AbortController | null>(null);
  const section = navigation.find(item => item.id === activeView) ?? navigation[0];

  useEffect(() => { currentView.current = activeView; }, [activeView]);
  useEffect(() => { currentToken.current = tokens?.access_token; }, [tokens?.access_token]);

  useEffect(() => {
    if (!isAuthenticated || !user) {
      setNoticeGroups({});
      return;
    }
    let active = true;
    const refresh = () => {
      if (document.hidden) return;
      const update = (id: WorkspaceNotice['section'], items: WorkspaceNotice[]) => {
        if (active) setNoticeGroups(previous => ({ ...previous, [id]: items }));
      };
      if (watchEngineers) void Promise.all([
        apiClient.getEngineerDocuments(), import('@/features/dashboard/EngineerDocumentsTab'),
      ]).then(([data, module]) => update('engineers', module.documentNotices(data.register))).catch(() => {});
      else update('engineers', []);
      if (watchContracts) void apiClient.getCustomerTenders()
        .then(rows => update('registry', contractNotices(rows))).catch(() => {});
      else update('registry', []);
      if (watchTasks) void apiClient.getTasks(undefined, { fresh: true, all: true })
        .then(rows => update('tasks', rows.flatMap(row => {
          if (row.synthetic) return [];
          const overdue = row.status === 'overdue';
          const upcoming = row.status !== 'approved_closed' && row.days_remaining != null && row.days_remaining <= 5;
          const problems = [
            overdue ? 'Просрочено' : upcoming ? row.days_remaining === 0 ? 'Срок сегодня' : `До срока: ${row.days_remaining} дн.` : '',
            row.telegram_delivery_status === 'failed' ? 'Ошибка доставки в Telegram' : '',
            row.sheet_delivery_status === 'failed' ? 'Ошибка записи в Google Таблицу' : '',
          ].filter(Boolean);
          return problems.length ? [{ id: `task:${row.id}`, record: row.id, section: 'tasks', title: row.task_title,
            detail: problems.join(' · '), critical: overdue }] : [];
        }))).catch(() => {});
      else update('tasks', []);
    };
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [isAuthenticated, user, showAlerts, version, watchEngineers, watchContracts, watchTasks]);

  useEffect(() => {
    if (!isAuthenticated || !user || manualSync || demoMode || companyBase) return;
    const run = new AbortController();
    prefetchRun.current = run;
    const timer = window.setTimeout(async () => {
      await prefetchSection(currentView.current, canEdit, showDrive);
      for (const next of prefetchOrder) {
        if (run.signal.aborted) break;
        if (next !== currentView.current) await prefetchSection(next, canEdit, showDrive);
      }
    }, 300);
    return () => { run.abort(); window.clearTimeout(timer); };
  }, [isAuthenticated, user, manualSync, version, canEdit, showDrive, companyBase]);

  useEffect(() => {
    const onHashChange = () => {
      setView(readSection());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (!isAuthenticated || companyBase) return;
    let active = true;
    const refresh = () => apiClient.getDriveSyncStatus().then(data => { if (active) setSync(data); }).catch(() => {});
    apiClient.getAlerts().then(data => {
      const amounts = data.filter(isContractPenalty);
      if (active) {
        setSystemAlertCount(data.length);
        setPenalties(amounts.length ? amounts.reduce((total, alert) => total + alert.calculated_financial_impact, 0) : null);
      }
    }).catch(() => {
      if (active) {
        setSystemAlertCount(0);
        setPenalties(null);
      }
    });
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [isAuthenticated, showAlerts, companyBase]);

  useEffect(() => {
    const openSearch = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (isAuthenticated) setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', openSearch);
    return () => window.removeEventListener('keydown', openSearch);
  }, [isAuthenticated]);

  useEffect(() => {
    if (!sidebar) return;
    document.getElementById('workspace-menu-toggle')?.focus();
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSidebar(false);
        document.getElementById('workspace-menu-toggle')?.focus();
      }
    };
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('keydown', close);
    };
  }, [sidebar]);

  function navigate(next: Section, record?: string) {
    if (!isAllowed(next)) return;
    setNoticeTarget(record ? { section: next, record } : undefined);
    if (companyBase) {
      void routerNavigate(linkTo(next));
    } else if (window.location.hash !== `#${next}`) {
      window.location.hash = next;
      setView(next);
    }
    window.scrollTo(0, 0);
    setSidebar(false);
  }

  function openSystemAlert(alert: Alert) {
    const section: Section = alert.entity_type === 'operational_tasks' ? 'tasks'
      : alert.entity_type === 'tender_projects' ? 'registry'
      : alert.entity_type === 'cashflow_operations' || alert.domain_category === 'cashflow_debt' ? 'finance'
      : 'calendar';
    setShowAlerts(null);
    navigate(isAllowed(section) ? section : 'summary', section === 'tasks' || section === 'registry' ? alert.entity_id ?? undefined : undefined);
  }

  async function syncNow() {
    const token = tokens?.access_token;
    prefetchRun.current?.abort();
    setManualSync(true);
    setSyncMessage('');
    try {
      const result = await apiClient.syncDriveNow();
      if (token !== currentToken.current) return;
      if (result.status === 'error') throw new Error(result.message ?? 'Ошибка синхронизации');
      clearSectionData();
      const status = await apiClient.getDriveSyncStatus().catch(() => null);
      if (token !== currentToken.current) return;
      let active: Section;
      do {
        active = currentView.current;
        await prefetchSection(active, canEdit, canEdit && !demoMode && (status?.drive_mode ?? sync?.drive_mode) !== 'mock');
      } while (token === currentToken.current && active !== currentView.current);
      if (token !== currentToken.current) return;
      if (status) setSync(status);
      setSyncMessage(result.message ?? 'Синхронизация завершена');
      setVersion(value => value + 1);
    } catch (error) {
      if (token === currentToken.current) setSyncMessage(error instanceof Error ? error.message : 'Не удалось запустить синхронизацию');
    } finally {
      setManualSync(false);
    }
  }

  if (isLoading) return <main className="workspace-loading"><DataLoading /></main>;
  if (!isAuthenticated) return <AuthPage />;

  const isSyncing = manualSync || sync?.status === 'syncing';
  const lastSync = Date.parse(sync?.last_synced_at ?? '');
  const syncLabel = sync?.status === 'syncing' ? 'Идёт импорт' : sync?.status === 'error' ? 'Ошибка импорта' : Number.isFinite(lastSync) ? formatSync.format(lastSync) : 'Google Drive';
  const customerView = hasView && (activeView === 'summary' || activeView === 'registry');
  const updatedAt = sync?.last_synced_at ?? undefined;
  const goHome = isAllowed('summary') ? () => navigate('summary') : undefined;

  const renderPageHeader: RenderWorkspaceHeader = (actions, toolbar, summary) =>
    <PageHeader title={section.label} icon={<section.icon size={15} />} description={section.description}
      summary={summary} count={toolbar?.count} controls={<>{toolbar?.search}{toolbar?.filters}{actions}</>}
      source={toolbar?.source ? { href: toolbar.source, label: toolbar.sourceLabel ?? "Открыть файл" } : undefined}
      updatedAt={toolbar?.updatedAt ?? updatedAt} onHome={goHome} />;

  function renderSection() {
    switch (activeView) {
      case 'calendar': return <CalendarTab onHome={goHome} updatedAt={updatedAt} driveLink={sync?.root_folder_link}
        canReadContracts={isAllowed('registry')} canReadEngineers={watchEngineers}
        canReadTasks={isAllowed('tasks')} canReadFinance={isAllowed('finance')} canCreateTasks={canWrite('tasks')} />;
      case 'engineers': return demoMode ? <p>Реестр доступен в рабочей организации.</p> : canEdit ? <EngineerDocumentsTab refreshAt={updatedAt} onHome={goHome} noticeRecord={noticeTarget?.section === 'engineers' ? noticeTarget.record : undefined} /> : <p>Раздел доступен руководителям организации.</p>;
      case 'finance': return <FinanceTab onHome={goHome} />;
      case 'tasks': return <TasksTab renderHeader={renderPageHeader} canEdit={companyBase ? canEdit : undefined} noticeRecord={noticeTarget?.section === 'tasks' ? noticeTarget.record : undefined} />;
      case 'files': return <FilesTab showDrive={showDrive} driveLink={sync?.root_folder_link} updatedAt={updatedAt} onHome={goHome}
        onUpload={!companyBase && canManageFiles ? () => setUpload('file') : undefined}
        onFileSelect={canManageFiles ? (id, name) => setMapping({ id, name }) : undefined} />;
      case 'settings': return <SettingsTab onHome={goHome} canEdit={canEdit} />;
      default: return null;
    }
  }

  return (
    <div className="workspace" data-workspace-redesign data-sidebar={sidebar ? 'open' : 'closed'}>
      <header className="workspace-topbar">
        <div className="workspace-topbar-strip"><div className="workspace-topbar-start">
          <a href={companyBase ?? "#summary"} className="workspace-brand" aria-label="Система мониторинга предприятия — обзор" onClick={event => { if (companyBase) return; event.preventDefault(); navigate('summary'); }}>
            <span className="workspace-brand-mark"><Workflow size={18} />

            </span><strong>Система мониторинга предприятия</strong>
          </a>
        </div>
        <div className="workspace-topbar-actions">
          {syncMessage && <span className="workspace-sync-result" role="status" title={syncMessage}>{syncMessage}</span>}
          {demoMode && <span className="workspace-demo" title="Учебные данные"><FlaskConical size={14} />Демо</span>}
          {!demoMode && !companyBase && (
            <button className="workspace-sync" onClick={syncNow} disabled={isSyncing}
              title={isSyncing ? 'Синхронизация…' : syncMessage || syncLabel}
              aria-label={isSyncing ? 'Идёт синхронизация Google Диска' : 'Синхронизировать Google Диск'}
              aria-busy={isSyncing}>
              {isSyncing ? <LoaderCircle size={15} className="motion-safe:animate-spin" aria-hidden="true" /> : <Database size={15} aria-hidden="true" />}
              <span>{isSyncing ? 'Синхронизация…' : 'Синхронизировать'}</span>
            </button>
          )}
          {!companyBase && <button className="workspace-icon-button workspace-alert-trigger"
            onClick={() => setShowAlerts(current => current === 'all' ? null : 'all')}
            title="Уведомления" aria-label={alertCount ? `Уведомления: ${alertCount}` : "Уведомления"} aria-controls="workspace-alerts"
            aria-expanded={showAlerts !== null}><Bell size={18} />{alertCount > 0 && <small className="workspace-attention-count" aria-hidden="true">{alertCount > 99 ? "99+" : alertCount}</small>}</button>}
          {isAllowed('settings') && <button className="workspace-icon-button" onClick={() => navigate('settings')} title="Настройки" aria-label="Настройки"><Settings size={18} /></button>}
          <button className="workspace-icon-button" onClick={toggle} title={isDark ? 'Светлая тема' : 'Тёмная тема'} aria-label={isDark ? 'Светлая тема' : 'Тёмная тема'}>{isDark ? <Sun size={18} /> : <Moon size={18} />}</button>
          <button className="workspace-profile-trigger" type="button" popoverTarget="workspace-profile" aria-label="Меню профиля" title="Меню профиля">{user?.full_name?.trim().charAt(0) || 'Р'}</button>
          <div id="workspace-profile" popover="auto" className="workspace-profile">
            <div className="workspace-profile-account"><strong>{user?.full_name || 'Руководитель'}</strong><small>{user?.email}</small></div>
            {isAllowed("settings") && <button type="button" popoverTarget="workspace-profile" popoverTargetAction="hide" onClick={() => navigate('settings')}><Settings size={16} />Настройки профиля</button>}
            {companyProfile?.permissions.includes("company.team.read") && <a href={`${companyBase}/team`}>Команда</a>}
{companyProfile?.permissions.includes("company.audit.read") && <a href={`${companyBase}/audit`}>Журнал действий</a>}
            <button type="button" onClick={() => { setSync(null); setPenalties(null); setShowAlerts(null); setUpload(null); setMapping(null); if (!companyBase) navigate('summary'); void Promise.resolve(logout()).catch(() => setSyncMessage('Не удалось завершить сессию. Попробуйте ещё раз.')); }}><LogOut size={16} />Выйти</button>
          </div>
        </div>
        </div>
        <nav className="workspace-tabs" aria-label="Быстрый доступ к разделам"><div className="workspace-tabs-title"><strong>Панель руководителя</strong></div>
          {menuSections.map(({ id, label }) => <a key={id} href={linkTo(id)} aria-current={view === id ? 'page' : undefined}
            onClick={event => {
              if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              navigate(id);
            }}>{label}</a>)}
          {(!companyBase && (canManageFiles || sync?.root_folder_link)) && <Suspense fallback={null}><QuickActions
            onUpload={canManageFiles ? () => setUpload('file') : undefined}
            onAccounting={canManageFiles && (demoMode || sync?.drive_mode === 'mock') ? () => setUpload('accounting') : undefined}
            driveLink={demoMode ? undefined : sync?.root_folder_link}
          /></Suspense>}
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
        <button className="workspace-icon-button workspace-sidebar-profile" type="button"
          popoverTarget="workspace-profile" aria-label="Меню профиля" title="Меню профиля">
          <CircleUserRound size={19} aria-hidden="true" />
        </button>
        <nav aria-label="Разделы">
          {sections.filter(group => group.items.some(item => isAllowed(item.id))).map(group => <div className="workspace-nav-group" key={group.title}>
            <p>{group.title}</p>
            {group.items.filter(item => isAllowed(item.id)).map(({ id, label, icon: Icon }) => {
              const count = (id === 'registry' || id === 'tasks' || id === 'engineers') ? noticeGroups[id]?.length ?? 0 : 0;
              const name = label;
              const description = count ? `Требуют внимания: ${count}` : undefined;
              return <a key={id} href={linkTo(id)} aria-label={name} aria-description={description}
                title={description ? `${name} · ${description}` : name} aria-current={view === id ? 'page' : undefined}
                onClick={event => { if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return; event.preventDefault(); navigate(id); }}>
                <Icon size={18} /><span>{name}</span>
                {count > 0 && <small className="workspace-attention-count" data-severity={id === 'engineers' || id === 'tasks' ? 'high' : 'normal'} aria-hidden="true">{count > 99 ? '99+' : count}</small>}
              </a>;
            })}
          </div>)}
        </nav>
      </aside>
      <main className="workspace-main" data-view={view}>
        {!hasView ? <p>Раздел недоступен. Выберите доступный раздел в меню.</p> : customerView
          ? <CustomerTendersTab key={version} updatedAt={updatedAt} view={activeView as TenderView} noticeRecord={noticeTarget?.section === 'registry' ? noticeTarget.record : undefined}
              onViewChange={next => { if (next !== 'sources') navigate(next); }} penalties={penalties}
              onOpenAlerts={() => setShowAlerts('penalties')} onOpenFinance={() => navigate('finance')} />
          : <div key={`${view}-${version}`} className="workspace-module workspace-reveal"><Suspense fallback={<DataLoading />}>{renderSection()}</Suspense></div>}
      </main>
      {activeView === 'summary' && canWrite('tasks') && <button type="button" className="workspace-sheet-link workspace-create-task"
        onClick={() => setOverviewTask(true)}><Plus size={18} />Создать поручение</button>}
      {overviewTask && <Suspense fallback={null}><OverviewTaskModal onClose={() => setOverviewTask(false)}
        onCreated={task => { setOverviewTask(false); setVersion(value => value + 1); navigate('tasks', task.id); }} /></Suspense>}
      <FileUploadModal isOpen={canManageFiles && upload === 'file'} onClose={() => setUpload(null)} onUploadComplete={data => { setUpload(null); if (data.status === 'awaiting_confirmation') setMapping({ id: data.file_id, name: data.original_name }); setVersion(value => value + 1); }} />
      <AccountantUploadModal isOpen={canManageFiles && upload === 'accounting'} onClose={() => setUpload(null)} onUploadSuccess={() => { setUpload(null); setVersion(value => value + 1); navigate('tasks'); }} />
      <MappingDrawer isOpen={canManageFiles && mapping !== null} onClose={() => { setMapping(null); setVersion(value => value + 1); }} fileId={mapping?.id ?? ''} fileName={mapping?.name ?? ''} />
      {searchOpen && <Modal isOpen title="Быстрый переход" onClose={() => { setSearchOpen(false); setQuery(''); }}>
        <div className="workspace-search-dialog">
          <FieldBeam className="workspace-search-beam"><label className="workspace-search"><Search size={18} /><input autoFocus aria-label="Поиск по разделам" placeholder="Например, финансы" value={query} onChange={event => setQuery(event.target.value)} /></label></FieldBeam>
          <div className="workspace-search-results">
            {menuSections.filter(item => (item.label + ' ' + item.description).toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'))).map(({ id, label, icon: Icon }) =>
              <button key={id} onClick={() => { navigate(id); setSearchOpen(false); setQuery(''); }}><Icon size={17} />{label}<ChevronRight size={15} /></button>,
            )}
          </div>
        </div>
      </Modal>}
      <AlertsDrawer isOpen={showAlerts !== null} penaltiesOnly={showAlerts === 'penalties'} onClose={() => setShowAlerts(null)} notices={notices} onOpenAlert={openSystemAlert}
        onOpenNotice={notice => { navigate(notice.section, notice.record); setShowAlerts(null); }} />
    </div>
  );
}
