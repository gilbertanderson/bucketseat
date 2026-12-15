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
  /** Main text, e.g. "7:00 PM". */
  children: ReactNode;
  /** Detail, e.g. "26 open" or "Schedule only". */
  detail?: string;
  /** Required: where this availability came from. */
  source: SourceRef;
  now?: number;
}

/** A showtime or event status. Color, shape and words all carry the status, and the source is always attached. */
export function AvailabilityChip({ status, children, detail, source, now }: Props) {
  return (
    <span className={`avail avail-${status.replace('_', '-')}`}>
      <span className="avail-body">
        <span className="avail-shape" aria-hidden="true">{SHAPE[status]}</span>
        <span className="avail-main">{children}</span>
        <span className="avail-detail">
          <span className="visually-hidden">{WORD[status]}: </span>
          {detail ?? WORD[status]}
        </span>
      </span>
      <SourcePill source={source} showFreshness={false} now={now} />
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
