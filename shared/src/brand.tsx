// The names and the co-brand, in one place. docs/brand.md has the colors, the fonts and what still needs approval.
export const SITE_NAME = 'Washington & Oregon Coastal Ocean Dashboard';
export const NANOOS = { short: 'NANOOS', long: 'Northwest Association of Networked Ocean Observing Systems', url: 'https://www.nanoos.org' };
export const UW = { short: 'UW', long: 'University of Washington', url: 'https://www.washington.edu' };

/**
 * Both names side by side on their own colors, meeting at a wave. They are set in type on purpose: neither
 * organization's logo is used until it has said yes (docs/brand.md).
 */
export function CoBrand({ link = false }: { link?: boolean }) {
  const name = (who: typeof NANOOS, text: string) => (link ? <a href={who.url}>{text}</a> : <span>{text}</span>);
  return (
    <div className="cobrand">
      <div className="cobrand-nanoos">{name(NANOOS, NANOOS.short)}</div>
      <svg className="cobrand-seam" viewBox="0 0 40 44" preserveAspectRatio="none" aria-hidden="true">
        <path d="M40 0H24C12 10 34 16 20 27S14 38 18 44H40Z" />
      </svg>
      <div className="cobrand-uw">{name(UW, UW.long)}</div>
    </div>
  );
}
