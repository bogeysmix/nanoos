import type { ReactNode } from 'react';

// A link to the public site. It opens beside the console, so nobody loses their place in an interview.
export function PublicSite({ children }: { children: ReactNode }) {
  return <a href={import.meta.env.VITE_PUBLIC_URL} target="_blank" rel="noreferrer">{children}<span className="visually-hidden"> (opens a new tab)</span></a>;
}
