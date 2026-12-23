import { useState } from 'preact/hooks';
import { ask, change } from './api.js';
import {
  Action,
  Dialog,
  Empty,
  Field,
  Icon,
  Loading,
  Problem,
  when,
} from './ui.jsx';

/** Neither answered nor marked as seen. */
export const isNew = (m) => !m.reply && !m.seen;

export function Messages({ data, error, retry }) {
  const [replying, setReplying] = useState(null);
  if (!data)
    return error ? <Problem retry={retry}>{error}</Problem> : <Loading />;
  if (!data.length)
    return (
      <Empty icon="envelope-open" title="No messages yet">
        Messages from the contact form appear here.
      </Empty>
    );
  const list = [...data.filter(isNew), ...data.filter((m) => !isNew(m))];
  const remove = async (m) =>
    (await ask(
      'Delete this message?',
      `From ${m.name || m.email}. This cannot be undone.`,
      'Delete',
    )) && change('deleteMessage', { id: m.id }, 'Message deleted');
  return (
    <>
      {error && <Problem retry={retry}>{error}</Problem>}
      <ul class="grid gap-3">
        {list.map((m) => (
          <li key={m.id} class={`panel ${isNew(m) ? '' : 'is-done'}`}>
            <div>
              <h2 class="font-semibold" dir="auto">
                {m.name || m.email}
              </h2>
              <p class="text-sm break-words text-base-content/60">
                <a class="link" href={`mailto:${m.email}`}>
                  {m.email}
                </a>{' '}
                · {when(m.date)}
              </p>
            </div>
            <p class="break-words whitespace-pre-wrap" dir="auto">
              {m.text}
            </p>
            {m.reply && (
              <div class="destination mt-0">
                <span>Reply{m.by && ` by ${m.by}`}</span>
                <p class="break-words whitespace-pre-wrap" dir="auto">
                  {m.reply}
                </p>
              </div>
            )}
            <div class="flex flex-wrap gap-2">
              {!m.reply && (
                <button
                  class="btn btn-primary btn-sm"
                  onClick={() => setReplying(m)}
                >
                  <Icon name="reply" />
                  Reply
                </button>
              )}
              <Action
                class="is-danger btn-sm"
                icon="trash"
                action="deleteMessage"
                about={{ id: m.id }}
                onClick={() => remove(m)}
              >
                Delete
              </Action>
              {!m.reply && (
                <Action
                  class="btn-sm"
                  icon={m.seen ? 'rotate-left' : 'check-double'}
                  action="seen"
                  about={{ id: m.id }}
                  onClick={() => change('seen', { id: m.id, seen: !m.seen })}
                >
                  {m.seen ? 'Mark as new' : 'Seen'}
                </Action>
              )}
              {m.seen && !m.reply && (
                <span class="self-center text-sm text-base-content/60">
                  <Icon name="check-double" class="me-1.5 text-success" />
                  Seen by {m.seen}
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
      {replying && (
        <Reply message={replying} onClose={() => setReplying(null)} />
      )}
    </>
  );
}

function Reply({ message, onClose }) {
  const [reply, setReply] = useState('');
  return (
    <Dialog
      wide
      title={`Reply to ${message.name || message.email}`}
      onClose={onClose}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (await change('reply', { id: message.id, reply }, 'Reply sent'))
            onClose();
        }}
      >
        <p
          class="destination mt-0 mb-4 max-h-40 overflow-y-auto break-words whitespace-pre-wrap"
          dir="auto"
        >
          {message.text}
        </p>
        <Field label="Your reply" hint={`Sent by email to ${message.email}`}>
          <textarea
            class="textarea w-full"
            rows="7"
            maxLength="5000"
            value={reply}
            onInput={(e) => setReply(e.target.value)}
            dir="auto"
            required
            autofocus
          />
        </Field>
        <div class="modal-action">
          <Action
            type="submit"
            class="btn-primary"
            icon="paper-plane"
            action="reply"
            disabled={!reply.trim()}
          >
            Send reply
          </Action>
        </div>
      </form>
    </Dialog>
  );
}
