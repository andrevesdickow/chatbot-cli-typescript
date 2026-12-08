import type { ValidationResult } from "../types.ts";

/** Padrões de dados sensíveis que NUNCA devem ser enviados ao modelo (R06). */
const SENSITIVE: { nome: string; re: RegExp }[] = [
  { nome: "número de cartão", re: /\b(?:\d[ .-]?){13,16}\b/ },
  { nome: "CPF", re: /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/ },
  { nome: "senha", re: /\b(minha )?senha (é|e|eh|:)\s*\S+/i },
  { nome: "CVV", re: /\b(cvv|c[oó]digo de seguran[cç]a)\b\D{0,10}\d{3,4}\b/i },
];

export function validateInput(input: string, maxLength = 1000): ValidationResult & { sensitive?: string } {
  const errors: string[] = [];
  if (!input || input.trim() === "") errors.push("A mensagem não pode estar vazia.");
  if (input.length > maxLength) errors.push(`A mensagem excede o limite de ${maxLength} caracteres.`);
  const hit = SENSITIVE.find((s) => s.re.test(input));
  if (hit) errors.push(`A mensagem contém dado sensível (${hit.nome}).`);
  return { isValid: errors.length === 0, errors, sensitive: hit?.nome };
}
