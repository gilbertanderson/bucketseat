/**
 * Lightweight per-provider circuit breaker so 401/403/429 responses never hammer upstream
 * ticketing or cinema APIs. Opens for `cooldownMs` after repeated failures or auth/quota errors.
 */
interface BreakerState {
  failures: number;
  openUntil: number;
  lastError?: string;
}

export class ProviderCircuitBreaker {
  private states = new Map<string, BreakerState>();
  constructor(
    private failureThreshold = 3,
    private cooldownMs = 5 * 60_000,
  ) {}

  isOpen(providerId: string, now = Date.now()): boolean {
    const st = this.states.get(providerId);
    if (!st) return false;
    if (st.openUntil > now) return true;
    if (st.openUntil > 0 && st.openUntil <= now) {
      // Half-open: allow one probe request.
      this.states.set(providerId, { failures: 0, openUntil: 0 });
    }
    return false;
  }

  lastError(providerId: string): string | undefined {
    return this.states.get(providerId)?.lastError;
  }

  recordSuccess(providerId: string): void {
    this.states.delete(providerId);
  }

  recordFailure(providerId: string, message: string, httpStatus?: number, now = Date.now()): void {
    const prev = this.states.get(providerId) ?? { failures: 0, openUntil: 0 };
    const immediateOpen = httpStatus === 401 || httpStatus === 403 || httpStatus === 429;
    const failures = prev.failures + 1;
    const shouldOpen = immediateOpen || failures >= this.failureThreshold;
    this.states.set(providerId, {
      failures,
      openUntil: shouldOpen ? now + this.cooldownMs : 0,
      lastError: message,
    });
  }
}
