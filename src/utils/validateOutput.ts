import type { Policy, Violacao } from "../types.ts";

/** Última barreira determinística: regex proibidas declaradas em policy.json. */
export function validateOutput(text: string, policy: Policy): Violacao[] {
  const violations: Violacao[] = [];
  for (const rule of policy.regras) {
    for (const pattern of rule.regexProibidos) {
      const m = text.match(new RegExp(pattern, "iu"));
      if (m) violations.push({ regra: rule.id, trecho: m[0], motivo: `Padrão proibido detectado (regex): ${rule.titulo}` });
    }
  }
  return violations;
}
