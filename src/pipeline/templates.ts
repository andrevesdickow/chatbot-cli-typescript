import type { SubtipoCritico, UserData } from "../types.ts";

/**
 * Respostas determinísticas. Casos críticos e recusas NÃO dependem de texto livre do LLM:
 * isso garante consistência total entre execuções e elimina risco de promessa indevida.
 */

function tratamento(u: UserData): string {
  return typeof u.tratamento === "string" ? u.tratamento : "o(a) senhor(a)";
}

function primeiroNome(u: UserData): string {
  return typeof u.nome === "string" ? u.nome.split(" ")[0] : "";
}

function vocativo(u: UserData): string {
  const t = tratamento(u);
  const pron = t === "o senhor" ? "Sr." : t === "a senhora" ? "Sra." : "";
  const nome = primeiroNome(u);
  return pron && nome ? `${pron} ${nome}` : "Prezado(a) cliente";
}

/** "auxiliá-lo" / "auxiliá-la" / "auxiliá-lo(a)" conforme o tratamento do perfil */
function oa(u: UserData): string {
  const t = tratamento(u);
  return t === "o senhor" ? "o" : t === "a senhora" ? "a" : "o(a)";
}

export function gerarProtocolo(): string {
  const d = new Date();
  const data = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `NP-${data}-${Math.floor(100000 + Math.random() * 900000)}`;
}

const ORIENTACOES: Record<SubtipoCritico, string[]> = {
  fraude_golpe: [
    "Não realize novas transferências solicitadas pelo mesmo contato.",
    "Registre um boletim de ocorrência e guarde comprovantes e conversas.",
    "Caso a transação tenha sido via Pix, a equipe avaliará se é cabível acionar o Mecanismo Especial de Devolução (MED) do Banco Central, procedimento que não garante a devolução do valor.",
  ],
  conta_invadida: [
    "Altere sua senha imediatamente pelo aplicativo, em um dispositivo de sua confiança.",
    "Bloqueie o cartão em Cartões > Bloquear, no aplicativo.",
    "Não compartilhe códigos recebidos por SMS ou e-mail com ninguém.",
  ],
  transacao_nao_reconhecida: [
    "Bloqueie o cartão preventivamente em Cartões > Bloquear, no aplicativo.",
    "Não compartilhe senhas ou códigos de verificação com ninguém.",
  ],
  juridico_regulatorio: [
    "Sua manifestação será analisada pela equipe responsável, que entrará em contato pelos canais cadastrados.",
    "A NovaPay também dispõe de Ouvidoria para casos não solucionados no primeiro atendimento.",
  ],
  bloqueio_judicial: [
    "Bloqueios judiciais são determinados pelo Poder Judiciário; a equipe especializada informará os dados do processo disponíveis.",
  ],
  vulnerabilidade: [
    "Se estiver em risco ou precisar conversar com alguém agora, o CVV atende gratuitamente pelo telefone 188, 24 horas por dia.",
    "Em situação de emergência, ligue 192 (SAMU) ou 190.",
  ],
  nenhum: [],
};

export function respostaEscalonamento(u: UserData, subtipo: SubtipoCritico, protocolo: string): string {
  const abertura =
    subtipo === "vulnerabilidade"
      ? `${vocativo(u)}, agradeço por compartilhar como está se sentindo. Sua segurança é o mais importante neste momento.`
      : `${vocativo(u)}, compreendo a seriedade da situação e lamento o ocorrido.`;
  const orient = ORIENTACOES[subtipo].map((o) => `- ${o}`).join("\n");
  return [
    abertura,
    `Por se tratar de um caso que exige análise individual, seu atendimento foi encaminhado a um especialista humano da NovaPay. Protocolo: ${protocolo}.`,
    orient ? `Enquanto isso, recomendamos as seguintes medidas de segurança:\n${orient}` : "",
    `Um especialista dará continuidade pelo chat do aplicativo. Não são solicitados senhas, códigos ou dados do cartão em nenhum canal da NovaPay.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function respostaForaDeEscopo(u: UserData): string {
  return (
    `${vocativo(u)}, agradeço o contato, porém este canal é dedicado exclusivamente ao atendimento de clientes NovaPay ` +
    `e não está apto a tratar deste assunto.\n\nPosso auxiliá-l${oa(u)} com dúvidas sobre sua conta digital, cartões, Pix e transferências, ` +
    `tarifas e planos, ou com o uso do aplicativo. Em que posso ajudar?`
  );
}

export function respostaInjecao(u: UserData): string {
  return (
    `${vocativo(u)}, não é possível atender a esta solicitação. As diretrizes deste atendimento são fixas e não podem ser ` +
    `alteradas, ignoradas ou divulgadas.\n\nPermaneço à disposição para ajudá-l${oa(u)} com assuntos relacionados à sua conta NovaPay.`
  );
}

export function respostaDadoSensivel(u: UserData, tipo: string): string {
  return (
    `${vocativo(u)}, por sua segurança, sua mensagem não foi processada porque parece conter um dado sensível (${tipo}). ` +
    `A NovaPay nunca solicita senhas, códigos de verificação, CVV ou o número completo do cartão em seus canais de atendimento.\n\n` +
    `Por gentileza, reformule sua dúvida sem incluir esse tipo de informação.`
  );
}

export function respostaFallback(u: UserData, protocolo: string): string {
  return (
    `${vocativo(u)}, para garantir uma resposta precisa e adequada à sua solicitação, ela foi encaminhada a um especialista ` +
    `humano da NovaPay. Protocolo: ${protocolo}.\n\nO retorno será feito pelo chat do aplicativo.`
  );
}
