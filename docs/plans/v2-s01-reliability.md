# V2 / S01 — Confiabilidade e recuperação

Base: main 2b7063e (UX-01 a UX-06). Escopo inicial: manter uma única infraestrutura de teste descartável, sem novo projeto Supabase. PR #17 permanece histórico até que o novo fluxo seja aprovado. Reutiliza a configuração TOTP local comprovada pela homologação integral; integra suites de documentos oficiais, operação, orçamentos e consistência agenda/retorno. Cada job tem stack própria, sem dados ou segredos de produção, com teardown. Não altera a política de MFA remota.

## Gates
- CI unitário, lint, typecheck, build; fixture de navegador; aplicação completa; quatro suites reais de integração.
- Conferir ledger remoto somente leitura: baseline de 34 versões, pendentes 0032/0033/0034; nenhuma reparação fictícia do ledger.
- Recuperação de produção: dump novo e íntegro em destino privado fora de OneDrive; restore compatível com versão efetiva e catálogos Auth/Storage; backup e verificação dos bytes de Storage. O laboratório vazio não comprova restaurabilidade do backup de produção.
- Só avaliar aplicação de migrations após evidência de recuperação, compatibilidade e autorização específica. O script Storage permanece bloqueado até implementação/revisão; não relaxar.
- PR #14 (orçamento atômico) deve ser reconciliado com main e testado separadamente, incluindo concorrência/ordem de locks e limites; não mesclar o PR antigo diretamente.
- Proteger main e exigir checks (configuração manual se conector não permitir). Nenhuma alteração de plano ou cobrança.

Ações de produção permanecem somente leitura nesta entrega. Critérios de aceite não equivalem a certificação clínica ou LGPD.

## Evidência de homologação — 2026-12-08

Candidato verificado: `bc528fa8cd1ace4390eba82b2a9ebcb1dc124950`, em `lab/v2-s01-atomic-budgets`, baseado em main `98d92e2` (10 commits à frente, nenhum atrás no momento da verificação).

- [CI](https://github.com/ppedromartins11/Odonto-Class/actions/runs/48124716883): lint, typecheck, build, guard de credenciais e 418 testes aprovados; 1 teste unitário ignorado. Job de integração remota ignorado intencionalmente.
- [Fixture de navegador](https://github.com/ppedromartins11/Odonto-Class/actions/runs/48124716838): aprovado.
- [Aplicação e integração locais descartáveis](https://github.com/ppedromartins11/Odonto-Class/actions/runs/48124716803): 37 migrations aplicadas em bancos vazios; integração de regressão com 29 testes aprovados e 12 exclusivos do candidato ignorados nesse job; job dedicado ao candidato com 16/16 testes aprovados (4 legados + 12 do candidato). Nenhum fixture remoto.
- Cenários antes pendentes: autorização indevida/reatribuição, concorrência com RPC legada (cinco rodadas), remoção/substituição sem overflow intermediário e reenvio idempotente sem auditoria duplicada: aprovados no job dedicado.
- E2E com autenticação e persistência: `ATOMIC_BUDGET_BROWSER_CREATE_EDIT_PASS`; criação, edição e recarga consultando banco local. Smoke geral: `FULL_APP_UX_PASS`.

**Gate de homologação local do candidato: PASS. Gate de publicação: BLOCKED.** O SQL ainda é fixture, não migration definitiva. A aplicação de produção não deve ser apontada para a RPC antes de o schema estar homologado e autorizado. Não mesclar PR #14 antigo nem esta branch diretamente em produção.

Próximo gate: backup lógico novo em destino privado, evidência independente de restore e integridade, e backup/restauração verificáveis dos bytes Storage. O teste em banco vazio não comprova recuperação real. A execução de Storage continua desabilitada até implementação e revisão. O ledger 0032–0034 precisa de nova conferência somente leitura; nenhuma reparação ou alteração de produção autorizada por este registro.

## Checkpoint — 2026-12-10

- Base verificada: 56b89dd, 37 commits à frente de main 98d92e2; três workflows PR verdes. A homologação manual local revelou falha de renderização do SVG TOTP; esta entrega normaliza a URI antes de Next Image e adiciona testes unitários sintéticos. Aceite: preservar SVG válido, remover whitespace externo, rejeitar URL externa, manter MFA obrigatório. CI e confirmação manual ainda pendentes.
- Promoção SQL: fixture cria schema/tabela/função sem IF NOT EXISTS e executor instala explicitamente após conferir ledger LOCAL_VERSIONS. Não copiar para migration sem reconciliar instalação única, baseline e testes. Próxima tarefa: revisar inventário de migrations e dependências de baseline, separar promoção de mudanças de recuperação.
- Backlog independente: CSP local derivada de URL validada; recuperação segura de fatores MFA pendentes sem remover verificados; teste browser de enrollment real. Recovery HTTP: ver divergência registrada abaixo; nenhuma publicação autorizada.

## Checkpoint operacional — 2026-12-10 (metodologia enxuta)

- Base `ca44827`: 38 commits à frente de main, 0 atrás; CI, UX smoke e aplicação descartável PASS.
- CSP de desenvolvimento: commit `b74a3c4c763cb0fc472741ccb6b3a1cccaa38e52` permite apenas origem HTTP loopback canônica configurada e WebSocket correspondente, com unsafe-eval exclusivamente em dev. Política de produção preservada. Assertions focadas do helper executadas em Node 22 com sucesso; Vitest/CI Node 24 e teste prático ainda pendentes. Sem mudanças no banco/Auth.
- AGENTS.md torna-se referência única; CLAUDE.md aponta para ela. Use testes proporcionais e paralelismo sem conflito. Não remova scripts de recovery/homologação até mapear uso real e dependências; não reduza gates críticos.
- Recovery: o relatório de 09/12 registra PASS HTTP integrado (run e886e433-52b8-4a47-a7bb-a39b59deaa49); a instrução explícita posterior do operador informa ainda não homologado. Estado: EVIDÊNCIA DIVERGENTE, não assumir PASS nem repetir restore sem necessidade. A confirmação sanitizada do operador resolve a divergência; outros trabalhos continuam.
- Próxima fatia: recuperar fatores MFA pendentes do próprio usuário sem remover fatores verificados; regressão de enrollment/retomada. Em trilha independente, reconciliar promoção de save_budget_atomic e ledger/instalação local única. Validar ordem de publicação, rollback/forward-fix e gates 0032–0034 sem executar produção. Priorizar funcionalidade e aceite prático após esses bloqueios.

## Checkpoint OC-07 — 2026-12-11

- Base 9ca7c3c: três workflows PR aprovados. Correção de conversão de horário documental para UTC e formatação no fuso da clínica, com validação civil e regressões sintéticas. CI e revisão independente da alteração pendentes; não homologado. Próxima fatia: OC-04, corrida entre início e cancelamento de atendimento. Sem mudanças de produção.
