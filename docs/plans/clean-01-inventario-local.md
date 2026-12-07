# CLEAN-01 — inventário e limpeza local

## Objetivo e aceite

Reduzir resíduos comprovadamente descartáveis sem alterar rotas, regras clínicas,
financeiro, Auth, RLS, migrations ou o desenho da interface. Uma exclusão só entra
no escopo se houver prova de que o arquivo é local, dispensável, sem consumidor e
sem valor de auditoria, recuperação ou trabalho preexistente.

## Estado e fontes

- Em 22/11/2026, `teste/odonto-g1-s1` estava dois commits à frente de
  `origin/teste/odonto-g1-s1`. `git status --short --branch` mostrou 20 arquivos
  modificados e cinco não rastreados antes desta sprint, incluindo CI, QA,
  documentação e UI. Foram preservados.
- Inspecionados: `package.json`, `.gitignore`, CI, inventário de arquivos,
  referências em `scripts/`, `tests/` e `docs/`, modelos de ambiente,
  `app/login/actions.ts`, `lib/supabase/server.ts`, `lib/auth/session.ts` e
  relações das migrations pertinentes. As demais rotas e serviços foram
  inventariados por caminho e pelo build, sem revisão integral de seu código.
- `docs/plans/localhost-production-clinica-2026-11-21.md` registra que o
  localhost pode usar a API de Production e que esse acesso **permite escrita**
  via sessão/RLS. O estado remoto ali descrito é histórico; não foi renovado
  nesta sprint. Nenhum script de homologação ou integração foi executado.

## Classificação

| Item | Classe | Evidência e decisão |
| --- | --- | --- |
| `app/`, `components/`, `lib/`, `public/`, configs Next/TS e rotas | MANTER | Aplicação e contratos ativos; nenhum fluxo foi alterado. |
| `supabase/migrations/0001` a `0035` | MANTER | Histórico versionado e dependência do laboratório; migrations são imutáveis. Presença local não prova aplicação remota. |
| `tests/integration/`, `vitest.integration.config.mts`, `.env.test.example` | MANTER | Regressão de autorização, RLS, Storage e concorrência em ambiente fictício isolado. O CI ainda chama `test:integration` por despacho manual. |
| `scripts/homologacao/`, `scripts/seed-homologacao.mjs`, `scripts/cleanup-homologacao.mjs`, `scripts/repair-seed-kanban-order.mjs` | REVISAR | `package.json`, testes e `docs/HOMOLOGATION.md` os consomem. Incluem operações de escrita; aposentadoria exige substituir o fluxo de QA e revisar a release. `local-stack.mjs` e `visual-local.mjs` têm alterações preexistentes. |
| Scripts `homologate:*`, `seed:homologacao`, `cleanup:homologacao`, `repair:homologacao-kanban` em `package.json` | REVISAR | A remoção quebraria os consumidores acima e documentos de operação; nenhum comando foi executado. |
| `.github/workflows/ci.yml` | REVISAR | Job de qualidade local e job manual de integração; já havia diff preexistente. O destino dos secrets do job manual não foi confirmado nesta sprint. |
| `.env.homologacao.example` | MANTER com correção | Modelo referenciado pela homologação. Um valor com aparência de credencial versionada foi esvaziado; o nome da variável permaneceu. Arquivos `.env.*.local` continuam ignorados e intactos. |
| `artifacts/homologacao/`, `scripts/tmp/`, `supabase/.temp/` | REVISAR | Ignorados, com relatórios, inventários, laboratório e metadados locais. Sua propriedade e retenção não foram comprovadas; não apagar. |
| `h05-logs.jsonl`, `.dr/`, `.backups/` | MANTER | Evidência ou recuperação conforme planos anteriores; conteúdo privado ou ACL não deve ser inferido como descartável. |
| `docs/SPRINT_22_7*.md`, `docs/plans/`, `docs/HOMOLOGATION.md` | CONSOLIDAR | Registro histórico com links e decisões ainda citados por docs atuais. Este inventário centraliza o estado CLEAN-01 sem reescrever ou apagar evidência. |
| `docs/REQUIREMENTS.md`, `docs/DECISIONS.md`, `docs/DATABASE.md`, `docs/SECURITY.md`, `docs/TESTING.md`, `docs/DEPLOYMENT.md` | MANTER | Fontes de requisitos, decisões, segurança, testes e release; várias têm diff preexistente. |
| `.codex/agents/`, `AGENTS.md`, `CLAUDE.md`, skills instaladas | MANTER | Instruções e papéis do trabalho atual; também têm alterações preexistentes. |

**REMOVER:** nenhum item atingiu todos os critérios de exclusão. Zero arquivos
foram excluídos. Mesmo diretórios temporários ignorados podem conter trabalho
ou evidência do operador; a ausência de import não prova descarte.

## Documentação e estrutura de operação

Use `README.md` para entrada, `docs/ARCHITECTURE.md` para estrutura,
`docs/REQUIREMENTS.md` e `docs/DECISIONS.md` para produto,
`docs/DATABASE.md` e `docs/SECURITY.md` para dados e autorização,
`docs/TESTING.md` para validação e `docs/DEPLOYMENT.md` para release.
`docs/HOMOLOGATION.md` e os registros de sprint documentam o laboratório e
gates históricos; não certificam o estado atual de Production.

## Segurança, reversão e próximos gates

- O modelo de ambiente foi corrigido apenas no repositório. Como o valor
  estava versionado, avaliar seu alcance e rotacionar a credencial no serviço
  correspondente em uma operação separada e autorizada. Não reproduzir o valor
  em relatório ou diff compartilhado.
- Migrations, RLS, Auth, Storage, dados clínicos, financeiro e Production não
  foram alterados. A migration 0031 permanece sujeita aos gates documentados.
- Para reduzir os scripts de QA no futuro, definir primeiro um laboratório
  descartável, atualizar consumidores/testes/CI em conjunto e obter revisão de
  segurança independente. Não apontar a integração para Production.
- O saneamento de dados está no plano separado
  [clean-01-saneamento-somente-leitura.md](clean-01-saneamento-somente-leitura.md).

## Verificação

Em 22/11/2026, `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd test`
(65 arquivos, 394 testes passaram, um skip) e `npm.cmd run build` passaram.
O build Next.js 16.4.6 listou as rotas clínicas, financeiras e administrativas;
não havia arquivos removidos em `app/` ou `lib/` nesta sprint. `git diff --check`
passou. A revisão independente de segurança aprovou a correção do exemplo e a
decisão de zero exclusões, recomendando explicitar o snapshot de leitura no
plano de dados. A integração remota e a homologação estão fora deste gate.
