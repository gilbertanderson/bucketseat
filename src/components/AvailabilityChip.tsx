import type { ReactNode } from 'react';
import type { AvailabilityStatus, SourceRef } from '../data/sources';
import { SourcePill } from './SourcePill';

const SHAPE: Record<AvailabilityStatus, string> = { plenty: '●', limited: '◐', almost_gone: '▲', sold_out: '✕', unverified: '○' };
const WORD: Record<AvailabilityStatus, string> = {
  plenty: 'Plenty',
  limited: 'Filling fast',
  almost_gone: 'Almost gone',
  sold_out: 'Sold out',
  unverified: 'Unverified',
};

interface Props {
  status: AvailabilityStatus;
  /** Main text, e.g. "7:00 PM" or "Primary". */
  children: ReactNode;
  /** Secondary line, e.g. "26 open · 9 blocks" or "Schedule only". */
  detail?: string;
  /** Required: where this availability came from. */
  source: SourceRef;
  /** Optional click handler so a showtime chip itself opens the seat picker directly. */
  onClick?: () => void;
  /** Optional outbound URL for schedule-only showtimes without a local seat map. */
  href?: string;
  active?: boolean;
  /** Hide the inline SourcePill when a parent row already displays the same source. */
  hidePill?: boolean;
  now?: number;
}

/**
 * A clean, two-line showtime or offer availability tile. Color, shape, and words carry status together,
 * and every instance carries its source reference cleanly without text clipping.
 */
export function AvailabilityChip({ status, children, detail, source, onClick, href, active, hidePill = false, now }: Props) {
  const cls = `avail avail-${status.replace('_', '-')}`;
  const interactive = Boolean(onClick || href);
  const bodyCls = `avail-body${interactive ? ' avail-clickable' : ''}${active ? ' avail-active' : ''}`;
  const inner = (
    <>
      <span className="avail-top">
        <span className="avail-shape" aria-hidden="true">{SHAPE[status]}</span>
        <span className="avail-main">{children}{href ? ' ↗' : ''}</span>
      </span>
      <span className="avail-detail">
        <span className="visually-hidden">{WORD[status]}: </span>
        {detail ?? WORD[status]}
      </span>
    </>
  );

  return (
    <span className={cls}>
      {onClick ? (
        <button type="button" className={bodyCls} onClick={onClick} aria-pressed={Boolean(active)}>
          {inner}
        </button>
      ) : href ? (
        <a className={bodyCls} href={href} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}>
          {inner}
        </a>
      ) : (
        <span className={bodyCls}>{inner}</span>
      )}
      {!hidePill && <SourcePill source={source} showFreshness={false} now={now} />}
    </span>
  );
}

/** A destination-named call to action: "Book seats on Alamo Drafthouse ↗". Never a generic "Buy". */
export function SourceButton({ source, action = 'View on' }: { source: SourceRef; action?: string }) {
  return (
    <a className="src-button" href={source.sourceUrl} target="_blank" rel="noopener noreferrer">
      {action} {source.fullName} <span aria-hidden="true">↗</span>
    </a>
  );
}
