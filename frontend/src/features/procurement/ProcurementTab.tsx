import { WorkspacePageSearch, type RenderWorkspaceHeader } from '@/components/WorkspacePageHeader';
import { DataLoading } from '@/components/DataLoading';
import { FloatingMenu } from '@/components/FloatingMenu';
import { useEffect, useState } from 'react';
import { Card } from '@/components/Card';
import { Badge } from '@/components/Badge';
import { Select } from '@/components/Select';
import { ConfirmModal } from '@/components/ConfirmModal';
import { apiClient } from '@/api/client';
import { formatCurrency, formatDate } from '@/utils/format';
import type { ProcurementItemData, ProcurementStatus } from '@/types';
import {
  ShoppingBag,
  Truck,
  CheckCircle2,
  Clock,
  CreditCard,
  Building2,
  ChevronDown,
  ArrowRight,
  Calendar,
  ChevronUp,
  FileText,
  Package,
} from 'lucide-react';

interface StatusConfig {
  id: ProcurementStatus;
  label: string;
  badgeClass: string;
  dotColor: string;
  icon: typeof ShoppingBag;
  nextStatus?: ProcurementStatus;
  nextLabel?: string;
}

const STATUS_CONFIGS: Record<ProcurementStatus, StatusConfig> = {
  invoice_pending: {
    id: 'invoice_pending',
    label: 'Счет на оплате',
    badgeClass:
      'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    dotColor: 'bg-slate-500',
    icon: Clock,
    nextStatus: 'paid',
    nextLabel: 'Отметить оплаченным',
  },
  paid: {
    id: 'paid',
    label: 'Оплачено',
    badgeClass:
      'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border-amber-200 dark:border-amber-900/50',
    dotColor: 'bg-amber-500',
    icon: CreditCard,
    nextStatus: 'in_transit',
    nextLabel: 'Отгружено (в пути)',
  },
  in_transit: {
    id: 'in_transit',
    label: 'В пути',
    badgeClass:
      'bg-neutral-50 text-neutral-700 dark:bg-neutral-950/40 dark:text-neutral-300 border-neutral-200 dark:border-neutral-900/50',
    dotColor: 'bg-neutral-500',
    icon: Truck,
    nextStatus: 'delivered',
    nextLabel: 'Принять на объекте',
  },
  delivered: {
    id: 'delivered',
    label: 'На объекте',
    badgeClass:
      'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50',
    dotColor: 'bg-emerald-500',
    icon: CheckCircle2,
  },
};

export function deliveryRiskDeadline() {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Astrakhan', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return new Date(Date.parse(today) + 7 * 86_400_000).toISOString().slice(0, 10);
}

export function hasDeliveryRisk(item: ProcurementItemData, deadline: string) {
  return item.status === 'invoice_pending' && !!item.delivery_deadline && item.delivery_deadline <= deadline;
}

export function ProcurementTab({ dueOnly = false, renderHeader }: { dueOnly?: boolean; renderHeader?: RenderWorkspaceHeader } = {}) {
  const [items, setItems] = useState<ProcurementItemData[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [deliveryRisk, setDeliveryRisk] = useState(dueOnly);
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeDropdownId, setActiveDropdownId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Mobile Accordion state: set of expanded item IDs (FE-4.2)
  const [expandedCardIds, setExpandedCardIds] = useState<Set<string>>(new Set());

  // ConfirmModal state for status changes (FE-4.3)
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    item: ProcurementItemData;
    targetStatus: ProcurementStatus;
  } | null>(null);

  const loadItems = () => {
    setLoading(true);
    apiClient
      .getProcurementItems()
      .then(setItems)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadItems();
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.procurement-status-dropdown-container')) {
        setActiveDropdownId(null);
      }
    };
    document.addEventListener('click', handleOutsideClick);
    return () => document.removeEventListener('click', handleOutsideClick);
  }, []);

  // Triggered when user selects new status in dropdown or clicks next action button
  const requestStatusChange = (item: ProcurementItemData, targetStatus: ProcurementStatus) => {
    if (item.status === targetStatus) {
      setActiveDropdownId(null);
      return;
    }
    setActiveDropdownId(null);
    setPendingStatusChange({ item, targetStatus });
  };

  // Confirmed in modal
  const handleConfirmStatusChange = async () => {
    if (!pendingStatusChange) return;
    const { item, targetStatus } = pendingStatusChange;
    const itemId = item.id;

    setUpdatingId(itemId);
    setPendingStatusChange(null);

    // Optimistic update
    setItems((prev) =>
      prev.map((i) => (i.id === itemId ? { ...i, status: targetStatus } : i))
    );

    try {
      await apiClient.updateProcurementStatus(itemId, targetStatus);
    } catch (err) {
      console.error('Failed to update procurement status:', err);
      loadItems();
    } finally {
      setUpdatingId(null);
    }
  };

  // Toggle mobile accordion card
  const toggleCardExpand = (id: string) => {
    setExpandedCardIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Distinct projects for custom Select filter (FE-4.1)
  const uniqueProjects = Array.from(new Set(items.map((i) => i.project_name)));
  const projectOptions = [
    { value: 'all', label: 'Все объекты строительства' },
    ...uniqueProjects.map((p) => ({ value: p, label: p })),
  ];

  // Filtering
  const deadline = deliveryRiskDeadline();
  const filteredItems = items.filter((item) => {
    if (deliveryRisk && !hasDeliveryRisk(item, deadline)) return false;
    if (statusFilter !== 'all' && item.status !== statusFilter) return false;
    if (projectFilter !== 'all' && item.project_name !== projectFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = item.item_name.toLowerCase().includes(q);
      const matchSupplier = item.supplier.toLowerCase().includes(q);
      const matchProject = item.project_name.toLowerCase().includes(q);
      const matchInvoice = item.invoice_number?.toLowerCase().includes(q);
      if (!matchName && !matchSupplier && !matchProject && !matchInvoice) return false;
    }
    return true;
  });

  // KPI Calculations
  const pendingCount = items.filter((i) => i.status === 'invoice_pending').length;
  const pendingSum = items
    .filter((i) => i.status === 'invoice_pending')
    .reduce((acc, i) => acc + i.invoice_amount, 0);

  const paidCount = items.filter((i) => i.status === 'paid').length;
  const paidSum = items
    .filter((i) => i.status === 'paid')
    .reduce((acc, i) => acc + i.invoice_amount, 0);

  const transitCount = items.filter((i) => i.status === 'in_transit').length;
  const deliveredCount = items.filter((i) => i.status === 'delivered').length;

  if (loading) {
    return (
      <>
        {renderHeader?.()}
        <DataLoading className="py-20" />
      </>
    );
  }

  const pendingItemStatusLabel = pendingStatusChange
    ? STATUS_CONFIGS[pendingStatusChange.item.status]?.label
    : '';
  const pendingTargetStatusLabel = pendingStatusChange
    ? STATUS_CONFIGS[pendingStatusChange.targetStatus]?.label
    : '';

  const stages = [
    { label: 'На согласовании', count: pendingCount, amount: pendingSum, icon: Clock },
    { label: 'Оплачено', count: paidCount, amount: paidSum, icon: CreditCard },
    { label: 'Логистика', count: transitCount, icon: Truck },
    { label: 'Доставлено', count: deliveredCount, icon: CheckCircle2 },
  ];
  const stageSummary = <dl className="workspace-procurement-stages">
    {stages.map(({ label, count, amount, icon: Icon }) => <div key={label}>
      <dt><Icon size={15} aria-hidden="true" />{label}</dt>
      <dd><strong>{count}</strong>{amount !== undefined && <span>{formatCurrency(amount)}</span>}</dd>
    </div>)}
  </dl>;

  return (
    <div className="space-y-4" id="procurement-tab-section">
      {renderHeader?.(deliveryRisk && <button type="button" className="workspace-catalog-button" onClick={() => setDeliveryRisk(false)}>Срок поставки до 7 дней · сбросить</button>, {
        count: filteredItems.length,
        filters: <>
          <Select ariaLabel="Объект" options={projectOptions} value={projectFilter} onChange={setProjectFilter} />
          <Select ariaLabel="Статус поставки" value={statusFilter} onChange={value => setStatusFilter(value as ProcurementStatus | 'all')}
            options={[{ value: 'all', label: 'Все статусы' }, ...(Object.keys(STATUS_CONFIGS) as ProcurementStatus[])
              .map(status => ({ value: status, label: STATUS_CONFIGS[status].label }))]} />
        </>,
        search: <WorkspacePageSearch label="Поиск по закупкам" value={searchQuery} onChange={setSearchQuery} />,
      }, stageSummary)}
      {!renderHeader && stageSummary}
      {deliveryRisk && <p className="text-sm text-[var(--text-sub)]">Показаны счета с просроченной поставкой или сроком в ближайшие семь дней.</p>}





      {/* Main Registry */}
      <Card padding="none" className="workspace-table-card">
        {/* ============================================================ */}
        {/* DESKTOP TABLE VIEW (>= 768px): Zebra Striping & High Contrast (FE-1.3) */}
        {/* ============================================================ */}
        <div className="hidden md:block overflow-x-hidden">
          <table className="w-full text-sm table-fixed" id="procurement-table">
            <thead>
              <tr className="bg-[var(--card-subtle)] border-b border-[var(--card-border)] text-xs text-[var(--text-sub)] uppercase font-semibold">
                <th className="text-left px-3 py-3 w-[24%]">
                  Номенклатура ТМЦ
                </th>
                <th className="text-left px-3 py-3 w-[18%]">
                  Объект СМР
                </th>
                <th className="text-left px-3 py-3 w-[16%]">
                  Поставщик и счет
                </th>
                <th className="text-right px-3 py-3 w-[10%]">
                  Объем
                </th>
                <th className="text-right px-3 py-3 w-[12%]">
                  Сумма счета
                </th>
                <th className="text-left px-3 py-3 w-[10%]">
                  Срок поставки
                </th>
                <th className="text-center px-3 py-3 w-[10%] min-w-[170px]">
                  Статус
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--card-border)]">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-[var(--text-muted)] text-sm">
                    Позиций ТМЦ по выбранным фильтрам не найдено
                  </td>
                </tr>
              ) : (
                filteredItems.map((item, index) => {
                  const statusCfg = STATUS_CONFIGS[item.status];
                  const isMenuOpen = activeDropdownId === item.id;
                  // Zebra striping: alternate row backgrounds
                  const isEvenRow = index % 2 === 1;

                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors ${
                        isEvenRow
                          ? 'bg-[var(--card-subtle)]/40 hover:bg-[var(--card-subtle)]/80'
                          : 'bg-[var(--card-bg)] hover:bg-[var(--card-subtle)]/60'
                      }`}
                    >
                      {/* Item Name (High Contrast) */}
                      <td className="px-3 py-3.5 align-middle">
                        <p className="font-semibold text-[var(--text-main)] text-sm leading-snug line-clamp-2" title={item.item_name}>
                          {item.item_name}
                        </p>
                      </td>

                      {/* Project */}
                      <td className="px-3 py-3.5 align-middle">
                        <div className="flex items-center gap-1.5 text-[var(--text-main)]">
                          <Building2 className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
                          <span className="text-xs font-medium truncate" title={item.project_name}>
                            {item.project_name}
                          </span>
                        </div>
                      </td>

                      {/* Supplier & Invoice */}
                      <td className="px-3 py-3.5 align-middle">
                        <p className="text-xs font-semibold text-[var(--text-main)] truncate" title={item.supplier}>
                          {item.supplier}
                        </p>
                        {item.invoice_number ? (
                          <p className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5 truncate">
                            {item.invoice_number}
                          </p>
                        ) : (
                          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">Счет согласован</p>
                        )}
                      </td>

                      {/* Quantity */}
                      <td className="px-3 py-3.5 text-right font-mono text-xs text-[var(--text-main)] align-middle">
                        <span className="font-bold">{item.quantity}</span>{' '}
                        <span className="text-[var(--text-sub)] text-[11px]">{item.unit}</span>
                      </td>

                      {/* Amount */}
                      <td className="px-3 py-3.5 text-right font-mono font-bold text-[var(--text-main)] align-middle whitespace-nowrap">
                        {formatCurrency(item.invoice_amount)}
                      </td>

                      {/* Delivery Deadline */}
                      <td className="px-3 py-3.5 align-middle text-xs whitespace-nowrap">
                        <div className="flex items-center gap-1.5 text-[var(--text-sub)]">
                          <Calendar className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
                          <span>{formatDate(item.delivery_deadline)}</span>
                        </div>
                      </td>

                      {/* Status Dropdown with ConfirmModal Protection (FE-1.3) */}
                      <td className="px-3 py-3.5 align-middle text-center">
                        <div className="relative inline-block w-full max-w-[170px] text-left procurement-status-dropdown-container">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveDropdownId(isMenuOpen ? null : item.id);
                            }}
                            disabled={updatingId === item.id}
                            className={`w-full px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-1.5 cursor-pointer shadow-2xs transition-all overflow-hidden ${statusCfg.badgeClass}`}
                          >
                            <span className="flex items-center gap-1.5 min-w-0 truncate">
                              <span className={`w-2 h-2 rounded-full shrink-0 ${statusCfg.dotColor}`} />
                              <span className="truncate whitespace-nowrap">{statusCfg.label}</span>
                            </span>
                            <ChevronDown className="h-3 w-3 opacity-60 ml-0.5 shrink-0" />
                          </button>

                          {isMenuOpen && (
                            <FloatingMenu className="py-1 text-left">
                              <div className="px-3 py-1 text-[10px] uppercase font-bold text-[var(--text-muted)] border-b border-[var(--card-border)]">
                                Сменить статус:
                              </div>
                              {(Object.keys(STATUS_CONFIGS) as ProcurementStatus[]).map((st) => {
                                const opt = STATUS_CONFIGS[st];
                                const isCurrent = item.status === st;

                                return (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={() => requestStatusChange(item, st)}
                                    className={`w-full px-3 py-2 text-xs text-left flex items-center justify-between hover:bg-[var(--card-subtle)] transition-colors cursor-pointer ${
                                      isCurrent
                                        ? 'font-bold text-[var(--text-main)] bg-[var(--card-subtle)]'
                                        : 'text-[var(--text-sub)]'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className={`w-2 h-2 rounded-full ${opt.dotColor}`} />
                                      <span>{opt.label}</span>
                                    </div>
                                    {isCurrent && (
                                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--text-main)] shrink-0" />
                                    )}
                                  </button>
                                );
                              })}
                            </FloatingMenu>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* ============================================================ */}
        {/* MOBILE CARDS VIEW (< 768px): Expandable Accordion Cards (FE-4.2) */}
        {/* ============================================================ */}
        <div className="md:hidden divide-y divide-[var(--card-border)]">
          {filteredItems.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--text-muted)]">
              Позиций ТМЦ по выбранным фильтрам не найдено
            </div>
          ) : (
            filteredItems.map((item) => {
              const statusCfg = STATUS_CONFIGS[item.status];
              const isExpanded = expandedCardIds.has(item.id);
              const isMenuOpen = activeDropdownId === item.id;

              return (
                <div key={item.id} className="p-3.5 transition-colors">
                  {/* Collapsed Header: Tap to expand */}
                  <div
                    onClick={() => toggleCardExpand(item.id)}
                    className="flex items-start justify-between gap-2.5 cursor-pointer select-none"
                    role="button"
                    tabIndex={0}
                  >
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-sm text-[var(--text-main)] leading-snug line-clamp-1">
                          {item.item_name}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-sub)] flex items-center gap-1 truncate">
                        <Building2 className="h-3 w-3 text-[var(--text-muted)] shrink-0" />
                        <span className="truncate">{item.project_name}</span>
                      </p>
                      <p className="text-xs font-mono font-bold text-[var(--text-main)]">
                        {formatCurrency(item.invoice_amount)}
                      </p>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      {/* Compact badge */}
                      <span className={`px-2 py-0.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 ${statusCfg.badgeClass}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${statusCfg.dotColor}`} />
                        <span>{statusCfg.label}</span>
                      </span>

                      {/* Expand indicator chevron */}
                      <div className="p-1 text-[var(--text-muted)]">
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Expanded Accordion Body (FE-4.2) */}
                  {isExpanded && (
                    <div className="mt-3 pt-3 border-t border-[var(--card-border)] space-y-3 animate-in fade-in duration-150">
                      {/* Supplier & Details Grid */}
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="bg-[var(--card-subtle)] p-2.5 rounded-xl border border-[var(--card-border)]">
                          <span className="text-[10px] uppercase font-medium text-[var(--text-muted)] block">Поставщик</span>
                          <p className="font-semibold text-[var(--text-main)] mt-0.5 truncate">
                            {item.supplier}
                          </p>
                          <p className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5 truncate">
                            {item.invoice_number || 'Счет согласован'}
                          </p>
                        </div>

                        <div className="bg-[var(--card-subtle)] p-2.5 rounded-xl border border-[var(--card-border)]">
                          <span className="text-[10px] uppercase font-medium text-[var(--text-muted)] block">Объем</span>
                          <p className="font-mono font-bold text-[var(--text-main)] text-sm mt-0.5">
                            {item.quantity} <span className="text-xs font-normal text-[var(--text-sub)]">{item.unit}</span>
                          </p>
                          <div className="flex items-center gap-1 text-[11px] text-[var(--text-sub)] mt-0.5">
                            <Calendar className="h-3 w-3 text-[var(--text-muted)] shrink-0" />
                            <span>До {formatDate(item.delivery_deadline)}</span>
                          </div>
                        </div>
                      </div>

                      {/* Actions row: Change Status + Next step button */}
                      <div className="flex items-center justify-between gap-2 pt-1">
                        {/* Change status menu button */}
                        <div className="relative procurement-status-dropdown-container">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveDropdownId(isMenuOpen ? null : item.id);
                            }}
                            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[var(--card-border)] bg-[var(--card-subtle)] hover:bg-[var(--card-bg)] text-[var(--text-main)] text-xs font-semibold flex items-center gap-2 cursor-pointer shadow-2xs transition-colors"
                          >
                            <span className={`w-2 h-2 rounded-full ${statusCfg.dotColor} shrink-0`} />
                            <span>Сменить статус</span>
                            <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)] ml-0.5" />
                          </button>

                          {isMenuOpen && (
                            <FloatingMenu className="py-1 text-left">
                              <div className="px-3.5 py-1.5 text-[10px] uppercase font-bold text-[var(--text-muted)] border-b border-[var(--card-border)]">
                                Выберите статус:
                              </div>
                              {(Object.keys(STATUS_CONFIGS) as ProcurementStatus[]).map((st) => {
                                const opt = STATUS_CONFIGS[st];
                                return (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={() => requestStatusChange(item, st)}
                                    className="w-full px-3 py-2 text-xs text-left flex items-center justify-between hover:bg-[var(--card-subtle)] text-[var(--text-main)] min-h-[40px] cursor-pointer"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className={`w-2 h-2 rounded-full ${opt.dotColor}`} />
                                      <span>{opt.label}</span>
                                    </div>
                                    {item.status === st && (
                                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--text-main)]" />
                                    )}
                                  </button>
                                );
                              })}
                            </FloatingMenu>
                          )}
                        </div>

                        {/* Fast forward next step button */}
                        {statusCfg.nextStatus && (
                          <button
                            type="button"
                            onClick={() => requestStatusChange(item, statusCfg.nextStatus!)}
                            disabled={updatingId === item.id}
                            className="min-h-[44px] px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                          >
                            <span>{statusCfg.nextLabel}</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </Card>

      {/* ============================================================ */}
      {/* CONFIRMATION MODAL: Protection against accidental status changes (FE-4.3) */}
      {/* ============================================================ */}
      {pendingStatusChange && (
        <ConfirmModal
          isOpen={true}
          title="Смена статуса поставки ТМЦ"
          description={
            <span>
              Подтвердите изменение статуса поставки по счету{' '}
              <strong className="text-[var(--text-main)]">
                {pendingStatusChange.item.invoice_number || '№ б/н'}
              </strong>
              . Позиция:{' '}
              <strong className="text-[var(--text-main)]">
                «{pendingStatusChange.item.item_name}»
              </strong>{' '}
              на объекте {pendingStatusChange.item.project_name}.
            </span>
          }
          currentStatusLabel={pendingItemStatusLabel}
          newStatusLabel={pendingTargetStatusLabel}
          confirmText="Подтвердить смену статуса"
          cancelText="Отмена"
          variant="default"
          isLoading={updatingId === pendingStatusChange.item.id}
          onConfirm={handleConfirmStatusChange}
          onCancel={() => setPendingStatusChange(null)}
        />
      )}
    </div>
  );
}
