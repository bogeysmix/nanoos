import { useEffect, useRef, useState, type ReactNode } from 'react';

/** What is far down the page is only built, and its data only asked for, when it is about to come into view. */
export function Later({ children }: { children: ReactNode }) {
  const place = useRef<HTMLDivElement>(null);
  const [near, set] = useState(false);
  useEffect(() => {
    if (!place.current) return;
    const watch = new IntersectionObserver(([entry]) => { if (entry!.isIntersecting) set(true); }, { rootMargin: '900px' });
    watch.observe(place.current);
    return () => watch.disconnect();
  }, []);
  return near ? <>{children}</> : <div ref={place} className="later" />;
}
