import { DataLoading } from '@/components/DataLoading';
import { BeamTextarea } from '@/components/FieldBeam';
import { useEffect, useState } from 'react';
import { X, AlertTriangle, AlertCircle, Info, CheckCircle2 } from 'lucide-react';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { apiClient } from '@/api/client';
import { formatCurrency, formatDate } from '@/utils/format';
import type { Alert } from '@/types';

export interface WorkspaceNotice {
  id: string;
  section: 'registry' | 'engineers' | 'tasks';
  record: string;
  title: string;
  detail: string;
  critical?: boolean;
}

interface AlertsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  penaltiesOnly?: boolean;
  notices?: WorkspaceNotice[];
  onOpenNotice?: (notice: WorkspaceNotice) => void;
  onOpenAlert?: (alert: Alert) => void;
}

export function isContractPenalty(alert: Alert) {
  return alert.alert_type === 'DEADLINE_BREACH' && alert.calculated_financial_impact > 0;
}

function getSeverityIcon(severity: string) {
  switch (severity) {
    case 'CRITICAL':
      return <AlertTriangle className="h-4 w-4 text-rose-500" />;
    case 'WARNING':
      return <AlertCircle className="h-4 w-4 text-amber-500" />;
    default:
      return <Info className="h-4 w-4 text-slate-400" />;
  }
}

function getSeverityBadge(severity: string) {
  switch (severity) {
    case 'CRITICAL':
      return <Badge variant="danger">Критично</Badge>;
    case 'WARNING':
      return <Badge variant="warning">Внимание</Badge>;
    default:
      return <Badge variant="neutral">Инфо</Badge>;
  }
}

export function AlertsDrawer({ isOpen, onClose, penaltiesOnly = false, notices = [], onOpenNotice, onOpenAlert }: AlertsDrawerProps) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setLoading(true);
      setError('');
      apiClient
        .getAlerts()
        .then(setAlerts)
        .catch(() => { setAlerts([]); setError('Не удалось загрузить уведомления.'); })
        .finally(() => setLoading(false));
    }
  }, [isOpen]);

  const handleResolve = async (alertId: string) => {
    if (!comment.trim()) return;
    try {
      await apiClient.resolveAlert(alertId, comment);
      setAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? { ...a, is_resolved: true } : a)),
      );
      setResolvingId(null);
      setComment('');
    } catch {
      // handled
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isOpen, onClose]);

  const visibleNotices = penaltiesOnly ? [] : notices;
  const visibleAlerts = penaltiesOnly ? alerts.filter(isContractPenalty) : alerts;
  const unresolvedAlerts = visibleAlerts.filter((a) => !a.is_resolved);
  const resolvedAlerts = visibleAlerts.filter((a) => a.is_resolved);

  return (
      <aside id="workspace-alerts" aria-labelledby="workspace-alerts-title"
        className="workspace-alert-drawer" data-open={isOpen} inert={!isOpen}>
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--card-border)]">
          <h2 id="workspace-alerts-title" className="text-base font-bold text-[var(--text-main)]">
            {penaltiesOnly ? 'Штрафы и неустойки' : 'Уведомления'}
          </h2>
          <button
            onClick={onClose}
            className="workspace-icon-button"
            aria-label="Закрыть уведомления"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {visibleNotices.length > 0 && <div className="p-4 space-y-2.5">
            <h3 className="text-sm font-bold">Сроки и проверки</h3>
            {visibleNotices.map(notice => <button key={notice.id} type="button" className="workspace-notice-row"
              onClick={() => onOpenNotice?.(notice)}>
              <Badge variant={notice.critical ? 'danger' : 'warning'}>{notice.critical ? 'Срочно' : 'Внимание'}</Badge>
              <strong>{notice.title}</strong>
              <span>{notice.detail}</span>
              <small>Перейти к записи →</small>
            </button>)}
          </div>}
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <DataLoading />
            </div>
          ) : error ? <p className="p-5" role="alert">{error}</p> : (
            <div className="divide-y divide-[var(--card-border)]">

              {/* Active alerts */}
              {unresolvedAlerts.length > 0 && (
                <div className="p-4 space-y-3">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Активные ({unresolvedAlerts.length})
                  </p>
                  {unresolvedAlerts.map((alert) => {
                    const isCritical = alert.severity === 'CRITICAL';
                    const isWarning = alert.severity === 'WARNING';

                    return (
                      <div
                        key={alert.id}
                        className={`p-3.5 rounded-xl border space-y-2 transition-colors ${
                          isCritical
                            ? 'bg-rose-50 dark:bg-rose-950 border-rose-200/90 dark:border-rose-900/60'
                            : isWarning
                            ? 'bg-amber-50 dark:bg-amber-950 border-amber-200/90 dark:border-amber-900/60'
                            : 'bg-[var(--card-subtle)] border-[var(--card-border)]'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          {getSeverityIcon(alert.severity)}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-0.5">
                              {getSeverityBadge(alert.severity)}
                            </div>
                            <p className="text-sm font-semibold text-[var(--text-main)]">
                              {alert.title}
                            </p>
                            {alert.description && (
                              <p className="text-xs text-[var(--text-sub)] mt-0.5">
                                {alert.description}
                              </p>
                            )}
                            <div className="flex items-center gap-3 mt-1.5 text-xs text-[var(--text-muted)]">
                              {alert.calculated_financial_impact > 0 && (
                                <span className="font-semibold text-rose-600 dark:text-rose-400">
                                  {formatCurrency(alert.calculated_financial_impact)}
                                </span>
                              )}
                              {alert.created_at && <span>{formatDate(alert.created_at)}</span>}
                            </div>
                          </div>
                        </div>

                      {onOpenAlert && <button className="workspace-link" type="button"
                        onClick={() => onOpenAlert(alert)}>Перейти к записи →</button>}
                      {/* Resolve form */}
                      {resolvingId === alert.id ? (
                        <div className="space-y-2 pt-1">
                          <BeamTextarea
                            value={comment}
                            onChange={(e) => setComment(e.target.value)}
                            placeholder="Комментарий по решению..."
                            rows={2}
                            className="w-full px-3 py-2 text-xs rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-slate-900 dark:focus:ring-slate-100 transition-colors resize-none"
                          />

                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setResolvingId(null);
                                setComment('');
                              }}
                            >
                              Отмена
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => handleResolve(alert.id)}
                              disabled={!comment.trim()}
                            >
                              Подтвердить
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setResolvingId(alert.id)}
                          className="mt-1"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Отметить решённым
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
              )}

              {/* Resolved alerts */}
              {resolvedAlerts.length > 0 && (
                <div className="p-4 space-y-3">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Решённые ({resolvedAlerts.length})
                  </p>
                  {resolvedAlerts.map((alert) => (
                    <div
                      key={alert.id}
                      className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 opacity-60"
                    >
                      <div className="flex items-start gap-2">
                        <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-sm text-slate-700 dark:text-slate-300 line-through">
                            {alert.title}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {visibleAlerts.length === 0 && visibleNotices.length === 0 && (
                <div className="flex flex-col items-center justify-center py-16 text-center px-4">
                  <CheckCircle2 className="h-10 w-10 text-emerald-500 mb-3" />
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {penaltiesOnly ? 'Нет записей с рассчитанной суммой санкций.' : 'Нет активных уведомлений'}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
  );
}
