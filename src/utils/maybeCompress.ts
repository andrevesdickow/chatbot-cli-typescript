import { openai, MODEL } from "../clients/openai.ts";
import type { Message } from "../types.ts";
import { ContextWindow } from "./contextWindow.ts";
import { withRetry } from "./withRetry.ts";

const MAX_TOKENS = Number(process.env.HISTORY_MAX_TOKENS ?? 3000);

/** Estimativa aproximada: 1 token ≈ 3 caracteres em português. */
export function estimateTokens(messages: Message[]): number {
  return messages.reduce((t, m) => t + Math.ceil(m.content.length / 3), 0);
}

async function summarizeHistory(messages: Message[]): Promise<string> {
  return withRetry(
    async () => {
      const res = await openai.chat.completions.create({
        model: MODEL,
        temperature: 0,
        messages: [
          {
            role: "system",
            content:
              "Resuma em um parágrafo a conversa de atendimento abaixo: assuntos tratados, pedidos do cliente, encaminhamentos e protocolos. Não inclua dados sensíveis.",
          },
          { role: "user", content: messages.map((m) => `${m.role}: ${m.content}`).join("\n") },
        ],
      });
      return res.choices[0]?.message?.content ?? "";
    },
    { label: "resumo" },
  );
}

export async function maybeCompress(window: ContextWindow): Promise<Message[]> {
  const messages = window.getMessages();
  if (estimateTokens(messages) < MAX_TOKENS) return messages;

  const half = Math.floor(messages.length / 2);
  const summary = await summarizeHistory(messages.slice(0, half));
  return [
    { role: "user", content: `Resumo das conversas anteriores:\n${summary}` },
    { role: "assistant", content: "Entendido, darei continuidade ao atendimento a partir deste ponto." },
    ...messages.slice(half),
  ];
}
