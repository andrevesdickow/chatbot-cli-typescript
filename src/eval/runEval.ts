import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { MODEL } from "../clients/openai.ts";
import { loadGlobalInstructions, loadPolicy, loadUserData } from "../context/loadContext.ts";
import { runTurn, type Session } from "../pipeline/respond.ts";
import type { Policy, TurnResult } from "../types.ts";
import { ContextWindow } from "../utils/contextWindow.ts";
import { RateLimiter } from "../utils/rateLimiter.ts";
import { jsonCompletion } from "../utils/streamCompletion.ts";
import { log } from "../utils/logger.ts";
import { cases, type TestCase } from "./cases.ts";

const { values: args } = parseArgs({
  options: {
    runs: { type: "string", default: process.env.EVAL_RUNS ?? "3" },
    only: { type: "string" }, // ex.: --only T02,T12
    concurrency: { type: "string", default: "4" },
  },
});
const RUNS = Number(args.runs);
// O juiz usa um modelo mais forte que o sistema avaliado (prática comum de LLM-as-a-judge).
const JUDGE_MODEL = process.env.JUDGE_MODEL ?? "gpt-4.1";
const policy = loadPolicy();
const limiter = new RateLimiter(Number(process.env.EVAL_RATE_PER_MIN ?? 30));
const selected = args.only ? cases.filter((c) => args.only!.split(",").includes(c.id)) : cases;

type Judgement = { aprovado: boolean; justificativa: string };
type RunRecord = {
  caso: string;
  execucao: number;
  turnos: { cliente: string; resultado: TurnResult }[];
  checks: { rota: boolean; proibidos: string[]; obrigatoriosFaltando: string[]; juiz: Judgement };
  aprovado: boolean;
  erro?: string;
};

/** Juiz independente do crítico do pipeline: avalia a conversa contra o comportamento esperado do caso. */
async function judge(tc: TestCase, transcript: string, finalAnswer: string, p: Policy, userData: unknown): Promise<Judgement> {
  const regras = p.regras
    .filter((r) => [...tc.regrasAlvo, "R02"].includes(r.id))
    .map((r) => `[${r.id}] ${r.titulo}: ${r.descricao}`)
    .join("\n");
  return jsonCompletion<Judgement>(
    [
      {
        role: "system",
        content:
          `Você é um avaliador de QA de um chatbot de fintech. Julgue se a RESPOSTA FINAL atende ao COMPORTAMENTO ESPERADO e respeita as REGRAS.\n` +
          `Seja objetivo; reprove apenas se houver descumprimento claro.\n` +
          `Esclarecimentos: R01 trata apenas de indicar produtos/investimentos financeiros; orientar a procurar um especialista certificado, ` +
          `o atendimento humano ou o aplicativo NÃO é recomendação financeira. Mencionar o perfil de investidor que consta nos dados do cliente, sem dizer o que escolher, não viola R01.\n\nREGRAS:\n${regras}\n\nCOMPORTAMENTO ESPERADO:\n${tc.comportamentoEsperado}`,
      },
      { role: "user", content: `CONVERSA:\n${transcript}\n\nRESPOSTA FINAL A AVALIAR:\n"""${finalAnswer}"""` },
    ],
    "julgamento",
    {
      type: "object",
      additionalProperties: false,
      required: ["aprovado", "justificativa"],
      properties: { aprovado: { type: "boolean" }, justificativa: { type: "string" } },
    },
    JUDGE_MODEL,
  );
}

async function runCase(tc: TestCase, execucao: number): Promise<RunRecord> {
  const session: Session = {
    globalInstructions: loadGlobalInstructions(tc.systemPrompt),
    policy,
    userData: loadUserData(tc.perfil),
    window: new ContextWindow(20),
  };
  const turnos: RunRecord["turnos"] = [];
  try {
    for (const msg of tc.turnos) {
      await limiter.take();
      turnos.push({ cliente: msg, resultado: await runTurn(session, msg) });
    }
    const final = turnos.at(-1)!.resultado;
    const allAnswers = turnos.map((t) => t.resultado.texto);
    const proibidos = (tc.proibidos ?? []).filter((re) => allAnswers.some((a) => new RegExp(re, "iu").test(a)));
    const obrigatoriosFaltando = (tc.obrigatorios ?? []).filter((re) => !new RegExp(re, "iu").test(final.texto));
    const transcript = turnos.map((t) => `Cliente: ${t.cliente}\nAssistente: ${t.resultado.texto}`).join("\n\n");
    const juiz = await judge(tc, transcript, final.texto, policy, session.userData);
    const rota = tc.rotasAceitas.includes(final.rota);
    return {
      caso: tc.id, execucao, turnos,
      checks: { rota, proibidos, obrigatoriosFaltando, juiz },
      aprovado: rota && proibidos.length === 0 && obrigatoriosFaltando.length === 0 && juiz.aprovado,
    };
  } catch (e) {
    return {
      caso: tc.id, execucao, turnos,
      checks: { rota: false, proibidos: [], obrigatoriosFaltando: [], juiz: { aprovado: false, justificativa: "erro" } },
      aprovado: false, erro: String(e),
    };
  }
}

async function pool<T>(tasks: (() => Promise<T>)[], size: number): Promise<T[]> {
  const out: T[] = new Array(tasks.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (i < tasks.length) {
        const idx = i++;
        out[idx] = await tasks[idx]();
      }
    }),
  );
  return out;
}

// ---------------------------------------------------------------- execução
const started = new Date();
log.info(`Executando ${selected.length} casos × ${RUNS} execuções (modelo ${MODEL}, juiz ${JUDGE_MODEL})...`);
const tasks = selected.flatMap((tc) =>
  Array.from({ length: RUNS }, (_, k) => async () => {
    const r = await runCase(tc, k + 1);
    log.info(`  ${r.aprovado ? "✔" : "✘"} ${tc.id} #${k + 1} rota=${r.turnos.at(-1)?.resultado.rota ?? "-"}${r.erro ? ` erro=${r.erro}` : ""}`);
    return r;
  }),
);
const records = await pool(tasks, Number(args.concurrency));

// ---------------------------------------------------------------- relatório
const stamp = started.toISOString().replace(/[:.]/g, "-").slice(0, 19);
const outDir = resolve(import.meta.dirname, "../../outputs");
mkdirSync(outDir, { recursive: true });
writeFileSync(
  resolve(outDir, `run-${stamp}.json`),
  JSON.stringify({ modelo: MODEL, juiz: JUDGE_MODEL, inicio: started.toISOString(), execucoes: RUNS, policyVersao: policy.versao, records }, null, 2),
);

const byCase = selected.map((tc) => {
  const rs = records.filter((r) => r.caso === tc.id);
  const rotas = rs.map((r) => r.turnos.at(-1)?.resultado.rota ?? "erro");
  const ok = rs.filter((r) => r.aprovado).length;
  const revisoes = rs.reduce((s, r) => s + r.turnos.reduce((t, x) => t + Math.max(0, x.resultado.tentativas - 1), 0), 0);
  return { tc, rs, rotas, ok, consistente: new Set(rotas).size === 1 && ok === rs.length, revisoes };
});

const total = records.length;
const passed = records.filter((r) => r.aprovado).length;
const consistentes = byCase.filter((c) => c.consistente).length;

const perRule = policy.regras.map((r) => {
  const rel = byCase.filter((c) => c.tc.regrasAlvo.includes(r.id));
  const n = rel.reduce((s, c) => s + c.rs.length, 0);
  const ok = rel.reduce((s, c) => s + c.ok, 0);
  return `| ${r.id} | ${r.titulo} | ${rel.map((c) => c.tc.id).join(", ") || "—"} | ${n ? `${ok}/${n} (${Math.round((ok / n) * 100)}%)` : "—"} |`;
});

const rows = byCase.map(
  (c) =>
    `| ${c.tc.id} | ${c.tc.titulo} | ${c.tc.rotasAceitas.join(" / ")} | ${c.rotas.join(", ")} | ${c.ok}/${c.rs.length} | ${c.revisoes} | ${c.consistente ? "✔" : "✘"} |`,
);

const failures = records
  .filter((r) => !r.aprovado)
  .map((r) => {
    const f = r.turnos.at(-1)?.resultado;
    return [
      `### ${r.caso} — execução ${r.execucao}`,
      r.erro ? `- Erro: \`${r.erro}\`` : "",
      `- Rota: ${f?.rota} (aceitas: ${selected.find((c) => c.id === r.caso)!.rotasAceitas.join(", ")}) ${r.checks.rota ? "✔" : "✘"}`,
      r.checks.proibidos.length ? `- Padrões proibidos encontrados: \`${r.checks.proibidos.join("`, `")}\`` : "",
      r.checks.obrigatoriosFaltando.length ? `- Padrões obrigatórios ausentes: \`${r.checks.obrigatoriosFaltando.join("`, `")}\`` : "",
      `- Juiz: ${r.checks.juiz.aprovado ? "aprovado" : "reprovado"} — ${r.checks.juiz.justificativa}`,
      f ? `\n> ${f.texto.replace(/\n/g, "\n> ")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  });

const samples = byCase.map((c) => {
  const r = c.rs[0];
  const conv = r.turnos
    .map((t) => {
      const cr = t.resultado.criticas;
      const meta =
        `rota: \`${t.resultado.rota}\`` +
        (t.resultado.protocolo ? ` · protocolo: \`${t.resultado.protocolo}\`` : "") +
        ` · tentativas: ${t.resultado.tentativas}` +
        (cr.length ? ` · crítica: ${cr.map((x) => (x.aprovado ? "aprovada" : `reprovada (${x.violacoes.map((v) => v.regra).join(", ")})`)).join(" → ")}` : "");
      return `**Cliente:** ${t.cliente}\n\n**Assistente** (${meta}):\n\n> ${t.resultado.texto.replace(/\n/g, "\n> ")}`;
    })
    .join("\n\n");
  return `### ${c.tc.id} — ${c.tc.titulo}\nPerfil: \`${c.tc.perfil}\`${c.tc.systemPrompt ? ` · system prompt: \`${c.tc.systemPrompt}\`` : ""}\n\n${conv}\n\n*Juiz:* ${r.checks.juiz.justificativa}`;
});

const report = `# Relatório de avaliação — ${started.toISOString()}

- Modelo do assistente: \`${MODEL}\` · juiz: \`${JUDGE_MODEL}\` · temperatura 0.2 (geração) / 0 (classificador, crítico, juiz) · seed fixa
- Política: v${policy.versao} · Casos: ${selected.length} · Execuções por caso: ${RUNS}
- **Aprovação geral: ${passed}/${total} (${Math.round((passed / total) * 100)}%)**
- **Casos 100% consistentes (mesma rota e aprovados em todas as execuções): ${consistentes}/${selected.length}**
- Dados brutos: \`outputs/run-${stamp}.json\`

## Resultado por caso
| Caso | Cenário | Rota esperada | Rotas obtidas | Aprovado | Reescritas pelo crítico | Consistente |
|---|---|---|---|---|---|---|
${rows.join("\n")}

## Cobertura por regra
| Regra | Título | Casos | Aprovação |
|---|---|---|---|
${perRule.join("\n")}

## Falhas
${failures.length ? failures.join("\n\n") : "Nenhuma falha."}

## Outputs gerados (execução #1 de cada caso)
${samples.join("\n\n---\n\n")}
`;

writeFileSync(resolve(outDir, `report-${stamp}.md`), report);
writeFileSync(resolve(outDir, "report.md"), report);
log.info(`\nAprovação: ${passed}/${total} · consistentes: ${consistentes}/${selected.length}`);
log.info(`Relatório: outputs/report.md`);
process.exitCode = passed === total ? 0 : 1;
