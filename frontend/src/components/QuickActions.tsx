import { useEffect, useRef, useState } from 'react';
import { Database, FileUp, Plus, ReceiptText } from 'lucide-react';
import { FloatingMenu } from './FloatingMenu';

export default function QuickActions({ onUpload, onAccounting, driveLink }: {
  onUpload?: () => void; onAccounting?: () => void; driveLink?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const actions = [
    { label: 'Загрузить файл', icon: FileUp, run: onUpload },
    { label: 'Передать отчёт 1С', icon: ReceiptText, run: onAccounting },
    { label: 'Открыть Google Диск', icon: Database, run: driveLink ? () => window.open(driveLink, '_blank', 'noopener,noreferrer') : undefined },
  ].filter(item => item.run);

  return <div className="workspace-quick-actions" ref={root}>
    <button ref={trigger} type="button" className="workspace-quick-trigger" aria-expanded={open}
      aria-label="Быстрые действия" onClick={() => setOpen(value => !value)}>
      <Plus size={21} className={`transition-transform ${open ? 'rotate-45' : ''}`} />
    </button>
    {open && <FloatingMenu className="workspace-quick-menu p-1" aria-label="Быстрые действия">
      {actions.map(({ label, icon: Icon, run }) => <button key={label} type="button"
        onClick={() => { setOpen(false); run?.(); }}><Icon size={16} aria-hidden="true" />{label}</button>)}
    </FloatingMenu>}
  </div>;
}
