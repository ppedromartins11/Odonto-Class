# Odonto Class — regras de desenvolvimento

Sistema clínico real. Entregue a menor mudança funcional correta, segura e testável; preserve o monólito Next.js/TypeScript/Supabase e o trabalho do usuário.

## Fluxo de entrega

- Leia HEAD/CI, `git status --short`, backlog vigente e apenas os arquivos/testes pertinentes. Reutilize evidências do mesmo commit e snapshot; investigue de novo somente mudança, falha ou divergência concreta.
- Defina um aceite observável, implemente uma fatia funcional independente, teste, revise o diff e entregue commit pequeno. Evite refatoração especulativa, dependências, abstrações e documentos sem benefício demonstrado. Não invente requisitos ou regras clínicas.
- Plano curto implícito para tarefas pequenas; ExecPlan em `docs/plans/` somente para mudanças de risco alto/escopo amplo. Paralelize leitura e testes independentes, ou escrita em arquivos sem conflito; um owner por arquivo crítico. O lead integra e valida. Especialistas em `.codex/agents/` são opcionais conforme risco; não mobilize todos por padrão.
- Segurança, Auth/RLS, migrations, concorrência, financeiro, estoque e dados clínicos exigem revisão independente quando disponível; se indisponível, registre a lacuna e não declare homologação crítica.
- Se um item depender de evidência humana, registre uma vez, avance outro item seguro e não repita auditorias. Atualize somente documentação afetada e o checkpoint vigente, sem repetir histórico.

## Invariantes e fontes

- Consulte código e testes, `docs/REQUIREMENTS.md`, `docs/DECISIONS.md`, `docs/DATABASE.md`, `docs/SECURITY.md`, `docs/TESTING.md` conforme o tema. PAV em aberto requer decisão do usuário; preserve decisões aprovadas (incluindo PAV-09 a PAV-21). Não reabra regras aprovadas sem solicitação.
- Conflito de horário profissional proibido (RN-02, sem encaixe no MVP); autorização backend/RLS (RN-05); dados exclusivamente fictícios em testes (RN-09); não excluir paciente/prontuário fisicamente. Preserve atomicidade, auditoria e integridade financeira.
- Preserve guards SSR, MFA/AAL2, sessões, RBAC, RLS e validação server-side. Não confie em user_metadata para papel; service_role somente no servidor, após autorização. Não relaxe segurança para passar teste.
- Migrations aplicadas são imutáveis. Nova tabela sensível com RLS na mesma migration. Para SQL, examine grants, policies, SECURITY DEFINER/search_path, constraints, locks, transações e falhas parciais.
- Nunca compartilhe backups, credenciais, TOTP, dados clínicos, tokens ou URLs privadas em Git, CI, logs, chat ou cloud. Não execute seed/cleanup remoto por hábito. Preserve dados e alterações preexistentes.
- Siga padrões existentes; TypeScript sem any desnecessário, npm/lockfile, SQL em português/snake_case. Para comportamento específico de Next.js consulte documentação da versão instalada (`node_modules/next/dist/docs/`); preserve regras gerenciadas do framework.

## Validação proporcional

| Risco | Durante desenvolvimento | Gate antes de aceitar |
| --- | --- | --- |
| Texto/UI isolada | Teste focado e diff | CI padrão quando houver código; acessibilidade para UI |
| Funcionalidade/regra de negócio | Regressão focada, tipos/lint pertinentes | CI e integração afetada |
| Auth, RLS, banco, dados clínicos/financeiros, Storage | Testes negativos, autorização, integridade, falhas/concorrência conforme impacto | CI completa aplicável, integração descartável e revisão de segurança |
| Release/recovery | Evidência vigente e plano de reversão | Gates críticos completos, aprovação explícita antes da operação |

CI permanece lint/typecheck/test/build/guard de credenciais; não reduza gates exigidos. Use scripts reais de package.json e integração apenas em ambiente fictício isolado. Não declare PASS de teste não executado, nem confunda CI sintética com recuperação real.

## Limites operacionais

Checkpoint S01: `docs/plans/v2-s01-reliability.md`; recuperação: `docs/plans/production-recovery-check.md`. Divergências entre registros não autorizam assumir PASS. Enquanto S01 não for aprovada, somente `lab/v2-s01-atomic-budgets`. O usuário autorizou commits pequenos nessa branch; releia HEAD antes da escrita, use fast-forward sem force push. Não faça merge, deploy, alterações na main, aplicação de migrations, dados/Storage/Auth de produção, ambientes remotos novos ou operações irreversíveis sem aprovação explícita. Não use reset/clean destrutivo.

Informe somente entregas relevantes (commit, comportamento, evidências, próxima tarefa e limitações) ou novo bloqueio real. Não gere commits cosméticos nem notificações repetidas.
