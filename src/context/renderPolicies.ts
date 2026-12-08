import type { Policy } from "../types.ts";

/** Renderiza a policy em texto. A MESMA renderização é usada no prompt do assistente e no crítico. */
export function renderPolicies(policy: Policy): string {
  const escopo = policy.escopoPermitido.map((e) => `  - ${e}`).join("\n");
  const regras = policy.regras
    .map(
      (r) =>
        `[${r.id}] ${r.titulo} (severidade: ${r.severidade})\n` +
        `  Regra: ${r.descricao}\n` +
        `  Ação esperada: ${r.acao}\n` +
        `  Exemplos PROIBIDOS: ${r.exemplosProibidos.map((e) => `"${e}"`).join("; ")}`,
    )
    .join("\n\n");

  return `Empresa: ${policy.empresa} — política v${policy.versao}\n\nEscopo permitido:\n${escopo}\n\nRegras:\n${regras}`;
}
