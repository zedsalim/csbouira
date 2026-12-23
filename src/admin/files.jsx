import { useEffect, useRef, useState } from 'preact/hooks';
import {
  ask,
  busy,
  call,
  change,
  forgetFolders,
  notify,
  round,
} from './api.js';
import { readFileAsBase64 } from '../utils/helpers.js';
import {
  Action,
  Dialog,
  Empty,
  fileIcon,
  FolderPicker,
  Icon,
  Loading,
  NameDialog,
  Path,
  plural,
  Preview,
  Problem,
  size,
  Spinner,
  use,
  useFolder,
  when,
} from './ui.jsx';

const MAX = 25 * 1024 * 1024;

export function Files({ id, go }) {
  const { folder, error, retry, loading } = useFolder(id);
  const [selected, setSelected] = useState([]);
  const [dialog, setDialog] = useState(null); // { type, items }
  const [viewing, setViewing] = useState(null);
  useEffect(() => setSelected([]), [id]);
  if (!folder)
    return error ? <Problem retry={retry}>{error}</Problem> : <Loading />;

  const isTop = !folder.path.length; // the list of years: nothing to change there
  const items = [
    ...folder.folders.map((f) => ({ ...f, isFolder: true })),
    ...folder.files,
  ];
  const chosen = items.filter((i) => selected.includes(i.id));
  const toggle = (item) =>
    setSelected((s) =>
      s.includes(item) ? s.filter((x) => x !== item) : [...s, item],
    );
  const remove = async (list) => {
    const one = list.length === 1;
    if (
      !(await ask(
        one
          ? `Delete “${list[0].name}”?`
          : `Delete ${plural(list.length, 'item')}?`,
        `${list.some((i) => i.isFolder) ? 'Everything inside a folder is deleted with it. ' : ''}Students will no longer see it on the site.`,
        'Delete',
      ))
    )
      return;
    const ids = list.map((i) => i.id);
    if (
      await change(
        'trash',
        { ids },
        one
          ? `Deleted “${list[0].name}”`
          : `Deleted ${plural(ids.length, 'item')}`,
        {
          action: 'Undo',
          onAction: () => change('untrash', { ids }, 'Restored'),
        },
      )
    )
      setSelected([]);
  };
  return (
    <>
      <div class="flex min-h-9 items-center gap-2">
        <Path folder={folder} onOpen={go} />
        {loading && <Spinner />}
      </div>
      {error && <Problem retry={retry}>{error}</Problem>}
      {!isTop &&
        (selected.length ? (
          <div class="toolbar is-selecting">
            <b>{selected.length} selected</b>
            <button
              class="btn btn-sm btn-primary"
              onClick={() => setDialog({ type: 'move', items: chosen })}
            >
              <Icon name="folder-open" />
              Move
            </button>
            <button class="btn btn-sm btn-error" onClick={() => remove(chosen)}>
              <Icon name="trash" />
              Delete
            </button>
            <button
              class="btn btn-sm btn-ghost"
              onClick={() => setSelected([])}
            >
              Cancel
            </button>
          </div>
        ) : (
          <div class="toolbar">
            <button
              class="btn btn-sm"
              onClick={() => setDialog({ type: 'mkdir' })}
            >
              <Icon name="folder-plus" />
              New folder
            </button>
            <Uploader key={folder.id} folder={folder} />
          </div>
        ))}
      {items.length ? (
        <ul class="rows">
          {items.map((item) => (
            <li
              key={item.id}
              class={selected.includes(item.id) ? 'is-selected' : ''}
            >
              {!isTop && (
                <label class="row-check">
                  <input
                    type="checkbox"
                    class="checkbox checkbox-sm"
                    checked={selected.includes(item.id)}
                    onChange={() => toggle(item.id)}
                    aria-label={`Select ${item.name}`}
                  />
                </label>
              )}
              <button
                class="row-main"
                onClick={() => (item.isFolder ? go(item.id) : setViewing(item))}
              >
                <Icon
                  name={item.isFolder ? 'folder' : fileIcon(item.name)}
                  class={
                    item.isFolder ? 'text-primary' : 'text-base-content/50'
                  }
                />
                <span class="row-text">
                  <b dir="auto">{item.name}</b>
                  {!item.isFolder && item.size > 0 && (
                    <small>
                      {size(item.size)} · {when(item.date)}
                    </small>
                  )}
                </span>
              </button>
              {!isTop && (
                <span class="row-actions">
                  <button
                    class="btn btn-ghost btn-sm btn-square"
                    onClick={() => setDialog({ type: 'rename', items: [item] })}
                    title="Rename"
                    aria-label={`Rename ${item.name}`}
                  >
                    <Icon name="pen" />
                  </button>
                  <button
                    class="btn btn-ghost btn-sm btn-square"
                    onClick={() => setDialog({ type: 'move', items: [item] })}
                    title="Move"
                    aria-label={`Move ${item.name}`}
                  >
                    <Icon name="folder-open" />
                  </button>
                  <Action
                    class="btn-ghost btn-sm btn-square text-error"
                    icon="trash"
                    action="trash"
                    about={{ ids: [item.id] }}
                    onClick={() => remove([item])}
                    title="Delete"
                    aria-label={`Delete ${item.name}`}
                  />
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Empty icon="folder-open" title="This folder is empty" />
      )}

      {dialog?.type === 'mkdir' && (
        <NameDialog
          title={`New folder in “${folder.name || folder.path.at(-1).name}”`}
          label="Folder name"
          action="Create"
          about="mkdir"
          onClose={() => setDialog(null)}
          run={(name) =>
            change('mkdir', { parent: id, name }, `Created “${name}”`)
          }
        />
      )}
      {dialog?.type === 'rename' && (
        <NameDialog
          title="Rename"
          initial={dialog.items[0].name}
          action="Save"
          about="rename"
          onClose={() => setDialog(null)}
          run={(name) =>
            change('rename', { id: dialog.items[0].id, name }, 'Renamed')
          }
        />
      )}
      {dialog?.type === 'move' && (
        <MoveDialog
          items={dialog.items}
          from={id}
          onClose={() => setDialog(null)}
          onDone={() => setSelected([])}
        />
      )}
      {viewing && <Preview file={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

function MoveDialog({ items, from, onClose, onDone }) {
  const [to, setTo] = useState(from);
  const { folder } = useFolder(to);
  const name = folder?.path.at(-1)?.name;
  return (
    <Dialog
      wide
      title={
        items.length === 1
          ? `Move “${items[0].name}”`
          : `Move ${plural(items.length, 'item')}`
      }
      onClose={onClose}
    >
      <FolderPicker at={to} onPick={setTo} hidden={items.map((i) => i.id)} />
      <div class="modal-action">
        <Action
          class="btn-primary"
          icon="folder-open"
          action="move"
          disabled={!to || to === from || !name}
          onClick={async () => {
            if (
              await change(
                'move',
                { ids: items.map((i) => i.id), to },
                `Moved to “${name}”`,
              )
            ) {
              onDone();
              onClose();
            }
          }}
        >
          <span class="max-w-64 truncate">
            {to === from || !name
              ? 'Choose another folder'
              : `Move to “${name}”`}
          </span>
        </Action>
      </div>
    </Dialog>
  );
}

/** Sends files one by one; each keeps its own result. */
function Uploader({ folder }) {
  const input = useRef();
  const [files, setFiles] = useState([]); // { name, state: 'waiting' | 'sending' | 'done' | error text }
  const now = use(busy);
  const sending = files.some(
    (f) => f.state === 'waiting' || f.state === 'sending',
  );
  useEffect(() => {
    if (!sending) return;
    const warn = (e) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [sending]);
  const send = async (list) => {
    if (!list.length) return;
    setFiles(list.map((f) => ({ name: f.name, state: 'waiting' })));
    const mark = (i, state) =>
      setFiles((all) => all.map((f, n) => (n === i ? { ...f, state } : f)));
    let failed = 0;
    for (const [i, file] of list.entries()) {
      mark(i, 'sending');
      try {
        if (file.size > MAX) throw new Error('Larger than 25 MB');
        await call('upload', {
          parent: folder.id,
          fileName: file.name,
          mime: file.type,
          data: await readFileAsBase64(file),
        });
        mark(i, 'done');
      } catch (err) {
        failed++;
        mark(i, err.message);
      }
    }
    forgetFolders();
    round.set(round.get() + 1);
    if (failed)
      notify(`${plural(failed, 'file')} could not be uploaded`, { bad: true });
    else {
      notify(`Uploaded ${plural(list.length, 'file')}`);
      setFiles([]);
    }
  };
  return (
    <>
      <button
        class="btn btn-sm btn-primary"
        disabled={sending || Boolean(now)}
        onClick={() => input.current.click()}
      >
        {sending ? <Spinner /> : <Icon name="upload" />}Upload files
      </button>
      <small class="text-base-content/60">Up to 25 MB each</small>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          send([...e.target.files]);
          e.target.value = '';
        }}
      />
      {files.length > 0 && (
        <ul class="rows w-full">
          {files.map((f, i) => (
            <li key={i} class="gap-3 px-4 py-2 text-sm">
              {f.state === 'sending' ? (
                <Spinner />
              ) : (
                <Icon
                  name={
                    f.state === 'done'
                      ? 'check'
                      : f.state === 'waiting'
                        ? 'clock'
                        : 'triangle-exclamation'
                  }
                  class={
                    f.state === 'done'
                      ? 'text-success'
                      : f.state === 'waiting'
                        ? ''
                        : 'text-error'
                  }
                />
              )}
              <span class="min-w-0 flex-1 truncate" dir="auto">
                {f.name}
              </span>
              <span class="text-base-content/60">
                {{
                  waiting: 'Waiting',
                  sending: 'Uploading…',
                  done: 'Uploaded',
                }[f.state] || f.state}
              </span>
            </li>
          ))}
          {!sending && (
            <li class="p-2">
              <button class="btn btn-ghost btn-sm" onClick={() => setFiles([])}>
                Hide
              </button>
            </li>
          )}
        </ul>
      )}
    </>
  );
}
