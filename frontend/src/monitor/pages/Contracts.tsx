import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { View } from '../MonitorApp';
import { contracts, TODAY } from '../demoData';
import type { Contract } from '../types';
import {
  Chip, Empty, PageHeader, RiskBadge, StatusBadge, date, money, shortMoney, shortDate,
} from '../components/ui';

const statuses = ['Все', 'В работе', 'Просрочен', 'Закрыт', 'Расторгнут'];
const stages = ['Все', 'Подготовка', 'Согласование', 'Исполнение', 'Приёмка', 'Закрыт'];

function daysLeft(contract: Contract) {
  return Math.round((Date.parse(contract.dueDate) - Date.parse(TODAY)) / 86_400_000);
}

export function Contracts({ onNavigate }: { onNavigate: (view: View) => void }) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('Все');
  const [stage, setStage] = useState('Все');
  const [selected, setSelected] = useState<Contract | null>(null);

  const rows = useMemo(() => contracts.filter(contract => {
    const text = `${contract.number} ${contract.subject} ${contract.counterparty} ${contract.owner}`.toLocaleLowerCase('ru');
    return text.includes(query.trim().toLocaleLowerCase('ru'))
      && (status === 'Все' || contract.status === status)
      && (stage === 'Все' || contract.stage === stage);
  }), [query, status, stage]);

  const overdue = contracts.filter(contract => contract.status === 'Просрочен');
  const soon = contracts.filter(contract => contract.status === 'В работе' && daysLeft(contract) >= 0 && daysLeft(contract) <= 7);
  const noOwner = contracts.filter(contract => !contract.owner);

  return (
    <>
      <PageHeader
        eyebrow="Контроль"
        title="Договоры"
        description="Сроки, этапы, штрафы и ответственные по обязательствам компании."
        onHome={() => onNavigate('overview')}
        sheetUrl="https://docs.google.com/spreadsheets/d/1BtGKGe0QyoScQZPIFfocpi7hVBgHP20a93VDaWv93ho/edit"
        summary={<>
          <Chip label="Просрочено" value={overdue.length} tone="danger" />
          <Chip label="Сумма просрочки" value={shortMoney(overdue.reduce((sum, c) => sum + c.amount, 0))} tone="danger" />
          <Chip label="Ближайшие 7 дней" value={soon.length} tone="warning" />
          <Chip label="Без ответственного" value={noOwner.length} tone={noOwner.length ? 'warning' : 'success'} />
        </>}
        toolbar={<>
          <label className="mon-search"><Search size={17} /><input aria-label="Поиск по договорам" placeholder="Номер, контрагент, объект или ответственный" value={query} onChange={event => setQuery(event.target.value)} /></label>
          <label className="mon-select">Статус<select value={status} onChange={event => setStatus(event.target.value)}>{statuses.map(value => <option key={value}>{value}</option>)}</select></label>
          <label className="mon-select">Этап<select value={stage} onChange={event => setStage(event.target.value)}>{stages.map(value => <option key={value}>{value}</option>)}</select></label>
          <span className="mon-result">Найдено: {rows.length}</span>
        </>}
      />

      {rows.length === 0 ? <Empty>По фильтрам ничего не найдено. Сбросьте поиск или статус.</Empty> : (
        <div className="mon-table-wrap">
          <table className="mon-table">
            <thead>
              <tr>
                <th>Договор</th><th>Ответственный</th><th>Срок</th><th className="num">Сумма</th>
                <th className="num">Штраф</th><th>Статус</th><th>Риск</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(contract => (
                <tr key={contract.id} tabIndex={0} role="button" style={{ cursor: 'pointer' }}
                  onClick={() => setSelected(contract)}
                  onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelected(contract); } }}>
                  <td>
                    <span className="strong">{contract.subject}</span>
                    <span className="sub">{contract.number} · {contract.counterparty}</span>
                  </td>
                  <td>{contract.owner}<span className="sub">{contract.role}</span></td>
                  <td>{date(contract.dueDate)}{contract.overdueDays > 0 && <span className="sub" style={{ color: 'var(--semantic-danger-text)' }}>просрочка {contract.overdueDays} дн.</span>}</td>
                  <td className="num">{money(contract.amount)}</td>
                  <td className="num" style={{ color: contract.penaltyAmount ? 'var(--semantic-danger-text)' : undefined }}>{contract.penaltyAmount ? money(contract.penaltyAmount) : '—'}</td>
                  <td><StatusBadge status={contract.status} /><span className="sub">{contract.stage}</span></td>
                  <td><RiskBadge risk={contract.risk} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <div className="mon-drawer-backdrop" onClick={() => setSelected(null)}>
          <aside className="mon-drawer" onClick={event => event.stopPropagation()} aria-label="Карточка договора">
            <div className="mon-drawer-head">
              <div>
                <span className="mon-eyebrow">{selected.number}</span>
                <h2>{selected.subject}</h2>
                <p>{selected.counterparty} · {selected.role}</p>
              </div>
              <button type="button" className="mon-icon-button" onClick={() => setSelected(null)} aria-label="Закрыть"><X size={18} /></button>
            </div>
            <div className="mon-facts">
              <div><span>Сумма</span><strong>{money(selected.amount)}</strong></div>
              <div><span>Срок</span><strong>{date(selected.dueDate)}</strong></div>
              <div><span>Просрочка</span><strong style={{ color: selected.overdueDays ? 'var(--semantic-danger-text)' : undefined }}>{selected.overdueDays ? `${selected.overdueDays} дн.` : 'нет'}</strong></div>
              <div><span>Штраф</span><strong style={{ color: selected.penaltyAmount ? 'var(--semantic-danger-text)' : undefined }}>{selected.penaltyAmount ? money(selected.penaltyAmount) : '—'}</strong></div>
              <div><span>Этап</span><strong>{selected.stage}</strong></div>
              <div><span>Статус</span><strong>{selected.status}</strong></div>
              <div><span>Ответственный</span><strong>{selected.owner}</strong></div>
              <div><span>Риск</span><strong>{selected.risk}</strong></div>
            </div>
            <div className="mon-drawer-block">
              <h3>Следующее действие</h3>
              <p>{selected.nextAction}</p>
            </div>
            {selected.comment && <div className="mon-drawer-block"><h3>Комментарий</h3><p>{selected.comment}</p></div>}
            <div className="mon-drawer-actions">
              <a className="mon-button mon-button-primary" href="https://docs.google.com/spreadsheets/d/1BtGKGe0QyoScQZPIFfocpi7hVBgHP20a93VDaWv93ho/edit" target="_blank" rel="noreferrer">Открыть строку в таблице</a>
              <button type="button" className="mon-button" onClick={() => onNavigate('calendar')}>Показать в календаре</button>
            </div>
            <p className="mon-drawer-note">Данные только для чтения. Изменения вносите в Google Таблицу, затем нажмите «Обновить».</p>
          </aside>
        </div>
      )}
    </>
  );
}
