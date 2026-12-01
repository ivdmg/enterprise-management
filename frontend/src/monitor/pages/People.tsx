import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { View } from '../MonitorApp';
import { employees } from '../demoData';
import type { Employee } from '../types';
import { Chip, Empty, PageHeader, SectionTitle, date, shortDate } from '../components/ui';

const docLabels: Record<string, string> = {
  'Медосмотр': 'Медосмотр',
  'Охрана труда': 'Охрана труда',
  'Пожарная безопасность': 'Пожарная',
  'Проф. допуск': 'Проф. допуск',
  'Спецтехника': 'Спецтехника',
};

function docTone(status: string) {
  if (status === 'expired') return 'expired';
  if (status === 'expiring') return 'expiring';
  if (status === 'missing') return 'missing';
  return 'ok';
}

export function People({ onNavigate }: { onNavigate: (view: View) => void }) {
  const [query, setQuery] = useState('');
  const [department, setDepartment] = useState('Все');
  const [filter, setFilter] = useState('Все');
  const [selected, setSelected] = useState<Employee | null>(null);

  const departments = ['Все', ...new Set(employees.map(employee => employee.department))];
  const docs = employees.flatMap(employee => employee.documents);
  const expired = docs.filter(document => document.status === 'expired').length;
  const expiring = docs.filter(document => document.status === 'expiring').length;
  const missing = docs.filter(document => document.status === 'missing').length;

  const rows = useMemo(() => employees.filter(employee => {
    const text = `${employee.name} ${employee.department} ${employee.position}`.toLocaleLowerCase('ru');
    const hasIssue = employee.documents.some(document => document.status !== 'ok');
    return text.includes(query.trim().toLocaleLowerCase('ru'))
      && (department === 'Все' || employee.department === department)
      && (filter === 'Все' || (filter === 'Проблемы' ? hasIssue : employee.documents.some(document => document.status === filter)));
  }), [query, department, filter]);

  const byDepartment = departments.slice(1).map(name => ({
    name,
    count: employees.filter(employee => employee.department === name).length,
    issues: employees.filter(employee => employee.department === name && employee.documents.some(document => document.status !== 'ok')).length,
  }));

  return (
    <>
      <PageHeader
        eyebrow="Ресурсы"
        title="Люди и допуски"
        description="Удостоверения, медосмотры и допуски, у которых истекает срок или которых не хватает."
        onHome={() => onNavigate('overview')}
        sheetUrl="https://docs.google.com/spreadsheets/d/1r5tzGfjcCSUuGJmzHOJihdX3Jq29WfBEjXrcvLWokUU/edit"
        summary={<>
          <Chip label="Сотрудников" value={employees.length} />
          <Chip label="Просрочено" value={expired} tone="danger" />
          <Chip label="Истекает 30 дней" value={expiring} tone="warning" />
          <Chip label="Отсутствует" value={missing} tone="danger" />
        </>}
        toolbar={<>
          <label className="mon-search"><Search size={17} /><input aria-label="Поиск по сотрудникам" placeholder="ФИО, подразделение или должность" value={query} onChange={event => setQuery(event.target.value)} /></label>
          <label className="mon-select">Подразделение<select value={department} onChange={event => setDepartment(event.target.value)}>{departments.map(value => <option key={value}>{value}</option>)}</select></label>
          <label className="mon-select">Состояние<select value={filter} onChange={event => setFilter(event.target.value)}>
            {['Все', 'Проблемы', 'expired', 'expiring', 'missing'].map(value => <option key={value} value={value}>{value === 'expired' ? 'Просрочено' : value === 'expiring' ? 'Истекает' : value === 'missing' ? 'Отсутствует' : value}</option>)}
          </select></label>
          <span className="mon-result">Найдено: {rows.length}</span>
        </>}
      />

      <div className="mon-split">
        <div>
          {rows.length === 0 ? <Empty>По фильтрам ничего не найдено.</Empty> : (
            <div className="mon-people">
              {rows.map(employee => (
                <button key={employee.id} type="button" className="mon-person" style={{ textAlign: 'left', cursor: 'pointer' }}
                  onClick={() => setSelected(employee)}>
                  <div className="mon-person-head">
                    <div><strong>{employee.name}</strong><small>{employee.position} · {employee.department}</small></div>
                    <span className="mon-badge mon-badge-neutral">{employee.id}</span>
                  </div>
                  <div className="mon-docs">
                    {employee.documents.map(document => (
                      <span key={document.type} className={`mon-doc mon-doc-${docTone(document.status)}`} title={document.expiresAt ? `${document.type}: до ${date(document.expiresAt)}` : `${document.type}: отсутствует`}>
                        {docLabels[document.type] ?? document.type}
                      </span>
                    ))}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <section className="mon-card">
          <SectionTitle title="По подразделениям" hint="Сколько людей и у кого есть проблемы с документами." />
          <div className="mon-list">
            {byDepartment.map(item => (
              <div className="mon-list-item" key={item.name} style={{ cursor: 'default' }}>
                <div><div className="mon-list-title">{item.name}</div><div className="mon-list-meta">{item.issues ? `${item.issues} с проблемами` : 'Все документы в порядке'}</div></div>
                <div className="mon-list-value">{item.count}<small>человек</small></div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {selected && (
        <div className="mon-drawer-backdrop" onClick={() => setSelected(null)}>
          <aside className="mon-drawer" onClick={event => event.stopPropagation()} aria-label="Карточка сотрудника">
            <div className="mon-drawer-head">
              <div><span className="mon-eyebrow">{selected.id}</span><h2>{selected.name}</h2><p>{selected.position} · {selected.department}</p></div>
              <button type="button" className="mon-icon-button" onClick={() => setSelected(null)} aria-label="Закрыть"><X size={18} /></button>
            </div>
            <div className="mon-facts">
              <div><span>Дата приёма</span><strong>{date(selected.hiredAt)}</strong></div>
              <div><span>Ответственный</span><strong>{selected.owner}</strong></div>
            </div>
            <div className="mon-drawer-block">
              <h3>Документы</h3>
              <div className="mon-list">
                {selected.documents.map(document => (
                  <div className="mon-list-item" key={document.type} style={{ cursor: 'default' }}>
                    <div><div className="mon-list-title">{document.type}</div><div className="mon-list-meta">{document.number ?? 'номер не указан'}</div></div>
                    <div className="mon-list-value">
                      {document.expiresAt ? shortDate(document.expiresAt) : 'нет'}
                      <small className={`mon-doc mon-doc-${docTone(document.status)}`} style={{ display: 'inline-block', marginTop: 4 }}>
                        {document.status === 'expired' ? 'просрочен' : document.status === 'expiring' ? 'истекает' : document.status === 'missing' ? 'отсутствует' : 'действует'}
                      </small>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="mon-drawer-actions">
              <a className="mon-button mon-button-primary" href="https://docs.google.com/spreadsheets/d/1r5tzGfjcCSUuGJmzHOJihdX3Jq29WfBEjXrcvLWokUU/edit" target="_blank" rel="noreferrer">Открыть таблицу</a>
              <button type="button" className="mon-button" onClick={() => onNavigate('calendar')}>Показать в календаре</button>
            </div>
            <p className="mon-drawer-note">Данные только для чтения. Изменения вносите в Google Таблицу.</p>
          </aside>
        </div>
      )}
    </>
  );
}
