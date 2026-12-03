import type { ReactNode } from 'react';
import { Clock3, ExternalLink, House } from 'lucide-react';
import './page-header.css';

const updatedFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Samara',
});

export interface PageHeaderProps {
  eyebrow?: string;
  icon?: ReactNode;
  title: string;
  description?: string;
  count?: number;
  summary?: ReactNode;
  source?: { href: string; label: string };
  updatedAt?: string;
  controls?: ReactNode;
  onHome?: () => void;
}

export function PageHeader({
  title, count, summary,
  source, updatedAt, controls, onHome,
}: PageHeaderProps) {
  return <header className="workspace-heading workspace-pagebar engineer-pagebar">
    <div className="engineer-title">
      <div>
        <h1>{title}</h1>
      </div>
      <div className="workspace-pagebar-actions">
        {count !== undefined && <p className="workspace-result">Найдено: {count}</p>}
        {summary}
        {onHome && <button type="button" className="workspace-icon-button workspace-home-button"
          aria-label="К обзору" title="К обзору" onClick={onHome}><House size={17} /></button>}
      </div>
    </div>
    {(controls || source || updatedAt) && <div className="engineer-toolbar">
      {controls && <div className="workspace-pagebar-actions">{controls}</div>}
      <div className="engineer-source">
        {updatedAt && Number.isFinite(Date.parse(updatedAt)) && <div className="engineer-updated">
          <Clock3 size={15} /><span>Обновлено <time dateTime={updatedAt}>{updatedFormat.format(new Date(updatedAt))}</time></span>
        </div>}
        {source && /^https:\/\/(?:docs|drive)\.google\.com\//i.test(source.href) && <a className="workspace-sheet-link" href={source.href} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={15} /> {source.label}
        </a>}
      </div>
    </div>}
  </header>;
}
