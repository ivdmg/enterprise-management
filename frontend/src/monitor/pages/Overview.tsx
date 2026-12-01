import {
  CircleAlert, FileWarning, Scale, ShieldAlert, TriangleAlert,
} from 'lucide-react';
import {
  Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { View } from '../MonitorApp';
import { actions, contracts, financeSeries, overview, topObligations } from '../demoData';
import { Chip, PageHeader, SectionTitle, StatusBadge, money, shortDate, shortMoney } from '../components/ui';

const stages = ['Подготовка', 'Согласование', 'Исполнение', 'Приёмка', 'Закрыт'];

export function Overview({ onNavigate }: { onNavigate: (view: View) => void }) {
  const stageRows = stages.map(stage => {
    const rows = contracts.filter(contract => contract.stage === stage);
    return { stage, count: rows.length, amount: rows.reduce((sum, contract) => sum + contract.amount, 0) };
  });
  const maxStage = Math.max(1, ...stageRows.map(row => row.count));

  return (
    <>
      <PageHeader
        eyebrow="Контроль"
        title="Где горит?"
        description="Что требует вашего внимания сегодня: сроки, деньги и документы, которые могут стоить бизнесу."
        onHome={() => onNavigate('overview')}
        sheetUrl="https://docs.google.com/spreadsheets/d/1BtGKGe0QyoScQZPIFfocpi7hVBgHP20a93VDaWv93ho/edit"
        summary={<>
          <Chip label="Деньги под риском" value={shortMoney(overview.moneyAtRisk.total)} tone="danger" />
          <Chip label="Просрочено" value={overview.critical.count} tone="danger" />
          <Chip label="Документы" value={overview.documents.expired + overview.documents.missing} tone="warning" />
          <Chip label="Кассовый разрыв" value={shortMoney(overview.moneyAtRisk.cashGap)} tone="warning" />
        </>}
      />

      <section className="mon-grid mon-grid-4" aria-label="Сигналы">
        <button type="button" className="mon-card mon-signal mon-signal-danger" onClick={() => onNavigate('contracts')}>
          <div className="mon-signal-top">
            <span className="mon-signal-label">Критические риски</span>
            <span className="mon-signal-icon"><CircleAlert size={19} /></span>
          </div>
          <div>
            <div className="mon-signal-value">{overview.critical.count}</div>
            <div className="mon-signal-meta"><span>Сумма договоров</span><strong>{shortMoney(overview.critical.amount)}</strong></div>
          </div>
        </button>
        <button type="button" className="mon-card mon-signal mon-signal-warning" onClick={() => onNavigate('contracts')}>
          <div className="mon-signal-top">
            <span className="mon-signal-label">Предупреждения</span>
            <span className="mon-signal-icon"><TriangleAlert size={19} /></span>
          </div>
          <div>
            <div className="mon-signal-value">{overview.warning.count}</div>
            <div className="mon-signal-meta"><span>Срок в ближайшие 7 дней</span><strong>{shortMoney(overview.warning.amount)}</strong></div>
          </div>
        </button>
        <button type="button" className="mon-card mon-signal mon-signal-danger" onClick={() => onNavigate('contracts')}>
          <div className="mon-signal-top">
            <span className="mon-signal-label">Штрафы и неустойки</span>
            <span className="mon-signal-icon"><Scale size={19} /></span>
          </div>
          <div>
            <div className="mon-signal-value">{shortMoney(overview.penalties)}</div>
            <div className="mon-signal-meta"><span>Расчёт по просрочкам</span><strong>{overview.critical.count} договора</strong></div>
          </div>
        </button>
        <button type="button" className="mon-card mon-signal mon-signal-warning" onClick={() => onNavigate('people')}>
          <div className="mon-signal-top">
            <span className="mon-signal-label">Проверить документы</span>
            <span className="mon-signal-icon"><FileWarning size={19} /></span>
          </div>
          <div>
            <div className="mon-signal-value">{overview.documents.expired + overview.documents.missing}</div>
            <div className="mon-signal-meta"><span>Истекает 30 дней</span><strong>{overview.documents.expiring}</strong></div>
          </div>
        </button>
      </section>

      <div className="mon-split" style={{ marginTop: 14 }}>
        <section className="mon-card">
          <div className="mon-card-head">
            <div><h2>Движение денег</h2><p>Приход и расход по платежам из таблицы, 6 месяцев.</p></div>
            <div className="mon-chart-legend">
              <span><i style={{ background: 'var(--product-accent)' }} />Приход</span>
              <span><i style={{ background: 'var(--text-muted)' }} />Расход</span>
            </div>
          </div>
          <div className="mon-chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={financeSeries} margin={{ top: 8, right: 18, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="mon-in" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--product-accent)" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="var(--product-accent)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--card-border)" vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} interval={0} tick={{ fill: 'var(--text-sub)', fontSize: 11 }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: 'var(--text-sub)', fontSize: 10 }}
                  tickFormatter={(value: number) => `${Math.round(value / 100_000) / 10} млн`} />
                <Tooltip
                  contentStyle={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12, fontSize: 12 }}
                  formatter={(value) => money(Number(value))}
                />
                <Area type="monotone" dataKey="incoming" name="Приход" stroke="var(--product-accent)" strokeWidth={2.2} fill="url(#mon-in)" isAnimationActive={false} />
                <Area type="monotone" dataKey="outgoing" name="Расход" stroke="var(--text-muted)" strokeWidth={1.6} fill="transparent" strokeDasharray="4 4" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="mon-kpi-row" style={{ marginTop: 12 }}>
            <div className="mon-kpi"><span>Приход за месяц</span><strong>{shortMoney(overview.finance.incoming)}</strong></div>
            <div className="mon-kpi"><span>Расход за месяц</span><strong>{shortMoney(overview.finance.outgoing)}</strong></div>
            <div className="mon-kpi"><span>Чистый поток</span><strong style={{ color: overview.finance.net >= 0 ? 'var(--semantic-success-text)' : 'var(--semantic-danger-text)' }}>{shortMoney(overview.finance.net)}</strong></div>
            <div className="mon-kpi"><span>План на 30 дней</span><strong>{shortMoney(overview.moneyAtRisk.cashGap)}</strong><small>потребность в деньгах</small></div>
          </div>
        </section>

        <section className="mon-card">
          <div className="mon-card-head">
            <div><h2>Деньги под риском</h2><p>Сумма, которую можно потерять или не получить.</p></div>
            <ShieldAlert size={18} />
          </div>
          <div className="mon-signal-value" style={{ marginTop: 0 }}>{shortMoney(overview.moneyAtRisk.total)}</div>
          <div className="mon-list" style={{ marginTop: 14 }}>
            <div className="mon-list-item" style={{ cursor: 'default' }}>
              <div><div className="mon-list-title">Кассовый разрыв</div><div className="mon-list-meta">Плановые расходы без прихода</div></div>
              <div className="mon-list-value">{shortMoney(overview.moneyAtRisk.cashGap)}</div>
            </div>
            <div className="mon-list-item" style={{ cursor: 'default' }}>
              <div><div className="mon-list-title">Просроченная дебиторка</div><div className="mon-list-meta">Ожидаемые поступления</div></div>
              <div className="mon-list-value">{shortMoney(overview.moneyAtRisk.receivablesOverdue)}</div>
            </div>
            <div className="mon-list-item" style={{ cursor: 'default' }}>
              <div><div className="mon-list-title">Штрафы и пени</div><div className="mon-list-meta">Расчёт по договорам</div></div>
              <div className="mon-list-value">{shortMoney(overview.moneyAtRisk.penalties)}</div>
            </div>
            <div className="mon-list-item" style={{ cursor: 'default' }}>
              <div><div className="mon-list-title">Документы</div><div className="mon-list-meta">Риск штрафа по людям</div></div>
              <div className="mon-list-value">{shortMoney(overview.moneyAtRisk.documents)}</div>
            </div>
          </div>
        </section>
      </div>

      <div className="mon-split" style={{ marginTop: 14 }}>
        <section className="mon-card">
          <SectionTitle title="Ближайшие обязательства" hint="Сроки, которые наступят раньше остальных." />
          <div className="mon-list">
            {topObligations.map(contract => (
              <button key={contract.id} type="button" className="mon-list-item"
                style={{ background: 'transparent', border: 0, textAlign: 'left', width: '100%' }}
                onClick={() => onNavigate('contracts')}>
                <div>
                  <div className="mon-list-title">{contract.subject}</div>
                  <div className="mon-list-meta">
                    <span>{contract.counterparty}</span>
                    <span>{contract.owner}</span>
                    <StatusBadge status={contract.status} />
                  </div>
                </div>
                <div className="mon-list-value">{shortDate(contract.dueDate)}<small>{shortMoney(contract.amount)}</small></div>
              </button>
            ))}
          </div>
        </section>

        <section className="mon-card">
          <SectionTitle title="Что сделать сегодня" hint="Три действия, которые снимут риск." />
          <div className="mon-actions">
            {actions.map(action => (
              <button key={action.title} type="button" className="mon-action" onClick={() => onNavigate('contracts')}>
                <div><strong>{action.title}</strong><small>{action.detail}</small></div>
                <span>Открыть</span>
              </button>
            ))}
          </div>
        </section>
      </div>

      <section className="mon-card" style={{ marginTop: 14 }}>
        <SectionTitle title="Портфель по этапам" hint="Где находятся договоры и сколько денег на каждом этапе." />
        <div className="mon-kanban">
          {stageRows.map(row => (
            <div className="mon-stage" key={row.stage}>
              <h3>{row.stage}</h3>
              <strong>{row.count}</strong>
              <small>{shortMoney(row.amount)}</small>
              <div className="mon-stage-bar"><i style={{ width: `${Math.round((row.count / maxStage) * 100)}%` }} /></div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
