import OpenAI from "openai";

// maxRetries: 0 -> o retry é responsabilidade do nosso withRetry (comportamento explícito e logável)
export const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
  maxRetries: 0,
  timeout: 60_000,
});

export const MODEL = process.env.OPENAI_MODEL ?? "gpt-4o-mini";
export const SEED = 42;
