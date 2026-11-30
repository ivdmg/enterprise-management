import type { ReactNode } from 'react';
import { Clock3, FileSpreadsheet, House, Search } from 'lucide-react';
import { FieldBeam } from './FieldBeam';

export interface WorkspacePageToolbar {
  source?: string;
  sourceLabel?: string;
  updatedAt?: string;
  filters?: ReactNode;
  search?: ReactNode;
  count?: number;
}

const updatedFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Samara',
});

export function WorkspacePageHeader({ title, icon, description, summary, actions, toolbar, onHome }: {
  title: string;
  icon?: ReactNode;
  description?: string;
  summary?: ReactNode;
  actions?: ReactNode;
  toolbar?: WorkspacePageToolbar;
  onHome?: () => void;
}) {
  const { source, sourceLabel, updatedAt, filters, search, count } = toolbar ?? {};
  return <header className="workspace-heading workspace-pagebar workspace-section-header">
    <div className="workspace-section-intro">
      <div>
        <div className="workspace-eyebrow">{icon} ENTERPRISE HUB</div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {(summary || count !== undefined) && <div className="workspace-section-summary">
        {count !== undefined && <span className="engineer-updated">Найдено: {count}</span>}
        {summary}
      </div>}
      {onHome && <button type="button" className="workspace-icon-button workspace-home-button" aria-label="К обзору" title="К обзору" onClick={onHome}><House size={17} /></button>}
    </div>
    <div className="workspace-section-toolbar">
      <div className="engineer-source">
        {source && /^https:\/\/(?:docs|drive)\.google\.com\//i.test(source) && <a className="workspace-sheet-link" href={source} target="_blank" rel="noopener noreferrer"><FileSpreadsheet size={16} aria-hidden="true" /> {sourceLabel ?? 'Открыть таблицу'}</a>}
        {updatedAt && Number.isFinite(Date.parse(updatedAt)) && <div className="engineer-updated"><Clock3 size={15} /><span>Обновлено <time dateTime={updatedAt}>{updatedFormat.format(new Date(updatedAt))}</time></span></div>}
        {actions}
      </div>
      <div className="workspace-section-controls">
        {filters && <div className="workspace-section-filters">{filters}</div>}
        {search}
      </div>
    </div>
  </header>;
}

export type RenderWorkspaceHeader = (actions?: ReactNode, toolbar?: WorkspacePageToolbar, summary?: ReactNode) => ReactNode;

export function WorkspacePageSearch({ label, value, onChange, placeholder = label }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return <FieldBeam className="engineer-search-beam">
    <label className="engineer-search">
      <Search size={16} aria-hidden="true" />
      <input type="search" aria-label={label} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} />
    </label>
  </FieldBeam>;
}
