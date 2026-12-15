import { useEffect, useId, useRef, useState } from 'react';
import { PRICE_BASIS_LABEL, TIER_LABEL, ago, agoSpoken, type SourceRef } from '../data/sources';

interface Props {
  source: SourceRef;
  /** Show freshness ("34s ago") in the pill itself. Off in tight spots; it is always in the details. */
  showFreshness?: boolean;
  /** Fixed clock for stories and tests. */
  now?: number;
}

/**
 * Names where a value came from. Every availability count, price, status and seat map in BucketSeat sits next to
 * one. Press it for what the source supplied, when it was checked, and a link to the exact page on that source.
 */
export function SourcePill({ source, showFreshness = true, now }: Props) {
  const [open, setOpen] = useState(false);
  const [offsetX, setOffsetX] = useState(0);
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const estimate = source.tier === 'derived';

  const computeOffset = (): number => {
    if (!root.current || typeof window === 'undefined') return 0;
    const rect = root.current.getBoundingClientRect();
    const margin = 12;
    const popW = Math.min(280, window.innerWidth - margin * 2);
    let left = rect.left;
    if (left + popW > window.innerWidth - margin) {
      left = window.innerWidth - margin - popW;
    }
    if (left < margin) {
      left = margin;
    }
    return Math.round(left - rect.left);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onResize = () => setOffsetX(computeOffset());
    addEventListener('keydown', onKey);
    addEventListener('pointerdown', onDown);
    addEventListener('resize', onResize);
    return () => {
      removeEventListener('keydown', onKey);
      removeEventListener('pointerdown', onDown);
      removeEventListener('resize', onResize);
    };
  }, [open]);

  const handleToggle = () => {
    if (!open) setOffsetX(computeOffset());
    setOpen((v) => !v);
  };

  const label = estimate
    ? `BucketSeat estimate, based on ${source.derivedFrom?.map((d) => d.fullName).join(' and ') || 'source data'}`
    : `Source: ${source.fullName}, checked ${agoSpoken(source.checkedAt, now)}${source.fromCache ? ', from cache' : ''}`;

  return (
    <span className="src" ref={root}>
      <button
        type="button"
        className={`src-pill${estimate ? ' src-estimate' : ''}`}
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={handleToggle}
      >
        <span className="src-name">{estimate ? 'Estimate' : source.label}</span>
        {showFreshness && !estimate && <span className="src-fresh">{ago(source.checkedAt, now)}</span>}
      </button>
      {open && (
        <span
          className="src-pop"
          style={{ left: offsetX }}
          id={id}
          role="group"
          aria-label={`About this data from ${source.fullName}`}
        >
          <strong className="src-pop-title">{source.fullName}</strong>
          <span className="src-pop-tier">{TIER_LABEL[source.tier]}</span>
          {source.supplied.length > 0 && <span>Supplied: {source.supplied.join(', ')}</span>}
          {!estimate && (
            <span>
              Checked {ago(source.checkedAt, now)}
              {source.fromCache ? ' (cached)' : ' (live)'}
            </span>
          )}
          {source.priceBasis && <span>{PRICE_BASIS_LABEL[source.priceBasis]}</span>}
          {source.derivedFrom && source.derivedFrom.length > 0 && <span>Based on: {source.derivedFrom.map((d) => d.label).join(', ')}</span>}
          {source.attributionText && <span className="src-attr">{source.attributionText}</span>}
          {source.sourceUrl && (
            <a className="src-link" href={source.sourceUrl} target="_blank" rel="noopener noreferrer">
              View on {source.label} <span aria-hidden="true">↗</span>
            </a>
          )}
        </span>
      )}
    </span>
  );
}
