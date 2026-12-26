import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useParams } from 'react-router';
import { api, Button, ErrorNote, Loadable, useFetch, type InterviewView } from '@nanoos/shared';
import { useAuth } from '@nanoos/shared/auth';
import { PublicSite } from './PublicSite';
import { Written } from './Written';

const ANSWER_LETTERS = 4000; // the API's own limit (handlers/common/models.py)
type Busy = 'answer' | 'reply' | 'finish' | null;

export function Interview() {
  const { interviewId } = useParams();
  const path = `/admin/interviews/${interviewId}`;
  const loaded = useFetch<InterviewView>(path);
  return (
    <main className="page interview">
      <Loadable loading={loaded.loading} error={loaded.error}>
        {loaded.data && <Conversation key={interviewId} path={path} first={loaded.data} />}
      </Loadable>
    </main>
  );
}

function Conversation({ path, first }: { path: string; first: InterviewView }) {
  const { me } = useAuth();
  const [interview, setInterview] = useState(first);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const summary = useRef<HTMLElement>(null);

  const mine = interview.userId === me.userId;
  const finished = interview.status === 'finished';
  const now = interview.topics.find((topic) => !topic.covered);
  const covered = interview.topics.filter((topic) => topic.covered).length;
  const answered = interview.messages.some((message) => message.by === 'person');

  useEffect(() => {
    // A summary is read from its top; a conversation from its newest words.
    if (summary.current) summary.current.scrollIntoView({ block: 'start' });
    else end.current?.scrollIntoView({ block: 'end' });
  }, [interview.messages.length, interview.summary, busy]);

  const send = async (kind: Busy, route: string, body?: unknown) => {
    setBusy(kind);
    setError(null);
    try {
      setInterview(await api.post<InterviewView>(`${path}/${route}`, body));
      if (kind === 'answer') setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.');
      // The answer may have been stored before the connection dropped: look before asking for it again.
      const latest = await api.get<InterviewView>(path).catch(() => null);
      if (latest && latest.revision !== interview.revision) {
        setInterview(latest);
        if (kind === 'answer') setText('');
      }
    } finally {
      setBusy(null);
    }
  };

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!busy && text.trim()) send('answer', 'answers', { text: text.trim(), revision: interview.revision });
  };

  // Enter sends where there is a real keyboard. On a phone it starts a new line, and the button sends.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || !matchMedia('(pointer: fine)').matches) return;
    event.preventDefault();
    submit();
  };

  const copy = async () => {
    const said = interview.messages.map((m) => `${m.by === 'agent' ? 'Interviewer' : interview.personName}: ${m.text}`).join('\n\n');
    await navigator.clipboard.writeText(`${interview.summary ? `${interview.summary}\n\n---\n\n` : ''}${said}\n`);
    setCopied(true);
  };

  return (
    <>
      <header className="interview-head">
        <div className="interview-links">
          <Link to="/interview">All interviews</Link>
          <PublicSite>Open the public site</PublicSite>
        </div>
        <h1>{mine ? 'Your interview' : `Interview with ${interview.personName}`}</h1>
        <div className="steps" role="img" aria-label={`${covered} of ${interview.topics.length} topics covered`}>
          {interview.topics.map((topic) => <span key={topic.key} className={topic.covered ? 'done' : ''} />)}
        </div>
        <p className="muted">{finished ? 'Finished.' : now ? `Now: ${now.label}` : 'Every topic is covered.'}</p>
      </header>

      <ol className="chat">
        {interview.messages.map((message, n) => (
          <li key={n} className={message.by}>
            <span className="visually-hidden">{message.by === 'agent' ? 'Interviewer:' : `${interview.personName}:`}</span>
            <Written text={message.text} />
          </li>
        ))}
        {busy === 'answer' && <li className="person"><Written text={text.trim()} /></li>}
        {(busy === 'answer' || busy === 'reply') && <li className="agent thinking" role="status">Thinking about your answer…</li>}
      </ol>

      {interview.summary && (
        <section className="card" aria-label="Summary" ref={summary}>
          <p className="muted">Summary, written by the AI interviewer{mine && '. Check that it says what you meant.'}</p>
          <Written text={interview.summary} />
        </section>
      )}
      {answered && (finished || !mine) && (
        <div><Button onClick={copy}>{copied ? 'Copied' : 'Copy everything as text'}</Button></div>
      )}

      {mine && (
        <div className="composer">
          {error && <ErrorNote>{error}</ErrorNote>}
          {interview.waiting && !busy ? (
            <>
              <p className="notice" role="status">Your answer is saved, but the interviewer did not reply.</p>
              <Button variant="primary" onClick={() => send('reply', 'reply')}>Ask it to reply</Button>
            </>
          ) : (
            <form onSubmit={submit}>
              <textarea aria-label={finished ? 'Add or correct something' : 'Your answer'} rows={2} maxLength={ANSWER_LETTERS}
                placeholder={finished ? 'Something missing or wrong? Say so here.' : 'Your answer'}
                value={busy === 'answer' ? '' : text} disabled={busy !== null} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} />
              <div className="composer-actions">
                {answered && !finished && (
                  <Button variant={now ? 'quiet' : 'primary'} disabled={busy !== null || Boolean(text.trim())} onClick={() => send('finish', 'finish')}>
                    {busy === 'finish' ? 'Writing the summary…' : 'Finish and summarize'}
                  </Button>
                )}
                <Button type="submit" variant="primary" disabled={busy !== null || !text.trim()}>Send</Button>
              </div>
            </form>
          )}
        </div>
      )}
      <div ref={end} />
    </>
  );
}
