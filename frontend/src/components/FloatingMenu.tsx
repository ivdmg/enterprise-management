import { useLayoutEffect, useRef, type HTMLAttributes, type Ref } from 'react';

export function FloatingMenu({ menuRef, minWidth = 208, maxHeight = 282, className = '', ...props }: HTMLAttributes<HTMLDivElement> & {
  menuRef?: Ref<HTMLDivElement>;
  minWidth?: number;
  maxHeight?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current;
    const anchor = panel?.previousElementSibling;
    if (!panel || !anchor) return;
    panel.showPopover();
    panel.style.width = "max-content";
    const naturalWidth = panel.getBoundingClientRect().width;
    const position = () => {
      const rect = anchor.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, naturalWidth, minWidth), window.innerWidth - 16);
      const below = window.innerHeight - rect.bottom - 14;
      const above = rect.top - 14;
      const up = below < Math.min(maxHeight, panel.scrollHeight) && above > below;
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
      Object.assign(panel.style, {
        width: `${width}px`, left: `${left}px`, maxHeight: `${Math.min(maxHeight, Math.max(0, up ? above : below))}px`,
        top: up ? 'auto' : `${rect.bottom + 6}px`,
        bottom: up ? `${window.innerHeight - rect.top + 6}px` : 'auto',
      });
    };
    position();
    window.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    return () => {
      window.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
      panel.hidePopover();
    };
  }, [minWidth, maxHeight]);
  return <div {...props} popover="manual" className={`workspace-floating-menu ${className}`} ref={node => {
    ref.current = node;
    if (typeof menuRef === 'function') menuRef(node);
    else if (menuRef) menuRef.current = node;
  }} />;
}
