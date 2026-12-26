import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { Section } from './types';

export function Button({ variant = 'default', className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'quiet' }) {
  return <button type="button" {...rest} className={`btn btn-${variant} ${className}`} />;
}

export function Card({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      {title && <h2>{title}</h2>}
      {children}
    </section>
  );
}

export function Pill({ tone, children }: { tone: 'ok' | 'danger' | 'muted' | 'info'; children: ReactNode }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

export function SectionList({ sections }: { sections: Section[] }) {
  return (
    <ul className="sections">
      {sections.map((section) => (
        <li key={section.id}>
          <h3>{section.title}</h3>
          <p>{section.summary}</p>
          <Pill tone={section.status === 'live' ? 'ok' : 'muted'}>{section.status === 'live' ? 'Live' : 'Planned'}</Pill>
        </li>
      ))}
    </ul>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export const ErrorNote = ({ children }: { children: ReactNode }) => <p className="notice notice-danger" role="alert">{children}</p>;
export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;

/** Wraps the load and error states every page that reads the API needs. */
export function Loadable({ loading, error, children }: { loading: boolean; error: string | null; children: ReactNode }) {
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (loading) return <Empty>Loading…</Empty>;
  return <>{children}</>;
}
