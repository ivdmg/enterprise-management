import type { WorkspaceNotice } from '@/features/alerts/AlertsDrawer';
import { DataLoading } from '@/components/DataLoading';
import { useEffect, useState } from 'react';
import { ChevronDown, FileStack, FileText, Search, UserRound } from 'lucide-react';
import { apiClient } from '@/api/client';
import { FieldBeam } from '@/components/FieldBeam';
import { PageHeader } from '@/components/PageHeader';
import './engineer-documents.css';

interface Entry {
  label: string | null;
  value: string;
  is_date: boolean;
  display?: string;
}

interface DocumentRecord {
  title: string;
  entries: Entry[];
  attachments: { name: string; url: string }[];
}

export interface EngineerRegister {
  source_url: string;
  synced_at: string;
  people: { name: string; column: number; documents: DocumentRecord[] }[];
}

const nameOrder = new Intl.Collator('ru');
const dateFormat = new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC' });
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Samara' });
const mark = (entry: Entry) => entry.value.trim().toLocaleLowerCase('ru');
const isMissing = (doc: DocumentRecord) => doc.entries.some(entry => mark(entry) === 'нет');
const hasNoFile = (doc: DocumentRecord) => doc.attachments.length === 0;
const hasNoData = (doc: DocumentRecord) => doc.entries.every(entry => ['', '-', '—'].includes(mark(entry)));

function expiryWindow() {
  const today = calendar.format(new Date());
  const end = new Date(today);
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + 2);
  const lastDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  end.setUTCDate(Math.min(day, lastDay));
  return { today, through: end.toISOString().slice(0, 10) };
}

const expiresSoon = (entry: Entry, { today, through }: ReturnType<typeof expiryWindow>) =>
  entry.is_date && entry.value >= today && entry.value <= through;

export function documentNotices(register: EngineerRegister | null): WorkspaceNotice[] {
  const window = expiryWindow();
  return (register?.people ?? []).flatMap(person => {
    const issues = person.documents.flatMap(doc => {
      const flags = [
        hasPastDate(doc, window.today) ? 'Просрочен' : doc.entries.some(entry => expiresSoon(entry, window)) ? 'Истекает срок' : '',
        isMissing(doc) ? 'Отсутствует' : hasNoData(doc) ? 'Нет отметок' : '',
        hasNoFile(doc) ? 'Без файла' : '',
      ].filter(Boolean);
      return flags.length ? [`${doc.title} · ${flags.join(', ')}`] : [];
    });
    return issues.length ? [{ id: `engineer:${person.column}`, section: 'engineers', record: String(person.column),
      title: person.name, detail: issues.join(' · '),
      critical: person.documents.some(doc => hasPastDate(doc, window.today) || isMissing(doc)) }] : [];
  });
}

type Preset = 'all' | 'valid' | 'soon' | 'past' | 'missing' | 'noFile';

const hasPastDate = (doc: DocumentRecord, today: string) =>
  doc.entries.some(entry => entry.is_date && entry.value < today);
const statusLabels = {
  valid: 'Действует', soon: 'Истекает', past: 'Просрочен', missing: 'Отсутствует', unknown: 'Срок неизвестен',
};
function documentStatus(doc: DocumentRecord, window: ReturnType<typeof expiryWindow>): keyof typeof statusLabels {
  if (isMissing(doc)) return 'missing';
  if (hasPastDate(doc, window.today)) return 'past';
  if (doc.entries.some(entry => expiresSoon(entry, window))) return 'soon';
  return doc.entries.some(entry => entry.is_date) ? 'valid' : 'unknown';
}

function DocumentCard({ doc, window }: { doc: DocumentRecord; window: ReturnType<typeof expiryWindow> }) {
  const dates = doc.entries.filter(entry => entry.is_date);
  const notes = doc.entries.filter(entry => !entry.is_date && !['', 'да', 'нет', '-', '—'].includes(mark(entry)));
  const status = documentStatus(doc, window);

  return <article className="engineer-document" data-missing={isMissing(doc)} data-expired={hasPastDate(doc, window.today)}>
    <h3 title={doc.title}>{doc.title}</h3>
    {dates.length > 0 && <div className="engineer-document-dates">
      {dates.map((entry, index) => {
        const days = (Date.parse(entry.value) - Date.parse(window.today)) / 86_400_000;
        return <div key={index} className="engineer-expiry">
          <time dateTime={entry.value} title={entry.label ?? undefined}>{entry.display ?? dateFormat.format(new Date(entry.value))}</time>
          {expiresSoon(entry, window) && <strong>{days === 0 ? 'Истекает сегодня' : `Истекает через ${days} дн.`}</strong>}
          {days < 0 && <strong>Срок истёк</strong>}
        </div>;
      })}
    </div>}
    {notes.length > 0 && <dl className="engineer-document-facts">
      {notes.map((entry, index) => <div key={index}><dt>{entry.label || 'Примечание'}</dt><dd>{entry.value}</dd></div>)}
    </dl>}
    <div className="engineer-document-badges">
      <span className="engineer-issue">{statusLabels[status]}</span>
      {doc.entries.filter(entry => ['да', 'нет'].includes(mark(entry))).map((entry, index) =>
        <span key={index} className="engineer-issue" data-answer={mark(entry)} title={entry.label ?? undefined}>
          {mark(entry) === 'да' ? 'Да' : 'Нет'}
        </span>)}
      {hasNoData(doc) && <span className="engineer-issue">Нет данных</span>}
      {hasNoFile(doc) && <span className="engineer-issue">Нет файла</span>}
    </div>
    {doc.attachments.length > 0 && <div className="engineer-files">
      {doc.attachments.map((file, index) => (
        <a key={file.url} href={file.url} target="_blank" rel="noopener noreferrer" title={file.name} aria-label={'Открыть ' + file.name}>
          <FileText size={15} aria-hidden="true" />
          {doc.attachments.length === 1 ? 'Открыть документ' : 'Документ ' + (index + 1)}
        </a>
      ))}
    </div>}
  </article>;
}

export function EngineerDocumentsTab({ refreshAt, onHome, noticeRecord }: { refreshAt?: string; onHome?: () => void; noticeRecord?: string }) {
  const [data, setData] = useState<EngineerRegister | null | undefined>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [preset, setPreset] = useState<Preset>('all');
  const [selectedColumn, setSelectedColumn] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    apiClient.getEngineerDocuments(controller.signal)
      .then(result => {
        if (!controller.signal.aborted) {
          setError('');
          setData(result.register);
        }
      })
      .catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [refreshAt, attempt]);

  useEffect(() => {
    setSelectedColumn(noticeRecord ? Number(noticeRecord) : null);
    if (noticeRecord) { setQuery(''); setPreset('all'); }
  }, [noticeRecord]);

  const window = expiryWindow();
  const register = data?.people ?? [];
  const documents = register.flatMap(person => person.documents);
  const checks = {
    valid: (doc: DocumentRecord) => documentStatus(doc, window) === 'valid',
    soon: (doc: DocumentRecord) => doc.entries.some(entry => expiresSoon(entry, window)),
    past: (doc: DocumentRecord) => hasPastDate(doc, window.today),
    missing: isMissing,
    noFile: hasNoFile,
  };
  const metrics = [
    { id: 'valid', count: documents.filter(checks.valid).length, label: 'Действующие' },
    { id: 'soon', count: documents.filter(checks.soon).length, label: 'Истекают в течение двух месяцев' },
    { id: 'past', count: documents.filter(checks.past).length, label: 'Просроченные' },
    { id: 'missing', count: documents.filter(checks.missing).length, label: 'С отметкой «нет»' },
  ] as const;
  const surname = query.trim().toLocaleLowerCase('ru');
  const people = register.filter(person => person.name.toLocaleLowerCase('ru').includes(surname))
    .map(person => ({
      ...person,
      visible: person.documents.filter(doc =>
        preset === 'all' || checks[preset](doc)),
    }))
    .filter(person => preset === 'all' || person.visible.length > 0)
    .sort((left, right) => Number(String(right.column) === noticeRecord) - Number(String(left.column) === noticeRecord) || nameOrder.compare(left.name, right.name));

  return (
    <section className="engineer-register">
      <PageHeader eyebrow="КОМАНДА" title="Документы инженеров" icon={<FileStack size={15} />} onHome={onHome}
        source={data?.source_url ? { href: data.source_url, label: 'Открыть таблицу в Google' } : undefined}
        updatedAt={data?.synced_at}
        count={data ? people.length : undefined}
        controls={data && <>
          <FieldBeam className="engineer-search-beam">
            <label className="engineer-search">
              <Search size={16} />
              <input aria-label="Поиск по фамилии" placeholder="Поиск по фамилии" value={query} onChange={event => setQuery(event.target.value)} />
            </label>
          </FieldBeam>
          <span className="engineer-missing-label">Без файла · {documents.filter(checks.noFile).length}</span>
        </>}
      />
      {error && <div role="alert">{error} <button type="button" className="workspace-link" onClick={() => {
        setError('');
        setAttempt(value => value + 1);
      }}>Повторить</button></div>}
      {!error && data === undefined && <DataLoading />}
      {!error && data === null && <p>Реестр ещё не загружен. Запустите синхронизацию Google Диска.</p>}
      {data && <>
        <div className="engineer-metrics">
          {metrics.map(metric => (
            <button type="button" key={metric.id} aria-pressed={preset === metric.id} data-expiring={metric.id === 'soon' && metric.count > 0} onClick={() => {
              setPreset(metric.id === preset ? 'all' : metric.id);
            }}>
              <strong>{metric.count}</strong>{metric.label}
            </button>
          ))}
        </div>
        <ul className="engineer-person-list" aria-label="Сотрудники">
          {people.map(person => {
            const missing = person.documents.filter(isMissing);
            const pastCount = person.documents.filter(checks.past).length;
            const issues = [
              [missing.length, 'Отсутствуют'],
              [pastCount, 'Просрочены'],
              [person.documents.filter(checks.soon).length, 'Истекают'],
              [person.documents.filter(doc => hasNoData(doc) || hasNoFile(doc)).length, 'На проверку'],
            ] as const;
            const issuesLabel = issues.filter(([count]) => count > 0).map(([count, label]) => `${label}: ${count}`).join(' · ');
            const isSelected = selectedColumn === person.column;
            const detailsId = `engineer-details-${person.column}`;
            return <li key={person.column} className="engineer-person-list-item">
              <button type="button" className="engineer-person engineer-person-row"
                data-missing={missing.length > 0} data-expired={pastCount > 0}
                aria-expanded={isSelected} aria-controls={isSelected ? detailsId : undefined}
                onClick={() => setSelectedColumn(isSelected ? null : person.column)}>
                <UserRound size={19} aria-hidden="true" />
                <strong>{person.name}</strong>
                <small className="engineer-person-issues" title={missing.map(doc => doc.title).join(', ') || undefined}>
                  {issuesLabel}
                </small>
                <ChevronDown className="engineer-person-chevron" size={17} aria-hidden="true" />
              </button>
              {isSelected && <section id={detailsId} className="workspace-panel engineer-person-details"
                aria-label={'Документы · ' + person.name}>
                {person.visible.length > 0
                  ? <div className="engineer-documents">{person.visible.map(doc => (
                    <DocumentCard key={doc.title} doc={doc} window={window} />
                  ))}</div>
                  : <p>Документы по сотруднику отсутствуют.</p>}
              </section>}
            </li>;
          })}
        </ul>
        {people.length === 0 && <p>Сотрудники по этому фильтру не найдены.</p>}
      </>}
    </section>
  );
}
