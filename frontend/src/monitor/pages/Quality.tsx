import { Database, ShieldCheck } from 'lucide-react';
import type { View } from '../MonitorApp';
import { COMPANY, sources } from '../demoData';
import { Chip, PageHeader, SectionTitle, StatusBadge, updated } from '../components/ui';

export function Quality({ onNavigate }: { onNavigate: (view: View) => void }) {
  const rows = sources.reduce((sum, source) => sum + source.rows, 0);
  const errors = sources.flatMap(source => source.errors);
  const avgFilled = Math.round(sources.reduce((sum, source) => sum + source.filled, 0) / sources.length);

  return (
    <>
      <PageHeader
        eyebrow="Данные"
        title="Источники"
        description="Что подключено, когда обновлялось и где данные требуют проверки."
        onHome={() => onNavigate('overview')}
        sheetUrl="https://drive.google.com/drive/folders/1lvoObAIIBUS2uc8uw-WmOeXzaJ_TdqYF"
        summary={<>
          <Chip label="Источников" value={sources.length} tone="success" />
          <Chip label="Строк" value={rows} />
          <Chip label="Заполнено" value={`${avgFilled}%`} tone={avgFilled >= 90 ? 'success' : 'warning'} />
          <Chip label="Ошибок" value={errors.length} tone={errors.length ? 'danger' : 'success'} />
        </>}
      />

      <div className="mon-split">
        <section className="mon-card">
          <SectionTitle title="Подключённые таблицы" hint="Данные читаются из папки demoEntHub на Google Диске." />
          <div>
            {sources.map(source => (
              <div className="mon-source" key={source.name}>
                <div>
                  <div className="mon-source-head">
                    <Database size={16} />
                    <strong>{source.name}</strong>
                    <StatusBadge status={source.status} />
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <div className="mon-progress" style={{ maxWidth: 320 }}>
                      <i style={{ width: `${source.filled}%` }} />
                    </div>
                    <span className="mon-result">Заполнено обязательных полей: {source.filled}%</span>
                  </div>
                  {source.errors.length > 0 && <ul className="mon-source-errors">{source.errors.map(error => <li key={error}>{error}</li>)}</ul>}
                </div>
                <div className="mon-source-metrics"><strong>{source.rows}</strong>строк<small>{updated(source.updatedAt)}</small></div>
              </div>
            ))}
          </div>
        </section>

        <div className="mon-stack">
          <section className="mon-card">
            <SectionTitle title="Как это работает" hint="Платформа только читает данные." />
            <div className="mon-facts">
              <div><span>Хранение</span><strong>у клиента в Google</strong></div>
              <div><span>Доступ</span><strong>только чтение</strong></div>
              <div><span>Запись в таблицы</span><strong>нет</strong></div>
              <div><span>База данных</span><strong>нет</strong></div>
            </div>
            <p className="mon-result" style={{ marginTop: 12 }}>Мы не копируем данные к себе и не храним их. Если Google недоступен, можно загрузить файл вручную.</p>
          </section>
          <section className="mon-card">
            <SectionTitle title="Проверка" hint="Что стоит сделать перед показом." />
            <div className="mon-list">
              <div className="mon-list-item" style={{ cursor: 'default' }}>
                <div><div className="mon-list-title">Сверить даты</div><div className="mon-list-meta">Сроки и даты документов</div></div>
                <div className="mon-list-value" style={{ color: 'var(--semantic-success-text)' }}><ShieldCheck size={18} /></div>
              </div>
              <div className="mon-list-item" style={{ cursor: 'default' }}>
                <div><div className="mon-list-title">Проверить ответственных</div><div className="mon-list-meta">Не должно быть пустых</div></div>
                <div className="mon-list-value">{sources.reduce((sum, source) => sum + source.errors.length, 0)}</div>
              </div>
              <div className="mon-list-item" style={{ cursor: 'default' }}>
                <div><div className="mon-list-title">Открыть папку</div><div className="mon-list-meta">{COMPANY}</div></div>
                <div className="mon-list-value"><a className="mon-button" href="https://drive.google.com/drive/folders/1lvoObAIIBUS2uc8uw-WmOeXzaJ_TdqYF" target="_blank" rel="noreferrer">Google Диск</a></div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
