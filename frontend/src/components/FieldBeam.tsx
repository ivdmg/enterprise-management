import type { ComponentProps, ReactNode } from 'react';
import { BorderBeam } from 'border-beam';
import { useTheme } from '@/context/ThemeContext';

export function FieldBeam({ children, className = '' }: { children: ReactNode; className?: string }) {
  const { isDark } = useTheme();
  return <BorderBeam className={`workspace-field-beam ${className}`} size="md" colorVariant="mono"
    staticColors strength={1} brightness={1.65} theme={isDark ? 'dark' : 'light'}>
    {children}
  </BorderBeam>;
}

export function BeamInput(props: ComponentProps<'input'>) {
  return <FieldBeam><input {...props} /></FieldBeam>;
}

export function BeamTextarea(props: ComponentProps<'textarea'>) {
  return <FieldBeam><textarea {...props} /></FieldBeam>;
}
