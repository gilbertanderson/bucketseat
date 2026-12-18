import { useEffect, useState } from 'react';
import { SEAT_SELECTION_TTL_MS } from '../aggregatorStore';

interface Props {
  expiresAt: number | null;
}

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
}

export function SeatSelectionTimer({ expiresAt }: Props) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!expiresAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  if (!expiresAt) {
    return (
      <div className="bs-selection-timer bs-selection-timer-idle" data-testid="seat-selection-timer">
        <span className="bs-selection-timer-dot" aria-hidden="true" />
        <span>10-minute selection window starts when you choose a seat</span>
      </div>
    );
  }

  const secondsLeft = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const urgent = secondsLeft <= Math.floor(SEAT_SELECTION_TTL_MS / 1000 / 5);
  const label = `${formatTime(secondsLeft)} remaining`;

  return (
    <div
      className={`bs-selection-timer${urgent ? ' bs-selection-timer-urgent' : ''}`}
      data-testid="seat-selection-timer"
      data-seconds-left={secondsLeft}
    >
      <span className="bs-selection-timer-dot" aria-hidden="true" />
      <span>Selection expires</span>
      <span className="bs-selection-timer-value" role="timer" aria-label={label}>{formatTime(secondsLeft)}</span>
    </div>
  );
}
