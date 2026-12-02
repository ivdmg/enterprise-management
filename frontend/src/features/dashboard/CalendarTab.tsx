import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { FieldBeam } from '@/components/FieldBeam';
import { Modal } from '@/components/Modal';
import { PageHeader } from '@/components/PageHeader';
import { apiClient } from '@/api/client';
import { dateValue, field } from './CustomerTendersTab';
import { formatCurrency } from '@/utils/format';
import type { TaskItem, TaskWorkflowStatus } from '@/types';
import './calendar.css';

type TypeFilter = 'all' | CalendarItem['type'];
type ModalTab = 'events' | 'create';

const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
type CalendarItem = {
  id: string;
  type: 'Договор' | 'Платёж' | 'Документ' | 'Поручение';
  date: string;
  title: string;
  source: string;
  counterparty?: string;
  owner?: string;
  status?: string;
  amount?: number;
  href?: string;
};

type CalendarReadPermissions = {
  canReadContracts: boolean;
  canReadEngineers: boolean;
  canReadTasks: boolean;
  canReadFinance: boolean;
};

type CalendarProps = CalendarReadPermissions & {
  onHome?: () => void;
  updatedAt?: string;
  driveLink?: string | null;
  canCreateTasks: boolean;
};

const todayFormat = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Samara',
});
const taskStatus: Record<TaskWorkflowStatus, string> = {
  pending: 'Открыто',
  in_progress: 'В работе',
  transferred_to_manager: 'На согласовании',
  approved_closed: 'Закрыто',
  overdue: 'Просрочено',
};

function googleLink(href: string | null | undefined) {
  return href && /^https:\/\/(?:docs|drive)\.google\.com\//i.test(href) ? href : undefined;
}

function taskEvent(task: TaskItem): CalendarItem[] {
  const date = dateValue(task.due_date ?? '');
  if (date === null) return [];
  return [{
    id: 'task-' + task.id,
    type: 'Поручение',
    date: iso(new Date(date)),
    title: task.task_title,
    source: task.source_label || 'Реестр поручений',
    counterparty: task.related_contract,
    owner: task.responsible_person,
    status: taskStatus[task.status],
    href: googleLink(task.google_drive_link),
  }];
}

function loadCalendarSources(permissions: CalendarReadPermissions, signal: AbortSignal) {
  const sources: { label: string; load: Promise<CalendarItem[]> }[] = [];
  if (permissions.canReadContracts) sources.push({
    label: 'Договоры',
    load: apiClient.getCustomerTenders().then(rows => rows.flatMap(row => {
      const due = dateValue(field(row.registry, 18));
      if (due === null) return [];
      const customer = field(row.registry, 1) || field(row.monitoring, 1);
      return [{
        id: 'contract-' + row.id,
        type: 'Договор',
        date: iso(new Date(due)),
        title: field(row.registry, 9) || 'Договор №' + row.number,
        counterparty: customer,
        owner: row.curator || undefined,
        status: field(row.registry, 16),
        amount: row.amount ?? undefined,
        source: row.source_name || 'Реестр договоров',
        href: googleLink(row.link),
      }];
    })),
  });
  if (permissions.canReadFinance) sources.push({
    label: 'Платежи',
    load: apiClient.getFinanceData().then(finance => finance.top_creditors.flatMap((creditor, index) => {
      const due = dateValue(creditor.payment_due_date ?? '');
      if (due === null) return [];
      return [{
        id: 'payment-' + index,
        type: 'Платёж',
        date: iso(new Date(due)),
        title: creditor.counterparty,
        source: 'Ближайший срок оплаты по контрагенту',
      }];
    })),
  });
  if (permissions.canReadEngineers) sources.push({
    label: 'Документы инженеров',
    load: apiClient.getEngineerDocuments(signal).then(({ register }) =>
      (register?.people ?? []).flatMap(person => person.documents.flatMap((document, documentIndex) =>
        document.entries.flatMap((entry, entryIndex) => {
          const due = entry.is_date ? dateValue(entry.value) : null;
          if (due === null) return [];
          return [{
            id: 'document-' + [person.column, documentIndex, entryIndex].join('-'),
            type: 'Документ',
            date: iso(new Date(due)),
            title: document.title,
            owner: person.name,
            source: entry.label || 'Реестр документов инженеров',
            href: googleLink(register?.source_url),
          }];
        }),
      )),
    ),
  });
  if (permissions.canReadTasks) sources.push({
    label: 'Поручения',
    load: apiClient.getTasks().then(tasks => tasks.flatMap(taskEvent)),
  });
  return sources;
}

const TYPE_OPTIONS: Array<{ value: TypeFilter; label: string }> = [
  { value: 'all', label: 'Все' },
  { value: 'Договор', label: 'Договоры' },
  { value: 'Платёж', label: 'Платежи' },
  { value: 'Документ', label: 'Документы' },
  { value: 'Поручение', label: 'Поручения' },
];

function iso(date: Date) {
  return date.toISOString().slice(0, 10);
}

function monthStart(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function addMonths(date: Date, amount: number) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + amount, 1));
}

function calendarDays(month: Date) {
  const first = monthStart(month);
  const offset = (first.getUTCDay() + 6) % 7;
  const start = new Date(first);
  start.setUTCDate(first.getUTCDate() - offset);
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    return date;
  });
}

function typeClass(type: string) {
  if (type === 'Договор') return 'contract';
  if (type === 'Платёж') return 'payment';
  if (type === 'Документ') return 'document';
  return 'task';
}

function badgeClass(status: string) {
  const value = status.toLocaleLowerCase('ru');
  if (value.includes('просроч') || value.includes('просрочен')) return 'critical';
  if (value.includes('истек') || value.includes('план') || value.includes('в работе')) return 'warning';
  if (value.includes('действ') || value.includes('закрыт')) return 'ok';
  return 'info';
}

export function CalendarTab({
  onHome, updatedAt, driveLink, canReadContracts, canReadEngineers, canReadTasks, canReadFinance, canCreateTasks,
}: CalendarProps) {
  const today = todayFormat.format(new Date());
  const [month, setMonth] = useState(() => monthStart(new Date(`${today}T00:00:00Z`)));
  const [query, setQuery] = useState('');
  const [type, setType] = useState<TypeFilter>('all');
  const [dayTrigger, setDayTrigger] = useState<HTMLButtonElement | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [modalTab, setModalTab] = useState<ModalTab>('events');
  const [calendar, setCalendar] = useState<{ items: CalendarItem[]; failures: string[] }>();
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newOwner, setNewOwner] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const sources = loadCalendarSources({
      canReadContracts, canReadEngineers, canReadTasks, canReadFinance,
    }, controller.signal);
    void Promise.allSettled(sources.map(source => source.load)).then(results => {
      if (controller.signal.aborted) return;
      setCalendar({
        items: results.flatMap(result => result.status === 'fulfilled' ? result.value : []),
        failures: results.flatMap((result, index) => result.status === 'rejected' ? [sources[index].label] : []),
      });
    });
    return () => controller.abort();
  }, [updatedAt, revision, canReadContracts, canReadEngineers, canReadTasks, canReadFinance]);

  const allItems = calendar?.items;
  const search = query.trim().toLocaleLowerCase('ru');
  const items = useMemo(() => (allItems ?? []).filter(item => {
    if (item.type === 'Договор' && !canReadContracts) return false;
    if (item.type === 'Платёж' && !canReadFinance) return false;
    if (item.type === 'Документ' && !canReadEngineers) return false;
    if (item.type === 'Поручение' && !canReadTasks) return false;
    if (type !== 'all' && item.type !== type) return false;
    if (!search) return true;
    return [item.title, item.counterparty, item.owner, item.status, item.source]
      .filter(Boolean).join(' ').toLocaleLowerCase('ru').includes(search);
  }), [allItems, type, search, canReadContracts, canReadFinance, canReadEngineers, canReadTasks]);

  const byDate = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of items) map.set(item.date, [...(map.get(item.date) ?? []), item]);
    return map;
  }, [items]);

  const days = useMemo(() => calendarDays(month), [month]);
  const monthKey = iso(month).slice(0, 7);
  const monthItems = items.filter(item => item.date.startsWith(monthKey));
  const selectedItems = selectedDate ? byDate.get(selectedDate) ?? [] : [];
  const title = monthFormat.format(month);
  const typeIndex = Math.max(0, TYPE_OPTIONS.findIndex(option => option.value === type));

  function openDay(date: string, trigger: HTMLButtonElement) {
    setDayTrigger(trigger);
    setSelectedDate(date);
    setModalTab('events');
  }

  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedDate || !canReadTasks || !canCreateTasks || saving) return;
    if (!newTitle.trim() || !newOwner.trim()) {
      setSaveError('Укажите поручение и ответственного.');
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      const task = await apiClient.createTask({
        task_title: newTitle.trim(),
        responsible_person: newOwner.trim(),
        due_date: selectedDate,
      });
      setCalendar(current => current && {
        ...current,
        items: [...current.items.filter(item => item.id !== 'task-' + task.id), ...taskEvent(task)],
      });
      setRevision(value => value + 1);
      setNewTitle('');
      setNewOwner('');
      setModalTab('events');
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Не удалось сохранить поручение.');
    } finally {
      setSaving(false);
    }
  }

  const sourceUrl = googleLink(driveLink);
  let emptyDayMessage = 'На этот день событий нет.';
  if (!calendar) emptyDayMessage = 'Загружаем события…';
  else if (calendar.failures.length) emptyDayMessage = 'На этот день нет событий из загруженных источников.';

  return <div className="workspace-reveal">
    <PageHeader
      eyebrow="КАЛЕНДАРЬ"
      icon={<CalendarDays size={15} />}
      title="Календарь"
      description="Сроки договоров, платежей, документов и поручений в одной сетке."
      count={calendar ? monthItems.length : undefined}
      source={sourceUrl ? { href: sourceUrl, label: 'Открыть папку в Google Drive' } : undefined}
      updatedAt={updatedAt}
      controls={<FieldBeam className="workspace-search-beam">
        <label className="workspace-search">
          <Search size={18} />
          <input aria-label="Поиск по календарю" placeholder="Договор, сотрудник, контрагент" value={query} onChange={event => setQuery(event.target.value)} />
        </label>
      </FieldBeam>}
      onHome={onHome}
    />

    {!calendar && <p className="workspace-muted" role="status">Загружаем события…</p>}
    {!!calendar?.failures.length && <div className="workspace-warning" role="alert">
      Ошибка загрузки: {calendar.failures.join(', ')}. <button type="button" className="workspace-link" onClick={() => setRevision(value => value + 1)}>Повторить</button>
    </div>}
    <section className="workspace-panel calendar-panel" aria-label="Календарь событий">
      <div className="calendar-toolbar">
        <div className="calendar-segment" style={{ '--calendar-index': typeIndex } as CSSProperties}>
          <span className="calendar-segment-thumb" aria-hidden="true" />
          {TYPE_OPTIONS.map(option => <button type="button" key={option.value} aria-pressed={type === option.value}
            onClick={() => setType(option.value)}>{option.label}</button>)}
        </div>
        <div className="calendar-nav">
          <button type="button" className="workspace-icon-button" aria-label="Предыдущий месяц" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft size={17} /></button>
          <strong>{title.charAt(0).toUpperCase() + title.slice(1)}</strong>
          <button type="button" className="workspace-icon-button" aria-label="Следующий месяц" onClick={() => setMonth(addMonths(month, 1))}><ChevronRight size={17} /></button>
          <button type="button" className="calendar-today" onClick={() => setMonth(monthStart(new Date(`${today}T00:00:00Z`)))}>Сегодня</button>
        </div>
      </div>
      <div className="calendar-scroll">
        <div className="calendar-grid">
          {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map(day => <div className="calendar-weekday" key={day}>{day}</div>)}
          {days.map(date => {
            const key = iso(date);
            const events = byDate.get(key) ?? [];
            const outside = date.getUTCMonth() !== month.getUTCMonth();
            return <button type="button" key={key} className="calendar-day" data-outside={outside || undefined}
              data-today={key === today || undefined} aria-current={key === today ? 'date' : undefined}
              aria-label={`${dayFormat.format(date)} · событий: ${events.length}`}
              onClick={event => openDay(key, event.currentTarget)}>
              <span className="calendar-date">{date.getUTCDate()}</span>
              <span className="calendar-events">
                {events.slice(0, 3).map(item => (
                  <span className={`calendar-event ${typeClass(item.type)}`} key={item.id}>
                    <span>{item.title}</span>
                    <small>{item.type}</small>
                  </span>
                ))}
                {events.length > 3 && <span className="calendar-more">+{events.length - 3}</span>}
              </span>
            </button>;
          })}
        </div>
      </div>
    </section>

    <Modal isOpen={selectedDate !== null} onClose={() => { if (!saving) { setSelectedDate(null); setSaveError(''); } }} className="calendar-modal-glass"
      returnFocusTo={dayTrigger}
      title={selectedDate ? dayFormat.format(new Date(`${selectedDate}T00:00:00Z`)) : 'Событие'}>
      <div className="calendar-modal-tabs">
        <button type="button" data-active={modalTab === 'events' || undefined} onClick={() => setModalTab('events')}>События</button>
        {canReadTasks && canCreateTasks && <button type="button" data-active={modalTab === 'create' || undefined} onClick={() => setModalTab('create')}>Новое поручение</button>}
      </div>
      {modalTab === 'events' || !canReadTasks || !canCreateTasks ? (
        selectedItems.length === 0
          ? <p className="calendar-modal-empty">{emptyDayMessage}</p>
          : <ul className="calendar-modal-list">
            {selectedItems.map(item => <li key={item.id}>
              <div>
                <div className="calendar-modal-type">{item.type} · {item.source}</div>
                <strong>{item.title}</strong>
                {item.counterparty && <p>{item.counterparty}</p>}
                <small>{item.owner ? `Ответственный: ${item.owner}` : ''}</small>
              </div>
              <div className="calendar-modal-side">
                {item.status && <span className={`workspace-badge ${badgeClass(item.status)}`}>{item.status}</span>}
                {item.amount != null && <b>{formatCurrency(item.amount)}</b>}
                {item.href && <a className="workspace-sheet-link" href={item.href} target="_blank" rel="noopener noreferrer">Открыть источник</a>}
              </div>
            </li>)}
          </ul>
      ) : (
        <form className="calendar-form" onSubmit={createTask}>
          <p className="calendar-form-date">Дата: {selectedDate ? dayFormat.format(new Date(`${selectedDate}T00:00:00Z`)) : '—'}</p>
          <label>Название поручения<input className="calendar-input" value={newTitle} onChange={event => setNewTitle(event.target.value)} placeholder="Что нужно сделать" maxLength={500} required /></label>
          <label>Ответственный<input className="calendar-input" value={newOwner} onChange={event => setNewOwner(event.target.value)} maxLength={255} required /></label>
          {saveError && <p className="workspace-warning" role="alert">{saveError}</p>}
          <div className="calendar-form-actions">
            <button type="submit" className="workspace-catalog-button" disabled={saving}>{saving ? 'Сохраняем…' : 'Создать поручение'}</button>
          </div>
        </form>
      )}
    </Modal>
  </div>;
}
