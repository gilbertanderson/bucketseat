import { useMemo } from 'react';
import type { BowlSectionSummary } from '../data/bowlSections';
import type { Seat } from '../data/venue';

interface MapProps {
  venueId: 'arena' | 'stadium';
  sections: BowlSectionSummary[];
  selectedSection: string | null;
  onSelectSection: (section: string) => void;
  lightSurface?: boolean;
  compact?: boolean;
}

function tierFill(tier: BowlSectionSummary['tier'], selected: boolean, light: boolean): string {
  if (selected) return '#7c3aed';
  if (light) {
    if (tier === 'floor') return '#fde68a';
    if (tier === 'premium') return '#ddd6fe';
    if (tier === 'standard') return '#e0e7ff';
    return '#ebeef5';
  }
  if (tier === 'floor') return 'rgba(217, 119, 6, 0.34)';
  if (tier === 'premium') return 'rgba(139, 92, 246, 0.32)';
  if (tier === 'standard') return 'rgba(99, 102, 241, 0.24)';
  return 'rgba(148, 163, 184, 0.16)';
}

/**
 * Interactive StubHub-inspired 2D octagonal NBA arena / NFL stadium section map
 * with floating price + sightline callout pills and inverted active selection pill.
 */
export function BowlSectionMap2D({
  venueId,
  sections,
  selectedSection,
  onSelectSection,
  lightSurface = false,
  compact = false,
}: MapProps) {
  const isArena = venueId === 'arena';
  const viewBox = isArena ? '-48 -42 96 84' : '-98 -68 196 136';
  const strokeMain = lightSurface ? 'rgba(30, 41, 59, 0.24)' : 'rgba(255, 255, 255, 0.18)';
  const labelColor = lightSurface ? '#1e293b' : 'rgba(241, 245, 249, 0.88)';
  const bg = lightSurface ? '#f4f5f8' : 'rgba(18, 20, 28, 0.94)';

  const pillScale = isArena ? 1 : 1.75;
  const secFontSize = isArena ? 1.85 : 3.2;

  const callouts = useMemo(
    () => sections.filter((s) => s.showCallout || s.section === selectedSection),
    [sections, selectedSection],
  );

  return (
    <div
      style={{
        width: '100%',
        background: bg,
        borderRadius: compact ? 12 : 16,
        border: lightSurface ? '1px solid rgba(15, 23, 42, 0.12)' : '1px solid rgba(255, 255, 255, 0.12)',
        overflow: 'hidden',
        position: 'relative',
      }}
      data-testid="bowl-section-map-2d"
    >
      <svg
        viewBox={viewBox}
        style={{ width: '100%', height: 'auto', display: 'block', maxHeight: compact ? 250 : 420 }}
        role="img"
        aria-label={isArena ? 'Interactive 2D basketball arena section map' : 'Interactive 2D football stadium section map'}
      >
        {/* Outer octagonal architectural bowl frame */}
        {isArena ? (
          <polygon
            points="-43,-21 -21,-38 21,-38 43,-21 43,21 21,38 -21,38 -43,21"
            fill={lightSurface ? '#eef0f5' : '#161923'}
            stroke={lightSurface ? '#cbd5e1' : 'rgba(148,163,184,0.22)'}
            strokeWidth={0.55}
          />
        ) : (
          <rect
            x={-90}
            y={-60}
            width={180}
            height={120}
            rx={28}
            fill={lightSurface ? '#eef0f5' : '#161923'}
            stroke={lightSurface ? '#cbd5e1' : 'rgba(148,163,184,0.22)'}
            strokeWidth={0.9}
          />
        )}

        {/* Section polygons */}
        {sections.map((sec) => {
          const isSelected = sec.section === selectedSection;
          const pts = sec.polygon.map(([x, z]) => `${x.toFixed(2)},${z.toFixed(2)}`).join(' ');
          return (
            <g
              key={sec.section}
              role="button"
              tabIndex={0}
              data-testid={`bowl-section-${sec.section.replace(/\s+/g, '-')}`}
              aria-label={`Section ${sec.section} · ${sec.level} · $${sec.price} · Sightline ${sec.bestScore}/100`}
              aria-pressed={isSelected}
              onClick={() => onSelectSection(sec.section)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectSection(sec.section);
                }
              }}
              style={{ cursor: 'pointer', outline: 'none' }}
            >
              <polygon
                points={pts}
                fill={tierFill(sec.tier, isSelected, lightSurface)}
                stroke={isSelected ? '#c4b5fd' : strokeMain}
                strokeWidth={isSelected ? (isArena ? 0.55 : 1.0) : isArena ? 0.28 : 0.5}
                style={{ transition: 'fill 140ms ease, stroke 140ms ease' }}
              />
              {!isSelected && (
                <text
                  x={sec.cx}
                  y={sec.cz + secFontSize * 0.35}
                  textAnchor="middle"
                  fontSize={sec.section.startsWith('Floor') ? secFontSize * 0.85 : secFontSize}
                  fontWeight={700}
                  fill={labelColor}
                  pointerEvents="none"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {sec.section}
                </text>
              )}
            </g>
          );
        })}

        {/* Illustrated playing surface at center */}
        {isArena ? (
          <g pointerEvents="none">
            <rect x={-14.33} y={-7.62} width={28.66} height={15.24} rx={0.4} fill="#deb686" stroke="#1f2129" strokeWidth={0.5} />
            <rect x={-14.33} y={-2.44} width={5.8} height={4.88} fill="#1f2129" stroke="#ffffff" strokeWidth={0.18} />
            <rect x={8.53} y={-2.44} width={5.8} height={4.88} fill="#1f2129" stroke="#ffffff" strokeWidth={0.18} />
            <line x1={0} y1={-7.62} x2={0} y2={7.62} stroke="#ffffff" strokeWidth={0.22} />
            <circle cx={0} cy={0} r={1.83} fill="#1f2129" stroke="#ffffff" strokeWidth={0.2} />
            <path d="M -14.33 -6.71 L -10.06 -6.71 A 7.24 7.24 0 0 1 -10.06 6.71 L -14.33 6.71" fill="none" stroke="#ffffff" strokeWidth={0.18} />
            <path d="M 14.33 -6.71 L 10.06 -6.71 A 7.24 7.24 0 0 0 10.06 6.71 L 14.33 6.71" fill="none" stroke="#ffffff" strokeWidth={0.18} />
          </g>
        ) : (
          <g pointerEvents="none">
            <rect x={-54.86} y={-24.38} width={109.72} height={48.76} fill="#2d6a32" stroke="#ffffff" strokeWidth={0.6} />
            <rect x={-54.86} y={-24.38} width={9.14} height={48.76} fill="#1e3a5f" />
            <rect x={45.72} y={-24.38} width={9.14} height={48.76} fill="#1e3a5f" />
            {[-36, -24, -12, 0, 12, 24, 36].map((x) => (
              <line key={x} x1={x} y1={-24.38} x2={x} y2={24.38} stroke="rgba(255,255,255,0.65)" strokeWidth={0.45} />
            ))}
          </g>
        )}

        {/* Floating StubHub-style Price & Sightline Callout Pills */}
        {callouts.map((sec) => {
          const isSelected = sec.section === selectedSection;
          const w = (isSelected ? 10.6 : sec.badge ? 10.8 : 8.2) * pillScale;
          const h = (sec.badge && !isSelected ? 5.6 : 3.9) * pillScale;
          const px = sec.cx;
          const py = sec.cz - (isArena ? 2.6 : 4.6);
          const pillFill = isSelected
            ? '#12131a'
            : lightSurface
              ? '#ffffff'
              : 'rgba(28, 31, 42, 0.96)';
          const pillStroke = isSelected ? '#a78bfa' : lightSurface ? 'rgba(15,23,42,0.18)' : 'rgba(255,255,255,0.22)';
          const priceColor = isSelected ? '#ffffff' : lightSurface ? '#0f172a' : '#f8fafc';
          const badgeColor = sec.badge === 'Low' ? '#fb7185' : '#10b981';

          return (
            <g
              key={`pill-${sec.section}`}
              transform={`translate(${px.toFixed(2)}, ${py.toFixed(2)})`}
              pointerEvents="none"
              data-testid={isSelected ? 'active-section-pill' : undefined}
            >
              <rect
                x={-w / 2}
                y={-h / 2}
                width={w}
                height={h}
                rx={1.1 * pillScale}
                fill={pillFill}
                stroke={pillStroke}
                strokeWidth={0.3 * pillScale}
              />
              {/* Caret pointer */}
              <polygon
                points={`${(-1.0 * pillScale).toFixed(2)},${(h / 2 - 0.1).toFixed(2)} ${(1.0 * pillScale).toFixed(2)},${(h / 2 - 0.1).toFixed(2)} 0,${(h / 2 + 1.25 * pillScale).toFixed(2)}`}
                fill={pillFill}
              />
              <text
                x={0}
                y={sec.badge && !isSelected ? -0.4 * pillScale : 0.72 * pillScale}
                textAnchor="middle"
                fontSize={2.15 * pillScale}
                fontWeight={800}
                fill={priceColor}
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {isSelected ? `$${sec.price} · ${sec.bestScore}` : `$${sec.price}`}
              </text>
              {sec.badge && !isSelected && (
                <text
                  x={0}
                  y={1.75 * pillScale}
                  textAnchor="middle"
                  fontSize={1.45 * pillScale}
                  fontWeight={700}
                  fill={badgeColor}
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {sec.badge === 'Low' ? `${sec.leftCount} left` : `${sec.bestScore} · ${sec.badge === 'Amazing' ? 'Great' : 'Value'}`}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * Compact zoomed 2D mini-map thumbnail shown bottom-right of fullscreen 3D View
 * (radar-ring highlight on active section + dot on exact seat, matching StubHub photo-2.jpg).
 */
export function BowlMiniMap2D({
  venueId,
  sections,
  selectedSection,
  seat,
}: {
  venueId: 'arena' | 'stadium';
  sections: BowlSectionSummary[];
  selectedSection: string;
  seat: Seat;
}) {
  const sec = sections.find((s) => s.section === selectedSection);
  const cx = sec?.cx ?? seat.x;
  const cz = sec?.cz ?? seat.z;
  const spanW = venueId === 'arena' ? 42 : 76;
  const spanH = venueId === 'arena' ? 25 : 46;
  const vb = `${(cx - spanW / 2).toFixed(1)} ${(cz - spanH / 2).toFixed(1)} ${spanW} ${spanH}`;

  return (
    <svg viewBox={vb} style={{ width: '100%', height: '100%', display: 'block', background: '#f8fafc' }} aria-hidden="true">
      {sections.map((s) => {
        const isActive = s.section === selectedSection;
        return (
          <polygon
            key={s.section}
            points={s.polygon.map(([x, z]) => `${x.toFixed(1)},${z.toFixed(1)}`).join(' ')}
            fill={isActive ? 'rgba(124, 58, 237, 0.55)' : '#e2e8f0'}
            stroke={isActive ? '#6d28d9' : '#94a3b8'}
            strokeWidth={isActive ? 0.9 : 0.45}
          />
        );
      })}
      {/* Radar halo around selected section */}
      <circle cx={cx} cy={cz} r={venueId === 'arena' ? 8.5 : 14} fill="rgba(124, 58, 237, 0.14)" stroke="#6d28d9" strokeWidth={0.7} />
      {/* Exact active seat marker */}
      <circle cx={seat.x} cy={seat.z} r={venueId === 'arena' ? 1.1 : 1.9} fill="#111827" stroke="#ffffff" strokeWidth={0.45} />
    </svg>
  );
}
