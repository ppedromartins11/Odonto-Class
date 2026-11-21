# Sprint 2.3 — consistência de agenda e retornos (A1)

## Objetivo e critérios de aceite

Criar uma consulta comum ou vinculada a retorno sem duplicação em repetição e sem agendamento órfão se o vínculo falhar. A recepção/admin devem receber confirmação apenas após a RPC concluir, erro claro, retry com a mesma chave e link direto à consulta. O banco deve preservar autorização, conflito GiST, paciente/profissional/horário, vínculo único e consistência após cancelamento, falta ou edição.

## Estado atual e evidência

- Checkout reverificado em 21/11/2026: `C:/Users/ppedr/OneDrive/Desktop/Odonto-Class`, branch `teste/odonto-g1-s1`, remote `origin` apontando para `ppedromartins11/Odonto-Class`, HEAD `e2e0bb3`. Worktree limpo antes das edições desta rodada. Há outro worktree temporário marcado como `prunable`; ele não foi modificado. O nome `clinica-odonto-mvp` no `package.json` não foi usado para presumir equivalência entre diretórios.
- G1 presente em `scripts/homologacao/preflight.mjs` e testes de fingerprint; S1 presente em `lib/operational/storage-integrity.ts` e migration 0034; F1 em `PaymentForm.tsx` e loader; F2 em `page.tsx` e `lib/financial/pagination.ts`. A presença local não prova aplicação de migrations ou homologação remota.
- Migrations locais rastreadas chegam à `0035_agenda_return_consistency.sql`; não há posterior no checkout. O estado de aplicação remota não foi consultado. A migration 0035 já estava no HEAD antes desta rodada e não foi editada.
- A auditoria A1 em `docs/AUDITORIA_PRODUTO_ODONTO_CLASS.md:83` descreve o defeito original: duas RPCs independentes podiam deixar a consulta criada após falha do vínculo. O checkout atual já chama `create_appointment_consistent` uma vez; 0004/0005/0030 e 0035 definem as regras de agenda, retorno, conflito GiST e autorização. A auditoria é um registro histórico, não a descrição do código atual.

## Requisitos e fora do escopo

- Criar agendamento e vínculo em uma única chamada SQL; rollback de agendamento e auditoria em falha de vínculo.
- Chave UUID de idempotência por formulário/ator; repetição da mesma intenção devolve o mesmo agendamento. Lock do retorno serializa operadores concorrentes; payload diferente para retorno já ligado é negado.
- Retorno agendado deve apontar para consulta ativa do mesmo paciente. Cancelamento/falta devolvem retorno a pendente na mesma transação; edição não pode trocar paciente de consulta vinculada.
- Sem alterar lógica clínica, S1, F1/F2, Auth/MFA, dados reais ou operações remotas.

## Arquitetura e responsáveis

| Arquivo | Responsabilidade | Owner |
| --- | --- | --- |
| `supabase/migrations/0035_agenda_return_consistency.sql` | RPC transacional, idempotência e invariantes posteriores | principal |
| `app/(app)/agenda/actions.ts`, `AppointmentForm.tsx`, `novo/page.tsx`, `lib/agenda/types.ts`, `lib/agenda/queries.ts` | Uma RPC, feedback, retry e navegação | principal |
| Testes focados e `tests/integration/agenda-return-consistency.test.ts` | Casos locais e preparação PostgreSQL | principal |
| Este plano | Evidência e riscos | principal |

Na implementação original registrada neste plano, `database` e `security_reviewer` fizeram revisão somente leitura. Nesta reverificação, `security_reviewer` revisou independentemente o fluxo atual e apontou dois riscos residuais descritos abaixo. A revisão estática não comprova comportamento PostgreSQL em execução.
Após o ajuste do feedback de concorrência, a segunda revisão do diff teve PASS estático, sem bypass ou achado P1.

## Banco de dados e segurança

Migration 0035 é aditiva e já está no checkout; não foi aplicada nesta rodada. Reutilizar `create_appointment` e `link_return_appointment` mantém guardas de papel, validação de paciente/profissional, horários, exclusion constraint e auditoria. A RPC usa `SECURITY DEFINER`, `search_path = ''`, `auth.uid()` e GRANT só a `authenticated`; funções de trigger não estão expostas a chamadas diretas. Nenhuma tabela nova; `request_id` nullable e índice único em `agendamentos` dão idempotência, sob RLS/grants existentes. Uma RPC corresponde a uma transação PostgreSQL: erro não capturado reverte os writes da chamada. Locks de chave e retorno serializam tentativas concorrentes. Integração com PostgreSQL descartável ainda é necessária para comprovar atomicidade e comportamento dos triggers.

## Etapas e progresso

| Etapa | Estado | Evidência |
| --- | --- | --- |
| Verificar checkout | concluída | Git, G1/S1/F1/F2 e migrations locais inspecionados |
| Analisar A1 | concluída | UI, actions, RPCs, constraints e testes existentes |
| Implementar localmente | concluída | Migration 0035, Action, formulário, carregamento de retorno e testes locais |
| Testar | concluída no escopo local disponível | Validações de 21/11 abaixo; integração PostgreSQL preparada e não executada |
| Revisar independentemente | concluída estaticamente | Security reviewer: sem bypass identificado; dois riscos residuais registrados abaixo |
| Validar e relatar | concluída localmente | Gates de 21/11 repetidos após o ajuste; riscos abaixo |

## Testes e revisão

Testes focados de Action, formulário e página cobrem criação comum e vinculada, sucesso com ID confirmado, falhas conhecidas, estado desconhecido de rede, retry com mesma chave, retorno já vinculado, perfil negado e seleção protegida de paciente. Nesta rodada foi acrescentado feedback específico para erro de concorrência (`40P01`/`40001`) e teste integrado preparado para impedir que outro operador reutilize a chave. A suíte `tests/integration/agenda-return-consistency.test.ts` prepara rollback forçado após insert, idempotência, concorrência de operadores, conflito, IDs inválidos, cancelamento/falta e remarcação. Ela exige URL e conexão PostgreSQL locais e marcador explícito de isolamento; nenhum laboratório descartável e comprovadamente isolado foi disponibilizado ou acessado nesta rodada. Mocks e revisão estática não comprovam atomicidade ou concorrência reais.

Validações do checkout original em 21/11/2026, antes do ajuste desta rodada:

| Comando | Resultado | Evidência |
| --- | --- | --- |
| `npm run lint` | PASS | ESLint, saída sem erros |
| `npm run typecheck` | PASS | `tsc --noEmit` |
| `npm test` | PASS | 62 arquivos, 359 testes PASS e 1 skip condicionado |
| `npm run build` | PASS | Next.js 16.4.6 compilou, tipou e gerou 35 páginas estáticas |
| `git diff --check` | PASS | Sem erro |

Validações finais em 21/11/2026, após o ajuste desta rodada:

| Comando | Resultado | Evidência |
| --- | --- | --- |
| `npm run lint` | PASS | ESLint sem erros |
| `npm run typecheck` | PASS | `tsc --noEmit` |
| `npm test` | PASS | 62 arquivos, 361 testes aprovados e 1 skip condicionado de integração |
| `npm run build` | PASS | Next.js 16.4.6 compilou, tipou e gerou 35 páginas estáticas |
| `git diff --check` | PASS | Sem erro; avisos locais de conversão LF/CRLF |

Arquivos desta sprint: `supabase/migrations/0035_agenda_return_consistency.sql`, `app/(app)/agenda/actions.ts`, `app/(app)/agenda/AppointmentForm.tsx`, `app/(app)/agenda/novo/page.tsx`, `lib/agenda/queries.ts`, `lib/agenda/types.ts`, `app/(app)/agenda/actions.test.ts`, `app/(app)/agenda/AppointmentForm.test.tsx`, `app/(app)/agenda/novo/page.test.tsx`, `tests/integration/agenda-return-consistency.test.ts` e este plano. Mudanças F1/F2, G1/S1 e demais diferenças preexistentes foram preservadas.
Nesta reverificação, somente `actions.ts`, `actions.test.ts`, `agenda-return-consistency.test.ts` e este plano foram modificados.

## Riscos, reversão e conclusão

O estado de aplicação da migration 0035 em qualquer banco não foi verificado. A Action depende dela: publicação do frontend antes da migration causaria `PGRST202`, tratado com mensagem explícita. A aplicação futura exige inventário do schema remoto, gates próprios e coordenação da versão da aplicação. O fingerprint de release existente espera 34 migrations e deve ser atualizado em trabalho de release coordenado antes de homologação; não foi alterado nesta sprint. A revisão independente apontou possível deadlock `40P01` na disputa de locks entre cancelamento e criação concorrente: uma transação seria abortada e o retry no mesmo formulário é seguro, mas o cenário precisa de teste PostgreSQL. A regra histórica permite que retorno concluído/cancelado preserve vínculo com consulta cancelada depois; é uma decisão operacional pendente, sem criar retorno de status `agendado` sem vínculo válido. Testes PostgreSQL de atomicidade, rollback e concorrência, além de teste visual/teclado com backend comprovadamente isolado, permanecem pendentes. QA, Production, deploy e commit seguem fora do escopo.
