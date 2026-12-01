import type { View } from '../MonitorApp';
import { COMPANY, UPDATED_AT } from '../demoData';
import { Chip, PageHeader, SectionTitle, updated } from '../components/ui';

export function SettingsPage({ onNavigate }: { onNavigate: (view: View) => void }) {
  return (
    <>
      <PageHeader
        eyebrow="Данные"
        title="Настройки"
        description="Профиль компании, доступы и параметры демонстрационного стенда."
        onHome={() => onNavigate('overview')}
        summary={<>
          <Chip label="Компания" value={COMPANY} />
          <Chip label="Режим" value="Демо" tone="info" />
          <Chip label="Обновлено" value={updated(UPDATED_AT)} />
        </>}
      />
      <div className="mon-grid mon-grid-2">
        <section className="mon-card">
          <SectionTitle title="Компания" hint="Профиль, который видит руководитель." />
          <div className="mon-facts">
            <div><span>Название</span><strong>{COMPANY}</strong></div>
            <div><span>Источник</span><strong>Google Таблицы</strong></div>
            <div><span>Разделов</span><strong>6 базовых</strong></div>
            <div><span>Пользователи</span><strong>1 владелец + ссылка</strong></div>
          </div>
        </section>
        <section className="mon-card">
          <SectionTitle title="Доступ" hint="Кто и что может делать." />
          <div className="mon-facts">
            <div><span>Владелец</span><strong>полный просмотр</strong></div>
            <div><span>Команда</span><strong>только чтение</strong></div>
            <div><span>Запись в таблицы</span><strong>нет</strong></div>
            <div><span>Хранение данных</span><strong>у клиента</strong></div>
          </div>
          <p className="mon-result" style={{ marginTop: 12 }}>Роли и приглашения появятся после MVP. Сейчас доступ — один владелец и read-only ссылка.</p>
        </section>
        <section className="mon-card" style={{ gridColumn: '1 / -1' }}>
          <SectionTitle title="Демо-стенд" hint="Что можно менять, а что нет." />
          <div className="mon-facts">
            <div><span>Данные</span><strong>вымышленные</strong></div>
            <div><span>Изменения</span><strong>не сохраняются</strong></div>
            <div><span>Публикация</span><strong>статический сайт</strong></div>
            <div><span>Следующий шаг</span><strong>подключение Google Таблиц</strong></div>
          </div>
        </section>
      </div>
    </>
  );
}
