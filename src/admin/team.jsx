import { useState } from 'preact/hooks';
import { CONFIG } from '../config.js';
import { ask, call, change, notify, session } from './api.js';
import {
  Action,
  Dialog,
  Empty,
  Field,
  Icon,
  Loading,
  Problem,
  use,
  useData,
  when,
} from './ui.jsx';

const YEARS = Object.values(CONFIG.years).flat();
export const ROLES = {
  super: ['Super user', 'Everything, including removing members'],
  moderator: [
    'Moderator',
    'Everything, and adds managers and publishers. Cannot add moderators or remove members',
  ],
  manager: ['Manager', 'Files, uploads and messages. No access to members'],
  publisher: [
    'Publisher',
    'Only the files and student uploads of the years you choose. No messages',
  ],
};

export function Team() {
  const { me } = use(session);
  const [data, error, retry] = useData(() => call('team').then((r) => r.team));
  const [editing, setEditing] = useState(null); // a member, or {} for a new one
  const [code, setCode] = useState(null); // { name, code }
  if (!data)
    return error ? <Problem retry={retry}>{error}</Problem> : <Loading />;
  const mine =
    me.role === 'super'
      ? ['moderator', 'manager', 'publisher']
      : ['manager', 'publisher'];
  const remove = async (m) =>
    (await ask(
      `Remove ${m.name}?`,
      'Their code stops working at once.',
      'Remove',
    )) && change('removeMember', { id: m.id }, `${m.name} was removed`);
  const renew = async (m) => {
    if (
      !(await ask(
        `New code for ${m.name}?`,
        'The old code stops working at once. Send them the new one.',
        'Create new code',
        { safe: true },
      ))
    )
      return;
    const made = await change('newCode', { id: m.id });
    if (made) setCode(made);
  };
  return (
    <>
      {error && <Problem retry={retry}>{error}</Problem>}
      <div class="toolbar">
        <button class="btn btn-primary btn-sm" onClick={() => setEditing({})}>
          <Icon name="user-plus" />
          Add member
        </button>
      </div>
      {code && (
        <div
          class="panel is-selected mb-4 flex-row flex-wrap items-start"
          role="status"
        >
          <div class="min-w-0 flex-1">
            <b>Code for {code.name}</b>
            <p class="text-sm">
              Send it to them now. It will not be shown again.
            </p>
            <code class="mt-2 inline-block rounded-lg bg-base-content/10 px-3 py-1.5 text-lg font-bold tracking-widest text-base-content select-all">
              {code.code}
            </code>
          </div>
          <button
            class="btn btn-sm"
            onClick={() =>
              navigator.clipboard
                .writeText(code.code)
                .then(() => notify('Code copied'))
            }
          >
            <Icon name="copy" />
            Copy
          </button>
          <button
            class="btn btn-ghost btn-sm btn-circle"
            onClick={() => setCode(null)}
            aria-label="Hide the code"
          >
            <Icon name="xmark" />
          </button>
        </div>
      )}
      <ul class="rows">
        {data.map((m) => (
          <li key={m.id} class="flex-wrap gap-x-4 gap-y-2 px-4 py-3">
            <div class="min-w-0 flex-1 basis-60">
              <p class="font-semibold" dir="auto">
                {m.name}
                {m.id === me.id && ' (you)'}
              </p>
              <p class="text-sm text-base-content/60">
                {ROLES[m.role][0]}
                {m.role === 'publisher' && `: ${m.years.join(', ')}`}
              </p>
            </div>
            {mine.includes(m.role) && (
              <div class="flex gap-1">
                <button
                  class="btn btn-ghost btn-sm"
                  onClick={() => setEditing(m)}
                  aria-label={`Edit ${m.name}`}
                >
                  <Icon name="pen" />
                  Edit
                </button>
                <Action
                  class="btn-ghost btn-sm"
                  icon="key"
                  action="newCode"
                  about={{ id: m.id }}
                  onClick={() => renew(m)}
                  aria-label={`New code for ${m.name}`}
                >
                  New code
                </Action>
                {me.role === 'super' && (
                  <Action
                    class="btn-ghost btn-sm text-error"
                    icon="trash"
                    action="removeMember"
                    about={{ id: m.id }}
                    onClick={() => remove(m)}
                    aria-label={`Remove ${m.name}`}
                  >
                    Remove
                  </Action>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing && (
        <Member
          member={editing}
          roles={mine}
          onClose={() => setEditing(null)}
          onAdded={setCode}
        />
      )}
    </>
  );
}

function Member({ member, roles, onClose, onAdded }) {
  const isNew = !member.id;
  const [name, setName] = useState(member.name || '');
  const [role, setRole] = useState(member.role || 'publisher');
  const [years, setYears] = useState(
    member.role === 'publisher' ? member.years : [],
  );
  const action = isNew ? 'addMember' : 'editMember';
  const save = async (e) => {
    e.preventDefault();
    const done = await change(
      action,
      { id: member.id, name: name.trim(), role, years },
      isNew ? `${name.trim()} was added` : 'Saved',
    );
    if (!done) return;
    if (isNew) onAdded(done);
    onClose();
  };
  return (
    <Dialog
      wide
      title={isNew ? 'Add member' : `Edit ${member.name}`}
      onClose={onClose}
    >
      <form onSubmit={save}>
        <Field label="Name">
          <input
            class="input w-full"
            value={name}
            onInput={(e) => setName(e.target.value)}
            maxLength="60"
            dir="auto"
            required
            autofocus
          />
        </Field>
        <fieldset class="mb-4">
          <legend class="mb-1.5 text-sm font-semibold">Role</legend>
          <div class="grid gap-2">
            {roles.map((r) => (
              <label key={r} class={`choice ${role === r ? 'is-on' : ''}`}>
                <input
                  type="radio"
                  class="radio radio-sm radio-primary mt-0.5"
                  name="role"
                  checked={role === r}
                  onChange={() => setRole(r)}
                />
                <span>
                  <b>{ROLES[r][0]}</b>
                  <small>{ROLES[r][1]}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {role === 'publisher' && (
          <fieldset>
            <legend class="mb-1.5 text-sm font-semibold">
              Years they can work on
            </legend>
            <div class="flex flex-wrap gap-2">
              {YEARS.map((y) => (
                <label
                  key={y}
                  class={`chip ${years.includes(y) ? 'is-on' : ''}`}
                >
                  <input
                    type="checkbox"
                    class="checkbox checkbox-xs checkbox-primary"
                    checked={years.includes(y)}
                    onChange={() =>
                      setYears((s) =>
                        s.includes(y) ? s.filter((x) => x !== y) : [...s, y],
                      )
                    }
                  />
                  {y}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div class="modal-action">
          <Action
            type="submit"
            class="btn-primary"
            action={action}
            disabled={!name.trim() || (role === 'publisher' && !years.length)}
          >
            {isNew ? 'Add and get their code' : 'Save'}
          </Action>
        </div>
      </form>
    </Dialog>
  );
}

export function Activity() {
  const [data, error, retry] = useData(() =>
    call('activity').then((r) => r.activity),
  );
  if (!data)
    return error ? <Problem retry={retry}>{error}</Problem> : <Loading />;
  if (!data.length)
    return (
      <Empty icon="clock-rotate-left" title="Nothing yet">
        Every change made here is listed with who made it.
      </Empty>
    );
  return (
    <ul class="rows">
      {data.map((a, i) => (
        <li key={i} class="flex-wrap gap-x-4 px-4 py-2.5 text-sm">
          <span class="min-w-0 flex-1 basis-60 break-words">
            <b dir="auto">{a.name}</b> · {a.action}
            {a.detail && (
              <small class="block break-words text-base-content/60" dir="auto">
                {a.detail}
              </small>
            )}
          </span>
          <span class="text-base-content/60">{when(a.date)}</span>
        </li>
      ))}
    </ul>
  );
}
