# Fase 2 — MFA, login local e organização

## Objetivo e critérios de aceite

Fechar o retorno inseguro do MFA com regressão, distinguir falha de credencial de falha operacional no login, conferir a viabilidade do login localhost, tratar apenas resíduos descartáveis e organizar o Explorer. Preservar Auth/AAL2, dados, evidências e trabalho concorrente.

## Estado e escopo

- Partida: `docs/plans/auditoria-estrutural-2026-11-21.md` e `git status --short` com mudanças preexistentes em agenda, formulários, dependências e plano de auditoria. Não editar esses arquivos.
- `safeMfaReturnPath` aceita `/\\example.test`; `new URL` com origem localhost resolve para origem externa. Regressão adicionada e observada falhando antes da correção.
- Fluxo: query `next` nas páginas setup/challenge; retorno após AAL2 no servidor ou `router.replace` após challenge; `requireAdminAal2` codifica destinos próprios de actions.
- Banco e migrations: não se aplicam. Sem acesso ou mutação remota; 0031 permanece bloqueada.

## Arquitetura e responsáveis

O agente principal escreve `lib/auth/mfa.ts`, testes de Auth, `app/login/actions.ts`, eventual teste de login, `.vscode/settings.json` e este plano. `security_reviewer` faz revisão independente somente leitura do diff estável. Nenhum outro arquivo crítico tem segundo escritor.

## Etapas e progresso

| Etapa | Estado | Evidência |
| --- | --- | --- |
| Analisar MFA | concluída | call sites, URL parser e regressão vermelha |
| Corrigir MFA | concluída | allowlist de rotas protegidas; regressão vermelha antes e verde depois, inclusive newline final |
| Diagnosticar login | concluída localmente | cliente SSR/cookies e proxy coerentes; `.env.local` e `.env.test.local` apontam para HTTPS externo, chave pública configurada; sem listener local nas portas verificadas |
| Limpeza e Explorer | concluída parcialmente | três pastas raiz vazias e sem referências operacionais; `Remove-Item -LiteralPath` rejeitado por revisão automática; `.vscode/settings.json` oculta gerados e resíduos |
| Testar e revisar | concluída localmente | testes focados 11/11; lint, typecheck, 370 unitários PASS / 1 skipped, build PASS (35 páginas estáticas), `git diff --check` PASS; revisão independente de Auth/MFA PASS |

## Segurança e limites

Somente dados fictícios em testes. Não registrar e-mail, senha, token, cookies, URLs privadas ou mensagens brutas de erro. `test:integration` depende de Supabase isolado e autorização específica. O alvo atual é externo; não executar integração contra ele. A causa histórica do `invalid_credentials` não está determinada: falta um login manual autorizado com identidade fictícia confirmada e rastreio seguro em ambiente isolado; esse código não prova senha errada ou conta ausente. Sem commit, push, deploy ou operação remota.

## Riscos, reversão e conclusão

Uma allowlist estrita pode exigir atualização quando surgir novo destino legítimo em `requireAdminAal2`; o fallback permanece `/dashboard`. Reversão local pelo diff específico desta fase, preservando alterações preexistentes.

Os testes locais com mocks e o build não provam Auth, cookies ou AAL2 contra Supabase real. `npm run test:integration` não foi executado porque o ambiente de teste configurado aponta para HTTPS externo e não houve autorização específica para escrita/cleanup remotos. O status remoto de 0030/0031 não foi consultado; 0031 permanece bloqueada.

Durante esta execução surgiu um bloco de orientação do Next em `AGENTS.md`; o autor/processo exato não foi confirmado. O arquivo não foi editado manualmente nem revertido, para preservar o estado concorrente. As três pastas vazias precisam de remoção manual pelo responsável se desejada; não houve tentativa alternativa após o bloqueio da revisão automática.
