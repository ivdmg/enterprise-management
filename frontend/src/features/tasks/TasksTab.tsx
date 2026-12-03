import { NewTaskModal } from './TaskForm';
import { TaskDeliveryBadges, TaskDeliveryIcons } from './TaskDeliveryBadges';
import { WorkspacePageSearch, type RenderWorkspaceHeader } from '@/components/WorkspacePageHeader';
import { DataLoading } from '@/components/DataLoading';
import { FloatingMenu } from '@/components/FloatingMenu';
import { useState, useEffect, useMemo } from 'react';
import {
  Flame,
  Clock,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  User,
  Search,
  FileSpreadsheet,
  CheckCircle2,
  Building2,
  RotateCcw,
  Check,
  Download,
  AlertTriangle,
  ArrowRight,
} from 'lucide-react';
import { Card } from '@/components/Card';
import { Badge } from '@/components/Badge';
import { Select } from '@/components/Select';
import { Modal } from '@/components/Modal';
import { apiClient } from '@/api/client';
import { useRole } from '@/context/RoleContext';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { formatDate, formatCurrency } from '@/utils/format';
import type { TaskItem, TaskWorkflowStatus } from '@/types';
import { ENTERPRISE_ROLES } from '@/types/roles';

type QuickFilter = 'all' | 'my' | 'urgent' | 'accounting';

const STATUS_LABELS: Record<TaskWorkflowStatus, string> = {
  pending: 'В работе',
  in_progress: 'В работе',
  transferred_to_manager: 'В работе',
  approved_closed: 'Выполнено',
  overdue: 'Просрочено',
};

const ACTIVE_REFRESH_MS = 5_000;
const IDLE_REFRESH_MS = 15_000;
const WORKFLOW_OPTIONS: TaskWorkflowStatus[] = ['in_progress', 'approved_closed', 'overdue'];

function hasSheet(task: TaskItem) {
  return Boolean(task.sheet_managed || task.sheet_delivery_status);
}

export function TasksTab({ renderHeader, canEdit, noticeRecord }: { renderHeader?: RenderWorkspaceHeader; canEdit?: boolean; noticeRecord?: string } = {}) {
  const { activeRole, currentRoleDef } = useRole();
  const { user } = useAuth();
  const canCreate = canEdit ?? (user?.role === 'manager' || user?.role === 'admin');
  const { showToast } = useToast();

  const [sheetSource, setSheetSource] = useState<string | null>(null);
  const [focusedTask, setFocusedTask] = useState(noticeRecord);
  useEffect(() => setFocusedTask(noticeRecord), [noticeRecord]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeDropdownId, setActiveDropdownId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [taskLoadError, setTaskLoadError] = useState(false);

  // Mobile Accordion state: set of expanded task IDs (FE-5.2)
  const [expandedTaskIds, setExpandedTaskIds] = useState<Set<string>>(new Set());

  // ConfirmModal state for task workflow status change (FE-5.1)
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    task: TaskItem;
    targetStatus: TaskWorkflowStatus;
  } | null>(null);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as HTMLElement;
      if (!target.closest('.tasks-status-dropdown-container')) {
        setActiveDropdownId(null);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (updatingId || creating) return;

    let timer: number | undefined;
    let request: AbortController | undefined;
    let stopped = false;
    let retryDelay = IDLE_REFRESH_MS;

    async function refreshTasks() {
      window.clearTimeout(timer);
      if (stopped || document.hidden || request) return;
      const controller = new AbortController();
      request = controller;
      let nextDelay = IDLE_REFRESH_MS;
      try {
        const items = await apiClient.getTasks({ taskId: focusedTask }, { fresh: true, signal: controller.signal });
        if (stopped || controller.signal.aborted) return;
        setTasks(items);
        setTaskLoadError(false);
        retryDelay = IDLE_REFRESH_MS;
        if (items.some(item => item.telegram_delivery_status === 'pending' || item.sheet_delivery_status === 'pending')) {
          nextDelay = ACTIVE_REFRESH_MS;
        }
      } catch {
        if (stopped || controller.signal.aborted) return;
        setTaskLoadError(true);
        nextDelay = retryDelay;
        retryDelay = Math.min(60_000, retryDelay * 2);
      } finally {
        if (request === controller) request = undefined;
        if (!stopped && !controller.signal.aborted) {
          setLoading(false);
          if (!document.hidden) timer = window.setTimeout(refreshTasks, nextDelay);
        }
      }
    }

    function handleVisibility() {
      if (!document.hidden) void refreshTasks();
      else {
        window.clearTimeout(timer);
        request?.abort();
        request = undefined;
      }
    }

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', refreshTasks);
    void refreshTasks();
    return () => {
      stopped = true;
      request?.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', refreshTasks);
    };
  }, [updatingId, creating, focusedTask]);

  useEffect(() => {
    const controller = new AbortController();
    void apiClient.getTaskSheetSource(controller.signal).then(result => {
      if (!controller.signal.aborted) setSheetSource(result.url);
    }).catch(() => undefined);
    return () => controller.abort();
  }, []);

  // Request status change (opens ConfirmModal)
  const requestStatusChange = (task: TaskItem, newStatus: TaskWorkflowStatus) => {
    if (canEdit === false || task.synthetic || updatingId !== null ||
        (task.status === newStatus && task.sheet_delivery_status !== 'failed')) {
      setActiveDropdownId(null);
      return;
    }
    setActiveDropdownId(null);
    setPendingStatusChange({ task, targetStatus: newStatus });
  };

  // Confirmed status change in modal
  const handleConfirmStatusChange = async () => {
    if (!pendingStatusChange) return;
    const { task, targetStatus } = pendingStatusChange;
    const taskId = task.id;

    setUpdatingId(taskId);
    setPendingStatusChange(null);
    try {
      const result = await apiClient.updateTaskStatus(taskId, targetStatus);
      const sheet = hasSheet(task);
      setTasks((prev) => prev.map((item) => item.id === taskId ? {
        ...item,
        status: result.status,
        sheet_delivery_status: sheet ? 'pending' : item.sheet_delivery_status,
      } : item));
      showToast(sheet ? 'Статус сохранён. Обновление Google Таблицы в очереди.' : 'Статус задачи обновлён', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Ошибка при обновлении статуса задачи', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  // Toggle mobile accordion card
  const toggleTaskExpand = (id: string) => {
    setExpandedTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Manager action for accounting task
  const handleMarkDeliveredToCustomer = async (taskId: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (task) {
      requestStatusChange(task, 'approved_closed');
    }
  };

  // Options for custom Role Select (FE-5.1)
  const roleSelectOptions = useMemo(() => {
    return [
      { value: 'all', label: 'Все 9 ролей предприятия' },
      ...ENTERPRISE_ROLES.map((r) => ({ value: r.id, label: r.name })),
    ];
  }, []);

  // Filtered task items
  const filteredTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (focusedTask) return task.id === focusedTask;
      // Quick filter
      if (quickFilter === 'my') {
        if (task.responsible_role !== activeRole) return false;
      } else if (quickFilter === 'urgent') {
        const isUrgent =
          (task.days_remaining !== undefined && task.days_remaining <= 5) ||
          task.is_urgent;
        if (!isUrgent) return false;
      } else if (quickFilter === 'accounting') {
        if (task.source !== 'accounting') return false;
      }

      // Role filter
      if (roleFilter !== 'all') {
        if (task.responsible_role !== roleFilter) return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const inTitle = task.task_title.toLowerCase().includes(q);
        const inDesc = task.description?.toLowerCase().includes(q) || false;
        const inContract = task.related_contract?.toLowerCase().includes(q) || false;
        const inPerson = task.responsible_person?.toLowerCase().includes(q) || false;
        if (!inTitle && !inDesc && !inContract && !inPerson) return false;
      }

      return true;
    });
  }, [tasks, quickFilter, roleFilter, searchQuery, activeRole, focusedTask]);

  // Statistics
  const totalCount = tasks.length;
  const myCount = tasks.filter((t) => t.responsible_role === activeRole).length;
  const urgentCount = tasks.filter(
    (t) => (t.days_remaining !== undefined && t.days_remaining <= 5) || t.is_urgent
  ).length;
  const accountingCount = tasks.filter((t) => t.source === 'accounting').length;
  const accountingPendingTasks = tasks.filter(
    (t) => t.source === 'accounting' && t.status === 'transferred_to_manager'
  );

  const currentStatus = pendingStatusChange && (
    tasks.find(task => task.id === pendingStatusChange.task.id)?.status ?? pendingStatusChange.task.status
  );

  if (loading) {
    return (
      <>
        {renderHeader?.()}
        <DataLoading className="py-20" />
      </>
    );
  }


  return (
    <div className="space-y-4" id="tasks-tab-section">
      {taskLoadError && <p className="workspace-warning" role="alert">Не удалось загрузить задачи.</p>}
      {renderHeader?.(canCreate && <button type="button" className="workspace-sheet-link"
        disabled={loading} onClick={() => setCreating(true)}>Новое поручение</button>, {
        source: sheetSource ?? undefined,
        sourceLabel: "Открыть таблицу поручений",
        count: filteredTasks.length,
        filters: <>
          <Select ariaLabel="Быстрый фильтр задач" value={quickFilter} onChange={value => setQuickFilter(value as QuickFilter)} options={[
            { value: 'all', label: `Все задачи (${totalCount})` },
            { value: 'my', label: `Мои задачи · ${currentRoleDef.shortName} (${myCount})` },
            { value: 'urgent', label: `Горящие (${urgentCount})` },
            { value: 'accounting', label: `Бухгалтерия (${accountingCount})` },
          ]} />
          <Select ariaLabel="Роль исполнителя" options={roleSelectOptions} value={roleFilter} onChange={setRoleFilter} />
        </>,
        search: <WorkspacePageSearch label="Поиск по задачам" value={searchQuery} onChange={setSearchQuery} />,
      }, <>
        <span className="engineer-updated">Всего задач · {totalCount}</span>
        {tasks.some(task => task.synthetic) && <span className="workspace-synthetic-label">Синтетические данные</span>}
      </>)}
      {focusedTask && <button type="button" className="workspace-link" onClick={() => setFocusedTask(undefined)}>Показать все поручения</button>}
      {creating && <NewTaskModal onClose={() => setCreating(false)} onCreated={task => {
        setTasks(items => [task, ...items]);
        setQuickFilter('all');
        setRoleFilter('all');
        setSearchQuery('');
        setCreating(false);
      }} />}

      {/* Accounting Pending Alert Box */}
      {accountingPendingTasks.length > 0 && (
        <div className="bg-[var(--card-bg)] border border-[var(--card-border)] rounded-2xl p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-amber-100 text-amber-700 dark:text-amber-400 shrink-0">
                <FileSpreadsheet className="h-4.5 w-4.5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200 leading-snug">
                    Требуется согласование отчетов с заказчиком
                  </h3>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-200 dark:bg-amber-900 text-amber-900 dark:text-amber-200 shrink-0">
                    {accountingPendingTasks.length} новых
                  </span>
                </div>
                <p className="text-xs text-amber-800/80 dark:text-amber-300/80">
                  Бухгалтерия загрузила отчеты по взаиморасчетам. Требуется согласование с заказчиком по объекту.
                </p>
              </div>
            </div>

            {activeRole === 'manager' && (
              <span className="text-[11px] font-semibold text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-900 px-2.5 py-1 rounded-xl shrink-0">
                Ваша зона ответственности (Менеджер)
              </span>
            )}
          </div>

          {/* List of pending accounting documents (border removed) */}
          <div className="space-y-2 pt-1">
            {accountingPendingTasks.map((t) => (
              <div
                key={t.id}
                className="bg-[var(--card-bg)] rounded-xl border-0 shadow-xs p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-[var(--text-main)]">
                      {t.task_title}
                    </span>
                    {t.related_contract && (
                      <span className="text-[11px] font-mono text-[var(--text-sub)] bg-[var(--card-subtle)] px-1.5 py-0.5 rounded border border-[var(--card-border)]">
                        {t.related_contract}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-sub)] line-clamp-2">
                    {t.description}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
                    <Clock className="h-3 w-3" />
                    <span>
                      Срок согласования: <strong className="text-[var(--text-main)]">{formatDate(t.due_date)}</strong>
                    </span>
                    {t.responsible_person && <span>· Ответственный: {t.responsible_person}</span>}
                  </p>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 shrink-0">
                  {t.google_drive_link && (
                    <a
                      href={t.google_drive_link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[var(--card-subtle)] hover:bg-[var(--card-border)] text-[var(--text-main)] text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer border border-[var(--card-border)]"
                      title="Открыть и скачать файл из Google Диска"
                    >
                      <Download className="h-3.5 w-3.5 text-[var(--text-sub)]" />
                      <span>Скачать файл</span>
                      <ExternalLink className="h-3 w-3 text-[var(--text-muted)]" />
                    </a>
                  )}

                  <button
                    type="button"
                    disabled={canEdit === false}
                    onClick={() => handleMarkDeliveredToCustomer(t.id)}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs cursor-pointer"
                    id={`delivered-btn-${t.id}`}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Отметить: Передано заказчику</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}



      {/* Task List / Smart Register Table */}
      <Card padding="none" className="workspace-table-card">
        {filteredTasks.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <CheckCircle2 className="h-8 w-8 text-[var(--text-muted)] mx-auto" />
            <p className="text-sm font-semibold text-[var(--text-main)]">
              Задач по выбранным фильтрам не найдено
            </p>
            <p className="text-xs text-[var(--text-sub)]">
              Попробуйте сбросить фильтры или изменить поисковый запрос
            </p>
            <button
              type="button"
              onClick={() => {
                setQuickFilter('all');
                setRoleFilter('all');
                setSearchQuery('');
              }}
              className="mt-2 px-3 py-1.5 rounded-xl border border-[var(--card-border)] bg-[var(--card-subtle)] text-xs text-[var(--text-main)] font-medium hover:bg-[var(--card-bg)] transition-colors cursor-pointer"
            >
              Сбросить фильтры
            </button>
          </div>
        ) : (
          <>
            {/* ============================================================ */}
            {/* DESKTOP TABLE VIEW (>= 768px): Zebra striping & contrast (FE-1.5) */}
            {/* Proportions: Задача 30%, Объект 18%, Ответственный 14%, Срок/Штраф 14%, Статус 16%, Документ 8% */}
            {/* ============================================================ */}
            <div className="hidden md:block overflow-x-hidden">
              <table className="w-full text-sm table-fixed" id="tasks-desktop-table">
                <thead>
                  <tr className="bg-[var(--card-subtle)] border-b border-[var(--card-border)] text-xs text-[var(--text-sub)] uppercase font-semibold">
                    <th className="text-left px-3 py-3 w-[27%]">Задача</th>
                    <th className="text-left px-3 py-3 w-[18%]">Объект / Договор</th>
                    <th className="text-left px-3 py-3 w-[14%]">Ответственный</th>
                    <th className="text-right px-3 py-3 w-[14%]">Срок и штраф</th>
                    <th className="text-center px-3 py-3 w-[16%] min-w-[170px]">Статус</th>
                    <th className="text-center px-2 py-3 w-[11%]">Доставка</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--card-border)]">
                  {filteredTasks.map((task, idx) => {
                    const isDropdownOpen = activeDropdownId === task.id;
                    const isUrgent =
                      (task.days_remaining !== undefined && task.days_remaining <= 5) ||
                      task.is_urgent;
                    const isEven = idx % 2 === 1;

                    return (
                      <tr
                        key={task.id}
                        className={`transition-colors ${
                          isUrgent
                            ? 'bg-rose-50 dark:bg-rose-950 hover:bg-rose-50 dark:hover:bg-rose-950'
                            : isEven
                            ? 'bg-[var(--card-subtle)]/40 hover:bg-[var(--card-subtle)]/80'
                            : 'bg-[var(--card-bg)] hover:bg-[var(--card-subtle)]/60'
                        }`}
                      >
                        {/* Task Title (30%) */}
                        <td className="px-3 py-3.5 align-middle">
                          <div className="space-y-0.5 min-w-0">
                            <p className="font-semibold text-[var(--text-main)] text-sm leading-snug line-clamp-2" title={task.task_title}>
                              {task.task_title}
                            </p>
                            {task.synthetic && <span className="workspace-synthetic-label">Демо</span>}
                            {task.description && (
                              <p className="text-xs text-[var(--text-sub)] line-clamp-1 truncate" title={task.description}>
                                {task.description}
                              </p>
                            )}
                          </div>
                        </td>

                        {/* Contract / Project (18%) */}
                        <td className="px-3 py-3.5 align-middle text-xs">
                          {task.related_contract ? (
                            <span className="font-mono text-[var(--text-main)] font-medium truncate block" title={task.related_contract}>
                              {task.related_contract}
                            </span>
                          ) : (
                            <span className="text-[var(--text-muted)]">—</span>
                          )}
                        </td>

                        {/* Responsible (14%) */}
                        <td className="px-3 py-3.5 align-middle text-xs">
                          <span className="font-medium text-[var(--text-main)] truncate block" title={task.responsible_person || '—'}>
                            {task.responsible_person || '—'}
                          </span>
                        </td>

                        {/* Due Date & Penalties (14%) */}
                        <td className="px-3 py-3.5 align-middle text-right text-xs whitespace-nowrap">
                          <p className="font-medium text-[var(--text-main)]">
                            {formatDate(task.due_date)}
                          </p>
                          {task.estimated_penalty_amount && task.estimated_penalty_amount > 0 ? (
                            <span className="font-mono font-bold text-rose-600 dark:text-rose-400 block mt-0.5 text-[11px]">
                              Штраф: {formatCurrency(task.estimated_penalty_amount)}
                            </span>
                          ) : task.days_remaining !== undefined ? (
                            <span
                              className={`text-[11px] font-semibold block mt-0.5 ${
                                task.days_remaining <= 2
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : task.days_remaining <= 5
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {task.days_remaining < 0
                                ? `-${Math.abs(task.days_remaining)} дн.`
                                : task.days_remaining === 0
                                ? 'Сегодня'
                                : `${task.days_remaining} дн.`}
                            </span>
                          ) : null}
                        </td>

                        {/* Status Dropdown with ConfirmModal Protection (16%) (FE-1.5) */}
                        <td className="px-3 py-3.5 align-middle text-center">
                          <div className="relative inline-block w-full max-w-[170px] text-left tasks-status-dropdown-container">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveDropdownId(isDropdownOpen ? null : task.id);
                              }}
                              disabled={canEdit === false || task.synthetic || updatingId !== null}
                              className="task-status-chip task-status-trigger" data-status={task.status}
                              aria-expanded={isDropdownOpen} aria-haspopup="true"
                            >
                              <span>{STATUS_LABELS[task.status]}</span>
                              {!task.synthetic && canEdit !== false && <ChevronDown size={14} className={isDropdownOpen ? "rotate-180" : ""} aria-hidden="true" />}
                            </button>

                            {/* Dropdown Menu */}
                            {isDropdownOpen && (
                              <FloatingMenu className="py-1 text-left">
                                <p className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--card-border)]">
                                  Сменить статус:
                                </p>
                                {WORKFLOW_OPTIONS.map((status) => {
                                  const isCurrent = task.status === status;

                                  return (
                                    <button
                                      key={status}
                                      type="button"
                                      onClick={() => requestStatusChange(task, status)}
                                      className={`w-full px-3 py-2 text-xs flex items-center justify-between hover:bg-[var(--card-subtle)] transition-colors cursor-pointer ${
                                        isCurrent
                                          ? 'font-bold text-[var(--text-main)] bg-[var(--card-subtle)]'
                                          : 'text-[var(--text-sub)]'
                                      }`}
                                    >
                                      <span>{STATUS_LABELS[status]}</span>
                                      {isCurrent && (
                                        <Check className="h-3.5 w-3.5 text-[var(--text-main)] shrink-0" />
                                      )}
                                    </button>
                                  );
                                })}
                              </FloatingMenu>
                            )}
                          </div>
                        </td>

                        <td className="px-3 py-3.5 align-middle text-center"><TaskDeliveryIcons {...task} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* ============================================================ */}
            {/* MOBILE CARDS VIEW (< 768px): Accordion Cards (FE-5.2)        */}
            {/* ============================================================ */}
            <div className="md:hidden divide-y divide-[var(--card-border)]" id="smart-tasks-mobile-list">
              {filteredTasks.map((task) => {
                const isUrgent =
                  (task.days_remaining !== undefined && task.days_remaining <= 5) ||
                  task.is_urgent;
                const isExpanded = expandedTaskIds.has(task.id);

                return (
                  <div key={task.id} className="p-3.5 transition-colors">
                    {/* Collapsed Header: Tap to expand */}
                    <div
                      onClick={() => toggleTaskExpand(task.id)}
                      className="flex items-start justify-between gap-2.5 cursor-pointer select-none"
                      role="button"
                      tabIndex={0}
                    >
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-semibold text-[var(--text-main)] text-sm leading-snug line-clamp-1">
                            {task.task_title}
                          </h4>
                          {task.synthetic && <span className="workspace-synthetic-label">Демо</span>}
                        </div>
                        <p className="text-xs text-[var(--text-sub)] truncate">
                          {task.related_contract || 'Без привязки к договору'}
                        </p>
                        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                          <span>{task.responsible_person}</span>
                          <span>·</span>
                          <span>до {formatDate(task.due_date)}</span>
                        </div>
                        <TaskDeliveryBadges {...task} />
                      </div>

                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <span className="task-status-chip" data-status={task.status}><span>{STATUS_LABELS[task.status]}</span></span>
                        {isUrgent && (
                          <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60">
                            &le; {task.days_remaining} дн.
                          </span>
                        )}
                        <div className="p-0.5 text-[var(--text-muted)]">
                          {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </div>
                      </div>
                    </div>

                    {/* Expanded Accordion Body (FE-5.2) */}
                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-[var(--card-border)] space-y-3 animate-in fade-in duration-150">
                        {task.description && (
                          <p className="text-xs text-[var(--text-sub)] leading-relaxed bg-[var(--card-subtle)] p-2.5 rounded-xl border border-[var(--card-border)]">
                            {task.description}
                          </p>
                        )}

                        {/* Meta info grid */}
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="bg-[var(--card-subtle)] p-2.5 rounded-xl border border-[var(--card-border)]">
                            <span className="text-[10px] text-[var(--text-muted)] block uppercase font-medium">
                              Ответственный куратор
                            </span>
                            <span className="font-semibold text-[var(--text-main)] mt-0.5 block truncate">
                              {task.responsible_person || '—'}
                            </span>
                          </div>
                          <div className="bg-[var(--card-subtle)] p-2.5 rounded-xl border border-[var(--card-border)]">
                            <span className="text-[10px] text-[var(--text-muted)] block uppercase font-medium">
                              Срок исполнения
                            </span>
                            <span className="font-semibold text-[var(--text-main)] mt-0.5 block">
                              {formatDate(task.due_date)}
                            </span>
                            {task.days_remaining !== undefined && (
                              <span className="text-[10px] text-rose-600 dark:text-rose-400 block mt-0.5">
                                {task.days_remaining < 0
                                  ? `Просрочка ${Math.abs(task.days_remaining)} дн.`
                                  : `Осталось ${task.days_remaining} дн.`}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Document link on mobile */}


                        {/* Mobile Status Buttons with ConfirmModal Protection (FE-5.2) */}
                        {!task.synthetic && canEdit !== false && <div className="pt-2 border-t border-[var(--card-border)] space-y-1.5">
                          <span className="text-[10px] text-[var(--text-muted)] uppercase font-semibold tracking-wider">
                            Сменить статус (защита подтверждением):
                          </span>
                          <div className="grid grid-cols-3 gap-1.5">
                            {WORKFLOW_OPTIONS.map((status) => {
                              const isCurrent = task.status === status;
                              return (
                                <button
                                  key={status}
                                  type="button"
                                  disabled={updatingId !== null}
                                  onClick={() => requestStatusChange(task, status)}
                                  className={`min-h-[44px] px-2 py-1.5 rounded-xl text-[11px] font-semibold border flex items-center justify-center text-center transition-all cursor-pointer ${
                                    isCurrent
                                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-2xs border-slate-900 dark:border-slate-100'
                                      : 'border-[var(--card-border)] bg-[var(--card-subtle)] text-[var(--text-sub)] hover:text-[var(--text-main)] hover:bg-[var(--card-bg)]'
                                  }`}
                                >
                                  {STATUS_LABELS[status]}
                                </button>
                              );
                            })}
                          </div>
                        </div>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Card>

      {pendingStatusChange && currentStatus && (
        <Modal isOpen title="Изменить статус" size="sm" className="task-status-dialog"
          onClose={() => setPendingStatusChange(null)}>
          <div className="task-status-context">
            <strong>{pendingStatusChange.task.task_title}</strong>
            {pendingStatusChange.task.related_contract && <span>{pendingStatusChange.task.related_contract}</span>}
          </div>
          <p className="task-status-transition">
            <span>Сменить статус с <strong>{STATUS_LABELS[currentStatus]}</strong></span>
            <span className="task-status-transition-next"><ArrowRight size={17} aria-hidden="true" />
              <strong>{STATUS_LABELS[pendingStatusChange.targetStatus]}</strong>
            </span>
          </p>
          {hasSheet(pendingStatusChange.task) && <p className="task-status-note">Изменение также попадёт в Google Таблицу.</p>}
          <div className="task-status-actions">
            <button type="button" className="workspace-catalog-button" onClick={() => setPendingStatusChange(null)}>Отмена</button>
            <button type="button" className="workspace-sheet-link" onClick={() => void handleConfirmStatusChange()}>Сохранить статус</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
