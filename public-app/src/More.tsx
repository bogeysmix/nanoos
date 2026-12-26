import { useEffect, useState, type ReactNode } from 'react';

/** What not everyone needs: further charts, tables and the source. It is only built once someone opens it. */
export function More({ id, label, children }: { id?: string; label: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(false);
  // A link to it on the page opens it.
  useEffect(() => {
    if (!id) return;
    const look = () => { if (location.hash === `#${id}`) setOpen(true); };
    look();
    addEventListener('hashchange', look);
    return () => removeEventListener('hashchange', look);
  }, [id]);
  return (
    <details className="more" id={id} open={open} onToggle={(e) => { if (e.target === e.currentTarget) setOpen(e.currentTarget.open); if (e.currentTarget.open) setSeen(true); }}>
      <summary>{label}</summary>
      {(open || seen) && <div className="more-body">{children}</div>}
    </details>
  );
}
