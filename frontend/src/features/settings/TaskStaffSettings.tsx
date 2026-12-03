import { FormSelect } from '@/components/FormSelect';
import { useEffect, useState, type FormEvent } from 'react';
import { Copy, RefreshCw, Send, Trash2, UserPlus } from 'lucide-react';
import { apiClient } from '@/api/client';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ConfirmModal } from '@/components/ConfirmModal';
import { DataLoading } from '@/components/DataLoading';
import type { TaskStaff } from '@/types';
import { ENTERPRISE_ROLES } from '@/types/roles';

const inputClass = 'w-full min-h-9 rounded-lg border border-[var(--card-border)] bg-[var(--card-bg)] px-2.5 py-1.5';
const expiryFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
type Invite = { link: string; expires_at: string; person: TaskStaff };
type StaffDirectory = NonNullable<Awaited<ReturnType<typeof apiClient.getTaskStaff>>>;

export function TaskStaffSettings({ canEdit }: { canEdit: boolean }) {
  const [directory, setDirectory] = useState<StaffDirectory | null>();
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [invite, setInvite] = useState<Invite | null>(null);
  const [remove, setRemove] = useState<TaskStaff | null>(null);
  const [disconnect, setDisconnect] = useState<TaskStaff | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    apiClient.getTaskStaff(controller.signal)
      .then(data => { if (!controller.signal.aborted) setDirectory(data); })
      .catch(() => { if (!controller.signal.aborted) setLoadError('Не удалось загрузить список сотрудников.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reload]);

  const people = (directory?.staff ?? []).filter(person => person.active)
    .sort((a, b) => a.name.localeCompare(b.name, 'ru') || a.code.localeCompare(b.code));

  async function change(action: () => Promise<void>) {
    if (!canEdit || busy || loading) return;
    setBusy(true);
    setActionError('');
    setFeedback('');
    try {
      await action();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Действие не выполнено. Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const code = String(values.get('code') ?? '').trim().toUpperCase();
    const name = String(values.get('name') ?? '').trim();
    const role = String(values.get('role') ?? 'manager');
    void change(async () => {
      await apiClient.addTaskStaff({ code, name, role });
      form.reset();
      setFeedback('Сотрудник добавлен.');
      setReload(value => value + 1);
    });
  }

  function makeInvite(person: TaskStaff) {
    void change(async () => {
      setInvite(null);
      const result = await apiClient.inviteTaskStaff(person.id);
      setInvite({ ...result, person });
      setDirectory(current => current && {
        ...current,
        staff: current.staff.map(staff => staff.id === person.id ? { ...staff, invite_pending: true } : staff),
      });
    });
  }

  async function copyInvite() {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite.link);
      setFeedback('Ссылка скопирована.');
    } catch {
      setFeedback('Выделите ссылку в поле и скопируйте вручную.');
    }
  }

  function revoke(person: TaskStaff) {
    return change(async () => {
      await apiClient.revokeTaskStaffTelegram(person.id);
      setDisconnect(null);
      setInvite(current => current?.person.id === person.id ? null : current);
      setFeedback(person.telegram_connected ? 'Telegram отключён.' : 'Ссылка отозвана.');
      setReload(value => value + 1);
    });
  }

  return <Card className="space-y-4 p-4 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold"><Send size={17} /> Telegram для поручений</h2>
          {directory && <Badge variant={directory.telegram_enabled ? 'success' : 'neutral'}>
            {directory.telegram_enabled ? 'Бот настроен' : 'Бот не настроен'}
          </Badge>}
        </div>
        <p className="mt-1 text-xs text-[var(--text-sub)]">
          Этот код указывается в колонке «ID сотрудника» в Google Таблице. Отправьте сотруднику персональную ссылку для подключения Telegram.
        </p>
      </div>
      <Button type="button" size="sm" variant="secondary" icon={RefreshCw} disabled={loading || busy}
        onClick={() => setReload(value => value + 1)}>Обновить</Button>
    </div>

    {loadError && <p className="workspace-warning text-sm" role="alert">{loadError}</p>}
    {actionError && <p className="workspace-warning text-sm" role="alert">{actionError}</p>}
    {feedback && <p className="text-sm text-[var(--text-sub)]" role="status">{feedback}</p>}
    {loading && directory === undefined && <DataLoading />}
    {directory === null && <p className="text-sm text-[var(--text-sub)]">Справочник поручений ещё недоступен на этом стенде.</p>}
    {directory && <>
      {canEdit && <form onSubmit={add} className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-[minmax(100px,.65fr)_minmax(140px,1fr)_minmax(130px,1fr)_auto] lg:items-end">
        <label className="grid gap-1">Код сотрудника
          <input className={inputClass} name="code" placeholder="EMP-017" required maxLength={64}
            pattern="[A-Za-z0-9][A-Za-z0-9_\-]*" disabled={busy || loading} />
        </label>
        <label className="grid gap-1">Имя
          <input className={inputClass} name="name" required maxLength={255} disabled={busy || loading} />
        </label>
        <label className="grid gap-1">Роль
          <FormSelect className={inputClass} name="role" aria-label="Роль" defaultValue="manager" disabled={busy || loading}>
            {ENTERPRISE_ROLES.map(item => <option key={item.id} value={item.id}>{item.shortName}</option>)}
          </FormSelect>
        </label>
        <Button type="submit" icon={UserPlus} disabled={busy || loading}>Добавить сотрудника</Button>
      </form>}

      {invite && <div className="space-y-2 rounded-xl border border-[var(--card-border)] p-3 text-sm">
        <p><strong>{invite.person.name}</strong> · {invite.person.code}</p>
        <p className="text-[var(--text-sub)]">Ссылка действует до {expiryFormat.format(new Date(invite.expires_at))}.</p>
        <label className="grid gap-1">Персональная ссылка
          <input className={inputClass} readOnly value={invite.link} onFocus={event => event.currentTarget.select()} />
        </label>
        <Button type="button" size="sm" variant="secondary" icon={Copy} onClick={() => void copyInvite()}>Скопировать ссылку</Button>
      </div>}

      {people.length === 0 && <p className="text-sm text-[var(--text-sub)]">Список сотрудников пока пуст.</p>}
      {people.length > 0 && <ul className="divide-y divide-[var(--card-border)] border-t border-[var(--card-border)]">
        {people.map(person => <li className="flex flex-wrap items-center justify-between gap-2 py-2.5" key={person.id}>
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
            <strong className="break-all">{person.name}</strong>
            <code className="break-all text-xs text-[var(--text-sub)]">{person.code}</code>
            {person.role && <span className="text-xs text-[var(--text-sub)]">
              {ENTERPRISE_ROLES.find(item => item.id === person.role)?.shortName ?? person.role}
            </span>}
            <Badge variant={person.active && person.telegram_connected ? 'success' : 'neutral'}>
              {person.active ? person.telegram_connected ? 'Telegram подключён' : person.invite_pending ? 'Ожидает подключения' : 'Telegram не подключён' : 'Неактивен'}
            </Badge>
          </div>
          {canEdit && <div className="flex flex-wrap items-center gap-2">
            {person.telegram_connected ?
              <Button type="button" className="w-44 justify-center" size="sm" variant="secondary" disabled={busy || loading}
                onClick={() => setDisconnect(person)}>Отключить Telegram</Button>
              : <Button type="button" className="w-44 justify-center" size="sm" variant="secondary" disabled={busy || loading || !directory.telegram_enabled}
                onClick={() => makeInvite(person)}>{person.invite_pending ? 'Выдать новую ссылку' : 'Выдать ссылку'}</Button>}
            {!person.telegram_connected && person.invite_pending && <Button type="button" size="sm" variant="secondary"
              disabled={busy || loading} onClick={() => setDisconnect(person)}>Отозвать ссылку</Button>}
            <button type="button" className="workspace-icon-button text-rose-600" disabled={busy || loading}
              onClick={() => { setActionError(''); setRemove(person); }} aria-label={`Удалить сотрудника ${person.name}`} title="Удалить сотрудника">
              <Trash2 size={16} />
            </button>
          </div>}
        </li>)}
      </ul>}
    </>}

    {remove && <ConfirmModal isOpen title="Удалить сотрудника из справочника?"
      variant="danger" isLoading={busy} confirmText="Удалить сотрудника"
      description={<>
        {remove.name} станет неактивным. Сотрудник исчезнет из списков назначения, а привязка и приглашения Telegram будут отключены.
        История поручений сохранится в кабинете и Google Таблице.
        {actionError && <p className="mt-2" role="alert">{actionError}</p>}
      </>}
      onConfirm={() => change(async () => {
        await apiClient.deactivateTaskStaff(remove.id);
        setInvite(current => current?.person.id === remove.id ? null : current);
        setRemove(null);
        setFeedback('Сотрудник удалён из справочника.');
        setReload(value => value + 1);
      })}
      onCancel={() => { setRemove(null); setActionError(''); }} />}

    {disconnect && <ConfirmModal isOpen title={disconnect.telegram_connected ? 'Отключить Telegram?' : 'Отозвать ссылку?'}
      variant="warning" isLoading={busy}
      description={<>
        {disconnect.telegram_connected ? `Новые уведомления для ${disconnect.name} перестанут приходить в этот чат.`
          : `По выданной ссылке для ${disconnect.name} больше нельзя подключить Telegram.`}
        {actionError && <p className="mt-2" role="alert">{actionError}</p>}
      </>}
      confirmText={disconnect.telegram_connected ? 'Отключить' : 'Отозвать'} onConfirm={() => revoke(disconnect)}
      onCancel={() => { setDisconnect(null); setActionError(''); }} />}
  </Card>;
}
