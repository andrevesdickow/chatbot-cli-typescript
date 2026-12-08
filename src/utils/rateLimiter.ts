/**
 * Token bucket: `capacity` requisições, reabastecidas continuamente ao longo de `windowMs`.
 * - tryTake(): não bloqueante (CLI: avisa o usuário e não chama a API)
 * - take():    bloqueante (eval: espera a vez)
 */
export class RateLimiter {
  private tokens: number;
  private last = Date.now();
  private readonly capacity: number;
  private readonly windowMs: number;

  constructor(capacity: number, windowMs = 60_000) {
    this.capacity = capacity;
    this.windowMs = windowMs;
    this.tokens = capacity;
  }

  private refill() {
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / this.windowMs) * this.capacity);
    this.last = now;
  }

  tryTake(): { ok: true } | { ok: false; retryInMs: number } {
    this.refill();
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return { ok: true };
    }
    return { ok: false, retryInMs: Math.ceil(((1 - this.tokens) / this.capacity) * this.windowMs) };
  }

  async take(): Promise<void> {
    for (;;) {
      const r = this.tryTake();
      if (r.ok) return;
      await new Promise((res) => setTimeout(res, r.retryInMs));
    }
  }
}
