import type {
  CalendarItem, Contract, Employee, EmployeeDocument, FinancePoint, Payment, SourceQuality, Task,
} from './types';

export const TODAY = '2026-12-02';
export const COMPANY = 'ООО «Северный контур»';
export const UPDATED_AT = '2026-12-02T09:40:00+04:00';

const DAY = 86_400_000;
const iso = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (base: string, days: number) => iso(new Date(Date.parse(base) + days * DAY));
const diffDays = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);

const rawContracts: Array<Omit<Contract, 'overdueDays' | 'penaltyAmount'>> = [
  {
    id: 'DOG-2026-001', number: '44-А/26', counterparty: 'АО «Волжский терминал»', role: 'Заказчик',
    subject: 'Модернизация зоны приёмки', type: 'Договор', amount: 2_430_000,
    startDate: '2026-06-01', dueDate: '2026-11-20', stage: 'Исполнение', status: 'Просрочен',
    owner: 'Алина Ветрова', comment: 'Согласовать новый срок', penaltyPercent: 0.1,
    risk: 'Высокий', nextAction: 'Согласовать новый график',
  },
  {
    id: 'DOG-2026-002', number: '45-Б/26', counterparty: 'ООО «Альтаир Сервис»', role: 'Заказчик',
    subject: 'Подготовка сервисной площадки', type: 'Договор', amount: 720_000,
    startDate: '2026-07-15', dueDate: '2026-12-05', stage: 'Согласование', status: 'В работе',
    owner: 'Мирон Соснов', penaltyPercent: 0.1, risk: 'Средний', nextAction: 'Получить подтверждение',
  },
  {
    id: 'DOG-2026-003', number: '46-В/26', counterparty: 'АО «Гранит Энерго»', role: 'Поставщик',
    subject: 'Поставка насосного оборудования', type: 'Договор', amount: 3_150_000,
    startDate: '2026-05-20', dueDate: '2026-10-15', factDate: '2026-10-10', stage: 'Приёмка',
    status: 'Закрыт', owner: 'Кира Ясенева', comment: 'Акт подписан', penaltyPercent: 0.05,
    risk: 'Низкий', nextAction: 'Архивировать',
  },
  {
    id: 'DOG-2026-004', number: '47-Г/26', counterparty: 'ООО «Северная логистика»', role: 'Подрядчик',
    subject: 'Монтаж системы контроля доступа', type: 'Договор', amount: 1_280_000,
    startDate: '2026-08-01', dueDate: '2026-12-12', stage: 'Исполнение', status: 'В работе',
    owner: 'Роман Камышев', penaltyPercent: 0.1, risk: 'Средний', nextAction: 'Проверить готовность',
  },
  {
    id: 'DOG-2026-005', number: '48-Д/26', counterparty: 'АО «Контур Прибор»', role: 'Заказчик',
    subject: 'Поверка приборов узла учёта', type: 'Счёт', amount: 392_000,
    startDate: '2026-09-01', dueDate: '2026-11-30', stage: 'Исполнение', status: 'Просрочен',
    owner: 'Дина Рябинова', comment: 'Нет акта', penaltyPercent: 0.2, risk: 'Высокий',
    nextAction: 'Запросить акт',
  },
  {
    id: 'DOG-2026-006', number: '49-Е/26', counterparty: 'ООО «Новый причал»', role: 'Заказчик',
    subject: 'Ремонт вентиляции производственного корпуса', type: 'Договор', amount: 1_180_000,
    startDate: '2026-04-10', dueDate: '2026-09-30', factDate: '2026-09-28', stage: 'Закрыт',
    status: 'Закрыт', owner: 'Лев Вишневский', penaltyPercent: 0.1, risk: 'Низкий',
    nextAction: 'Архивировать',
  },
  {
    id: 'DOG-2026-007', number: '50-Ж/26', counterparty: 'АО «Волжский терминал»', role: 'Заказчик',
    subject: 'Замена автоматики конвейера', type: 'Договор', amount: 1_560_000,
    startDate: '2026-10-01', dueDate: '2026-12-20', stage: 'Исполнение', status: 'В работе',
    owner: 'Зоя Ольхина', penaltyPercent: 0.1, risk: 'Низкий', nextAction: 'Сверить план работ',
  },
  {
    id: 'DOG-2026-008', number: '51-З/26', counterparty: 'ООО «Альтаир Сервис»', role: 'Поставщик',
    subject: 'Поставка кабельной продукции', type: 'Счёт', amount: 460_000,
    startDate: '2026-10-15', dueDate: '2026-12-03', stage: 'Исполнение', status: 'В работе',
    owner: 'Никита Лиственный', penaltyPercent: 0.05, risk: 'Средний', nextAction: 'Подтвердить отгрузку',
  },
  {
    id: 'DOG-2026-009', number: '52-И/26', counterparty: 'АО «Гранит Энерго»', role: 'Подрядчик',
    subject: 'Диагностика насосной станции', type: 'Договор', amount: 585_000,
    startDate: '2026-08-20', dueDate: '2026-11-10', factDate: '2026-11-08', stage: 'Приёмка',
    status: 'Закрыт', owner: 'Мария Туманова', penaltyPercent: 0.1, risk: 'Низкий',
    nextAction: 'Архивировать',
  },
  {
    id: 'DOG-2026-010', number: '53-К/26', counterparty: 'ООО «Северная логистика»', role: 'Заказчик',
    subject: 'Обновление склада', type: 'Договор', amount: 310_000,
    startDate: '2026-03-01', dueDate: '2026-08-31', factDate: '2026-08-30', stage: 'Закрыт',
    status: 'Закрыт', owner: 'Илья Берестов', penaltyPercent: 0.1, risk: 'Низкий',
    nextAction: 'Архивировать',
  },
  {
    id: 'DOG-2026-011', number: '54-Л/26', counterparty: 'АО «Контур Прибор»', role: 'Заказчик',
    subject: 'Поставка и пусконаладка резервного щита', type: 'Договор', amount: 3_150_000,
    startDate: '2026-09-15', dueDate: '2027-01-15', stage: 'Подготовка', status: 'В работе',
    owner: 'Алина Ветрова', penaltyPercent: 0.1, risk: 'Низкий', nextAction: 'Согласовать спецификацию',
  },
  {
    id: 'DOG-2026-012', number: '55-М/26', counterparty: 'ООО «Новый причал»', role: 'Партнёр',
    subject: 'Продление лицензии на ПО', type: 'Лицензия', amount: 240_000,
    startDate: '2026-11-01', dueDate: '2026-11-25', stage: 'Согласование', status: 'Просрочен',
    owner: 'Мирон Соснов', comment: 'Ждём счёт', penaltyPercent: 0.2, risk: 'Высокий',
    nextAction: 'Получить счёт',
  },
];

export const contracts: Contract[] = rawContracts.map(contract => {
  const overdueDays = contract.status === 'Закрыт' || contract.status === 'Расторгнут'
    ? 0 : Math.max(0, diffDays(TODAY, contract.dueDate));
  return {
    ...contract,
    overdueDays,
    penaltyAmount: overdueDays ? Math.round(contract.amount * contract.penaltyPercent / 100 * overdueDays) : 0,
  };
});

const categories = ['Оплата по договору', 'Закупка материалов', 'Зарплата', 'Налоги', 'Аренда', 'Монтажные работы'];
const months = ['2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01'];

export const payments: Payment[] = [
  ...contracts.flatMap((contract, index) => {
    const base = months[index % months.length];
    const incoming: Payment = {
      id: `PAY-${String(index * 3 + 1).padStart(3, '0')}`,
      date: addDays(base, 5 + (index % 10)),
      direction: 'Приход',
      category: 'Оплата по договору',
      counterparty: contract.counterparty,
      contractId: contract.id,
      amount: Math.round(contract.amount * 0.28),
      status: index === 4 || index === 11 ? 'План' : 'Факт',
      account: 'Расчётный счёт',
      method: 'Банковский перевод',
      dueDate: addDays(base, 10 + (index % 10)),
      factDate: index === 4 || index === 11 ? undefined : addDays(base, 5 + (index % 10)),
      comment: index === 4 || index === 11 ? 'Ожидаем поступление' : '',
    };
    const outgoing: Payment = {
      id: `PAY-${String(index * 3 + 2).padStart(3, '0')}`,
      date: addDays(base, 12 + (index % 12)),
      direction: 'Расход',
      category: categories[(index + 1) % categories.length],
      counterparty: index % 2 ? 'ВолгаКомплект' : 'Контакт-Поставка',
      contractId: contract.id,
      amount: Math.round(contract.amount * 0.28 * (0.52 + (index % 4) * 0.06)),
      status: 'Факт',
      account: index % 3 === 0 ? 'Касса' : 'Расчётный счёт',
      method: index % 3 === 0 ? 'Наличные' : 'Банковский перевод',
      dueDate: addDays(base, 12 + (index % 12)),
      factDate: addDays(base, 12 + (index % 12)),
      comment: '',
    };
    return [incoming, outgoing];
  }),
  // Planned payments that create a cash gap in the next 30 days.
  ...['2026-12-05', '2026-12-09', '2026-12-15', '2026-12-22', '2026-12-28'].map((date, index) => ({
    id: `PAY-PLAN-${index + 1}`,
    date,
    direction: 'Расход' as const,
    category: index === 0 ? 'Зарплата' : index === 1 ? 'Налоги' : 'Закупка материалов',
    counterparty: index === 1 ? 'ФНС' : index === 0 ? 'Сотрудники' : 'ВолгаКомплект',
    contractId: contracts[index % contracts.length].id,
    amount: [620_000, 310_000, 180_000, 95_000, 240_000][index],
    status: 'План' as const,
    account: 'Расчётный счёт',
    method: 'Банковский перевод',
    dueDate: date,
    comment: 'Плановый платёж',
  })),
];

export const financeSeries: FinancePoint[] = months.map(month => {
  const start = Date.parse(month);
  const end = new Date(start);
  end.setMonth(end.getMonth() + 1);
  const inMonth = payments.filter(payment => {
    const time = Date.parse(payment.date);
    return time >= start && time < end.getTime();
  });
  const incoming = inMonth.filter(p => p.direction === 'Приход').reduce((sum, p) => sum + p.amount, 0);
  const outgoing = inMonth.filter(p => p.direction === 'Расход').reduce((sum, p) => sum + p.amount, 0);
  return {
    month: new Date(start).toLocaleDateString('ru-RU', { month: 'short' }),
    incoming,
    outgoing,
    net: incoming - outgoing,
  };
});

const peopleSeed = [
  ['Алина Ветрова', 'Служба эксплуатации', 'Специалист по эксплуатации'],
  ['Мирон Соснов', 'Служба эксплуатации', 'Специалист по оборудованию'],
  ['Кира Ясенева', 'Производственный участок', 'Мастер участка'],
  ['Роман Камышев', 'Операционный отдел', 'Старший специалист'],
  ['Дина Рябинова', 'Производственный участок', 'Специалист по охране труда'],
  ['Лев Вишневский', 'Операционный отдел', 'Координатор работ'],
  ['Зоя Ольхина', 'Контроль качества', 'Специалист по качеству'],
  ['Никита Лиственный', 'Контроль качества', 'Оператор участка'],
  ['Мария Туманова', 'Служба эксплуатации', 'Специалист по обслуживанию'],
  ['Илья Берестов', 'Логистика', 'Координатор смены'],
];

const docTypes = ['Медосмотр', 'Охрана труда', 'Пожарная безопасность', 'Проф. допуск', 'Спецтехника'];
const docOffsets = [
  [-25, 180, 18, -8, 95],
  [210, 12, -16, 240, 20],
  [60, 330, 150, 45, -3],
  [400, 28, 90, 12, 210],
  [15, -40, 300, 65, 120],
  [180, 90, 24, 330, 45],
  [-12, 200, 75, 18, 280],
  [90, 15, 260, 40, 160],
  [36, 300, 12, 210, 85],
  [240, 60, 20, 150, 330],
];

export const employees: Employee[] = peopleSeed.map(([name, department, position], index) => {
  const documents: EmployeeDocument[] = docTypes.map((type, docIndex) => {
    const offset = docOffsets[index][docIndex];
    const missing = offset === null || (index === 1 && docIndex === 3) || (index === 6 && docIndex === 0);
    if (missing) return { type, status: 'missing' };
    const expiresAt = addDays(TODAY, offset);
    const daysLeft = diffDays(expiresAt, TODAY);
    return {
      type,
      number: `ДОК-${String(index + 1).padStart(2, '0')}-${docIndex + 1}`,
      expiresAt,
      status: daysLeft < 0 ? 'expired' : daysLeft <= 30 ? 'expiring' : 'ok',
    };
  });
  return {
    id: `EMP-${String(index + 1).padStart(3, '0')}`,
    name,
    department,
    position,
    hiredAt: addDays(TODAY, -420 - index * 70),
    documents,
    owner: 'Дина Рябинова',
  };
});

const taskTitles = [
  'Согласовать новый график', 'Получить подтверждение заказчика', 'Проверить готовность работ',
  'Запросить акт КС-2', 'Сверить план работ', 'Подтвердить отгрузку', 'Получить счёт',
  'Согласовать спецификацию', 'Проверить документы по объекту', 'Подготовить претензию',
  'Сверить оплату с бухгалтерией', 'Проверить срок гарантии',
];

export const tasks: Task[] = contracts.flatMap((contract, index) => {
  const count = index % 3 === 0 ? 3 : 2;
  return Array.from({ length: count }, (_, part) => {
    const offset = (index * 5 + part * 7) % 40 - 18;
    const status: Task['status'] = offset < 0
      ? (part === 0 ? 'Просрочено' : 'В работе')
      : part === 1 && index % 4 === 0 ? 'Закрыто' : 'Открыто';
    return {
      id: `TASK-${String(index + 1).padStart(2, '0')}-${part + 1}`,
      title: `${taskTitles[(index + part) % taskTitles.length]} · ${contract.subject}`,
      object: contract.subject,
      contractId: contract.id,
      owner: contract.owner,
      role: ['Руководитель', 'Менеджер', 'Юрист', 'Снабженец', 'Бухгалтер', 'Инженер'][(index + part) % 6],
      createdAt: addDays(TODAY, -30 - part * 3),
      dueDate: addDays(TODAY, offset),
      priority: offset <= 3 ? 'Высокий' : offset <= 10 ? 'Средний' : 'Низкий',
      status,
      closedAt: status === 'Закрыто' ? addDays(TODAY, -2) : undefined,
      result: status === 'Закрыто' ? 'Выполнено' : undefined,
      riskAmount: status === 'Просрочено' ? Math.round(contract.amount * 0.02) : 0,
    };
  });
});

export const calendar: CalendarItem[] = [
  ...contracts.filter(c => c.status !== 'Закрыт' && c.status !== 'Расторгнут').map(contract => ({
    id: `CAL-${contract.id}`,
    date: contract.dueDate,
    type: 'Договор' as const,
    title: contract.subject,
    counterparty: contract.counterparty,
    amount: contract.amount,
    owner: contract.owner,
    status: contract.status,
    source: 'Договоры',
  })),
  ...employees.flatMap(employee => employee.documents
    .filter(document => document.expiresAt && document.status !== 'ok')
    .map(document => ({
      id: `CAL-${employee.id}-${document.type}`,
      date: document.expiresAt!,
      type: 'Документ' as const,
      title: `${document.type} · ${employee.name}`,
      owner: employee.owner,
      status: document.status === 'expired' ? 'Просрочен' : 'Истекает',
      source: 'Люди и допуски',
    }))),
  ...tasks.filter(task => task.status !== 'Закрыто').map(task => ({
    id: `CAL-${task.id}`,
    date: task.dueDate,
    type: 'Поручение' as const,
    title: task.title,
    owner: task.owner,
    status: task.status,
    source: 'Поручения',
  })),
  ...payments.filter(payment => payment.status === 'План').map(payment => ({
    id: `CAL-${payment.id}`,
    date: payment.dueDate ?? payment.date,
    type: 'Платёж' as const,
    title: `${payment.category} · ${payment.counterparty}`,
    counterparty: payment.counterparty,
    amount: payment.amount,
    status: 'Запланирован',
    source: 'Движение денег',
  })),
].sort((a, b) => a.date.localeCompare(b.date));

export const sources: SourceQuality[] = [
  {
    name: '01. Договоры и обязательства', status: 'Подключено', rows: contracts.length, filled: 96,
    errors: [], updatedAt: UPDATED_AT,
  },
  {
    name: '02. Движение денег', status: 'Подключено', rows: payments.length, filled: 92,
    errors: ['PAY-PLAN-3: не заполнен контрагент'], updatedAt: UPDATED_AT,
  },
  {
    name: '03. Люди и допуски', status: 'Подключено', rows: employees.length, filled: 88,
    errors: ['EMP-002: отсутствует проф. допуск'], updatedAt: UPDATED_AT,
  },
  {
    name: '04. Поручения и сроки', status: 'Проверка', rows: tasks.length, filled: 90,
    errors: ['TASK-07-2: не назначен ответственный'], updatedAt: UPDATED_AT,
  },
];

export const overview = (() => {
  const critical = contracts.filter(c => c.status === 'Просрочен');
  const warning = contracts.filter(c => c.status === 'В работе' && diffDays(c.dueDate, TODAY) >= 0 && diffDays(c.dueDate, TODAY) <= 7);
  const penalties = contracts.reduce((sum, c) => sum + c.penaltyAmount, 0);
  const docsExpired = employees.flatMap(e => e.documents).filter(d => d.status === 'expired').length;
  const docsExpiring = employees.flatMap(e => e.documents).filter(d => d.status === 'expiring').length;
  const docsMissing = employees.flatMap(e => e.documents).filter(d => d.status === 'missing').length;
  const receivablesOverdue = payments
    .filter(p => p.direction === 'Приход' && p.status === 'План' && (p.dueDate ?? p.date) < TODAY)
    .reduce((sum, p) => sum + p.amount, 0);
  const plannedOutgoing = payments
    .filter(p => p.direction === 'Расход' && p.status === 'План' && (p.dueDate ?? p.date) >= TODAY && (p.dueDate ?? p.date) <= addDays(TODAY, 30))
    .reduce((sum, p) => sum + p.amount, 0);
  const plannedIncoming = payments
    .filter(p => p.direction === 'Приход' && p.status === 'План' && (p.dueDate ?? p.date) >= TODAY && (p.dueDate ?? p.date) <= addDays(TODAY, 30))
    .reduce((sum, p) => sum + p.amount, 0);
  const cashGap = Math.max(0, plannedOutgoing - plannedIncoming);
  const docRisk = (docsExpired + docsMissing) * 50_000;
  const totalAtRisk = critical.reduce((sum, c) => sum + c.penaltyAmount, 0) + receivablesOverdue + cashGap + docRisk;
  const currentMonth = financeSeries[financeSeries.length - 1];
  return {
    critical: { count: critical.length, amount: critical.reduce((sum, c) => sum + c.amount, 0) },
    warning: { count: warning.length, amount: warning.reduce((sum, c) => sum + c.amount, 0) },
    penalties,
    documents: { expired: docsExpired, expiring: docsExpiring, missing: docsMissing },
    moneyAtRisk: { total: totalAtRisk, cashGap, receivablesOverdue, penalties, documents: docRisk },
    finance: currentMonth,
  };
})();

export const topObligations = contracts
  .filter(c => c.status === 'Просрочен' || (c.status === 'В работе' && diffDays(c.dueDate, TODAY) <= 7))
  .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  .slice(0, 5);

export const actions = [
  { title: 'Согласовать новый график по «Модернизация зоны приёмки»', detail: 'Просрочка 12 дней · Алина Ветрова', href: '#contracts' },
  { title: 'Запросить акт по «Поверка приборов узла учёта»', detail: 'Просрочка 2 дня · Дина Рябинова', href: '#contracts' },
  { title: 'Проверить 4 документа сотрудников', detail: '2 просрочены, 2 отсутствуют', href: '#people' },
];
