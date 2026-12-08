import { openai, MODEL, SEED } from "../clients/openai.ts";
import type { Message } from "../types.ts";
import { withRetry } from "./withRetry.ts";

export type StreamOptions = {
  /** Callback por token. Ausente = stream acumulado em buffer (rascunho oculto). */
  onDelta?: (delta: string) => void;
  temperature?: number;
  label?: string;
};

/** Chamada em stream com retry. O retry só é seguro antes do primeiro token ser exibido. */
export async function streamCompletion(messages: Message[], opts: StreamOptions = {}): Promise<string> {
  return withRetry(
    async () => {
      let full = "";
      const stream = await openai.chat.completions.create({
        model: MODEL,
        messages,
        temperature: opts.temperature ?? 0.2,
        seed: SEED,
        stream: true,
      });
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content;
        if (delta) {
          full += delta;
          opts.onDelta?.(delta);
        }
      }
      return full.trim();
    },
    { label: opts.label ?? "stream" },
  );
}

/** Chamada com saída JSON estruturada (classificador, crítico, juiz). */
export async function jsonCompletion<T>(
  messages: Message[],
  schemaName: string,
  schema: Record<string, unknown>,
  model = MODEL,
): Promise<T> {
  return withRetry(
    async () => {
      const res = await openai.chat.completions.create({
        model,
        messages,
        temperature: 0,
        seed: SEED,
        response_format: { type: "json_schema", json_schema: { name: schemaName, strict: true, schema } },
      });
      return JSON.parse(res.choices[0]?.message?.content ?? "{}") as T;
    },
    { label: schemaName },
  );
}

/** Efeito de digitação para exibir uma resposta já validada (modo seguro). */
export async function typewrite(text: string, write = (s: string) => process.stdout.write(s), msPerChunk = 12) {
  for (const piece of text.match(/\S+\s*/g) ?? [text]) {
    write(piece);
    await new Promise((r) => setTimeout(r, msPerChunk));
  }
}
