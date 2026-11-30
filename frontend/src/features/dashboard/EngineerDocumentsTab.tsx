import { DataLoading } from '@/components/DataLoading';
import { useEffect, useState } from 'react';
import { FileStack, FileText, UserRound, X } from 'lucide-react';
import { apiClient } from '@/api/client';
import { WorkspacePageHeader, WorkspacePageSearch } from '@/components/WorkspacePageHeader';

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

export function countPeopleWithDocumentAlerts(register: EngineerRegister | null) {
  const window = expiryWindow();
  return register?.people.filter(person => person.documents.some(doc =>
    isMissing(doc) || doc.entries.some(entry => expiresSoon(entry, window)),
  )).length ?? 0;
}

type Preset = 'all' | 'soon' | 'missing' | 'noFile';

function DocumentCard({ doc, window }: { doc: DocumentRecord; window: ReturnType<typeof expiryWindow> }) {
  const dates = doc.entries.filter(entry => entry.is_date);
  const notes = doc.entries.filter(entry => !entry.is_date && !['', 'да', 'нет', '-', '—'].includes(mark(entry)));
  const isGroup = (entry: Entry) => /гр(?:упп[а-я]*)?\.?$/iu.test(mark(entry));
  const groups = notes.filter(isGroup).map(entry => entry.value).join(' · ');
  const note = notes.filter(entry => !isGroup(entry)).map(entry => entry.value).join(' · ');

  return (
    <article className="engineer-document" data-missing={isMissing(doc)}>
      <h3 title={doc.title}>{doc.title}</h3>
      <div className="engineer-document-badges">
        {doc.entries.filter(entry => ['да', 'нет'].includes(mark(entry))).map((entry, index) =>
          <span key={index} className="engineer-issue" data-answer={mark(entry)} title={entry.label ?? undefined}>
            {mark(entry) === 'да' ? 'Да' : 'Нет'}
          </span>)}
        {hasNoData(doc) && <span className="engineer-issue">Нет данных</span>}
      </div>
      <div className="engineer-document-note" title={note || undefined}>{note}</div>
      <div className="engineer-document-footer">
        <div className="engineer-document-dates">
          {dates.map((entry, index) => {
            const days = (Date.parse(entry.value) - Date.parse(window.today)) / 86_400_000;
            return <div key={index} className="engineer-expiry">
              <time dateTime={entry.value} title={entry.label ?? undefined}>{entry.display ?? dateFormat.format(new Date(entry.value))}</time>
              {expiresSoon(entry, window) && <strong>{days === 0 ? 'Истекает сегодня' : `Истекает через ${days} дн.`}</strong>}
              {days < 0 && <strong>Срок истёк</strong>}
            </div>;
          })}
        </div>
        <div className="engineer-document-group" title={groups || undefined}>{groups}</div>
        <div className="engineer-files">
          {hasNoFile(doc) && <button type="button" disabled><X size={15} aria-hidden="true" /> Документ отсутствует</button>}
          {doc.attachments.map((file, index) => (
            <a key={file.url} href={file.url} target="_blank" rel="noopener noreferrer" title={file.name} aria-label={'Открыть ' + file.name}>
              <FileText size={15} aria-hidden="true" />
              {doc.attachments.length === 1 ? 'Открыть документ' : 'Документ ' + (index + 1)}
            </a>
          ))}
        </div>
      </div>
    </article>
  );
}

export function EngineerDocumentsTab({ refreshAt, onHome }: { refreshAt?: string; onHome: () => void }) {
  const [data, setData] = useState<EngineerRegister | null | undefined>();
  const [error, setError] = useState('');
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
  }, [refreshAt]);

  const window = expiryWindow();
  const register = data?.people ?? [];
  const documents = register.flatMap(person => person.documents);
  const checks = {
    soon: (doc: DocumentRecord) => doc.entries.some(entry => expiresSoon(entry, window)),
    missing: isMissing,
    noFile: hasNoFile,
  };
  const needsReview = (doc: DocumentRecord) => hasNoData(doc) || hasNoFile(doc) || checks.soon(doc) || doc.entries.some(entry => entry.is_date && entry.value < window.today);
  const metrics = [
    { id: 'all', count: register.length, label: 'Всего сотрудников' },
    { id: 'soon', count: documents.filter(checks.soon).length, label: 'Скоро истечёт' },
    { id: 'missing', count: documents.filter(checks.missing).length, label: 'С отметкой «нет»' },
    { id: 'noFile', count: documents.filter(checks.noFile).length, label: 'Без привязанного файла' },
  ] as const;
  const surname = query.trim().toLocaleLowerCase('ru');
  const people = register.filter(person => person.name.toLocaleLowerCase('ru').includes(surname))
    .map(person => ({
      ...person,
      visible: person.documents.filter(doc =>
        preset === 'all' || checks[preset](doc)),
    }))
    .filter(person => preset === 'all' || person.visible.length > 0);
  const selected = people.find(person => person.column === selectedColumn);
  const renderDocuments = (person: typeof people[number]) => person.visible.map(doc => (
    <DocumentCard key={doc.title} doc={doc} window={window} />
  ));

  return (
    <section className="engineer-register">
      <WorkspacePageHeader title="Документы инженеров" icon={<FileStack size={15} />} onHome={onHome}
        toolbar={{ source: data?.source_url, updatedAt: data?.synced_at, count: data ? people.length : undefined,
          search: data && <WorkspacePageSearch label="Поиск по фамилии" value={query} onChange={setQuery} />,
        }} />
      {error && <p role="alert">{error}</p>}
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
        <div className="engineer-people">
          {people.map(person => {
            const missing = person.documents.filter(isMissing);
            const reviewCount = person.documents.filter(needsReview).length;
            const isSelected = selected?.column === person.column;
            return <div key={person.column} className="engineer-person-item" data-expanded={isSelected}>
            <button type="button" className="engineer-person" data-missing={missing.length > 0}
              aria-expanded={isSelected} aria-controls={isSelected ? `engineer-details engineer-mobile-${person.column}` : undefined}
              onClick={() => setSelectedColumn(selectedColumn === person.column ? null : person.column)}>
              <UserRound size={19} aria-hidden="true" />
              <strong>{person.name}</strong>
              {missing.length > 0 && <small>{missing.map(doc => doc.title).join(', ')}</small>}
              {missing.length === 0 && reviewCount > 0 && <small>На проверку · {reviewCount}</small>}
            </button>
            {isSelected && <section id={`engineer-mobile-${person.column}`} className="engineer-mobile-details"
              aria-label={'Документы · ' + person.name}>
              <div className="engineer-documents">{renderDocuments(person)}</div>
            </section>}
            </div>;
          })}
        </div>
        {people.length === 0 && <p>Сотрудники по этому фильтру не найдены.</p>}
        <div id="engineer-details" className="engineer-desktop-details" hidden={!selected}>
          {selected && <section className="workspace-panel engineer-details" aria-label={'Документы · ' + selected.name}>
            <h2>{selected.name}</h2>
            <div className="engineer-documents">
              {renderDocuments(selected)}
            </div>
          </section>}
        </div>
      </>}
    </section>
  );
}
