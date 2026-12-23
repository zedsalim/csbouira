import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import '../style.css';
import './admin.css';
import logo from '../../images/csb-nav-logo.png';
import { CONFIG } from '../config.js';
import { ask, busy, call, round, session } from './api.js';
import { Files } from './files.jsx';
import { isNew, Messages } from './messages.jsx';
import { Activity, ROLES, Team } from './team.jsx';
import { Confirm, Icon, Spinner, Toast, use, useData } from './ui.jsx';
import { Uploads } from './uploads.jsx';

/** The address holds the tab and folder (#files/<id>), so the phone's back button goes back a step. */
function useAddress() {
  const read = () => location.hash.slice(1).split('/');
  const [at, setAt] = useState(read);
  useEffect(() => {
    const follow = () => {
      setAt(read());
      scrollTo(0, 0);
    };
    addEventListener('hashchange', follow);
    return () => removeEventListener('hashchange', follow);
  }, []);
  return at;
}

function Theme() {
  const [dark, setDark] = useState(
    document.documentElement.dataset.theme !== CONFIG.theme.light,
  );
  const flip = () => {
    const name = dark ? CONFIG.theme.light : CONFIG.theme.dark;
    document.documentElement.dataset.theme = name;
    localStorage.setItem('theme', name);
    setDark(!dark);
  };
  return (
    <button
      class="btn btn-ghost btn-sm btn-square"
      onClick={flip}
      title={dark ? 'Light mode' : 'Dark mode'}
      aria-label={dark ? 'Light mode' : 'Dark mode'}
    >
      <Icon name={dark ? 'sun' : 'moon'} />
    </button>
  );
}

function Login() {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const enter = async (e) => {
    e.preventDefault();
    setSending(true);
    setError('');
    try {
      const { token, me } = await call('login', { code });
      session.set({ token, me });
    } catch (err) {
      setError(err.message);
      setSending(false);
    }
  };
  return (
    <main class="flex min-h-dvh items-center justify-center p-4">
      <form class="panel w-full max-w-sm gap-4 p-6" onSubmit={enter}>
        <img src={logo} alt="CS Bouira" class="mx-auto h-14 w-auto" />
        <h1 class="text-center text-xl font-bold">Team dashboard</h1>
        <label>
          <span class="mb-1.5 block text-sm font-semibold">Your code</span>
          <input
            type="password"
            class="input w-full"
            value={code}
            onInput={(e) => setCode(e.target.value)}
            autocomplete="current-password"
            required
            autofocus
          />
        </label>
        {error && (
          <p class="text-sm text-error" role="alert">
            {error}
          </p>
        )}
        <button class="btn btn-primary" disabled={sending}>
          {sending && <Spinner />}
          {sending ? 'Signing in…' : 'Sign in'}
        </button>
        <a class="link text-center text-sm" href="/">
          Back to the site
        </a>
      </form>
    </main>
  );
}

function Dashboard() {
  const { me, token } = use(session);
  const [tab = '', folder = ''] = useAddress();
  const office = me.role !== 'publisher';
  const boss = ['super', 'moderator'].includes(me.role);
  const [uploads, uploadsError, retryUploads, loadingUploads] = useData(() =>
    call('uploads'),
  );
  const [messages, messagesError, retryMessages, loadingMessages] = useData(
    async () => (office ? (await call('messages')).messages : []),
    [office],
  );
  // Someone may have changed this member's role or years since the last visit.
  useEffect(() => {
    call('me').then(
      (r) => session.set({ token, me: r.me }),
      () => {},
    );
  }, []);
  const tabs = [
    ['files', 'Files', 'folder'],
    ['uploads', 'Student uploads', 'inbox', uploads?.waiting.length],
    ...(office
      ? [['messages', 'Messages', 'envelope', messages?.filter(isNew).length]]
      : []),
    ...(boss
      ? [
          ['team', 'Members', 'users'],
          ['activity', 'Activity', 'clock-rotate-left'],
        ]
      : []),
  ];
  const current = tabs.some(([id]) => id === tab) ? tab : 'files';
  const now = use(busy);
  const loading = loadingUploads || loadingMessages;
  return (
    <>
      <header class="app-nav sticky top-0 z-30">
        <div class="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2">
          <a
            href="#files"
            class="flex shrink-0 items-center gap-2"
            title="Dashboard home"
          >
            <img
              src={logo}
              alt="CS Bouira"
              class="h-9 w-auto object-cover object-left max-sm:w-8"
            />
            <span class="rounded-md bg-primary/15 px-2 py-0.5 text-xs font-bold text-primary max-sm:hidden">
              Dashboard
            </span>
          </a>
          <div class="ms-2 min-w-0 flex-1 leading-tight">
            <b class="block truncate text-sm" dir="auto">
              {me.name}
            </b>
            {me.name !== ROLES[me.role][0] && (
              <small class="text-base-content/60">{ROLES[me.role][0]}</small>
            )}
          </div>
          <a
            class="btn btn-sm max-sm:btn-ghost max-sm:btn-square"
            href="/"
            target="_blank"
            rel="noopener"
            title="Open the site"
          >
            <Icon name="globe" />
            <span class="max-sm:sr-only">View site</span>
          </a>
          <Theme />
          <button
            class="btn btn-ghost btn-sm btn-square"
            onClick={() => round.set(round.get() + 1)}
            disabled={loading}
            title="Refresh"
            aria-label="Refresh"
          >
            <Icon name="rotate" class={loading ? 'fa-spin' : ''} />
          </button>
          <button
            class="btn btn-ghost btn-sm btn-square"
            onClick={async () =>
              (await ask(
                'Sign out?',
                'You will need your code to sign in again.',
                'Sign out',
                { safe: true },
              )) && session.set(null)
            }
            title="Sign out"
            aria-label="Sign out"
          >
            <Icon name="right-from-bracket" />
          </button>
        </div>
        <nav class="tabs-line mx-auto flex max-w-6xl overflow-x-auto px-2">
          {tabs.map(([id, name, icon, waiting]) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={current === id ? 'page' : undefined}
            >
              <Icon name={icon} />
              {name}
              {waiting > 0 && (
                <span class="badge badge-primary badge-sm">{waiting}</span>
              )}
            </a>
          ))}
        </nav>
        {now && (
          <progress
            class="progress progress-primary absolute bottom-0 left-0 h-0.5 w-full"
            aria-label="Working"
          />
        )}
      </header>
      <main class="mx-auto w-full max-w-6xl p-4 pb-24">
        {current === 'files' ? (
          <Files
            id={folder}
            go={(id) => {
              location.hash = id ? `files/${id}` : 'files';
            }}
          />
        ) : current === 'uploads' ? (
          <Uploads data={uploads} error={uploadsError} retry={retryUploads} />
        ) : current === 'messages' ? (
          <Messages
            data={messages}
            error={messagesError}
            retry={retryMessages}
          />
        ) : current === 'team' ? (
          <Team />
        ) : (
          <Activity />
        )}
      </main>
    </>
  );
}

function App() {
  const signedIn = use(session);
  return (
    <>
      {signedIn ? <Dashboard key={signedIn.me.id} /> : <Login />}
      <Toast />
      <Confirm />
    </>
  );
}

render(<App />, document.getElementById('app'));
