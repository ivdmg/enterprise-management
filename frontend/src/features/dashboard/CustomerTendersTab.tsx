import { FieldBeam } from '@/components/FieldBeam';
import { Modal } from '@/components/Modal';
import { PageHeader } from '@/components/PageHeader';
import { Pagination } from '@/components/Pagination';
import { motion, useReducedMotion } from 'motion/react';
import { DataLoading } from '@/components/DataLoading';
import { flattenDrive, useDriveCatalog } from '@/features/files/DriveCatalog';
import { useAuth } from '@/context/AuthContext';
import { ArrowRight, ArrowUpRight, CalendarClock, CircleAlert, Database, FileStack, FileText, Scale, Search, TriangleAlert } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { apiClient } from '@/api/client';
import { demoMode } from '@/api/mode';
import { Select } from '@/components/Select';
import type { DriveSyncStatus } from '@/types';
import './contract-signals.css';

import type { WorkspaceNotice } from "@/features/alerts/AlertsDrawer";

type SourceRow = { source_row: number; values: (string | number | null)[] };
export type CustomerTender = {
  id: string; number: string; amount: number | null; link: string | null; curator?: string | null;
  source_name?: string;
  source_warnings: Record<string, string[]>; registry: SourceRow | null; monitoring: SourceRow | null;
  registry_columns: string[]; monitoring_columns: string[];
};
export type TenderView = 'summary' | 'registry' | 'sources';
type Filter = 'all' | 'overdue' | 'critical' | 'soon' | 'review';
type Signal = { kind: Exclude<Filter, 'all'>; label: string; date?: string };

const labels = {
  summary: ['Где горит?', 'Сроки, документы и риски по контрактам.'],
  registry: ['Контракты', 'Реестр контрактов, сроки исполнения и контроль документов.'],
  sources: ['Источники данных', 'Подключённые листы и качество импорта.'],
};
const signalPriority = { overdue: 0, critical: 1, soon: 2, review: 3 };
const priority = (flags: Signal[]) => Math.min(4, ...flags.map(flag => signalPriority[flag.kind]));

const filters: Record<Filter, string> = {
  all: 'Все записи', overdue: 'Просроченные', critical: 'Критические сроки',
  soon: 'От 4 до 7 дней', review: 'Проверить документы',
};
const contractDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Samara', year: 'numeric', month: '2-digit', day: '2-digit',
});
const dateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const syncFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Astrakhan' });
const money = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 });
const day = 86_400_000;
const OverviewCharts = lazy(() => import('./OverviewCharts').then(module => ({ default: module.OverviewCharts })));

export function field(row: SourceRow | null, index: number) {
  const value = row?.values[index];
  if (value == null) return '';
  const text = String(value).trim();
  return text.startsWith('#') ? '' : text;
}

export function dateValue(value: string) {
  const local = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value);
  if (local) value = `${local[3]}-${local[2]}-${local[1]}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value ? timestamp : null;
}

function signals(row: CustomerTender, today: number): Signal[] {
  const deadline = field(row.registry, 18);
  const timestamp = dateValue(deadline);
  const status = field(row.registry, 16).toLowerCase().replaceAll('ё', 'е');
  if (/^(завершен|исполнен|расторгнут|отменен)(?:\s|$)/.test(status)) return [];

  const periods = [4, 11, 18];
  const needsReview = periods.some(index =>
    field(row.monitoring, index) &&
    ![1, 2, 3, 4].some(offset => field(row.monitoring, index + offset)),
  );
  const result: Signal[] = [];
  // The template has one contractual deadline. Only assess it against missing
  // documentary evidence when the work period is unambiguous.
  const usedPeriods = periods.filter(index => Array.from({ length: 7 }, (_, offset) => field(row.monitoring, index + offset)).some(Boolean));
  if (timestamp !== null && usedPeriods.length <= 1 &&
      !usedPeriods.some(index => [1, 2, 3, 4].some(offset => field(row.monitoring, index + offset)))) {
    const remaining = (timestamp - today) / day;
    const date = new Date(timestamp).toISOString().slice(0, 10);
    if (remaining < 0) result.push({ kind: 'overdue', label: `Просрочено на ${-remaining} дн.`, date });
    else if (remaining <= 3) result.push({ kind: 'critical', label: remaining === 0 ? 'Срок сегодня' : `До срока: ${remaining} дн.`, date });
    else if (remaining <= 7) result.push({ kind: 'soon', label: `До срока: ${remaining} дн.`, date });
  }
  if (needsReview) result.push({ kind: 'review', label: 'Нет отметки о документах' });
  return result;
}

export function contractNotices(rows: CustomerTender[]): WorkspaceNotice[] {
  const today = Date.parse(contractDay.format(new Date()));
  return rows.flatMap(row => {
    const flags = signals(row, today);
    if (!flags.length) return [];
    return [{
      id: `contract:${row.id}`, section: 'registry', record: row.id,
      title: `Контракт № ${row.number}`, detail: flags.map(flag => flag.label).join(' · '),
      critical: flags.some(flag => flag.kind === 'overdue' || flag.kind === 'critical'),
    }];
  });
}

const isGoogleSource = (href: string | null | undefined): href is string =>
  !!href && /^https:\/\/(?:docs|drive)\.google\.com\//i.test(href);

function SourceLink({ href }: { href: string | null | undefined }) {
  if (!isGoogleSource(href)) return null;
  return <a className="workspace-sheet-link" href={href} target="_blank" rel="noreferrer">Открыть Google Таблицу <ArrowUpRight size={16} /></a>;
}

export function CustomerTendersTab({ view, onViewChange, penalties, onOpenAlerts, onOpenFinance, updatedAt, noticeRecord }: {
  view: TenderView;
  updatedAt?: string;
  noticeRecord?: string;
  onViewChange: (view: TenderView) => void;
  penalties: number | null;
  onOpenAlerts: () => void;
  onOpenFinance: () => void;
}) {
  const { user } = useAuth();
  const canReadCatalog = !demoMode && (user?.role === 'manager' || user?.role === 'admin');
  const { nodes: catalog, error: catalogError } = useDriveCatalog(view === 'sources' && canReadCatalog);
  const unconnected = flattenDrive(catalog ?? []).filter(node => !node.active_source);
  const connected = flattenDrive(catalog ?? []);
  const tenderSource = connected.find(node => node.source_kind === 'tenders');
  const engineerSource = connected.find(node => node.source_kind === 'engineers');
  const dispatchSource = connected.find(node => node.source_kind === 'dispatch');
  const reducedMotion = useReducedMotion();
  const [rows, setRows] = useState<CustomerTender[] | null>(null);
  const [error, setError] = useState('');
  const [request, setRequest] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ id: string; trigger: HTMLButtonElement } | null>(null);
  const [page, setPage] = useState(0);
  const [engineers, setEngineers] = useState<import('./EngineerDocumentsTab').EngineerRegister | null>(null);
  const [sync, setSync] = useState<DriveSyncStatus | null>(null);

  useEffect(() => {
    let current = true;
    apiClient.getCustomerTenders().then(data => { if (current) setRows(data); })
      .catch(() => { if (current) setError('Не удалось загрузить данные.'); });
    return () => { current = false; };
  }, [request]);

  useEffect(() => {
    if (view !== 'registry') {
      setFilter('all');
      setFocusedId(null);
    }
    setSearch('');
    setDetail(null);
    setPage(0);
  }, [view]);

  useEffect(() => {
    if (view === 'registry' && noticeRecord) {
      setFocusedId(noticeRecord);
      setFilter('all');
      setSearch('');
      setPage(0);
    }
  }, [noticeRecord, view]);

  useEffect(() => {
    if (view !== 'sources') return;
    let current = true;
    apiClient.getDriveSyncStatus().then(status => { if (current) setSync(status); })
      .catch(() => { if (current) setSync(null); });
    const controller = new AbortController();
    if (!demoMode) apiClient.getEngineerDocuments(controller.signal)
      .then(data => { if (current) setEngineers(data.register); })
      .catch(() => {});
    return () => { current = false; controller.abort(); };
  }, [view]);

  const today = Date.parse(contractDay.format(new Date()));
  const records = (rows ?? []).map(row => ({ row, flags: signals(row, today) }));
  const count = (kind: Filter) => records.filter(({ flags }) => flags.some(flag => flag.kind === kind)).length;
  const overdueCount = count('overdue');
  const criticalCount = count('critical');
  const attentionCount = records.filter(({ flags }) => flags.length > 0).length;
  const warningCountForFilter = records.filter(({ flags }) => flags.some(flag => flag.kind === 'soon' || flag.kind === 'review')).length;
  const source = rows?.find(row => isGoogleSource(row.link))?.link;
  const syncedAt = Date.parse(sync?.last_synced_at ?? '');
  const registryCount = records.filter(({ row }) => row.registry).length;
  const deadlineCount = records.filter(({ row }) => dateValue(field(row.registry, 18)) !== null).length;
  const monitoringCount = records.filter(({ row }) => row.monitoring).length;
  const warningCount = records.reduce((sum, { row }) => sum + Object.values(row.source_warnings ?? {}).reduce((n, warnings) => n + warnings.length, 0), 0);
  const filtered = records.filter(({ row, flags }) =>
    (focusedId === null || row.id === focusedId) &&
    (row.registry || row.monitoring) &&
    (filter === 'all' || flags.some(flag => flag.kind === filter)) &&
    [row.number, field(row.registry, 9), field(row.registry, 1), field(row.monitoring, 1), field(row.registry, 3), field(row.monitoring, 3)]
      .join(' ').toLocaleLowerCase('ru').includes(search.trim().toLocaleLowerCase('ru')),
  ).sort((a, b) => priority(a.flags) - priority(b.flags) ||
    (a.flags.find(flag => flag.date)?.date ?? '9999').localeCompare(b.flags.find(flag => flag.date)?.date ?? '9999'));

  const pageSize = 12;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1));

  function openContracts(next: Filter, id: string | null = null) {
    setPage(0);
    setFilter(next);
    setFocusedId(id);
    onViewChange('registry');
  }

  return <div key={view} className="workspace-reveal">
    {view !== 'summary' && <PageHeader
      eyebrow={view === 'registry' ? 'КОНТРАКТЫ' : 'КОНТРОЛЬ'}
      title={labels[view][0]}
      description={labels[view][1]}
      icon={view === 'registry' ? <FileStack size={15} /> : <Database size={15} />}
      count={view === 'registry' && rows ? filtered.length : undefined}
      source={source ? { href: source, label: 'Открыть таблицу' } : undefined}
      updatedAt={sync?.last_synced_at ?? updatedAt}
      onHome={view === 'registry' ? () => onViewChange('summary') : undefined}
      controls={view === 'registry' && rows && rows.length > 0 ? <>
        <FieldBeam className="workspace-search-beam">
          <label className="workspace-search">
            <Search size={18} />
            <input aria-label="Поиск по записям" placeholder="Заказчик, город или номер"
              value={search} onChange={event => { setSearch(event.target.value); setPage(0); }} />
          </label>
        </FieldBeam>
        <Select ariaLabel="Фильтр по сигналам" className="workspace-filter" value={filter}
          triggerBadges={[
            ...(overdueCount ? [{ tone: 'overdue' as const, count: overdueCount }] : []),
            ...(criticalCount ? [{ tone: 'danger' as const, count: criticalCount }] : []),
            ...(warningCountForFilter ? [{ tone: 'warning' as const, count: warningCountForFilter }] : []),
          ]}
          options={(Object.keys(filters) as Filter[]).map(value => {
            const total = value === 'all' ? attentionCount : count(value);
            return { value, label: filters[value], badge: total ? { count: total, tone: value === 'overdue' ? 'overdue' : value === 'critical' ? 'danger' : 'warning' } : undefined };
          })}
          onChange={value => { setFilter(value as Filter); setFocusedId(null); setPage(0); }} />
        {focusedId && <button className="workspace-link workspace-contract-reset" onClick={() => openContracts('all')}>Показать весь список</button>}
      </> : undefined}
    />}

    {!error && view !== 'sources' && overdueCount > 0 && <div className="contract-overdue-notice">
      <p role="status"><CircleAlert size={18} aria-hidden="true" />Контракты с просроченным сроком: <strong>{overdueCount}</strong></p>
      {(view === 'summary' || filter !== 'overdue' || search || focusedId) &&
        <button type="button" className="workspace-link" onClick={() => { setSearch(''); openContracts('overdue'); }}>Показать просроченные</button>}
    </div>}

    {error ? <div className="workspace-panel" role="alert">{error} <button className="workspace-link" onClick={() => { setError(''); setRequest(value => value + 1); }}>Повторить</button></div>
      : rows === null ? <DataLoading className="workspace-panel" />
      : !rows.length ? <div className="workspace-panel">Импортированных записей пока нет.</div>
      : view === 'summary' ? <>
        <motion.div className="workspace-metrics" initial="hidden" animate="visible" variants={{ visible: { transition: { staggerChildren: reducedMotion ? 0 : 0.13 } } }}>
          {[
            { icon: CircleAlert, title: 'Критические риски', value: deadlineCount ? overdueCount + criticalCount : '—',
              stats: [['Просрочено', deadlineCount ? overdueCount : '—'], ['До трёх дней', deadlineCount ? criticalCount : '—']],
              action: () => openContracts(overdueCount ? 'overdue' : 'critical') },
            { icon: CalendarClock, title: 'Предупреждения', value: deadlineCount ? count('soon') : '—',
              stats: [['Горизонт', '4–7 дней'], ['Даты в реестре', deadlineCount]], action: () => openContracts('soon') },
            { icon: Scale, title: 'Штрафы и неустойки', value: penalties === null ? '—' : money.format(penalties),
              stats: [['Источник', 'Журнал рисков'], ['Статус', 'Открытые']], action: onOpenAlerts },
            { icon: FileText, title: 'Проверить документы', value: count('review'),
              stats: [['Реестр', registryCount], ['Мониторинг', monitoringCount]], action: () => openContracts('review') },
          ].map(({ icon: Icon, title, value, stats, action }) => (
            <motion.article key={title} className="workspace-kpi" variants={{ hidden: { opacity: reducedMotion ? 1 : 0, y: reducedMotion ? 0 : 16 }, visible: { opacity: 1, y: 0, transition: { duration: reducedMotion ? 0 : 0.34 } } }}>
              <div className="workspace-kpi-body">
                <div className="workspace-kpi-title"><span><Icon size={17} /></span>{title}</div>
                <strong>{value}</strong>
                <dl>{stats.map(([label, detail]) => <div key={label}><dt>{label}</dt><dd>{detail}</dd></div>)}</dl>
              </div>
              <button type="button" className="workspace-round-action" onClick={action} aria-label={title}><ArrowUpRight size={16} /></button>
            </motion.article>
          ))}
        </motion.div>
        <Suspense fallback={<DataLoading className="workspace-panel mt-4" />}>
          <OverviewCharts onFinance={onOpenFinance}
            obligations={records.flatMap(({ row, flags }) => {
              const signal = flags.find(flag => flag.date);
              return signal?.date ? [{
                id: row.id, title: field(row.registry, 9) || field(row.registry, 1) || row.number,
                subtitle: row.curator || field(row.registry, 1), date: signal.date, label: signal.label,
                action: () => openContracts(signal.kind, row.id),
              }] : [];
            }).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4)}
            onMonitoring={() => openContracts('all')} />
        </Suspense>
      </> : view === 'sources' ? <div className="workspace-sources">{(demoMode || tenderSource) && <section className="workspace-panel">
        <Database size={24} /><h2>{demoMode ? 'Учебный реестр' : tenderSource?.name}</h2>
        <p>{demoMode ? 'Синтетические данные в браузере. Google Drive в этом режиме отключён.' : 'Связь по внутреннему номеру. Изменения вносятся в исходный документ.'}</p>
        <p>{sync?.status === 'error' ? 'Последняя попытка синхронизации завершилась ошибкой.' : sync?.status === 'syncing' ? 'Идёт синхронизация.' : null}</p>
        {!demoMode && <p>{Number.isFinite(syncedAt) ? `Последняя синхронизация · ${syncFormat.format(syncedAt)}` : 'Время последней синхронизации недоступно.'}</p>}
        <dl className="workspace-facts workspace-source-facts"><div><dt>Реест Ольга</dt><dd>{registryCount} записей</dd></div><div><dt>Ежедневный мониторинг</dt><dd>{monitoringCount} записей</dd></div></dl>
        <SourceLink href={tenderSource?.url ?? source} />
        {warningCount > 0 && <p className="workspace-warning">Пропущено строк с ошибкой формулы во внутреннем номере: {warningCount}. После исправления в источнике они попадут в следующий импорт.</p>}
      </section>}
        {engineerSource && <section className="workspace-panel">
          <FileText size={24} /><h2>Документы инженеров</h2>
          <p>Матрица сотрудников и файлы из папки «удостоверения».</p>
          {engineers && <>
            <dl className="workspace-facts workspace-source-facts"><div><dt>Сотрудники в реестре</dt><dd>{engineers.people.length}</dd></div></dl>
            <p>Последняя синхронизация · {syncFormat.format(new Date(engineers.synced_at))}</p>
          </>}
          <SourceLink href={engineerSource.url} />
        </section>}
        {dispatchSource && <section className="workspace-panel">
          <FileText size={24} /><h2>{dispatchSource.name}</h2>
          <p>Помесячный график читается при открытии диспетчерской.</p>
          <SourceLink href={dispatchSource.url} />
        </section>}
        {canReadCatalog && <section className="workspace-panel">
          <h2>Файлы без парсера</h2>
          <p>Эти файлы доступны в каталоге. У них нет самостоятельного импорта данных.</p>
          {catalogError ? <p role="alert">{catalogError}</p> : !catalog ? <DataLoading /> :
            unconnected.length ? <details className="workspace-unconnected">
              <summary>Показать файлы · {unconnected.length}</summary>
              <ul>{unconnected.map(node => <li key={node.id}>
                <a href={node.url} target="_blank" rel="noreferrer">{node.name}</a>
                <small>Парсер не подключён</small>
              </li>)}</ul>
            </details> : <p>Все файлы подключены.</p>}
        </section>}
      </div> : <>
        {!filtered.length && <div className="workspace-panel">{search ? 'По вашему запросу ничего не найдено.' : (filter === 'overdue' || filter === 'critical' || filter === 'soon') && !deadlineCount ? 'В реестре нет дат исполнения для оценки сроков.' : 'Записей по этому фильтру нет.'}</div>}
        <div className="workspace-records">
          {filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(({ row, flags }) => {
            const work = field(row.registry, 9);
            const customer = field(row.registry, 1) || field(row.monitoring, 1);
            const city = field(row.registry, 3) || field(row.monitoring, 3);
            const deadline = dateValue(field(row.registry, 18));
            const workNotes = [4, 11, 18].map(index => field(row.monitoring, index)).filter(Boolean);
            const title = work || customer || 'Запись без названия';
            const metadata = <div className="workspace-record-meta flex flex-wrap items-center gap-2">
              <span>№ {row.number}{city && ` · ${city}`}</span>
              {isGoogleSource(row.link) && <a href={row.link} target="_blank" rel="noreferrer"
                aria-label={`Открыть источник контракта № ${row.number}`} title="Источник в Google Таблице">
                <ArrowUpRight size={16} />
              </a>}
            </div>;
            const facts = <dl className="workspace-facts">
              <div><dt>Статус</dt><dd>{field(row.registry, 16) || 'Не указан'}</dd></div>
              <div><dt>Срок исполнения</dt><dd>{deadline === null ? 'Не указан' : dateFormat.format(deadline)}</dd></div>
              <div><dt>Сумма контракта</dt><dd>{row.amount === null ? 'Не указана' : money.format(row.amount)}</dd></div>
              {row.curator && <div><dt>Куратор</dt><dd>{row.curator}</dd></div>}
              {row.monitoring && <div><dt>Отметки о работах</dt><dd>{workNotes.length ? workNotes.join(', ') : 'Не указаны'}</dd></div>}
            </dl>;
            const severity = flags.find(flag => flag.kind !== 'review')?.kind;
            return <article className="workspace-panel workspace-record" data-contract-severity={severity} key={row.id}>
              {metadata}
              <h2>{title}</h2>
              {work && customer && <p>{customer}</p>}
              {flags.map(flag => <span key={flag.kind} className={`workspace-badge ${flag.kind}`}><TriangleAlert size={15} aria-hidden="true" />{flag.label}</span>)}
              <button type="button" className="workspace-sheet-link workspace-contract-open" aria-haspopup="dialog"
                aria-label={`Открыть карточку: ${title}`} onClick={event => setDetail({ id: row.id, trigger: event.currentTarget })}>
                Открыть карточку <ArrowRight size={16} />
              </button>
              <Modal isOpen={detail?.id === row.id} onClose={() => setDetail(null)} title={title} returnFocusTo={detail?.trigger}>
                {metadata}
                {work && customer && <p>{customer}</p>}
                {facts}
                <SourceLink href={row.link} />
              </Modal>
            </article>;
          })}
        </div>
        <Pagination page={currentPage} total={filtered.length} pageSize={pageSize} onPage={next => {
          setPage(next);
          window.scrollTo(0, 0);
        }} />
      </>}
  </div>;
}
