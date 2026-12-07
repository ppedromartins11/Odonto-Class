# CLEAN-02 — segurança e laboratório de testes local

## Escopo e resultado observável

Continuação do [inventário CLEAN-01](clean-01-inventario-local.md). A suite local
deve executar apenas testes dos módulos e dos runners, com mocks e fixtures
fictícios, sem iniciar homologação ou integração. Os comandos de banco continuam
separados. Este plano não valida aplicação remota de migrations, RLS ou release.

## Credencial no histórico

A versão histórica de `.env.homologacao.example` no commit `e2e0bb3` contém uma
URI de conexão PostgreSQL do Supabase com senha embutida. O arquivo de trabalho
foi esvaziado na CLEAN-01, mas o commit está alcançável na branch remota de teste
e em `origin/main`; o exemplo desses refs remotos ainda está preenchido. O
repositório GitHub está público: tratar a senha como publicamente exposta e
potencialmente ativa. Não houve tentativa de conexão nem
prova de validade. O responsável pelo projeto deve identificar a role e o destino
em canal restrito, rotacionar ou revogar a senha correspondente com urgência,
atualizar consumidores legítimos e avaliar acesso indevido. A correção local do
exemplo não retira o segredo do histórico. Qualquer tratamento do histórico
remoto requer plano separado e coordenação com quem possui clones e automações.
Não reproduzir a URI, sua senha ou seu host em relatórios.

## Inventário de testes e comandos

| Item | Classe | Decisão |
| --- | --- | --- |
| Testes `*.test.*` em `app/`, `components/`, `lib/`, `scripts/` e `tests/` fora de `tests/integration/` | MANTER | 65 arquivos locais; verificam domínio, UI, ações com mocks, recuperação e proteções dos runners. Nomes QA não implicam conexão remota. |
| `vitest.config.mts`, `npm test`, `test:watch` | CONSOLIDAR | Uma configuração local com descoberta limitada aos cinco diretórios de código/testes; mantém a exclusão de integração e de `scripts/tmp/`. |
| `tests/integration/` (23 arquivos), `vitest.integration.config.mts`, `tests/integration/setup-isolation.mjs`, `test:integration` | MANTER | Testam PostgreSQL, Auth, RLS, Storage, concorrência e HTTP contra alvo real isolado. A configuração carrega ambiente de teste; o setup exige guard. Não executar como parte da suite local. |
| `.env.test.example`, fixtures e mocks existentes | MANTER | Modelo e dados fictícios para os testes; nenhum segredo real deve ser copiado para o laboratório local. `.env.*.local` ignorados são preservados. |
| `scripts/homologacao/`, `homologate:*`, `seed:homologacao`, `cleanup:homologacao`, `repair:homologacao-kanban` | REVISAR | Há consumidores em `package.json`, testes, `docs/HOMOLOGATION.md` e CI. Podem criar ou remover dados e dependem de projeto, identidades e gates específicos. Não remover por nome ou aparente duplicação. |
| `.github/workflows/ci.yml` e secrets do job manual `integration` | REVISAR | O job local executa lint/typecheck/test/build; o job de integração é manual e depende de secrets e variáveis GitHub cujo destino atual não foi comprovado nesta sprint. |
| `artifacts/homologacao/`, `scripts/tmp/`, `supabase/.temp/` | REVISAR | Ignorados com possível evidência ou trabalho preexistente; não apagar. |
| `.dr/`, `.backups/` | MANTER | Evidência e recuperação preservadas conforme a CLEAN-01; não apagar. |
| Documentação de sprint e `docs/HOMOLOGATION.md` | CONSOLIDAR | Manter registros históricos; usar este inventário e `docs/TESTING.md` para distinguir os comandos atuais. |

## Laboratório mínimo e limites

`npm.cmd test` usa o Vitest já instalado, testes com mocks e fixtures fictícios.
Não requer Docker, conexão PostgreSQL nem um segundo projeto Supabase. A descoberta
explícita no `vitest.config.mts` impede que testes colocados em diretórios locais
ignorados, como `scripts/tmp/`, entrem por acidente na suite padrão.

`npm.cmd run test:integration` permanece separado: requer PostgreSQL/Supabase
compatível, identidade e dados fictícios, configuração de isolamento efetiva e
autorização específica. Parte das suites exige stack Supabase local e app em
loopback; a stack local pode exigir Docker. Um `localhost` da aplicação sozinho
não prova isolamento do backend. O job manual de CI não substitui a verificação
administrativa do destino de seus secrets. Nenhum desses comandos foi acionado
nesta CLEAN-02.

Não se propõe novo pacote, projeto Supabase, seed, cleanup ou alteração em Auth,
RLS, migrations e Production. A eventual aposentadoria de runners QA depende de
mapear consumidores, manter a cobertura de autorização e obter nova revisão de
segurança e prova de isolamento.

## Validação e gates

Em 22/11/2026, `npm.cmd run lint`, `npm.cmd run typecheck` e `npm.cmd run build`
passaram. `npm.cmd test` manteve o resultado da CLEAN-01: 65 arquivos,
394 testes aprovados e um ignorado. `git diff --check` passou; o documento novo,
ainda não rastreado, foi verificado separadamente para espaços ao fim de linha.
Nenhuma integração ou homologação remota foi executada.

**Status: CLEAN-02 pendente.** O gate de segurança permanece bloqueado até a
rotação/revogação da credencial exposta e avaliação de possível acesso indevido;
o gate de integração depende também da confirmação do destino dos secrets do CI.
A próxima sprint funcional deve retomar a agenda/retornos (A1) no laboratório
PostgreSQL fictício isolado, com prova de concorrência e rollback, antes de
qualquer plano de release.
