import BusyButton from '../components/BusyButton';
import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {Link, useSearchParams} from 'react-router-dom';
import {acknowledgeMessages, getInbox, getMessages, sendMessage, type Inbox, type Message, type MessageDestination} from '../api/messaging';
import MessageNotificationSettings from '../components/MessageNotificationSettings';
import './messages.css';

const dateFormat = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'short'});

function mergeMessages(existing: Message[], incoming: Message[]) {
 return [...new Map([...existing, ...incoming].map(message => [message.id, message])).values()]
  .sort((left, right) => left.id - right.id);
}

function Conversation({destination, title, canPost, announcement, onOpened}: {
 destination: MessageDestination; title: string; canPost: boolean; announcement: boolean;
 onOpened: (destination: MessageDestination) => void;
}) {
 const [items, setItems] = useState<Message[]>();
 const [before, setBefore] = useState<number | null>(null);
 const [body, setBody] = useState('');
 const [busy, setBusy] = useState(false);
 const [olderPending, setOlderPending] = useState(false);
 const [error, setError] = useState('');
 const [loadError, setLoadError] = useState('');
 const [attempt, setAttempt] = useState(0);
 const [confirm, setConfirm] = useState(false);
 const retry = useRef<{body: string; key: string}>();
 const scrollbox = useRef<HTMLDivElement>(null);
 const latestMessage = useRef<HTMLLIElement>(null);
 const lastAcknowledged = useRef(0);
 const pendingAcknowledgements = useRef(new Set<number>());
 const shouldScroll = useRef(true);
 const mounted = useRef(false);

 useEffect(() => {
  mounted.current = true;
  const controller = new AbortController();
  let first = true;
  let pending = false;
  async function load(background = false) {
   if (pending) return;
   pending = true;
   try {
    const page = await getMessages(destination, controller.signal, {background});
    if (controller.signal.aborted) return;
    const box = scrollbox.current;
    if (box && box.scrollHeight - box.scrollTop - box.clientHeight <= 16) shouldScroll.current = true;
    setItems(previous => mergeMessages(previous ?? [], page.items));
    if (first) setBefore(page.before);
    first = false;
    setLoadError('');
   } catch (error) {
    if (!controller.signal.aborted) {
     setItems(undefined);
     setLoadError(error instanceof Error ? error.message : 'Couldn’t load messages.');
    }
   } finally {
    pending = false;
   }
  }
  void load();
  const interval = window.setInterval(() => { if (document.visibilityState === 'visible') void load(true); }, 20_000);
  function onVisible() { if (document.visibilityState === 'visible') void load(true); }
  document.addEventListener('visibilitychange', onVisible);
  return () => {
   mounted.current = false;
   controller.abort();
   window.clearInterval(interval);
   document.removeEventListener('visibilitychange', onVisible);
  };
 }, [destination, attempt]);

 useEffect(() => {
  if (items && shouldScroll.current && scrollbox.current) {
   scrollbox.current.scrollTop = scrollbox.current.scrollHeight;
   shouldScroll.current = false;
  }
 }, [items]);

 useEffect(() => {
  const target = latestMessage.current;
  const id = items?.[items.length - 1]?.id;
  if (!target || !id || id <= lastAcknowledged.current) return;
  let visible = false;
  const pending = pendingAcknowledgements.current;
  function acknowledgeIfVisible() {
   if (!visible || document.visibilityState !== 'visible' || !id ||
    id <= lastAcknowledged.current || pending.has(id)) return;
   pending.add(id);
   void acknowledgeMessages(destination, id).then(() => {
    if (id <= lastAcknowledged.current) return;
    lastAcknowledged.current = id;
    onOpened(destination);
   }).catch(() => {
    // Refreshing the conversation will retry a failed acknowledgement.
   }).finally(() => pending.delete(id));
  }
  const observer = new IntersectionObserver(([entry]) => {
   visible = entry.isIntersecting;
   acknowledgeIfVisible();
  });
  observer.observe(target);
  document.addEventListener('visibilitychange', acknowledgeIfVisible);
  return () => {
   observer.disconnect();
   document.removeEventListener('visibilitychange', acknowledgeIfVisible);
  };
 }, [destination, items, onOpened]);

 async function loadOlder() {
  if (!before || olderPending) return;
  setOlderPending(true);
  setError('');
  try {
   const page = await getMessages(destination, new AbortController().signal, {before});
   if (!mounted.current) return;
   setItems(previous => mergeMessages(previous ?? [], page.items));
   setBefore(page.before);
  } catch (error) {
   if (mounted.current) setError(error instanceof Error ? error.message : 'Couldn’t load older messages.');
  } finally {
   if (mounted.current) setOlderPending(false);
  }
 }

 async function send(event: FormEvent) {
  event.preventDefault();
  const text = body.trim();
  if (!text || busy) return;
  if (announcement && !confirm) {
   setConfirm(true);
   return;
  }
  setBusy(true);
  setError('');
  const key = retry.current?.body === text ? retry.current.key : crypto.randomUUID();
  retry.current = {body: text, key};
  try {
   const message = await sendMessage(destination, text, key);
   if (!mounted.current) return;
   shouldScroll.current = true;
   setItems(previous => mergeMessages(previous ?? [], [message]));
   setBody('');
   setConfirm(false);
   retry.current = undefined;
  } catch (error) {
   if (mounted.current) setError(error instanceof Error ? error.message : 'Couldn’t send your message.');
  } finally {
   if (mounted.current) setBusy(false);
  }
 }

 return <section className="message-conversation" aria-labelledby="conversation-heading">
  <h2 id="conversation-heading">{title}</h2>
  {loadError && <div>
   <p role="alert">{loadError}</p>
   <button type="button" className="outline" onClick={() => setAttempt(value => value + 1)}>Retry messages</button>
  </div>}
  {!items && !loadError && <p role="status">Loading messages…</p>}
  {items && <div className="message-scroll" ref={scrollbox}>
   {before && <BusyButton type="button" className="outline" aria-busy={olderPending} disabled={olderPending} onClick={() => void loadOlder()}>
    {olderPending ? 'Loading older messages…' : 'Load older messages'}
   </BusyButton>}
   {!items.length && <p>{announcement ? 'No team announcements yet.' : 'No messages yet.'}</p>}
   <ol className="message-list" aria-label={announcement ? 'Team announcements' : 'Messages'}>
    {items.map((item, index) => <li className={item.mine ? 'mine' : undefined} key={item.id}
     ref={index === items.length - 1 ? latestMessage : undefined}>
     <div className="message-meta"><strong>{item.mine ? 'You' : item.sender}</strong>
      <time dateTime={item.created_at}>{dateFormat.format(new Date(item.created_at))}</time></div>
     <p>{item.body}</p>
    </li>)}
   </ol>
  </div>}
  {error && <p role="alert">{error}</p>}
  {canPost && items && !loadError && <form className="message-composer" onSubmit={send}>
   <label htmlFor="message-body">{announcement ? 'Team announcement' : 'Message'}</label>
   <textarea id="message-body" value={body} rows={3} required maxLength={2000} disabled={busy || confirm}
    onChange={event => setBody(event.target.value)}/>
   {confirm && <p>Send this announcement to all your active athletes?</p>}
   <div className="message-actions">
    {confirm && <button type="button" className="outline" disabled={busy} onClick={() => setConfirm(false)}>Edit announcement</button>}
    <BusyButton type="submit" aria-busy={busy} disabled={!body.trim() || busy}>
     {busy ? 'Sending…' : confirm ? 'Send to team' : announcement ? 'Review announcement' : 'Send message'}
    </BusyButton>
   </div>
  </form>}
 </section>;
}

function applyRead(inbox: Inbox, generation: number, cutoffs: Map<MessageDestination, number>): Inbox {
 const announcements = cutoffs.get('announcements');
 let announcementsUnread = inbox.announcements_unread;
 if (announcements !== undefined) {
  if (generation <= announcements) announcementsUnread = 0;
  else cutoffs.delete('announcements');
 }
 return {...inbox, announcements_unread: announcementsUnread, threads: inbox.threads.map(thread => {
  const cutoff = cutoffs.get(thread.id);
  if (cutoff === undefined) return thread;
  if (generation <= cutoff) return {...thread, unread: 0};
  cutoffs.delete(thread.id);
  return thread;
 })};
}

export default function Messages() {
 const [search, setSearch] = useSearchParams();
 const [inbox, setInbox] = useState<Inbox>();
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);
 const inboxGen = useRef(0);
 const acknowledgedThrough = useRef(new Map<MessageDestination, number>());
 const loaded = useRef(false);
 const pageMounted = useRef(true);
 useEffect(() => {
  pageMounted.current = true;
  return () => { pageMounted.current = false; };
 }, []);

 useEffect(() => {
  const controller = new AbortController();
  let pending = false;
  async function load(background = false) {
   if (pending) return;
   pending = true;
   const generation = ++inboxGen.current;
   try {
    const value = await getInbox(controller.signal, background);
    if (controller.signal.aborted) return;
    loaded.current = true;
    setInbox(applyRead(value, generation, acknowledgedThrough.current));
    setError('');
   } catch (loadError) {
    if (!controller.signal.aborted && !loaded.current) {
     setError(loadError instanceof Error ? loadError.message : 'Couldn’t load messages.');
    }
   } finally {
    pending = false;
   }
  }
  void load();
  const interval = window.setInterval(() => { if (document.visibilityState === 'visible') void load(true); }, 20_000);
  function onVisible() { if (document.visibilityState === 'visible') void load(true); }
  document.addEventListener('visibilitychange', onVisible);
  return () => {
   controller.abort();
   window.clearInterval(interval);
   document.removeEventListener('visibilitychange', onVisible);
  };
 }, [attempt]);

 const clearUnread = useCallback((destination: MessageDestination) => {
  if (!pageMounted.current) return;
  acknowledgedThrough.current.set(destination, inboxGen.current);
  setInbox(previous => {
   if (!previous) return previous;
   if (destination === 'announcements') return {...previous, announcements_unread: 0};
   return {...previous, threads: previous.threads.map(thread => thread.id === destination ? {...thread, unread: 0} : thread)};
  });
 }, []);
 const announcements = search.get('view') === 'announcements';
 const threadId = search.get('thread');
 const threads = [...(inbox?.threads ?? [])].sort((left, right) =>
  Number(!left.unread) - Number(!right.unread) || left.id - right.id);
 const chosen = threads.find(item => String(item.id) === threadId)
  ?? (!threadId && threads.length === 1 ? threads[0] : undefined);
 const announcementsUnread = inbox?.announcements_unread;

 return <div className="messages-page">
  <header className="messages-heading">
   <h1>Messages</h1>
   {inbox && <MessageNotificationSettings email={inbox.message_daily_email} pushKey={inbox.push_public_key}
    onEmailChange={enabled => setInbox(previous => previous && {...previous, message_daily_email: enabled})}/>}
  </header>
  {error && <div><p role="alert">{error}</p>
   <button type="button" className="outline" onClick={() => setAttempt(value => value + 1)}>Retry inbox</button></div>}
  {!inbox && !error && <p role="status">Loading inbox…</p>}
  {inbox && <div className="messages-layout">
   <nav aria-label="Coaching messages" className="message-destinations">
    <Link to="?view=announcements" aria-current={announcements ? 'page' : undefined}>
     <span className="message-destination-name">Team announcements</span>
     {!!announcementsUnread && <span className="message-unread">{announcementsUnread} unread</span>}
    </Link>
    {threads.map(item => <Link key={item.id} to={`?thread=${item.id}`}
     aria-current={!announcements && chosen?.id === item.id ? 'page' : undefined}>
     <span className="message-destination-name">{item.name}</span>
     {!!item.unread && <span className="message-unread">{item.unread} unread</span>}
    </Link>)}
   </nav>
   {announcements ? <Conversation key="announcements" destination="announcements" title="Team announcements"
    canPost={inbox.can_announce} announcement onOpened={clearUnread}/> :
    chosen ? <Conversation key={chosen.id} destination={chosen.id} title={chosen.name} canPost announcement={false} onOpened={clearUnread}/> :
    <div className="message-conversation"><p>{inbox.threads.length
     ? threadId ? 'This conversation is no longer available.' : 'Choose a conversation.'
     : 'Messages are available when you have an active coaching relationship.'}</p>
     {threadId && <button type="button" className="outline" onClick={() => setSearch({})}>Back to inbox</button>}
    </div>}
  </div>}
 </div>;
}
