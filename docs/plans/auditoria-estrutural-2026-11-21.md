# Auditoria estrutural e limpeza local — 21/11/2026

## Objetivo e critérios de aceite

Inventariar o checkout inteiro, remover apenas resíduos comprovadamente descartáveis,
reduzir um acoplamento entre domínios e validar que lint, tipos, testes e build
continuam passando. Preservar dados, evidências, configuração local e trabalho
concorrente.

## Estado atual e evidência

- Branch: `teste/odonto-g1-s1`. O primeiro `git status --short` veio vazio;
  antes da primeira edição surgiram três alterações fora do índice em
  `app/(app)/agenda/actions.ts`, `actions.test.ts` e
  `tests/integration/agenda-return-consistency.test.ts`. O diff foi lido; são
  trabalho preexistente/concorrente e ficam intocados. O plano
  `docs/plans/sprint-2-3-agenda-retornos-a1.md` também mudou concorrentemente
  durante a auditoria e ficou intocado. `git diff --cached` vazio.
- Baseline: lint PASS; typecheck PASS; Vitest 360 PASS e 1 skipped em 62
  arquivos; build Next 16.4.6 PASS com 35 páginas estáticas. Uma tentativa de
  build encontrou lock de outra execução; a repetição passou.
- `npm run test:integration` e scripts de homologação acessam Supabase e não
  fazem parte das validações locais sem ambiente fictício isolado e autorização.
- O build carrega `.env.local`; uma checagem separada classificou o alvo como
  externo ao loopback, sem imprimir seu valor ou qualquer segredo.

## Requisitos, decisões e responsáveis

- As migrations históricas são imutáveis. Sem alteração de Auth, RLS, schema,
  dados clínicos, financeiro, estoque ou operações remotas nesta limpeza.
- Revisão de estrutura/configuração: especialista `release`, somente leitura.
  Revisão de código/dependências: especialista `backend`, somente leitura.
  Revisão de Auth e segurança: `security_reviewer`, somente leitura.
  O agente principal é o único owner de escrita e integra os resultados.

| Arquivo ou grupo | Mudança prevista | Owner |
| --- | --- | --- |
| `.temp/`, `.tmp/`, `.tmp-supabase-cli/` | Remover diretórios raiz vazios após segunda conferência; bloqueado pela revisão automática do comando | Principal |
| `package.json`, `package-lock.json` | Remover apenas a dependência direta redundante `postcss` com npm | Principal |
| `lib/operational/types.ts` e cinco formulários operacionais | Dar ao estado inicial o mesmo domínio do tipo de suas actions | Principal |
| `postcss.config.mjs` | Retirar comentário de validação obsoleto, sem mudar a configuração | Principal |
| Este plano | Registrar inventário, testes, limites e resultado | Principal |

## Classificação do inventário

- **Manter:** `app/`, `components/`, `lib/`, `server/`, `types/`, `public/`,
  `tests/`, `scripts/`, `supabase/migrations/`, configs, CI e docs funcionais.
  Entradas de `app/` seguem convenção do Next.js; não são código morto por não
  aparecerem em imports.
- **Manter:** `.dr/`, `.backups/`, `artifacts/homologacao/` e
  `h05-logs.jsonl`: backup/evidência de QA e recuperação. A ACL impede listar
  `.backups/`; seu conteúdo permanece desconhecido.
- **Manter:** `.next/`, `node_modules/` (gerados e já ignorados), `.vercel/`
  (vínculo local), `.agents/`, `.claude/`, `.codex/agents/`, `AGENTS.md` e
  `CLAUDE.md` (ferramentas/instruções ativas ou legadas).
- **Remover (pendente):** `.temp/`, `.tmp/`, `.tmp-supabase-cli/`, vazios e
  sem referência a esses caminhos específicos. A tentativa com `Remove-Item`
  foi rejeitada por revisão automática; permaneceram intactos. Não confundir
  com `supabase/.temp/`.
- **Investigar:** coverage de skill em
  `.agents/skills/ui-styling/scripts/tests/coverage-ui.json`; não excluir
  componente de skill instalada apenas por falta de referência textual.
- **Dependências:** manter pacotes com uso direto, CLI, peer ou configuração;
  `postcss` direto era redundante porque o plugin Tailwind já o traz. O build
  passou depois da atualização do lockfile.

## Segurança e login local

- O `.env.local` aponta para um alvo Supabase fora de loopback e contém chave
  pública configurada; a aplicação em localhost depende desse serviço remoto.
  Nenhum valor de variável foi exposto.
- Login SSR usa `getUser`, perfil no servidor e MFA/AAL2 administrativo. A
  mensagem da action trata toda falha de `signInWithPassword` como credencial
  inválida, inclusive eventual erro de rede/serviço; a causa histórica do
  login localhost segue não demonstrada sem alvo isolado e reprodução.
- Revisão independente encontrou `safeMfaReturnPath` aceitando barra invertida
  em `next`, que pode resolver para origem externa. É alteração de Auth de alto
  risco: registrar como pendência separada, sem mudar neste pacote de limpeza.
- Estado remoto de migrations 0030/0031 não foi consultado. Tratar 0031 como
  bloqueada até comprovação dos gates.

## Etapas e progresso

| Etapa | Estado | Evidência |
| --- | --- | --- |
| Analisar | concluída | Git, scripts, docs, inventário estrutural e estático |
| Implementar localmente | concluída parcialmente | Cinco imports e estado operacional; `postcss` direto removido; comentário corrigido; diretórios permaneceram |
| Testar | concluída localmente | Lint, typecheck, 361 testes PASS / 1 skipped e build PASS; `git diff --check` PASS |
| Revisar independentemente | concluída para o diff | PASS estático dos formulários e da dependência; achado MFA separado permanece FAIL |
| Validar e relatar | concluída localmente | Git e baseline comparados; pendências e limites registrados |

## Riscos, reversão e limites

Nenhum diretório foi excluído, pois a revisão automática rejeitou a remoção.
Reverter código/manifesto pela comparação do diff desta auditoria, sem tocar
nas alterações concorrentes de agenda. O aumento de 360 para 361 testes PASS
decorre de teste de agenda acrescentado concorrentemente, não deste diff.
Nenhum commit, push, migration, escrita Supabase ou deploy nesta tarefa.
