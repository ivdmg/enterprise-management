import { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { FloatingMenu } from './FloatingMenu';

const monthTitle = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'full', timeZone: 'UTC' });
const shortDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });
const iso = (date: Date) => date.toISOString().slice(0, 10);
const startMonth = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));

export function DatePicker({ value, onChange }: { value: string; onChange: (date: string) => void }) {
  const date = new Date(`${value}T00:00:00Z`);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => startMonth(date));
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const firstOffset = (month.getUTCDay() + 6) % 7;
  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function closeEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeEscape, true);
    };
  }, [open]);
  function move(delta: number) {
    setMonth(new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + delta, 1)));
  }
  return <div ref={root} className="task-date-picker">
    <button ref={trigger} className="task-date-trigger" type="button" aria-expanded={open} aria-haspopup="dialog"
      aria-label={`Срок, ${fullDate.format(date)}`} onClick={() => { if (!open) setMonth(startMonth(date)); setOpen(!open); }}>
      <CalendarDays size={16} />{shortDate.format(date)}<ChevronDown size={16} className={open ? 'rotate-180' : ''} />
    </button>
    {open && <FloatingMenu minWidth={286} maxHeight={355} role="dialog" aria-label="Выбор даты" className="task-date-popover">
      <div className="task-date-navigation">
        <button type="button" aria-label="Предыдущий месяц" onClick={() => move(-1)}><ChevronLeft size={17} /></button>
        <strong aria-live="polite">{monthTitle.format(month)}</strong>
        <button type="button" aria-label="Следующий месяц" onClick={() => move(1)}><ChevronRight size={17} /></button>
      </div>
      <div className="task-date-grid">
        {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map(day => <span key={day}>{day}</span>)}
        {Array.from({ length: 42 }, (_, index) => {
          const day = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), index - firstOffset + 1));
          const key = iso(day);
          return <button type="button" key={key} aria-label={fullDate.format(day)} aria-pressed={key === value}
            data-outside={day.getUTCMonth() !== month.getUTCMonth() || undefined}
            onClick={() => { onChange(key); setOpen(false); trigger.current?.focus(); }}>{day.getUTCDate()}</button>;
        })}
      </div>
    </FloatingMenu>}
  </div>;
}
