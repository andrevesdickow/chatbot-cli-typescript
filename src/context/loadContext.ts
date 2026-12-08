import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Policy, UserData } from "../types.ts";

const ROOT = resolve(import.meta.dirname, "../..");

export function loadPolicy(path = resolve(ROOT, "policies/policy.json")): Policy {
  return JSON.parse(readFileSync(path, "utf-8")) as Policy;
}

export function loadGlobalInstructions(path?: string): string {
  const file = path ? resolve(path) : resolve(ROOT, "prompts/global.md");
  if (!existsSync(file)) throw new Error(`Arquivo de system prompt não encontrado: ${file}`);
  return readFileSync(file, "utf-8").trim();
}

export function loadUserData(clienteId: string): UserData {
  const file = resolve(ROOT, "data/clientes", `${clienteId}.json`);
  if (!existsSync(file)) throw new Error(`Perfil de cliente não encontrado: ${file}`);
  return JSON.parse(readFileSync(file, "utf-8")) as UserData;
}
