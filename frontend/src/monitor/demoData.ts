import type {
  CalendarItem, Contract, Employee, FinancePoint, Overview, OverviewAction, Payment, SourceQuality, Task,
} from './types';
import { raw } from './sheetData';

export const TODAY: string = raw.today;
export const COMPANY: string = raw.company;
export const UPDATED_AT: string = raw.updatedAt;

export const contracts = raw.contracts as unknown as Contract[];
export const payments = raw.payments as unknown as Payment[];
export const employees = raw.employees as unknown as Employee[];
export const tasks = raw.tasks as unknown as Task[];
export const financeSeries = raw.financeSeries as unknown as FinancePoint[];
export const calendar = raw.calendar as unknown as CalendarItem[];
export const sources = raw.sources as unknown as SourceQuality[];
export const overview = raw.overview as unknown as Overview;
export const topObligations = raw.topObligations as unknown as Contract[];
export const actions = raw.actions as unknown as OverviewAction[];
