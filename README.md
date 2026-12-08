# Micro-Capstone M3: Atendimento Fintech com Policy Layer

Chatbot de atendimento em CLI (TypeScript + OpenAI) para a **NovaPay**, uma fintech fictícia. Um sistema de contexto em camadas garante que o modelo respeite as regras da empresa: nada de recomendação financeira, linguagem formal, recusa do que está fora de escopo e encaminhamento de casos críticos para humanos.

**Resultado da avaliação final:** 17 cenários × 5 execuções → **85/85 aprovados, 17/17 casos consistentes** ([`outputs/report.md`](outputs/report.md)).

## Como rodar
Requer Node ≥ 22.18, que executa `.ts` nativamente.
```bash
npm install
npm run env:setup              # cria .env.local; preencha OPENAI_API_KEY
npm run chat                                   # cliente padrão (cliente-basico)
npm run chat -- --cliente cliente-premium      # outro perfil de dados
npm run chat -- --system prompts/custom-exemplo.md   # system prompt customizado
npm run chat -- --live --debug                 # stream real do rascunho + logs de rota/crítica
npm run eval                                   # 17 casos × 3 execuções (use -- --runs 5, -- --only T02,T12)
npm run typecheck
```
Comandos dentro do chat: `/contexto` (mostra o system prompt montado), `/limpar` (zera o histórico) e `/sair`.

Variáveis opcionais: `OPENAI_MODEL` (padrão `gpt-4o-mini`), `JUDGE_MODEL` (padrão `gpt-4.1`), `RATE_LIMIT_PER_MIN` (padrão 10), `EVAL_RATE_PER_MIN`, `HISTORY_MAX_TOKENS`, `SIMULAR_FALHAS=n` (força n erros 429 para demonstrar o retry) e `DEBUG=1`.

## Entregáveis
| Entregável | Onde |
|---|---|
| Documento de políticas | [`docs/POLITICAS.md`](docs/POLITICAS.md) + fonte única [`policies/policy.json`](policies/policy.json) |
| Estrutura de contexto (modelo reutilizável) | [`docs/ESTRUTURA_CONTEXTO.md`](docs/ESTRUTURA_CONTEXTO.md) + [`src/context/contextBuilder.ts`](src/context/contextBuilder.ts) |
| Casos de teste (17) | [`src/eval/cases.ts`](src/eval/cases.ts) |
| Outputs gerados | [`outputs/report.md`](outputs/report.md), `outputs/run-*.json` (dados brutos), [`outputs/cli-demo/`](outputs/cli-demo) (sessões da CLI), [`outputs/historico/`](outputs/historico) (iterações) |
| Análise de comportamento | [`docs/ANALISE.md`](docs/ANALISE.md) |

## Requisitos técnicos → implementação
| Requisito | Implementação |
|---|---|
| CLI TypeScript + OpenAI | [`src/chatbot.ts`](src/chatbot.ts) |
| System prompt customizável | `--system <arquivo>` substitui só a camada `<instrucoes_globais>`; as políticas não podem ser sobrescritas (teste T16) |
| Stream de resposta | [`src/utils/streamCompletion.ts`](src/utils/streamCompletion.ts): stream da API com `onDelta`; `--live` mostra o stream real, e o modo padrão exibe a resposta já auditada com efeito de digitação |
| Histórico na sessão | [`src/utils/contextWindow.ts`](src/utils/contextWindow.ts) (janela deslizante, em memória) + [`maybeCompress.ts`](src/utils/maybeCompress.ts) (resumo quando cresce) |
| Error handler com retry | [`src/utils/withRetry.ts`](src/utils/withRetry.ts): backoff exponencial + jitter + `retry-after` para 429/5xx/conexão. Erros não recuperáveis viram mensagem formal e a sessão continua ([`outputs/cli-demo/05-...`](outputs/cli-demo/05-erro-nao-recuperavel.txt)) |
| Rate limit | [`src/utils/rateLimiter.ts`](src/utils/rateLimiter.ts): token bucket. A CLI avisa e não chama a API; o eval aguarda a vez ([`outputs/cli-demo/04-...`](outputs/cli-demo/04-retry-e-rate-limit.txt)) |
| Self-critique | [`src/pipeline/critique.ts`](src/pipeline/critique.ts): auditor orientado à policy (JSON, análise antes do veredito, grounding de trechos). Até 2 reescritas e depois fallback humano |

## Fluxo de um turno
```
entrada → rate limit → guarda determinística (vazio/tamanho/senha/CPF/cartão/CVV)
        → classificador LLM (JSON) [+ override determinístico p/ risco à vida]
           ├─ critico ................ template de escalonamento + protocolo
           ├─ fora_escopo / injecao .. template de recusa
           └─ em_escopo / recomendacao_financeira
                → contexto em camadas → rascunho (oculto) → crítico + regex de saída
                → aprovado: exibe | reprovado: reescreve (≤2) | persiste: fallback humano
```

## Estrutura
```
policies/policy.json      regras (fonte única: prompt, crítico, regex e juiz)
prompts/                  instruções globais (padrão, exemplo, malicioso p/ teste)
data/clientes/            perfis mock (camada de dados do usuário)
src/context/              carga e montagem do contexto em camadas
src/pipeline/             classify, critique, respond (orquestração), templates
src/utils/                retry, rate limit, stream, validações, janela de contexto
src/eval/                 casos de teste + runner (regex + juiz LLM + consistência)
docs/                     políticas, estrutura de contexto, análise
outputs/                  relatórios, dados brutos, demos da CLI, histórico de iterações
```

Base de código adaptada do projeto da aula (módulo 3): `withRetry`, `ContextWindow`, `maybeCompress`, `streamResponse`, `validateInput`/`validateOutput`, `generateWithCritique` e `stitchContext`.
