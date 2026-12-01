import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { View } from '../MonitorApp';
import { financeSeries, overview, payments } from '../demoData';
import { Chip, Empty, PageHeader, SectionTitle, StatusBadge, date, money, shortMoney } from '../components/ui';

function groupByCounterparty(rows: typeof payments) {
  const map = new Map<string, number>();
  for (const row of rows) map.set(row.counterparty, (map.get(row.counterparty) ?? 0) + row.amount);
  return [...map.entries()].map(([counterparty, amount]) => ({ counterparty, amount })).sort((a, b) => b.amount - a.amount).slice(0, 5);
}

export function Money({ onNavigate }: { onNavigate: (view: View) => void }) {
  const [query, setQuery] = useState('');
  const [direction, setDirection] = useState('Все');
  const [status, setStatus] = useState('Все');

  const rows = useMemo(() => payments.filter(payment => {
    const text = `${payment.category} ${payment.counterparty} ${payment.contractId} ${payment.comment ?? ''}`.toLocaleLowerCase('ru');
    return text.includes(query.trim().toLocaleLowerCase('ru'))
      && (direction === 'Все' || payment.direction === direction)
      && (status === 'Все' || payment.status === status);
  }).sort((a, b) => b.date.localeCompare(a.date)), [query, direction, status]);

  const debtors = groupByCounterparty(payments.filter(p => p.direction === 'Приход' && p.status === 'План'));
  const creditors = groupByCounterparty(payments.filter(p => p.direction === 'Расход' && p.status === 'План'));
  const current = financeSeries[financeSeries.length - 1];

  return (
    <>
      <PageHeader
        eyebrow="Ресурсы"
        title="Деньги"
        description="Приход, расход, кассовый разрыв и обязательства перед контрагентами."
        onHome={() => onNavigate('overview')}
        sheetUrl="https://docs.google.com/spreadsheets/d/1XsOS7iMXtmab6iktY1GdGiu0gLbLTGb1jYHi0lY0bHw/edit"
        summary={<>
          <Chip label="Приход за месяц" value={shortMoney(current.incoming)} tone="success" />
          <Chip label="Расход за месяц" value={shortMoney(current.outgoing)} tone="warning" />
          <Chip label="Чистый поток" value={shortMoney(current.net)} tone={current.net >= 0 ? 'success' : 'danger'} />
          <Chip label="Кассовый разрыв" value={shortMoney(overview.moneyAtRisk.cashGap)} tone="danger" />
        </>}
        toolbar={<>
          <label className="mon-search"><Search size={17} /><input aria-label="Поиск по платежам" placeholder="Статья, контрагент или договор" value={query} onChange={event => setQuery(event.target.value)} /></label>
          <label className="mon-select">Направление<select value={direction} onChange={event => setDirection(event.target.value)}>{['Все', 'Приход', 'Расход'].map(value => <option key={value}>{value}</option>)}</select></label>
          <label className="mon-select">Статус<select value={status} onChange={event => setStatus(event.target.value)}>{['Все', 'План', 'Факт'].map(value => <option key={value}>{value}</option>)}</select></label>
          <span className="mon-result">Найдено: {rows.length}</span>
        </>}
      />

      <div className="mon-split">
        <section className="mon-card">
          <SectionTitle title="Денежный поток" hint="Приход и расход по месяцам, из листа «Платежи»." />
          <div className="mon-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={financeSeries} margin={{ top: 8, right: 18, left: -10, bottom: 0 }} barGap={4}>
                <CartesianGrid stroke="var(--card-border)" vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} interval={0} tick={{ fill: 'var(--text-sub)', fontSize: 11 }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: 'var(--text-sub)', fontSize: 10 }}
                  tickFormatter={(value: number) => `${Math.round(value / 100_000) / 10} млн`} />
                <Tooltip contentStyle={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12, fontSize: 12 }}
                  formatter={(value) => money(Number(value))} />
                <Bar dataKey="incoming" name="Приход" fill="var(--product-accent)" radius={[6, 6, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="outgoing" name="Расход" fill="var(--text-muted)" radius={[6, 6, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <div className="mon-stack">
          <section className="mon-card">
            <SectionTitle title="Нам должны" hint="Плановые поступления по контрагентам." />
            <div className="mon-list">
              {debtors.map(item => (
                <div className="mon-list-item" key={item.counterparty} style={{ cursor: 'default' }}>
                  <div><div className="mon-list-title">{item.counterparty}</div><div className="mon-list-meta">Ожидаем поступление</div></div>
                  <div className="mon-list-value">{shortMoney(item.amount)}</div>
                </div>
              ))}
            </div>
          </section>
          <section className="mon-card">
            <SectionTitle title="Мы должны" hint="Плановые расходы по контрагентам." />
            <div className="mon-list">
              {creditors.map(item => (
                <div className="mon-list-item" key={item.counterparty} style={{ cursor: 'default' }}>
                  <div><div className="mon-list-title">{item.counterparty}</div><div className="mon-list-meta">Предстоит оплатить</div></div>
                  <div className="mon-list-value">{shortMoney(item.amount)}</div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      <SectionTitle title="Платежи" hint="Все операции из таблицы. Плановые строки участвуют в прогнозе разрыва." action={<span className="mon-result">{rows.length} записей</span>} />
      {rows.length === 0 ? <Empty>По фильтрам ничего не найдено.</Empty> : (
        <div className="mon-table-wrap">
          <table className="mon-table">
            <thead>
              <tr><th>Дата</th><th>Операция</th><th>Контрагент</th><th>Договор</th><th className="num">Сумма</th><th>Статус</th><th>Срок</th></tr>
            </thead>
            <tbody>
              {rows.map(payment => (
                <tr key={payment.id}>
                  <td>{date(payment.date)}</td>
                  <td><span className="strong">{payment.category}</span><span className="sub">{payment.direction} · {payment.account}</span></td>
                  <td>{payment.counterparty}</td>
                  <td>{payment.contractId}</td>
                  <td className="num" style={{ color: payment.direction === 'Приход' ? 'var(--semantic-success-text)' : 'var(--text-main)' }}>
                    {payment.direction === 'Приход' ? '+' : '−'}{money(payment.amount)}
                  </td>
                  <td><StatusBadge status={payment.status} /></td>
                  <td>{date(payment.dueDate ?? payment.date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
