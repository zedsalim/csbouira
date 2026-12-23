import { useEffect, useMemo, useState } from 'preact/hooks';
import { ask, change, loadTree, session, tree } from './api.js';
import { suggest } from './suggest.js';
import {
  Action,
  Dialog,
  Empty,
  Field,
  fileIcon,
  FolderPicker,
  Icon,
  Loading,
  pathOf,
  plural,
  Preview,
  Problem,
  share,
  size,
  use,
  useFolder,
  when,
} from './ui.jsx';

const LIMIT = 50; // approved or rejected at once (gas/Code.gs)
const PAGE = 100;

export function Uploads({ data, error, retry }) {
  const { me } = use(session);
  const [tab, setTab] = useState('waiting');
  const [year, setYear] = useState('');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [selected, setSelected] = useState([]);
  const [viewing, setViewing] = useState(null);
  const [approving, setApproving] = useState(null); // the files
  useEffect(() => {
    loadTree().catch(() => {});
  }, []);
  useEffect(() => {
    setSelected([]);
    setShown(PAGE);
  }, [tab, year, query]);
  if (!data)
    return error ? <Problem retry={retry}>{error}</Problem> : <Loading />;

  const all = data[tab];
  const word = query.trim().toLowerCase();
  const list = all.filter(
    (u) =>
      (!year || u.year === year) &&
      (!word ||
        [u.title, u.name, u.email, u.module, u.kind]
          .join(' ')
          .toLowerCase()
          .includes(word)),
  );
  const page = list.slice(0, shown);
  const years = [...new Set([...me.years, ...all.map((u) => u.year)])].filter(
    (y) => y && all.some((u) => u.year === y),
  );
  const chosen = data.waiting.filter((u) => selected.includes(u.id));
  const pickable = page.slice(0, LIMIT).map((u) => u.id);
  const toggle = (id) =>
    setSelected((s) =>
      s.includes(id) ? s.filter((x) => x !== id) : [...s, id],
    );
  const done = () => {
    setSelected([]);
    setViewing(null);
    setApproving(null);
  };
  const reject = async (files) => {
    const one = files.length === 1;
    if (
      !(await ask(
        one
          ? `Reject “${files[0].title}”?`
          : `Reject ${plural(files.length, 'file')}?`,
        'It goes to the Drive trash and will not be published.',
        'Reject',
      ))
    )
      return;
    const ids = files.map((f) => f.id);
    if (
      await change(
        'reject',
        { ids },
        `Rejected ${plural(ids.length, 'file')}`,
        {
          action: 'Undo',
          onAction: () => change('unreject', { ids }, 'Back in the list'),
        },
      )
    )
      done();
  };
  const decisions = (files, small = 'btn-sm') => (
    <>
      <Action
        class={`btn-primary ${small}`}
        icon="check"
        action="approve"
        about={{ ids: files.map((f) => f.id) }}
        onClick={() => setApproving(files)}
      >
        Approve
      </Action>
      <Action
        class={`is-danger ${small}`}
        icon="xmark"
        action="reject"
        about={{ ids: files.map((f) => f.id) }}
        onClick={() => reject(files)}
      >
        Reject
      </Action>
    </>
  );
  return (
    <>
      {error && <Problem retry={retry}>{error}</Problem>}
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <div class="join" role="group" aria-label="Status">
          {[
            ['waiting', 'Unreviewed'],
            ['reviewed', 'Reviewed'],
          ].map(([id, name]) => (
            <button
              key={id}
              class={`btn btn-sm join-item ${tab === id ? 'btn-primary' : ''}`}
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
            >
              {name}
              <span class="badge badge-sm">{data[id].length}</span>
            </button>
          ))}
        </div>
        <select
          class="select select-sm w-auto"
          value={year}
          onChange={(e) => setYear(e.target.value)}
          aria-label="Year"
        >
          <option value="">All years</option>
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
        <input
          type="search"
          class="input input-sm min-w-40 flex-1"
          value={query}
          onInput={(e) => setQuery(e.target.value)}
          placeholder="Search by file, student or module"
          aria-label="Search uploads"
        />
      </div>
      {tab === 'waiting' && list.length > 0 && (
        <div class={`toolbar ${selected.length ? 'is-selecting' : ''}`}>
          <label class="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              class="checkbox checkbox-sm"
              checked={
                selected.length > 0 &&
                pickable.every((id) => selected.includes(id))
              }
              onChange={(e) => setSelected(e.target.checked ? pickable : [])}
            />
            {selected.length ? (
              <b>{selected.length} selected</b>
            ) : (
              `Select ${list.length > LIMIT ? `the first ${LIMIT}` : 'all'}`
            )}
          </label>
          {selected.length > 0 && decisions(chosen)}
        </div>
      )}
      {!list.length ? (
        <Empty
          icon="inbox"
          title={
            all.length
              ? 'Nothing matches your search'
              : tab === 'waiting'
                ? 'Everything is reviewed'
                : 'Nothing reviewed yet'
          }
        >
          {!all.length &&
            tab === 'waiting' &&
            'Files sent with the upload form appear here.'}
        </Empty>
      ) : tab === 'waiting' ? (
        <ul class="grid gap-3 lg:grid-cols-2">
          {page.map((u) => (
            <li
              key={u.id}
              class={`panel ${selected.includes(u.id) ? 'is-selected' : ''}`}
            >
              <div class="flex items-start gap-3">
                <input
                  type="checkbox"
                  class="checkbox checkbox-sm mt-1"
                  checked={selected.includes(u.id)}
                  disabled={
                    !selected.includes(u.id) && selected.length >= LIMIT
                  }
                  onChange={() => toggle(u.id)}
                  aria-label={`Select ${u.title}`}
                />
                <div class="min-w-0 flex-1">
                  <h2 class="font-semibold break-words" dir="auto">
                    <Icon
                      name={fileIcon(u.title)}
                      class="me-2 text-base-content/50"
                    />
                    {u.title}
                  </h2>
                  <p class="mt-1 text-sm">
                    <Facts u={u} />
                  </p>
                  <p class="mt-1 text-sm break-words text-base-content/60">
                    {[u.name, when(u.date), size(u.size)]
                      .filter(Boolean)
                      .join(' · ')}
                    {u.email && (
                      <>
                        {' '}
                        ·{' '}
                        <a class="link" href={`mailto:${u.email}`}>
                          {u.email}
                        </a>
                      </>
                    )}
                  </p>
                </div>
              </div>
              <div class="flex flex-wrap gap-2">
                <button class="btn btn-sm" onClick={() => setViewing(u)}>
                  <Icon name="eye" />
                  Preview
                </button>
                {decisions([u])}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <ul class="rows">
          {page.map((u, i) => (
            <li key={i} class="flex-wrap gap-x-4 gap-y-1 px-4 py-3">
              <div class="min-w-0 flex-1 basis-60">
                <p class="text-sm font-semibold">
                  <Facts u={u} />
                </p>
                <p class="text-sm break-words text-base-content/60">
                  {[u.name, when(u.date), u.email].filter(Boolean).join(' · ')}
                </p>
              </div>
              <span
                class={`badge badge-soft ${{ Approved: 'badge-success', Rejected: 'badge-error' }[u.status] || 'badge-neutral'}`}
              >
                {u.status}
                {u.by && ` by ${u.by}`}
              </span>
              {u.status !== 'Rejected' && /^https:\/\//.test(u.link) && (
                <a
                  class="btn btn-ghost btn-sm"
                  href={u.link}
                  target="_blank"
                  rel="noopener"
                >
                  <Icon name="up-right-from-square" />
                  Open
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {list.length > shown && (
        <button class="btn mt-4 w-full" onClick={() => setShown(shown + PAGE)}>
          Show more ({list.length - shown} left)
        </button>
      )}
      {viewing && (
        <Preview
          file={viewing}
          before={share(viewing.id)}
          onClose={() => setViewing(null)}
        >
          {decisions([viewing], '')}
        </Preview>
      )}
      {approving && (
        <Approve
          files={approving}
          onClose={() => setApproving(null)}
          onDone={done}
        />
      )}
    </>
  );
}

const Facts = ({ u }) => (
  <>
    {[u.year, u.semester, u.module, u.kind].filter(Boolean).join(' › ') ||
      'No details given'}
  </>
);

function Approve({ files, onClose, onDone }) {
  const [first] = files;
  const all = use(tree);
  const { me } = use(session);
  const ideas = useMemo(() => suggest(all, first), [all, first]);
  const home = me.years.includes(first.year)
    ? all &&
      [...all.values()].find(
        (f) => f.path.length === 1 && f.name === first.year,
      )?.id
    : '';
  const [picked, setPicked] = useState(null); // null: not touched yet, so the best idea
  const to = picked ?? ideas[0]?.id ?? home ?? '';
  const { folder } = useFolder(to);
  const [name, setName] = useState(first.title);
  const single = files.length === 1;
  const ready = to && folder?.path.length > 0;
  return (
    <Dialog
      wide
      title={
        single
          ? 'Approve and publish'
          : `Approve ${plural(files.length, 'file')} into one folder`
      }
      onClose={onClose}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await change(
              'approve',
              { ids: files.map((f) => f.id), to, ...(single && { name }) },
              `Published in ${pathOf(folder)}`,
            )
          )
            onDone();
        }}
      >
        {single ? (
          <Field label="File name on the site">
            <input
              class="input w-full"
              value={name}
              onInput={(e) => setName(e.target.value)}
              maxLength="180"
              dir="auto"
              required
            />
          </Field>
        ) : (
          <ul class="mb-4 max-h-24 list-inside list-disc overflow-y-auto text-sm text-base-content/70">
            {files.map((f) => (
              <li key={f.id} class="truncate" dir="auto">
                {f.title}
              </li>
            ))}
          </ul>
        )}
        <p class="mb-3 text-sm text-base-content/70">
          The student wrote:{' '}
          <b class="text-base-content">
            <Facts u={first} />
          </b>
        </p>
        <FolderPicker at={to} onPick={setPicked} suggestions={ideas} />
        <div class="destination" role="status">
          {ready ? (
            <>
              Will be published in<b dir="auto">{pathOf(folder)}</b>
            </>
          ) : (
            'Choose a folder above'
          )}
        </div>
        <div class="modal-action">
          <Action
            type="submit"
            class="btn-primary"
            icon="check"
            action="approve"
            disabled={!ready || (single && !name.trim())}
          >
            Approve and publish
          </Action>
        </div>
      </form>
    </Dialog>
  );
}
