import type { ReactNode } from 'react';
import { Clock3, FileSpreadsheet, House } from 'lucide-react';

const moneyFormat = new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', maximumFractionDigits: 0,
});
const dateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
const shortDateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
const updatedFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const money = (value: number) => moneyFormat.format(value);
export const shortMoney = (value: number) => {
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace('.', ',')} млн ₽`;
  if (Math.abs(value) >= 1_000) return `${Math.round(value / 1_000)} тыс. ₽`;
  return money(value);
};
export const date = (value?: string) => value ? dateFormat.format(new Date(value)) : '—';
export const shortDate = (value?: string) => value ? shortDateFormat.format(new Date(value)) : '—';
export const updated = (value?: string) => value ? updatedFormat.format(new Date(value)) : '—';

export type Tone = 'danger' | 'warning' | 'success' | 'info' | 'neutral';

export function Chip({ label, value, tone = 'neutral', hint }: {
  label: string; value: ReactNode; tone?: Tone; hint?: string;
}) {
  return (
    <div className={`mon-chip mon-chip-${tone}`} title={hint}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: Tone }) {
  return <span className={`mon-badge mon-badge-${tone}`}>{children}</span>;
}

export function RiskBadge({ risk }: { risk: string }) {
  const tone: Tone = risk === 'Высокий' ? 'danger' : risk === 'Средний' ? 'warning' : 'success';
  return <Badge tone={tone}>{risk}</Badge>;
}

export function StatusBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  const tone: Tone = normalized.includes('просроч') || normalized.includes('просрочен')
    ? 'danger'
    : normalized.includes('закрыт') ? 'success'
      : normalized.includes('истек') || normalized.includes('истекает') ? 'warning'
        : normalized.includes('план') || normalized.includes('открыт') ? 'info' : 'neutral';
  return <Badge tone={tone}>{status}</Badge>;
}

export function PageHeader({ eyebrow, title, description, summary, actions, toolbar, onHome, sheetUrl }: {
  eyebrow: string;
  title: string;
  description: string;
  summary?: ReactNode;
  actions?: ReactNode;
  toolbar?: ReactNode;
  onHome?: () => void;
  sheetUrl?: string;
}) {
  return (
    <header className="mon-pagehead">
      <div className="mon-pagehead-top">
        <div className="mon-pagehead-copy">
          <div className="mon-eyebrow"><span className="mon-eyebrow-dot" />{eyebrow}</div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        <div className="mon-pagehead-actions">
          {onHome && <button type="button" className="mon-icon-button" onClick={onHome} title="К обзору" aria-label="К обзору"><House size={17} /></button>}
          {actions}
        </div>
      </div>
      {summary && <div className="mon-pagehead-summary">{summary}</div>}
      <div className="mon-rule" />
      <div className="mon-pagehead-toolbar">
        <div className="mon-pagehead-source">
          {sheetUrl && (
            <a className="mon-sheet-link" href={sheetUrl} target="_blank" rel="noreferrer">
              <FileSpreadsheet size={16} /> Открыть таблицу
            </a>
          )}
          <span className="mon-updated"><Clock3 size={15} /> Обновлено {updated('2026-12-02T09:40:00+04:00')}</span>
        </div>
        {toolbar && <div className="mon-pagehead-filters">{toolbar}</div>}
      </div>
    </header>
  );
}

export function SectionTitle({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="mon-section-title">
      <div><h2>{title}</h2>{hint && <p>{hint}</p>}</div>
      {action}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="mon-empty">{children}</div>;
}
