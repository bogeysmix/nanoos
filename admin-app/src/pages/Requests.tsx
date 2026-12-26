import { useState, type FormEvent } from 'react';
import { api, Button, Card, Empty, ErrorNote, Field, formatDateTime, Loadable, Pill, useAction, useFetch, type FeatureRequest, type FeatureRequestList } from '@nanoos/shared';

const TITLE_LETTERS = 120; // the API holds these two as well (handlers/common/models.py)
const DETAILS_LETTERS = 6000;
const STANDING = {
  open: { label: 'Open', tone: 'info' },
  done: { label: 'Done', tone: 'ok' },
  declined: { label: 'Not planned', tone: 'muted' },
} as const;

export function Requests() {
  const { data, loading, error, reload } = useFetch<FeatureRequestList>('/admin/requests');
  const [sent, setSent] = useState<FeatureRequest[]>([]);
  // GitHub can take a moment to list a new request, so the ones just sent are added here.
  const listed = data?.requests ?? [];
  const requests = [...sent.filter((one) => !listed.some((row) => row.number === one.number)), ...listed];

  return (
    <main className="page">
      <h1>Requests</h1>
      <p className="muted prose">Ask for something new on the site, or for something to work differently. Each request goes to the people who build the site, and this page shows how it stands.</p>
      <Loadable loading={loading} error={data ? null : error}>
        {data && !data.connected && <p className="notice">Requests cannot be sent yet: this page is not connected to GitHub. It needs a key that may read and write issues.</p>}
        {data?.connected && <RequestForm isPublic={data.public} onSent={(one) => { setSent((before) => [one, ...before]); reload(); }} />}
        {sent[0] && <p className="notice" role="status">Sent. Your request is <a href={sent[0].url} target="_blank" rel="noreferrer">number {sent[0].number}</a>.</p>}
        {data?.connected && (
          <section className="stack">
            <h2>Sent so far</h2>
            {requests.length ? <ul className="requests">{requests.map((one) => <Item key={one.number} request={one} />)}</ul> : <Empty>Nothing has been asked for yet.</Empty>}
          </section>
        )}
      </Loadable>
    </main>
  );
}

function Item({ request }: { request: FeatureRequest }) {
  const standing = STANDING[request.status];
  return (
    <li className="card">
      <div className="request-head"><h3>{request.title}</h3><Pill tone={standing.tone}>{standing.label}</Pill></div>
      {request.details && <p className="request-details">{request.details}</p>}
      <small className="muted">Sent {formatDateTime(request.askedAt)} · <a href={request.url} target="_blank" rel="noreferrer">See number {request.number} on GitHub</a></small>
    </li>
  );
}

function RequestForm({ isPublic, onSent }: { isPublic: boolean; onSent: (request: FeatureRequest) => void }) {
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const action = useAction();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await action.run(async () => {
      onSent(await api.post<FeatureRequest>('/admin/requests', { title, details }));
      setTitle('');
      setDetails('');
    });
  };
  return (
    <Card title="Ask for a feature">
      <form className="stack request-form" onSubmit={submit}>
        {isPublic && <p className="notice"><strong>Anybody can read these requests on GitHub.</strong> Your name is not sent. Leave out names, email addresses and anything private.</p>}
        <Field label="What would you like?"><input value={title} maxLength={TITLE_LETTERS} onChange={(e) => setTitle(e.target.value)} autoComplete="off" required /></Field>
        <Field label="Tell us more (optional)" hint="Who is it for, and what would they be able to do with it?"><textarea value={details} rows={5} maxLength={DETAILS_LETTERS} onChange={(e) => setDetails(e.target.value)} /></Field>
        <Button type="submit" variant="primary" disabled={action.busy}>{action.busy ? 'Sending…' : 'Send request'}</Button>
      </form>
      {action.error && <ErrorNote>{action.error}</ErrorNote>}
    </Card>
  );
}
