import { useMemo, useState } from 'react';
import { FileStack, FileWarning, ListChecks, Wallet } from 'lucide-react';
import type { View } from '../MonitorApp';
import { TODAY, calendar } from '../demoData';
import type { CalendarItem } from '../types';
import { Chip, Empty, PageHeader, StatusBadge, shortDate, shortMoney, updated } from '../components/ui';

const types = ['Все', 'Договор', 'Документ', 'Поручение', 'Платёж'] as const;
const icons = { 'Договор': FileStack, 'Документ': FileWarning, 'Поручение': ListChecks, 'Платёж': Wallet };

function groupFor(item: CalendarItem) {
  const days = Math.round((Date.parse(item.date) - Date.parse(TODAY)) / 86_400_000);
  if (days < 0) return 'Просрочено';
  if (days === 0) return 'Сегодня';
  if (days <= 7) return 'Ближайшие 7 дней';
  if (days <= 30) return 'До 30 дней';
  return 'Позже';
}

export function Calendar({ onNavigate }: { onNavigate: (view: View) => void }) {
  const [type, setType] = useState<string>('Все');
  const rows = useMemo(() => calendar.filter(item => type === 'Все' || item.type === type), [type]);
  const groups = ['Просрочено', 'Сегодня', 'Ближайшие 7 дней', 'До 30 дней', 'Позже'];
  const count = (group: string) => rows.filter(item => groupFor(item) === group).length;
  const overdue = rows.filter(item => groupFor(item) === 'Просрочено').length;

  return (
    <>
      <PageHeader
        eyebrow="Контроль"
        title="Календарь обязательств"
        description="Все сроки в одном месте: договоры, документы, поручения и платежи."
        onHome={() => onNavigate('overview')}
        sheetUrl="https://docs.google.com/spreadsheets/d/1BtGKGe0QyoScQZPIFfocpi7hVBgHP20a93VDaWv93ho/edit"
        summary={<>
          <Chip label="Просрочено" value={overdue} tone="danger" />
          <Chip label="Сегодня" value={count('Сегодня')} tone="warning" />
          <Chip label="7 дней" value={count('Ближайшие 7 дней')} tone="warning" />
          <Chip label="30 дней" value={count('До 30 дней')} tone="info" />
        </>}
        toolbar={<>
          <div className="mon-tabs" role="group" aria-label="Тип обязательства">
            {types.map(value => <button key={value} type="button" aria-pressed={type === value} onClick={() => setType(value)}>{value}</button>)}
          </div>
          <span className="mon-result">Всего: {rows.length} · обновлено {updated('2026-12-02T09:40:00+04:00')}</span>
        </>}
      />

      {rows.length === 0 ? <Empty>По выбранному типу обязательств нет.</Empty> : (
        <section className="mon-card">
          {groups.map(group => {
            const items = rows.filter(item => groupFor(item) === group);
            if (!items.length) return null;
            return (
              <div className="mon-calendar-group" key={group}>
                <h3>{group} <span className="mon-badge mon-badge-neutral">{items.length}</span></h3>
                <div>
                  {items.map(item => {
                    const Icon = icons[item.type];
                    return (
                      <div className="mon-calendar-row" key={item.id}>
                        <span className="mon-calendar-date">{shortDate(item.date)}</span>
                        <span className="mon-calendar-icon"><Icon size={14} /></span>
                        <div className="mon-calendar-title">{item.title}<small>{item.counterparty ?? item.source}{item.owner ? ` · ${item.owner}` : ''}</small></div>
                        <div className="mon-calendar-value">
                          {item.amount ? shortMoney(item.amount) : ''}
                          <div style={{ marginTop: 4 }}><StatusBadge status={item.status} /></div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}
