import { Children, isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { Select } from './Select';

type Option = { value?: string; children?: ReactNode };
export function FormSelect({ name, value, defaultValue, onChange, children, disabled, 'aria-label': label }: {
  name?: string; value?: string; defaultValue?: string; className?: string; disabled?: boolean;
  onChange?: (event: { target: { value: string } }) => void; children: ReactNode; 'aria-label'?: string;
}) {
  const options = Children.toArray(children).flatMap(child => {
    if (!isValidElement<Option>(child) || child.type !== 'option') return [];
    const label = Children.toArray(child.props.children).join('');
    return [{ value: child.props.value ?? label, label }];
  });
  const initial = defaultValue ?? options[0]?.value ?? '';
  const [picked, setPicked] = useState(initial);
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = marker.current?.closest('form');
    const reset = () => setPicked(initial);
    form?.addEventListener('reset', reset);
    return () => form?.removeEventListener('reset', reset);
  }, [initial]);
  const current = value ?? (options.some(option => option.value === picked) ? picked : initial);
  return <span ref={marker} className="block min-w-0">
    {name && <input type="hidden" name={name} value={current} disabled={disabled} />}
    <Select className="w-full" ariaLabel={label} options={options} disabled={disabled} value={current}
      onChange={next => { setPicked(next); onChange?.({ target: { value: next } }); }} />
  </span>;
}
