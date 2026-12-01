export type Severity = 'critical' | 'warning' | 'info' | 'ok';
export type DocumentStatus = 'ok' | 'expiring' | 'expired' | 'missing';

export interface Contract {
  id: string;
  number: string;
  counterparty: string;
  role: string;
  subject: string;
  type: string;
  amount: number;
  startDate: string;
  dueDate: string;
  factDate?: string;
  overdueDays: number;
  stage: string;
  status: 'В работе' | 'Просрочен' | 'Закрыт' | 'Расторгнут';
  owner: string;
  document?: string;
  comment?: string;
  penaltyPercent: number;
  penaltyAmount: number;
  risk: 'Низкий' | 'Средний' | 'Высокий';
  nextAction: string;
}

export interface Payment {
  id: string;
  date: string;
  direction: 'Приход' | 'Расход';
  category: string;
  counterparty: string;
  contractId: string;
  amount: number;
  status: 'План' | 'Факт';
  account: string;
  method: string;
  dueDate?: string;
  factDate?: string;
  comment?: string;
}

export interface EmployeeDocument {
  type: string;
  number?: string;
  expiresAt?: string;
  status: DocumentStatus;
}

export interface Employee {
  id: string;
  name: string;
  department: string;
  position: string;
  hiredAt: string;
  documents: EmployeeDocument[];
  owner: string;
  comment?: string;
}

export interface Task {
  id: string;
  title: string;
  object: string;
  contractId: string;
  owner: string;
  role: string;
  createdAt: string;
  dueDate: string;
  priority: 'Высокий' | 'Средний' | 'Низкий';
  status: 'Открыто' | 'В работе' | 'Просрочено' | 'Закрыто';
  closedAt?: string;
  result?: string;
  riskAmount: number;
}

export interface CalendarItem {
  id: string;
  date: string;
  type: 'Договор' | 'Документ' | 'Поручение' | 'Платёж';
  title: string;
  counterparty?: string;
  amount?: number;
  owner?: string;
  status: string;
  source: string;
}

export interface SourceQuality {
  name: string;
  status: 'Подключено' | 'Ошибка' | 'Проверка';
  rows: number;
  filled: number;
  errors: string[];
  updatedAt?: string;
}

export interface FinancePoint {
  month: string;
  incoming: number;
  outgoing: number;
  net: number;
}

export interface Overview {
  critical: { count: number; amount: number };
  warning: { count: number; amount: number };
  penalties: number;
  documents: { expired: number; expiring: number; missing: number };
  moneyAtRisk: { total: number; cashGap: number; receivablesOverdue: number; penalties: number; documents: number };
  finance: FinancePoint;
}

export interface OverviewAction {
  title: string;
  detail: string;
  href: string;
}
