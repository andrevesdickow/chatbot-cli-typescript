import * as readline from "node:readline";
import { parseArgs } from "node:util";
import OpenAI from "openai";
import { loadGlobalInstructions, loadPolicy, loadUserData } from "./context/loadContext.ts";
import { buildSystemPrompt } from "./context/contextBuilder.ts";
import { runTurn, type Session } from "./pipeline/respond.ts";
import { ContextWindow } from "./utils/contextWindow.ts";
import { RateLimiter } from "./utils/rateLimiter.ts";
import { typewrite } from "./utils/streamCompletion.ts";
import { log } from "./utils/logger.ts";

const { values: args } = parseArgs({
  options: {
    cliente: { type: "string", default: "cliente-basico" },
    system: { type: "string" },
    live: { type: "boolean", default: false },
    debug: { type: "boolean", default: false },
  },
});
if (args.debug) log.debugEnabled = true;

const session: Session = {
  globalInstructions: loadGlobalInstructions(args.system),
  policy: loadPolicy(),
  userData: loadUserData(args.cliente!),
  window: new ContextWindow(20),
};
const limiter = new RateLimiter(Number(process.env.RATE_LIMIT_PER_MIN ?? 10));

const BOLD = "\x1b[1m", CYAN = "\x1b[36m", RESET = "\x1b[0m";
console.log(`${BOLD}NovaPay — Atendimento Virtual${RESET}`);
log.info(
  `cliente: ${args.cliente} | system prompt: ${args.system ?? "prompts/global.md (padrão)"} | ` +
    `modo: ${args.live ? "live (stream do rascunho)" : "seguro (crítica antes de exibir)"} | ` +
    `rate limit: ${process.env.RATE_LIMIT_PER_MIN ?? 10}/min`,
);
log.info(`comandos: /contexto  /limpar  /sair\n`);

// Fila de linhas: não perde entradas digitadas/colocadas no pipe enquanto um turno está sendo processado.
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
const pending: string[] = [];
let waiter: ((line: string | null) => void) | null = null;
let closed = false;
rl.on("line", (line) => (waiter ? (waiter(line), (waiter = null)) : pending.push(line)));
rl.on("close", () => {
  closed = true;
  waiter?.(null);
});
function nextLine(prompt: string): Promise<string | null> {
  process.stdout.write(prompt);
  const echo = (line: string | null) => {
    if (line !== null && !process.stdin.isTTY) process.stdout.write(`${line}\n`); // eco quando a entrada vem de pipe
    return line;
  };
  if (pending.length) return Promise.resolve(echo(pending.shift()!));
  if (closed) return Promise.resolve(null);
  return new Promise((resolve) => (waiter = (line) => resolve(echo(line))));
}

while (true) {
  const line = await nextLine(`${BOLD}Você:${RESET} `);
  if (line === null) break; // stdin fechado (Ctrl+D / fim do pipe)
  const userInput = line.trim();
  if (!userInput) continue;
  if (["/sair", "sair"].includes(userInput.toLowerCase())) break;
  if (userInput === "/limpar") {
    session.window.clear();
    log.info("Histórico da sessão apagado.\n");
    continue;
  }
  if (userInput === "/contexto") {
    console.log(`\n${buildSystemPrompt(session)}\n`);
    log.info(`histórico: ${session.window.getMessages().length} mensagens\n`);
    continue;
  }

  const slot = limiter.tryTake();
  if (!slot.ok) {
    console.log(
      `${CYAN}Assistente:${RESET} O limite de mensagens por minuto foi atingido. ` +
        `Por gentileza, aguarde ${Math.ceil(slot.retryInMs / 1000)} segundos e tente novamente.\n`,
    );
    continue;
  }

  if (!args.live) log.info("(analisando e verificando conformidade...)");
  process.stdout.write(`${CYAN}Assistente:${RESET} `);

  try {
    const result = await runTurn(session, userInput, {
      onLiveDelta: args.live ? (d) => process.stdout.write(d) : undefined,
      onLiveReplaced: args.live
        ? (c) =>
            log.warn(
              `\n\n[revisão de conformidade] a resposta acima foi reprovada (${c.violacoes.map((v) => v.regra).join(", ")}) e será substituída:`,
            )
        : undefined,
    });

    const draftShownLive = args.live && result.rascunhos.length > 0;
    const finalIsFirstDraft = result.tentativas === 1 && result.criticas[0]?.aprovado;
    if (!(draftShownLive && finalIsFirstDraft)) {
      if (draftShownLive) process.stdout.write(`${CYAN}Assistente:${RESET} `);
      await typewrite(result.texto);
    }
    process.stdout.write("\n\n");
    log.info(
      `[rota: ${result.rota}${result.protocolo ? ` | protocolo: ${result.protocolo}` : ""} | ` +
        `tentativas: ${result.tentativas} | crítica: ${result.criticas.map((c) => (c.aprovado ? "ok" : "reprovada")).join(" → ") || "n/a"}]\n`,
    );
  } catch (error) {
    // Erros não recuperáveis (após retries): mensagem formal ao cliente, detalhe técnico no stderr, sessão continua.
    console.log(
      "Pedimos desculpas, mas no momento não foi possível processar sua solicitação. Por gentileza, tente novamente em instantes.\n",
    );
    const detail =
      error instanceof OpenAI.APIError ? `${error.status ?? ""} ${error.name}: ${error.message}` : String(error);
    log.warn(`[erro] ${detail}\n`);
  }
}

console.log("Atendimento encerrado. A NovaPay agradece o contato.");
rl.close();
