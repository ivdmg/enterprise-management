import { FileSpreadsheet, Send } from 'lucide-react';
import { Badge, type BadgeVariant } from '@/components/Badge';
import type { TaskDeliveryStatus, TaskItem } from '@/types';

const statuses: Record<TaskDeliveryStatus, { text: string; tone: BadgeVariant }> = {
  pending: { text: 'в очереди', tone: 'info' },
  waiting_link: { text: 'ждёт подключения', tone: 'warning' },
  sent: { text: 'доставлено', tone: 'success' },
  failed: { text: 'ошибка доставки', tone: 'danger' },
  skipped: { text: 'пропущено', tone: 'neutral' },
};

export function TaskDeliveryBadges({ telegram_delivery_status, sheet_delivery_status, sheet_managed }: Pick<TaskItem,
  'telegram_delivery_status' | 'sheet_delivery_status' | 'sheet_managed'
>) {
  const telegram = telegram_delivery_status && statuses[telegram_delivery_status];
  const sheets = sheet_delivery_status && statuses[sheet_delivery_status];
  if (!telegram && !sheets && !sheet_managed) return null;
  return <div className="flex flex-wrap gap-1">
    {telegram && <Badge variant={telegram.tone}>Telegram · {telegram.text}</Badge>}
    {sheets && <Badge variant={sheets.tone}>Таблица · {sheets.text}</Badge>}
    {sheet_managed && <Badge variant="neutral">Источник · Google Таблицы</Badge>}
  </div>;
}

export function TaskDeliveryIcons({ telegram_delivery_status, sheet_delivery_status }: Pick<TaskItem,
  'telegram_delivery_status' | 'sheet_delivery_status'
>) {
  const channels = [
    { label: 'Telegram', status: telegram_delivery_status, Icon: Send },
    { label: 'Google Таблица', status: sheet_delivery_status, Icon: FileSpreadsheet },
  ];
  return <div className="flex flex-wrap justify-center gap-1">
    {channels.map(({ label, status, Icon }) => {
      const description = `${label} · ${status ? statuses[status].text : 'нет отправки'}`;
      return <span key={label} title={description} className="task-delivery-icon" data-delivery={status ?? 'none'}>
        <Icon size={15} aria-hidden="true" /><span className="sr-only">{description}</span>
      </span>;
    })}
  </div>;
}
