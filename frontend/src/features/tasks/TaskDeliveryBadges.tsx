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
    {sheet_managed && <Badge variant="neutral">Статус меняется в Google Таблице</Badge>}
  </div>;
}
