import OpenAI from "openai";
import { log } from "./logger.ts";

// Injeção de falhas para demonstrar o retry: SIMULAR_FALHAS=2 faz as 2 primeiras chamadas falharem com 429.
let falhasSimuladas = Number(process.env.SIMULAR_FALHAS ?? 0);

function statusOf(error: unknown): number | undefined {
  return typeof error === "object" && error !== null && "status" in error
    ? (error as { status?: number }).status
    : undefined;
}

export function isRetryable(error: unknown): boolean {
  if (error instanceof OpenAI.APIConnectionError) return true; // inclui APIConnectionTimeoutError
  const status = statusOf(error);
  return status === 429 || (status !== undefined && status >= 500);
}

function retryAfterMs(error: unknown): number | undefined {
  if (!(error instanceof OpenAI.APIError)) return undefined;
  const value = error.headers?.get?.("retry-after");
  const seconds = value ? Number(value) : NaN;
  return Number.isFinite(seconds) ? seconds * 1000 : undefined;
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  { retries = 4, baseDelayMs = 1000, label = "openai" } = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      if (falhasSimuladas > 0) {
        falhasSimuladas--;
        throw Object.assign(new Error("Falha simulada: 429 Too Many Requests"), { status: 429 });
      }
      return await fn();
    } catch (error) {
      if (!isRetryable(error) || attempt > retries) throw error;

      const backoff = 2 ** (attempt - 1) * baseDelayMs;
      const jitter = Math.random() * 250;
      const delay = retryAfterMs(error) ?? backoff + jitter;
      log.warn(
        `[retry] ${label}: tentativa ${attempt} falhou (${statusOf(error) ?? (error as Error).name}). ` +
          `Nova tentativa em ${Math.round(delay)}ms...`,
      );
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}
