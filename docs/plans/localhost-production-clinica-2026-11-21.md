# Localhost e Production no projeto Supabase `clinica`

## Objetivo e critérios de aceite

O desenvolvimento local usa a API hospedada do projeto `clinica` com chave pública. A Vercel Production continua no mesmo projeto; publicar código, mudar Auth e aplicar SQL são decisões separadas do desenvolvedor. O antigo QA não é alvo de novos testes.

## Estado confirmado em 21/11/2026

- Branch `teste/odonto-g1-s1`, HEAD inicial `e2e0bb393d4e5eb5d5b1bd30cf4b2350cc60e2df`; havia alterações preexistentes em código, testes e planos. Elas foram preservadas.
- O projeto `clinica` tem ref `sqouddqzpmkofenyufuj`. A API e a chave pública legada ativa foram obtidas do próprio projeto; o ref no JWT público coincide com o host da API.
- A lista remota de migrations em `clinica` termina em 0031. O catálogo foi consultado somente em metadados: as funções, tabelas, colunas e triggers novos de 0032–0035 não constam nele. A presença de 0031 no histórico não substitui seus gates de segurança e aceite.
- Antes da correção, `.env.local` apontava URL e chave pública para o QA. Sua cópia original ficou preservada em `%LOCALAPPDATA%/Odonto-Class/preservation`, fora do repositório e da pasta sincronizada. O `.env.local` ativo ficou apenas com `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` e `AUTH_FLOW_COOKIE_SECRET`; nenhuma chave `service_role` foi copiada de Production.
- O vínculo local do Supabase CLI em `supabase/.temp` apontava para QA e foi arquivado junto da cópia de preservação. O checkout agora não está vinculado a projeto remoto pelo CLI.
- O endpoint público de Auth de `clinica` respondeu com `disable_signup=true` e provedor de email habilitado. Não foi feita tentativa de senha por automação.

## Login, SSR e redirects

`app/login/actions.ts` chama `signInWithPassword` pelo cliente SSR em `lib/supabase/server.ts`, que usa as duas variáveis públicas. `proxy.ts` lê as mesmas variáveis, renova cookies e redireciona rotas protegidas sem usuário. `lib/auth/session.ts` revalida o token por `getUser`, consulta `public.usuarios`, exige status ativo e usa o perfil do banco. Administradores passam por MFA/AAL2; nenhuma mudança nesse controle foi necessária para corrigir o destino do login. Cookies antigos do QA devem ser descartados pelo navegador se houver interferência na validação manual.

Em `clinica` > Auth > URL Configuration, manter a **Site URL** de Production e conferir a allowlist para a URL efetivamente passada em recuperação, `http://localhost:3000/auth/callback?flow=recovery`, e para `http://localhost:3000/auth/confirm` em convite, além dos equivalentes HTTPS do domínio de Production. Confirmar no painel e em teste manual como a allowlist trata a query `flow=recovery`; não presumir que cadastrar só `/auth/callback` a cobre. Conferir também os templates de email e o parâmetro de redirect efetivo sem editar a configuração remotamente nesta etapa. Login direto por senha não depende desses callbacks. Não adicionar wildcard amplo por conveniência.

O teste HTTP local confirmou `/login` com 200 e `/dashboard` anônimo com 307 para `/login`. Isso prova inicialização e bloqueio de rota sem sessão, não uma sessão autenticada. Um teste manual com a própria conta autorizada ainda deve registrar apenas rota final ou erro sanitizado, sem e-mail, senha, TOTP, cookies, JWT ou dados clínicos. `invalid_credentials`, se ocorrer, não identifica sozinho conta ausente ou senha incorreta.

Para repetir o teste manual após o build: executar `npm.cmd run start -- --hostname 127.0.0.1`, abrir `http://localhost:3000/login`, autenticar apenas a própria conta autorizada e responder somente ao desafio MFA de fator já configurado. Se a rota pedir cadastro de novo fator, parar e registrar apenas essa rota. Anotar somente a rota final ou a mensagem visível e encerrar o servidor com Ctrl+C. Não navegar por formulários de negócio durante esse diagnóstico.

## Compatibilidade com o catálogo efetivo de Production

| Migration local ausente em `clinica` | Delta principal | Dependência do código local e efeito antes da migration |
| --- | --- | --- |
| 0032 | `bootstrap_private`, autorização singleton e triggers de criação de usuário | Não é chamada diretamente no login de conta existente. Altera o caminho de bootstrap/convite em Auth; validar o estado real antes de aplicar. |
| 0033 | Revoga EXECUTE de helpers internos, adiciona constraint de namespace e endurece `register_budget_pdf_version` | `app/(app)/orcamentos/actions.ts` já chama a RPC, mas a versão remota não tem a guarda de caminho. Helpers internos ainda têm permissões mais amplas; não tratar a operação de PDF como equivalente à versão local. |
| 0034 | Atestado de upload, novas RPCs de metadados verificados, constraints e grants | `app/(app)/documentos/actions.ts` e `app/(app)/pacientes/file-actions.ts` chamam RPCs ausentes. Em `clinica`, emissão de documento e upload de arquivo pela aplicação local falharão. Rotas de download e consultas existentes continuam sujeitos à autorização prévia, mas dependem de `service_role` no servidor local. |
| 0035 | `agendamentos.request_id`, índice de idempotência, triggers e `create_appointment_consistent` | `app/(app)/agenda/actions.ts` chama uma RPC ausente; criar agendamento pelo checkout atual falhará. A migration contém validação de inconsistências preexistentes, locks e transação; não aplicar sem preflight. |

O catálogo confirmou a ausência de `bootstrap_private`, `document_private`, `agendamentos.request_id` e das RPCs novas de 0034/0035. Confirmou a versão anterior de `register_budget_pdf_version` sem a guarda de caminho e sem a constraint de 0033. O advisor de segurança apontou helpers `SECURITY DEFINER` executáveis por `anon`, tema coberto parcialmente pela 0033; a lista completa de advisors exige revisão separada antes de release.

Sem `SUPABASE_SERVICE_ROLE_KEY` no localhost, o login por senha e o perfil usam somente a chave pública/RLS. Funções que exigem cliente privilegiado ficam indisponíveis ou podem ter falhas parciais: convites, auditoria, upload/download privado, PDF de orçamento e alguns resumos de plano. Em particular, a action de convite grava uma autorização via RPC antes de tentar criar o cliente privilegiado; sua compensação também é uma RPC de escrita. Não executar esse fluxo no localhost ligado a `clinica`. Não usar chave QA com URL `clinica` nem copiar a chave de Production só para liberar login.

**Limite de desenvolvimento:** a chave pública e a sessão autenticada ainda permitem escritas via Server Actions/RPCs autorizadas por RLS. O localhost conectado a `clinica` não é somente leitura. Até existir um guard server-side revisado para impedir mutações locais, restringir este checkout ao diagnóstico de login/MFA e leituras necessárias, sem usar formulários de criação, edição, exclusão ou upload. Desenvolvimento funcional com mutação deve ser validado primeiro em laboratório local descartável com dados fictícios; não tratar o banco hospedado de Production como ambiente de testes.

## Inventário de QA e desativação proposta

| Artefato | Estado e tratamento |
| --- | --- |
| `.env.test.local`, `.env.homologacao.local` e cópia preservada da antiga `.env.local` | Ignorados pelo Git, históricos e com potencial de credenciais. Não carregar no desenvolvimento nem executar scripts que os leem. Preservar até decisão explícita de arquivamento seguro. |
| `scripts/homologacao/**`, `scripts/seed-homologacao.mjs`, `scripts/cleanup-homologacao.mjs`, `scripts/repair-seed-kanban-order.mjs` e scripts de safety | Histórico executável; alguns criam dados, fazem cleanup ou conexão remota. Manter para rastreabilidade, marcar como aposentados para QA hospedado e bloquear seu uso operacional. |
| `package.json` (`homologate:*`, `seed:homologacao`, `cleanup:homologacao`, `repair:homologacao-kanban`) | Comandos ainda expostos; não executá-los no fluxo localhost + Production. Desativação ou substituição depende de decidir um laboratório local descartável para integração. |
| `.github/workflows/ci.yml` job `integration` | `workflow_dispatch` ainda referencia secrets/ref do QA. Desabilitar esse job em mudança de release revisada; manter lint, typecheck, unitários e build do job `build`. Não redirecionar integração para Production. |
| `tests/integration/**`, testes unitários QA e `supabase/migrations/**` | Preservar como histórico de segurança e regressão. Integração requer banco fictício isolado; migrations aplicadas são imutáveis. |
| `docs/HOMOLOGATION.md`, `docs/TESTING.md`, `docs/DEPLOYMENT.md`, `docs/plans/*qa*` e planos de homologação | Evidência histórica, com status já defasado em partes. Marcar como legado/arquivado numa revisão documental futura, sem apagar prova nem afirmar que gates passaram. |
| Vercel Development/Preview e Supabase QA | Development ainda referencia QA segundo o contexto recebido. Não usar `vercel env pull` desse alvo; revisar bindings de Preview em trabalho separado antes de qualquer publicação. Nenhum recurso remoto foi modificado. |

## Sequência controlada para atualizar Production

1. Congelar um candidato de código e migrations; comparar hashes e histórico SQL local com o remoto. Separar as mudanças simultâneas do checkout e rever 0032–0035, incluindo Auth, RLS, grants, `SECURITY DEFINER`, Storage, transações, concorrência e migração de dados.
2. Obter backup verificado de banco **e** Storage privado em destino criptografado independente; registrar ponto de restauração, duração e responsável. Uma cópia no mesmo disco não basta. Conferir janela, acessos e plano de reversão sem expor dados em relatórios.
3. Reproduzir o estado de `clinica` em laboratório descartável com dados fictícios/sanitizados e validar as migrations sequencialmente. Exercitar login por perfil, MFA/AAL2, convites, RPCs de 0033–0035, autorização negativa, integridade de arquivo/PDF e concorrência. Revisão independente de segurança é gate.
4. Numa janela aprovada especificamente pelo desenvolvedor, fazer preflight remoto somente leitura (histórico, catálogo, conflitos, dependências e advisors), decidir execução 0032→0035 com comandos revisados e observabilidade. Não aplicar agora; a aplicação pode ser bloqueada por dados existentes ou por gate de 0031 ainda não comprovado.
5. Após aprovação separada para cada ação remota, aplicar migrations, conferir histórico/grants/RLS/Storage e só depois publicar o código compatível. Fazer smoke com conta autorizada e sem dados fictícios em Production. Se algum gate falhar, interromper a promoção e seguir o plano de restauração aprovado; SQL `down` improvisado não é reversão segura.

## Validação e pendências

`npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd test` (63 arquivos, 370 testes, 1 skip), `npm.cmd run build` e `git diff --check` passaram em 21/11/2026. O build confirma compilação, não compatibilidade de RPC nem autorização no banco. A revisão independente de segurança classificou o uso funcional do localhost contra Production como **BLOCKED** pelas escritas possíveis via RLS e pelo risco de falha parcial no convite. `npm run test:integration` e comandos `homologate:*` não fazem parte desta validação. A tentativa de login autenticado e a allowlist efetiva de Auth aguardam observação manual autorizada. Nenhuma migration, alteração de Auth, escrita no banco, commit, push ou deploy foi executada.
