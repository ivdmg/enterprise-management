import { FloatingMenu } from './FloatingMenu';
import { useState, useRef, useEffect, useId, type KeyboardEvent } from 'react';
import { ChevronDown, Check } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  badge?: { count: number; tone: 'overdue' | 'danger' | 'warning' };
  icon?: React.ComponentType<{ className?: string }>;
}

export interface SelectProps {
  options: SelectOption[];
  triggerBadges?: NonNullable<SelectOption['badge']>[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  id?: string;
  ariaLabel?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
}

export function Select({
  options,
  triggerBadges,
  value,
  onChange,
  placeholder = 'Выберите...',
  className = '',
  id,
  ariaLabel,
  disabled = false,
  size = 'md',
}: SelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const generatedId = useId();
  const selectId = id || generatedId;

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = options[selectedIndex];
  const badges = triggerBadges ?? (selected?.badge ? [selected.badge] : []);
  const renderBadge = ({ count, tone }: NonNullable<SelectOption['badge']>) =>
    <span key={tone} className="workspace-filter-count" data-tone={tone}
      aria-label={`Требуют внимания: ${count}`}>{count}</span>;

  // Close on click outside
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClick);
    }
    return () => document.removeEventListener('mousedown', handleClick);
  }, [isOpen]);

  // Scroll focused option into view when opened or navigated
  useEffect(() => {
    if (isOpen && listRef.current && focusedIndex >= 0) {
      const optionEl = listRef.current.children[focusedIndex] as HTMLElement | undefined;
      if (optionEl && typeof optionEl.scrollIntoView === 'function') {
        optionEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [isOpen, focusedIndex]);

  const openSelect = () => {
    setIsOpen(true);
    setFocusedIndex(selectedIndex >= 0 ? selectedIndex : 0);
  };

  const toggleSelect = () => {
    if (isOpen) {
      setIsOpen(false);
    } else {
      openSelect();
    }
  };

  // Keyboard navigation
  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openSelect();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setFocusedIndex((prev) => (prev < options.length - 1 ? prev + 1 : 0));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setFocusedIndex((prev) => (prev > 0 ? prev - 1 : options.length - 1));
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (focusedIndex >= 0 && focusedIndex < options.length) {
          onChange(options[focusedIndex].value);
          setIsOpen(false);
        }
        break;
      case 'Escape':
        e.preventDefault();
        setIsOpen(false);
        break;
      case 'Tab':
        setIsOpen(false);
        break;
    }
  };

  const sizeClasses = {
    sm: 'pl-2.5 pr-3 py-1.5 text-xs min-h-[34px] rounded-lg',
    md: 'pl-3 pr-4 py-2 text-xs sm:text-sm min-h-[38px] rounded-lg',
  };

  return (
    <div
      ref={containerRef}
      className={`relative inline-block ${className} ${isOpen ? 'z-50' : ''}`}
      id={selectId}
    >
      {/* Trigger Button */}
      <button
        type="button"
        disabled={disabled}
        onClick={toggleSelect}
        onKeyDown={handleKeyDown}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel ? `${ariaLabel}: ${selected?.label ?? placeholder}${badges.length ? `, требуют внимания: ${badges.map(badge => badge.count).join(' и ')}` : ''}` : undefined}
        aria-controls={isOpen ? `${selectId}-options` : undefined}
        className={`workspace-select-trigger w-full flex items-center justify-between gap-2 border border-[var(--card-border)] bg-[var(--card-bg)] text-[var(--text-main)] hover:bg-[var(--card-subtle)] hover:border-[var(--card-subtle-border)] transition-colors focus:outline-none focus:ring-1 focus:ring-[var(--card-border)] shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
          sizeClasses[size]
        }`}
      >
        <span className="flex items-center gap-2 truncate">
          {selected?.icon && <selected.icon className="h-3.5 w-3.5 shrink-0 text-[var(--text-sub)]" />}
          <span className={selected ? 'font-medium truncate' : 'text-[var(--text-muted)] truncate'}>
            {selected ? selected.label : placeholder}
          </span>
          {badges.map(renderBadge)}
        </span>
        <ChevronDown
          className={`h-4 w-4 text-[var(--text-muted)] shrink-0 transition-transform duration-200 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Popover Menu */}
      {isOpen && (
        <FloatingMenu menuRef={listRef}
          id={`${selectId}-options`}
          aria-label={ariaLabel ?? placeholder}
          role="listbox"
          tabIndex={-1}
          className="p-1"
        >
          {options.map((option, idx) => {
            const isSelected = option.value === value;
            const isFocused = idx === focusedIndex;
            const Icon = option.icon;

            return (
              <button
                key={option.value}
                role="option"
                aria-selected={isSelected}
                type="button"
                tabIndex={-1}
                onClick={() => {
                  onChange(option.value);
                  setIsOpen(false);
                }}
                onMouseEnter={() => setFocusedIndex(idx)}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs sm:text-sm rounded-lg transition-colors cursor-pointer text-left select-none ${
                  isSelected
                    ? 'bg-[var(--card-subtle)] text-[var(--text-main)] font-semibold border border-[var(--card-border)]'
                    : isFocused
                    ? 'bg-[var(--card-subtle)]/70 text-[var(--text-main)]'
                    : 'text-[var(--text-sub)] hover:text-[var(--text-main)]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {Icon && <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />}
                  <span className="whitespace-normal break-words min-w-0">{option.label}</span>
                  {option.badge && renderBadge(option.badge)}
                </div>
                {isSelected && (
                  <Check className="h-3.5 w-3.5 text-[var(--text-main)] shrink-0 ml-2" />
                )}
              </button>
            );
          })}
        </FloatingMenu>
      )}
    </div>
  );
}
