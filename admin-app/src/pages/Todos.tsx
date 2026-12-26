import { useState, type FormEvent } from 'react';
import { api, Button, Card, Empty, ErrorNote, Field, formatDateTime, Loadable, useAction, useFetch, type Todo, type TodoList } from '@nanoos/shared';

const TITLE_LETTERS = 120; // the API holds these two as well (handlers/common/models.py)
const NOTE_LETTERS = 4000;

export function Todos() {
  const { data, loading, error, reload } = useFetch<TodoList>('/admin/todos');
  const action = useAction();
  const open = data?.todos.filter((todo) => !todo.doneAt) ?? [];
  const done = data?.todos.filter((todo) => todo.doneAt) ?? [];

  const tick = async (todo: Todo) => {
    if (await action.run(() => api.patch(`/admin/todos/${todo.todoId}`, { done: !todo.doneAt }))) reload();
  };
  const list = (todos: Todo[]) => (
    <ul className="todos">
      {todos.map((todo) => <Item key={todo.todoId} todo={todo} busy={action.busy} onTick={() => tick(todo)} />)}
    </ul>
  );

  return (
    <main className="page">
      <h1>To-do</h1>
      <p className="muted prose">What the people who run this site still have to do. Every admin sees this list and can tick things off. The people you invite to look at a workspace do not see it.</p>
      {action.error && <ErrorNote>{action.error}</ErrorNote>}
      <Loadable loading={loading} error={data ? null : error}>
        {open.length ? list(open) : <Empty>Everything is done.</Empty>}
        {done.length > 0 && (
          <details className="todos-done">
            <summary>Done ({done.length})</summary>
            {list(done)}
          </details>
        )}
        <AddForm onAdded={reload} />
      </Loadable>
    </main>
  );
}

function Item({ todo, busy, onTick }: { todo: Todo; busy: boolean; onTick: () => void }) {
  return (
    <li className="card">
      <label className="todo-tick">
        <input type="checkbox" checked={Boolean(todo.doneAt)} disabled={busy} onChange={onTick} />
        <span>{todo.title}</span>
      </label>
      {todo.note && <p className="todo-note"><Linked text={todo.note} /></p>}
      {todo.doneAt ? <small className="muted">Done by {todo.doneBy}, {formatDateTime(todo.doneAt)}</small>
        : todo.addedBy && <small className="muted">Added by {todo.addedBy}, {formatDateTime(todo.addedAt)}</small>}
    </li>
  );
}

/** A note is shown as text, and only its https addresses become links. */
function Linked({ text }: { text: string }) {
  return text.split(/(https:\/\/\S*[^\s.,;:!?)])/).map((part, n) => (
    n % 2 ? <a key={n} href={part} target="_blank" rel="noreferrer">{part}</a> : part
  ));
}

function AddForm({ onAdded }: { onAdded: () => void }) {
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const action = useAction();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!(await action.run(() => api.post('/admin/todos', { title, note })))) return;
    setTitle('');
    setNote('');
    onAdded();
  };
  return (
    <Card title="Add something to do">
      <form className="stack todo-add" onSubmit={submit}>
        <Field label="What needs doing"><input value={title} maxLength={TITLE_LETTERS} onChange={(e) => setTitle(e.target.value)} autoComplete="off" required /></Field>
        <Field label="Note (optional)" hint="Never put a password or an access token here."><textarea value={note} rows={3} maxLength={NOTE_LETTERS} onChange={(e) => setNote(e.target.value)} /></Field>
        <Button type="submit" variant="primary" disabled={action.busy}>{action.busy ? 'Adding…' : 'Add to the list'}</Button>
      </form>
      {action.error && <ErrorNote>{action.error}</ErrorNote>}
    </Card>
  );
}
