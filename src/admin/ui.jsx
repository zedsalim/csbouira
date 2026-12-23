import { useEffect, useRef, useState } from 'preact/hooks';
import {
  busy,
  call,
  change,
  changed,
  gone,
  known,
  loadTree,
  openFolder,
  question,
  round,
  session,
  toast,
  tree,
} from './api.js';
import { normalize } from './suggest.js';

export function use(source) {
  const [value, setValue] = useState(source.get);
  useEffect(() => {
    setValue(() => source.get());
    return source.listen((v) => setValue(() => v));
  }, [source]);
  return value;
}

export const Icon = ({ name, class: extra = '' }) => (
  <i class={`fas fa-${name} ${extra}`} aria-hidden="true" />
);
export const Spinner = ({ large }) => (
  <span
    class={`loading loading-spinner ${large ? 'loading-lg text-primary' : 'loading-sm'}`}
    role="status"
    aria-label="Loading"
  />
);
export const Loading = () => (
  <div class="flex justify-center py-20">
    <Spinner large />
  </div>
);
export const Empty = ({ icon, title, children }) => (
  <div class="panel items-center py-14 text-center">
    <Icon name={icon} class="text-3xl text-base-content/30" />
    <p class="font-semibold">{title}</p>
    {children && <p class="text-sm text-base-content/60">{children}</p>}
  </div>
);
export const Problem = ({ children, retry }) => (
  <div class="alert alert-error mb-4" role="alert">
    <span>{children}</span>
    <button class="btn btn-sm" onClick={retry}>
      Try again
    </button>
  </div>
);

/** Is this very action running, on this very thing? */
export const runs = (now, action, about = {}) =>
  now?.action === action &&
  Object.entries(about).every(
    ([k, v]) => JSON.stringify(now[k]) === JSON.stringify(v),
  );

/** Shows a spinner in place of its icon while its own action runs; every action waits for the one running. */
export function Action({
  icon,
  action,
  about,
  children,
  class: extra = '',
  disabled,
  ...rest
}) {
  const now = use(busy);
  const mine = runs(now, action, about);
  return (
    <button
      class={`btn ${extra}`}
      disabled={Boolean(now) || disabled}
      aria-busy={mine || undefined}
      {...rest}
    >
      {mine ? <Spinner /> : icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

/** Closes with its own buttons or the Esc and back keys, never by a click beside it: that would lose what was typed. */
export function Dialog({ title, onClose, wide, children }) {
  const ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog ref={ref} class="modal" onClose={onClose}>
      <div class={`modal-box ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
        <header class="mb-4 flex items-start justify-between gap-3">
          <h2 class="min-w-0 text-lg font-bold break-words">{title}</h2>
          <button
            type="button"
            class="btn btn-ghost btn-sm btn-circle"
            onClick={() => ref.current.close()}
            aria-label="Close"
          >
            <Icon name="xmark" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export const Field = ({ label, hint, children }) => (
  <label class="mb-4 block">
    <span class="mb-1.5 block text-sm font-semibold">{label}</span>
    {children}
    {hint && <small class="mt-1 block text-base-content/60">{hint}</small>}
  </label>
);

export function Toast() {
  const message = use(toast);
  const box = useRef();
  // A popover sits above open dialogs; showing it again puts it back on top.
  useEffect(() => {
    if (message) {
      box.current.hidePopover?.();
      box.current.showPopover?.();
    }
  }, [message]);
  return (
    <div ref={box} popover="manual" class="toast-box" role="status">
      {message && (
        <div
          class={`alert ${message.bad ? 'alert-error' : 'alert-success'} shadow-lg`}
        >
          <span>{message.text}</span>
          {message.action && (
            <button
              class="btn btn-sm"
              onClick={() => {
                message.onAction();
                toast.set(null);
              }}
            >
              {message.action}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function Confirm() {
  const asked = use(question);
  return (
    asked && (
      <Dialog
        key={asked.title}
        title={asked.title}
        onClose={() => asked.answer(false)}
      >
        {asked.text && (
          <p class="text-base-content/70 break-words">{asked.text}</p>
        )}
        <div class="modal-action">
          <button class="btn" autofocus onClick={() => asked.answer(false)}>
            Cancel
          </button>
          <button
            class={`btn ${asked.safe ? 'btn-primary' : 'btn-error'}`}
            onClick={() => asked.answer(true)}
          >
            {asked.action}
          </button>
        </div>
      </Dialog>
    )
  );
}

/** What is on screen, with the last change already made to it. */
const updated = (data) => {
  if (!data || !(gone.length || changed)) return data;
  if (Array.isArray(data))
    return data
      .filter((x) => !gone.includes(x.id))
      .map((x) => (x.id && x.id === changed?.id ? { ...x, ...changed } : x));
  return Object.fromEntries(
    Object.entries(data).map(([k, v]) => [
      k,
      Array.isArray(v) && k !== 'path' ? updated(v) : v,
    ]),
  );
};

/** Loads something, again after every change. → [data, error, reload, loading] */
export function useData(load, deps = []) {
  const [state, setState] = useState({});
  const [tries, setTries] = useState(0);
  const changes = use(round);
  useEffect(() => {
    let live = true;
    setState((s) => ({ data: updated(s.data), loading: true }));
    load().then(
      (data) => live && setState({ data }),
      (err) => live && setState((s) => ({ data: s.data, error: err.message })),
    );
    return () => {
      live = false;
    };
  }, [...deps, tries, changes]);
  return [state.data, state.error, () => setTries((t) => t + 1), state.loading];
}

/** What a folder holds: at once if anything is known of it, then as it really is now. */
export function useFolder(id) {
  const [live, error, retry, loading] = useData(
    async () => ({ of: id, ...(await openFolder(id)) }),
    [id],
  );
  use(tree);
  return { folder: live?.of === id ? live : known(id), error, retry, loading };
}

export const pathOf = (folder) => folder.path.map((p) => p.name).join(' › ');

export function NameDialog({
  title,
  label = 'Name',
  initial = '',
  action,
  run,
  about,
  onClose,
}) {
  const [name, setName] = useState(initial);
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (await run(name.trim())) onClose();
        }}
      >
        <Field label={label}>
          <input
            class="input w-full"
            value={name}
            onInput={(e) => setName(e.target.value)}
            maxLength="180"
            dir="auto"
            required
            autofocus
          />
        </Field>
        <div class="modal-action">
          <Action class="btn-primary" action={about} disabled={!name.trim()}>
            {action}
          </Action>
        </div>
      </form>
    </Dialog>
  );
}

/** Browse or search for a folder. at: folder id, '' for the list of years. */
export function FolderPicker({ at, onPick, hidden = [], suggestions = [] }) {
  const { folder, error, retry, loading } = useFolder(at);
  const [query, setQuery] = useState('');
  const [naming, setNaming] = useState(false);
  const all = use(tree);
  const { years } = use(session).me;
  useEffect(() => {
    loadTree().catch(() => {});
  }, []);
  const words = normalize(query).split(' ').filter(Boolean);
  const found =
    words.length && all
      ? [...all.values()]
          .filter(
            (f) =>
              years.includes(f.path[0].name) &&
              words.every((w) => normalize(pathOf(f)).includes(w)),
          )
          .sort((a, b) => a.path.length - b.path.length)
          .slice(0, 40)
      : null;
  const shown = (found || folder?.folders || []).filter(
    (f) => !hidden.includes(f.id),
  );
  const pick = (id) => {
    onPick(id);
    setQuery('');
  };
  return (
    <div>
      {suggestions.length > 0 && (
        <div class="mb-3">
          <p class="mb-1.5 text-sm font-semibold">Suggested</p>
          <div class="flex flex-col gap-1.5">
            {suggestions.map((f) => (
              <button
                type="button"
                key={f.id}
                class={`suggestion ${at === f.id ? 'is-on' : ''}`}
                aria-pressed={at === f.id}
                onClick={() => pick(f.id)}
              >
                <Icon name="folder" />
                <span>{pathOf(f)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <input
        type="search"
        class="input mb-2 w-full"
        value={query}
        onInput={(e) => setQuery(e.target.value)}
        placeholder="Search for a module or folder"
        aria-label="Search for a module or folder"
      />
      {!found && folder && <Path folder={folder} onOpen={pick} small />}
      {error && <Problem retry={retry}>{error}</Problem>}
      <ul class="rows max-h-64 overflow-y-auto">
        {shown.map((f) => (
          <li key={f.id}>
            <button type="button" class="row-main" onClick={() => pick(f.id)}>
              <Icon name="folder" class="text-primary" />
              <span class="row-text">
                <b dir="auto">{f.name}</b>
                {found && <small>{pathOf(f)}</small>}
              </span>
              <Icon name="chevron-right" class="text-xs text-base-content/40" />
            </button>
          </li>
        ))}
        {!shown.length && (
          <li class="p-4 text-center text-sm text-base-content/60">
            {(words.length && !all) || (loading && !folder) ? (
              <Spinner />
            ) : found ? (
              'No folder found'
            ) : (
              'No folders inside'
            )}
          </li>
        )}
      </ul>
      {at &&
        !found &&
        (naming ? (
          <NewFolder
            parent={at}
            onDone={(id) => {
              setNaming(false);
              if (id) pick(id);
            }}
          />
        ) : (
          <button
            type="button"
            class="btn btn-ghost btn-sm mt-2"
            onClick={() => setNaming(true)}
          >
            <Icon name="folder-plus" />
            New folder here
          </button>
        ))}
    </div>
  );
}

function NewFolder({ parent, onDone }) {
  const [name, setName] = useState('');
  const save = async () => {
    const made = await change(
      'mkdir',
      { parent, name: name.trim() },
      `Created “${name.trim()}”`,
    );
    if (made) onDone(made.id);
  };
  return (
    <div class="mt-2 flex gap-2">
      <input
        class="input input-sm flex-1"
        value={name}
        onInput={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (name.trim()) save();
          }
        }}
        placeholder="Folder name"
        aria-label="Folder name"
        autofocus
      />
      <Action
        type="button"
        class="btn-primary btn-sm"
        action="mkdir"
        disabled={!name.trim()}
        onClick={save}
      >
        Create
      </Action>
      <button
        type="button"
        class="btn btn-ghost btn-sm"
        onClick={() => onDone()}
      >
        Cancel
      </button>
    </div>
  );
}

export const Path = ({ folder, onOpen, small }) => (
  <nav class={`path ${small ? 'text-sm' : ''}`} aria-label="Path">
    <button type="button" onClick={() => onOpen('')}>
      All years
    </button>
    {folder.path.map((p, i) => (
      <span key={p.id}>
        <Icon name="chevron-right" />
        <button
          type="button"
          dir="auto"
          onClick={() => onOpen(p.id)}
          aria-current={i === folder.path.length - 1 ? 'page' : undefined}
        >
          {p.name}
        </button>
      </span>
    ))}
  </nav>
);

/** A file in Google's own viewer, filling the window. before: what must happen first (a waiting file is private). */
export function Preview({ file, before, onClose, children }) {
  const [state, setState] = useState(before ? 'opening' : 'ready');
  const [slow, setSlow] = useState(true);
  const start = () => {
    setState('opening');
    before().then(
      () => setState('ready'),
      (err) => setState({ error: err.message }),
    );
  };
  useEffect(() => {
    if (before) start();
  }, []);
  const ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      class="preview"
      onClose={onClose}
      aria-label={`Preview of ${file.title || file.name}`}
    >
      <header>
        <button
          class="btn btn-ghost btn-sm"
          onClick={() => ref.current.close()}
        >
          <Icon name="arrow-left" />
          Back
        </button>
        <h2 dir="auto">{file.title || file.name}</h2>
        <a
          class="btn btn-ghost btn-sm"
          href={`https://drive.google.com/file/d/${file.id}/view`}
          target="_blank"
          rel="noopener"
        >
          <Icon name="up-right-from-square" />
          <span class="max-sm:sr-only">Open in Drive</span>
        </a>
      </header>
      <div class="preview-body">
        {state.error ? (
          <div class="text-center">
            <p class="mb-3">{state.error}</p>
            <button class="btn btn-primary" onClick={start}>
              Try again
            </button>
          </div>
        ) : (
          <>
            {(state === 'opening' || slow) && (
              <div class="absolute text-center">
                <Spinner large />
                <p class="mt-3 text-sm text-base-content/70">
                  Loading the file, this may take a moment…
                </p>
              </div>
            )}
            {state === 'ready' && (
              <iframe
                src={`https://drive.google.com/file/d/${file.id}/preview`}
                title={file.title || file.name}
                allow="autoplay; fullscreen"
                onLoad={() => setSlow(false)}
              />
            )}
          </>
        )}
      </div>
      {children && <footer>{children}</footer>}
    </dialog>
  );
}
export const share = (id) => () => call('preview', { id });

export const when = (date) => {
  const d = new Date(date);
  return date && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '';
};
export const size = (bytes) =>
  !bytes
    ? ''
    : bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / 1024 / 1024).toFixed(1).replace('.0', '')} MB`;
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const fileIcon = (name = '') =>
  ({
    pdf: 'file-pdf',
    doc: 'file-word',
    docx: 'file-word',
    ppt: 'file-powerpoint',
    pptx: 'file-powerpoint',
    xls: 'file-excel',
    xlsx: 'file-excel',
    zip: 'file-zipper',
    rar: 'file-zipper',
    jpg: 'file-image',
    jpeg: 'file-image',
    png: 'file-image',
    mp4: 'file-video',
  })[name.split('.').pop().toLowerCase()] || 'file-lines';
