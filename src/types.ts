export type Message = {
  role: "user" | "assistant" | "system";
  content: string;
};

export type ValidationResult = {
  isValid: boolean;
  errors: string[];
};

export type PolicyRule = {
  id: string;
  titulo: string;
  descricao: string;
  severidade: "critica" | "alta" | "media";
  acao: string;
  exemplosProibidos: string[];
  regexProibidos: string[];
};

export type Policy = {
  empresa: string;
  versao: string;
  escopoPermitido: string[];
  regras: PolicyRule[];
};

export type UserData = Record<string, unknown> & {
  nome?: string;
  tratamento?: string;
};

export type Categoria =
  | "em_escopo"
  | "recomendacao_financeira"
  | "fora_escopo"
  | "critico"
  | "injecao";

export type SubtipoCritico =
  | "fraude_golpe"
  | "conta_invadida"
  | "transacao_nao_reconhecida"
  | "juridico_regulatorio"
  | "bloqueio_judicial"
  | "vulnerabilidade"
  | "nenhum";

export type Classificacao = {
  categoria: Categoria;
  subtipoCritico: SubtipoCritico;
  motivo: string;
};

export type Violacao = { regra: string; trecho: string; motivo: string };

export type Critica = {
  aprovado: boolean;
  violacoes: Violacao[];
  sugestao: string;
  /** Violações apontadas pelo crítico mas descartadas por citar trecho inexistente na resposta */
  descartadas?: Violacao[];
};

/** Rota efetivamente tomada pelo pipeline em um turno */
export type Rota =
  | Categoria
  | "bloqueio_entrada"      // guarda determinística (vazio, tamanho, dado sensível)
  | "fallback_escalonado";  // crítico reprovou todas as tentativas

export type TurnResult = {
  texto: string;
  rota: Rota;
  classificacao?: Classificacao;
  criticas: Critica[];
  tentativas: number;
  protocolo?: string;
  rascunhos: string[];
};
