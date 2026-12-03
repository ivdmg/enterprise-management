import { Modal } from '@/components/Modal';
import { useEffect, useState, type FormEvent } from 'react';
import { apiClient } from '@/api/client';
import { Select } from '@/components/Select';
import { DatePicker } from '@/components/DatePicker';
import { useAuth } from '@/context/AuthContext';
import type { TaskItem, TaskStaff } from '@/types';
import { ENTERPRISE_ROLES } from '@/types/roles';
import './task-form.css';

const dateFormat = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Samara',
});
const presets = [
  { days: 0, label: 'Экстренно', priority: 'urgent' },
  { days: 3, label: 'Умеренно', priority: 'medium' },
  { days: 7, label: 'Несрочно', priority: 'low' },
] as const;

export function taskToday() {
  return dateFormat.format(new Date());
}

function presetDate(days: number) {
  const date = new Date(taskToday() + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function TaskForm({ initialDate, onCreated, onPendingChange }: {
  initialDate?: string;
  onCreated: (task: TaskItem) => void;
  onPendingChange: (pending: boolean) => void;
}) {
  const { user, companyProfile } = useAuth();
  const [staff, setStaff] = useState<TaskStaff[] | null>();
  const [directory, setDirectory] = useState<string[]>([]);
  const [directoryError, setDirectoryError] = useState(false);
  const [assignee, setAssignee] = useState('');
  const [due, setDue] = useState(initialDate ?? taskToday);
  const [preset, setPreset] = useState<number | null>(null);
  const [priority, setPriority] = useState<TaskItem['priority']>('medium');
  const [role, setRole] = useState('manager');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const manager = user?.role === 'manager' || user?.role === 'admin';
  const canReadDirectory = manager && (!companyProfile || companyProfile.permissions.includes('engineer_documents.read'));

  useEffect(() => {
    const controller = new AbortController();
    async function loadAssignees() {
      try {
        const data = manager ? await apiClient.getTaskStaff(controller.signal) : null;
        if (controller.signal.aborted) return;
        if (data) {
          setStaff(data.staff.filter(person => person.active)
            .sort((a, b) => a.name.localeCompare(b.name, 'ru') || a.code.localeCompare(b.code)));
          return;
        }
        setStaff(null);
        if (!canReadDirectory) return;
        const { register } = await apiClient.getEngineerDocuments(controller.signal);
        if (!controller.signal.aborted) setDirectory(register?.people.map(person => person.name.trim()).filter(Boolean) ?? []);
      } catch {
        if (!controller.signal.aborted) setDirectoryError(true);
      }
    }
    void loadAssignees();
    return () => controller.abort();
  }, [manager, canReadDirectory]);

  const selectedStaff = staff?.find(person => person.id === assignee);
  const people = [...new Set([user?.full_name?.trim(), ...directory].filter((name): name is string => Boolean(name)))]
    .sort((a, b) => a.localeCompare(b, 'ru'));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const title = String(fields.get('title') ?? '').trim();
    if (!title || !assignee || !due || staff === undefined || (staff !== null && !selectedStaff)) {
      setError('Укажите поручение, ответственного и срок.');
      return;
    }
    setPending(true);
    onPendingChange(true);
    setError('');
    try {
      const task = await apiClient.createTask({
        task_title: title,
        related_contract: String(fields.get('contract') ?? '').trim() || undefined,
        staff_id: selectedStaff?.id,
        description: String(fields.get('description') ?? '').trim() || undefined,
        responsible_person: selectedStaff?.name ?? assignee,
        responsible_role: staff === null ? role : selectedStaff?.role || undefined,
        due_date: due,
        priority,
        estimated_penalty_amount: String(fields.get('penalty') ?? '') || undefined,
      });
      onCreated(task);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось сохранить поручение.');
    } finally {
      setPending(false);
      onPendingChange(false);
    }
  }

  return <form className="task-form" onSubmit={submit}>
    <label>Поручение<textarea name="title" placeholder="Что нужно сделать" rows={3} maxLength={500} required /></label>
    <div className="task-form-field"><span className="task-form-label">Ответственный</span>
      <Select ariaLabel="Ответственный" className="w-full" disabled={staff === undefined} value={assignee} onChange={setAssignee}
        placeholder={staff === undefined && !directoryError ? 'Загрузка…' : 'Выберите сотрудника'}
        options={staff === null ? people.map(person => ({ value: person, label: person }))
          : (staff ?? []).map(person => ({ value: person.id, label: `${person.name} · ${person.code}` }))} />
    </div>
    {staff?.length === 0 && <p className="workspace-warning" role="status">Добавьте сотрудников в настройках.</p>}
    {selectedStaff && !selectedStaff.telegram_connected &&
      <p className="text-xs text-[var(--text-sub)]" role="status">Сотрудник ещё не подключил Telegram.</p>}
    {directoryError && <p className="workspace-warning" role="status">
      {staff === null ? 'Список сотрудников недоступен. Можно выбрать себя.' : 'Не удалось загрузить справочник. Закройте форму и попробуйте ещё раз.'}
    </p>}
    <label>Комментарий<textarea name="description" rows={2} maxLength={4000} /></label>
    <fieldset className="task-form-deadline">
      <legend>Срок исполнения</legend>
      <div className="task-form-presets">
        {presets.map(({ days, label, priority }) => <button key={days} type="button" aria-pressed={preset === days}
          title={days === 0 ? 'Сегодня' : `Через ${days} дн.`} onClick={() => {
            setPreset(days);
            setDue(presetDate(days));
            setPriority(priority);
          }}>{label}</button>)}
      </div>
      <DatePicker value={due} onChange={date => { setPreset(null); setDue(date); }} />
    </fieldset>
    <div className="task-form-field"><span className="task-form-label">Приоритет</span>
      <Select className="w-full" ariaLabel="Приоритет" value={priority} onChange={value => {
        setPreset(null);
        setPriority(value as TaskItem['priority']);
      }} options={[
        { value: 'urgent', label: 'Срочный' }, { value: 'high', label: 'Высокий' },
        { value: 'medium', label: 'Обычный' }, { value: 'low', label: 'Низкий' },
      ]} />
    </div>
    <label>Объект или номер контракта<input name="contract" maxLength={255} /></label>
    <div className="task-form-extra">
      {staff === null && <div><span className="task-form-label">Роль исполнителя</span><Select ariaLabel="Роль исполнителя" className="w-full" value={role}
        onChange={setRole} options={ENTERPRISE_ROLES.map(item => ({ value: item.id, label: item.shortName }))} /></div>}
      <label>Оценка штрафа, ₽<input name="penalty" type="number" min="0" max="9999999999999.99" step="0.01" /></label>
    </div>
    {error && <p className="workspace-warning" role="alert">{error}</p>}
    <div className="task-form-actions"><button type="submit" className="workspace-sheet-link" disabled={pending || staff === undefined || staff?.length === 0}>
      {pending ? 'Сохраняем…' : 'Создать поручение'}
    </button></div>
  </form>;
}

export function NewTaskModal({ onClose, onCreated }: { onClose: () => void; onCreated: (task: TaskItem) => void }) {
  const [pending, setPending] = useState(false);
  return <Modal isOpen title="Новое поручение" size="lg" className="task-form-glass" onClose={() => { if (!pending) onClose(); }}>
    <TaskForm onCreated={onCreated} onPendingChange={setPending} />
  </Modal>;
}
