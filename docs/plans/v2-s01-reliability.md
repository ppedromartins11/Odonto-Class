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
