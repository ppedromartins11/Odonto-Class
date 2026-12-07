# Arquitetura de agentes Codex — Odonto Class

## Uso desta configuração

O monólito Next.js separa UI, aplicação e banco Supabase. As fronteiras de autorização entre servidor, Auth e Postgres justificam especialistas distintos para backend, database e revisão de segurança. O lead conserva as decisões de escopo e arquitetura. Versões, migrations e comandos devem ser conferidos no checkout; sua presença local não prova o estado remoto. `CLAUDE.md` é uma ponte legada para `AGENTS.md`.

Os papéis estão em `.codex/agents/*.toml` e são acionados conforme a tarefa, não por padrão. A descrição do papel não concede privilégios; confirme as permissões efetivas da sessão, especialmente no `security_reviewer`. Abra uma nova sessão após alterar instruções para assegurar sua carga. Um worktree é opcional para trilhas realmente isoladas, sem autorizar commit, merge, push ou operações remotas.

## Sete papéis, seis especialistas

`qa` cobre regressão, aceite e testes; `release` cuida dos gates operacionais. Consulte [HOMOLOGATION.md](HOMOLOGATION.md) apenas em tarefas de homologação ou release, sem tratar registros históricos como confirmação remota atual.

| Papel | Quando entra | Fronteira principal | Saída esperada |
| --- | --- | --- | --- |
| **Lead / orquestrador** (`AGENTS.md`) | Toda solicitação | Investiga, decide escopo/arquitetura, integra e valida; não terceiriza a decisão final | Plano ou decisão curta, resultado consolidado e riscos |
| **frontend** | UI, formulário, responsividade, acessibilidade | TSX/CSS sem mudar Auth, SQL ou regra de negócio por conta própria | Interface e estados validados |
| **backend** | Server Actions, APIs, Auth SSR, Storage | Contrato da aplicação; SQL/RLS pertence a database | Fluxo server-side e acessos negados comprovados |
| **database** | Schema, migration, RLS, RPC, integridade | SQL local; aplicação/remoto pertence ao gate de release | Delta SQL, matriz de grants/policies e invariantes |
| **qa** | Regressão, aceite, testes negativos/concorrência | Testa sem inventar comportamento e sem integração remota implícita | Evidência reproduzível e lacunas |
| **security_reviewer** | Risco alto ou auditoria solicitada | Revisão independente read-only; não implementa | Achados com evidência, PASS/FAIL/BLOCKED |
| **release** | CI, ambiente, compatibilidade, rollout | Planeja/valida localmente; não faz operação remota sem instrução explícita | Gates, sequência e comandos revisáveis |

Cada TOML define missão, acionamento e exclusão, arquivos típicos, entrada, saída, ações permitidas/proibidas, escalonamento e critério de conclusão. Papéis descrevem responsabilidade, não concessão de privilégio: todos obedecem ao pedido do usuário, a `AGENTS.md` e às permissões reais da sessão.

## Acionamento seletivo de skills

Leia a descrição da skill para decidir se ela se aplica; carregue o `SKILL.md` principal e referências adicionais somente quando necessárias. O catálogo de arquivos não equivale a conteúdo integral carregado na conversa. Sem telemetria de acionamento, não classifique uma skill como inútil nem a exclua.

| Tarefa | Skill principal | Complemento somente se necessário |
| --- | --- | --- |
| QA visual em navegador | `agent-browser` | `web-design-guidelines` para auditoria de acessibilidade/UX |
| Revisão de interface existente | `web-design-guidelines` | `ui-ux-pro-max` para decisão de design mais ampla |
| Novo design ou sistema visual | `ui-ux-pro-max` | `design-system` se houver trabalho real em tokens |
| Desempenho React/Next.js | `vercel-react-best-practices` | `vercel-composition-patterns` se a API de componentes for o problema |
| Supabase/Auth/Storage | `supabase` | `supabase-postgres-best-practices` quando houver trabalho em SQL/Postgres |

Reutilize `components/ui/` e os estilos do projeto. `ui-styling` pressupõe shadcn/Radix, ausentes das dependências diretas; não adicione essa stack só porque a skill a recomenda. Skills de marca, banners e slides continuam disponíveis para pedidos desses artefatos, sem entrar no fluxo comum de implementação. O roteiro de QA visual fica em [TESTING.md](TESTING.md).

## Medição leve em tarefas futuras

Use as próximas três tarefas elegíveis: uma de UI/responsividade, uma de backend
com testes locais e uma de banco/RLS em revisão local. Registre no relatório da
própria tarefa, sem ferramenta nova: tokens de entrada/saída somente se o Codex
os informar; skills realmente carregadas; agentes acionados; tentativas ou
correções; testes executados; duração somente se houver medição confiável; e
resultado funcional com suas limitações. Compare as três tarefas após a entrega,
sem usar contagem de arquivos de skills como substituto para consumo de tokens.

## Seleção e fluxo

1. O lead lê o pedido, `git status --short`, código/testes e decisões relacionadas; identifica se a tarefa é simples, entre domínios ou de alto risco. Não infere o próximo item do backlog apenas do texto “continue”: verifica `docs/TODO.md`, requisitos, estado do código e pendências reais.
2. Em alteração pequena, o lead pode executar sozinho. Em módulo novo, Auth, SQL, financeiro, estoque ou alteração ampla, abre ExecPlan persistente a partir de [EXECPLAN_TEMPLATE.md](EXECPLAN_TEMPLATE.md) e atribui um owner por arquivo.
3. Delegação usa os papéis necessários, não todos por padrão. `frontend` e `backend` podem pesquisar partes independentes; `database` e `backend` coordenam contrato antes de editar arquivos acoplados. `qa` pode preparar matriz/casos em paralelo à implementação desde que os critérios estejam definidos.
4. Owner implementa localmente; lead integra. `qa` verifica comportamento e `security_reviewer` revisa mudanças de risco alto depois do diff estar estável. Achado relevante volta ao owner e recebe nova revisão.
5. Lead roda validações proporcionais, revisa diff/segredos, distingue evidência local de homologação remota e entrega relatório com pendências reais. Release remoto é etapa separada.

### Exemplos de roteamento

| Pedido | Papéis normalmente necessários |
| --- | --- |
| “Implemente o módulo X” | lead; frontend/backend; database se schema; qa; security_reviewer se dado sensível; release se há rollout |
| “Corrija este bug” | lead + owner do fluxo; qa para regressão; security_reviewer se altera autorização/integridade |
| “Revise a segurança do módulo financeiro” | security_reviewer read-only + lead; backend/database só para esclarecer ou corrigir após decisão |
| “Analise a próxima prioridade do MVP” ou “continue o desenvolvimento” | lead investiga código, `docs/TODO.md`, requisitos e gates; especialistas apenas para incertezas concretas |
| “Faça auditoria de RLS” | database para mapa read-only, security_reviewer independente, lead consolida |
| “Melhore a interface sem alterar regra de negócio” | frontend + lead; qa conforme risco de regressão |
| “Prepare a próxima release” | release + lead; database/backend/segurança para compatibilidade e gates, sem deploy implícito |

## Handoff mínimo

Envie uma tarefa limitada, não “cuide desse módulo”. Use este bloco em mensagens ao especialista e no ExecPlan quando houver:

```text
Objetivo e critério de aceite:
Contexto verificado (arquivos/símbolos/estado):
Arquivos de escrita atribuídos; arquivos apenas para leitura:
Invariantes (papéis, dados clínicos, migrations, Auth, release):
Mudanças já feitas e decisões tomadas:
Dúvidas ou bloqueios:
Testes a executar ou propor; ambiente permitido:
Riscos e resultado esperado do handoff:
```

Na devolução, o agente informa arquivos efetivamente alterados, evidência dos testes e seus limites, achados, risco residual e o que o lead precisa decidir. Não transfira credenciais, dados reais ou logs sensíveis no handoff. O lead não aceita “PASS” sem evidência e registra impedimentos sem fabricar resultado.

## Paralelismo e revisão

Paralelize investigação read-only e testes independentes. Para escrita, atribua um owner por arquivo; revisão lê o diff após a implementação. Não deixe dois agentes editarem simultaneamente `package.json`, migrations, ações de Auth, arquivo de política ou configuração de deploy. Em mudança extensa com trilhas realmente isoladas, um worktree separado pode reduzir conflito; antes de criar, avalie worktree sujo, arquivos ignorados, dependências de ambiente e como integrar o diff. Worktree não concede autorização para commit, merge, push nem operação remota.

Revisão independente é obrigatória para Auth/MFA, RLS, migrations, SQL privilegiado, documentos clínicos, financeiro, estoque, concorrência, permissões e exclusões. O revisor testa hipóteses de acesso indevido, integridade e exposição de dados e registra achados por gravidade com caminho/linha e cenário. O implementador corrige; o lead solicita segunda revisão dos pontos alterados. Se a revisão independente estiver indisponível, a entrega pode registrar implementação local, mas não declarar gate de segurança concluído.

## Fronteira de release

`npm test` é unitário pelo `vitest.config.mts`; `npm run test:integration` é opt-in e carrega ambiente de teste com acesso ao Supabase. Scripts `seed:homologacao`, `cleanup:homologacao` e `homologate:0030:*` também têm potencial de mutação. Nunca execute esses comandos como parte automática de validação local. Migrations aplicadas são imutáveis; 0031 não deve ser aplicada até que a homologação exigida a desbloqueie. Antes de qualquer operação remota, o lead/release confirma ambiente, impacto, pré-condições e autorização explícita para a ação concreta. Git commit/push/merge e Production também são passos separados.
