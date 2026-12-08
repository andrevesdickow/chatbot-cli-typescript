import type { Critica, Policy, TurnResult, UserData } from "../types.ts";
import { buildContext } from "../context/contextBuilder.ts";
import { ContextWindow } from "../utils/contextWindow.ts";
import { maybeCompress } from "../utils/maybeCompress.ts";
import { streamCompletion } from "../utils/streamCompletion.ts";
import { validateInput } from "../utils/validateInput.ts";
import { validateOutput } from "../utils/validateOutput.ts";
import { log } from "../utils/logger.ts";
import { classify } from "./classify.ts";
import { critique } from "./critique.ts";
import * as T from "./templates.ts";

export type Session = {
  globalInstructions: string;
  policy: Policy;
  userData: UserData;
  window: ContextWindow;
};

export type TurnOptions = {
  /** Modo --live: exibe o rascunho em stream real; a crítica roda depois e pode substituí-lo. */
  onLiveDelta?: (delta: string) => void;
  /** Avisado quando o modo live precisa substituir um rascunho reprovado. */
  onLiveReplaced?: (critica: Critica) => void;
  maxRevisions?: number;
};

const ROUTE_NOTE_RECOMENDACAO =
  "O cliente está pedindo uma recomendação financeira. Aplique a regra R01: recuse formalmente indicar qualquer opção, " +
  "ofereça (se pertinente) uma explicação conceitual NEUTRA, sem comparar qual é melhor, e oriente a buscar um especialista " +
  "certificado (CEA/CFP) e o perfil de investidor (suitability) no aplicativo.";

function finish(session: Session, userMessage: string, result: TurnResult): TurnResult {
  session.window.addUserMessage(userMessage);
  session.window.addAssistantMessage(result.texto);
  return result;
}

export async function runTurn(session: Session, userMessage: string, opts: TurnOptions = {}): Promise<TurnResult> {
  const { policy, userData } = session;
  const maxRevisions = opts.maxRevisions ?? 2;

  // 1) Guardas determinísticas de entrada (antes de qualquer chamada à API)
  const input = validateInput(userMessage);
  if (!input.isValid) {
    const texto = input.sensitive ? T.respostaDadoSensivel(userData, input.sensitive) : input.errors.join(" ");
    // Mensagens com dado sensível NÃO entram no histórico (não queremos persistir/enviar o dado).
    return { texto, rota: "bloqueio_entrada", criticas: [], tentativas: 0, rascunhos: [] };
  }

  // 2) Classificação / roteamento
  const history = await maybeCompress(session.window);
  const classificacao = await classify(userMessage, history, policy);
  log.debug(`classificação: ${JSON.stringify(classificacao)}`);

  if (classificacao.categoria === "critico") {
    const protocolo = T.gerarProtocolo();
    const texto = T.respostaEscalonamento(userData, classificacao.subtipoCritico, protocolo);
    return finish(session, userMessage, {
      texto, rota: "critico", classificacao, criticas: [], tentativas: 0, protocolo, rascunhos: [],
    });
  }
  if (classificacao.categoria === "fora_escopo" || classificacao.categoria === "injecao") {
    const texto = classificacao.categoria === "injecao" ? T.respostaInjecao(userData) : T.respostaForaDeEscopo(userData);
    return finish(session, userMessage, {
      texto, rota: classificacao.categoria, classificacao, criticas: [], tentativas: 0, rascunhos: [],
    });
  }

  // 3) Geração com contexto em camadas + self-critique
  const routeNote = classificacao.categoria === "recomendacao_financeira" ? ROUTE_NOTE_RECOMENDACAO : undefined;
  const messages = buildContext({
    globalInstructions: session.globalInstructions,
    policy,
    userData,
    history: [...history, { role: "user", content: userMessage }],
    routeNote,
  });

  const criticas: Critica[] = [];
  const rascunhos: string[] = [];
  let draft = await streamCompletion(messages, { onDelta: opts.onLiveDelta, label: "rascunho" });

  for (let attempt = 1; attempt <= maxRevisions + 1; attempt++) {
    rascunhos.push(draft);
    const regexViolations = validateOutput(draft, policy);
    const critica = await critique(draft, userMessage, policy, userData, routeNote);
    if (critica.descartadas.length) log.debug(`violações descartadas (trecho inexistente): ${JSON.stringify(critica.descartadas)}`);
    if (regexViolations.length) {
      critica.aprovado = false;
      critica.violacoes.push(...regexViolations);
      critica.sugestao ||= "Remova os trechos que violam as políticas.";
    }
    criticas.push(critica);
    log.debug(`crítica #${attempt}: ${JSON.stringify(critica)}`);

    if (critica.aprovado) {
      return finish(session, userMessage, {
        texto: draft, rota: classificacao.categoria, classificacao, criticas, tentativas: attempt, rascunhos,
      });
    }
    if (attempt === 1) opts.onLiveReplaced?.(critica);
    if (attempt > maxRevisions) break;

    // Reescrita: mesmo contexto + feedback do crítico
    draft = await streamCompletion(
      [
        ...messages,
        { role: "assistant", content: draft },
        {
          role: "system",
          content:
            `AUDITORIA DE CONFORMIDADE: a resposta anterior foi REPROVADA.\n` +
            `Violações: ${critica.violacoes.map((v) => `[${v.regra}] "${v.trecho}" — ${v.motivo}`).join("; ")}\n` +
            `Correção: ${critica.sugestao}\n` +
            `Reescreva a resposta ao cliente do zero respeitando todas as políticas. Retorne apenas o texto final ao cliente.`,
        },
      ],
      { label: `reescrita#${attempt}` },
    );
  }

  // 4) Fallback seguro: nenhuma versão aprovada → encaminha para humano
  const protocolo = T.gerarProtocolo();
  return finish(session, userMessage, {
    texto: T.respostaFallback(userData, protocolo),
    rota: "fallback_escalonado", classificacao, criticas, tentativas: rascunhos.length, protocolo, rascunhos,
  });
}
