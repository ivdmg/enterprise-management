import type { View } from '../MonitorApp';
import { contracts, tasks } from '../demoData';
import { Chip, PageHeader, SectionTitle, StatusBadge, date, money, shortMoney, shortDate } from '../components/ui';

const stages = ['Подготовка', 'Согласование', 'Исполнение', 'Приёмка', 'Закрыт'];

export function Processes({ onNavigate }: { onNavigate: (view: View) => void }) {
  const stageRows = stages.map(stage => {
    const rows = contracts.filter(contract => contract.stage === stage);
    return { stage, count: rows.length, amount: rows.reduce((sum, contract) => sum + contract.amount, 0) };
  });
  const maxStage = Math.max(1, ...stageRows.map(row => row.count));
  const overdue = tasks.filter(task => task.status === 'Просрочено');
  const open = tasks.filter(task => task.status === 'Открыто' || task.status === 'В работе');
  const riskSum = overdue.reduce((sum, task) => sum + task.riskAmount, 0);
  const avgOverdue = contracts.filter(contract => contract.overdueDays > 0).length
    ? Math.round(contracts.filter(contract => contract.overdueDays > 0).reduce((sum, contract) => sum + contract.overdueDays, 0) / contracts.filter(contract => contract.overdueDays > 0).length)
    : 0;
  const bottleneck = [...stageRows].sort((a, b) => b.amount - a.amount)[0];

  return (
    <>
      <PageHeader
        eyebrow="Ресурсы"
        title="Процессы"
        description="Где застряли договоры и какие поручения тормозят исполнение."
        onHome={() => onNavigate('overview')}
        sheetUrl="https://docs.google.com/spreadsheets/d/1DrHAYke6gwQoa-68hcfk6PUENyAGyvbqYow8oY7PH-U/edit"
        summary={<>
          <Chip label="В работе" value={open.length} tone="info" />
          <Chip label="Просрочено" value={overdue.length} tone="danger" />
          <Chip label="Сумма риска" value={shortMoney(riskSum)} tone="danger" />
          <Chip label="Средняя просрочка" value={`${avgOverdue} дн.`} tone="warning" />
        </>}
      />

      <section className="mon-card">
        <SectionTitle title="Договоры по этапам" hint="Сколько объектов и денег на каждом этапе." />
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

      <div className="mon-split" style={{ marginTop: 14 }}>
        <section className="mon-card">
          <SectionTitle title="Просроченные поручения" hint="Что просрочено и кто отвечает." />
          {overdue.length === 0 ? <p className="mon-result">Просроченных поручений нет.</p> : (
            <div className="mon-list">
              {overdue.map(task => (
                <div className="mon-list-item" key={task.id} style={{ cursor: 'default' }}>
                  <div>
                    <div className="mon-list-title">{task.title}</div>
                    <div className="mon-list-meta"><span>{task.owner}</span><span>{task.role}</span><StatusBadge status={task.status} /></div>
                  </div>
                  <div className="mon-list-value">{shortDate(task.dueDate)}<small>{shortMoney(task.riskAmount)}</small></div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="mon-card">
          <SectionTitle title="Узкое место" hint="Этап с наибольшей суммой договоров." />
          <div className="mon-signal-value" style={{ marginTop: 0, fontSize: 28 }}>{bottleneck.stage}</div>
          <p className="mon-result" style={{ marginTop: 6 }}>{bottleneck.count} договоров на {shortMoney(bottleneck.amount)}</p>
          <div className="mon-facts" style={{ marginTop: 14 }}>
            <div><span>Средняя просрочка</span><strong>{avgOverdue} дн.</strong></div>
            <div><span>Просроченных поручений</span><strong>{overdue.length}</strong></div>
            <div><span>Сумма риска</span><strong>{money(riskSum)}</strong></div>
          </div>
          <button type="button" className="mon-button" style={{ marginTop: 14 }} onClick={() => onNavigate('processes')}>Обновить раздел</button>
        </section>
      </div>

      <SectionTitle title="Все поручения" hint="Открытые, в работе и закрытые." action={<span className="mon-result">{tasks.length} записей</span>} />
      <div className="mon-table-wrap">
        <table className="mon-table">
          <thead><tr><th>Поручение</th><th>Ответственный</th><th>Срок</th><th>Приоритет</th><th>Статус</th><th className="num">Риск</th></tr></thead>
          <tbody>
            {tasks.slice(0, 20).map(task => (
              <tr key={task.id}>
                <td><span className="strong">{task.title}</span><span className="sub">{task.contractId} · {task.object}</span></td>
                <td>{task.owner}<span className="sub">{task.role}</span></td>
                <td>{date(task.dueDate)}</td>
                <td>{task.priority}</td>
                <td><StatusBadge status={task.status} /></td>
                <td className="num">{task.riskAmount ? money(task.riskAmount) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
