# Odonto Class — instruções para Codex

Sistema real de gestão odontológica. Preserve dados clínicos, segurança, trabalho preexistente e estado da release.

## Fontes e escopo

Inspecione o fluxo em `app/`, `lib/`, migrations e testes antes de propor mudanças. Consulte apenas os trechos pertinentes de `docs/REQUIREMENTS.md`, `docs/DECISIONS.md`, `docs/DATABASE.md`, `docs/SECURITY.md` e `docs/TESTING.md`. Documentos de sprint são registros históricos; arquivo local não comprova aplicação remota. `CLAUDE.md` é uma ponte legada, não uma segunda fonte de regras.

Siga analisar → planejar → implementar → testar → revisar → validar → relatar. Antes de editar, execute `git status --short` e preserve alterações não commitadas, ignoradas e checkpoints. Para trabalho grande, entre domínios ou de alto risco, use `docs/EXECPLAN_TEMPLATE.md`; para correção pequena, plano implícito. Não invente requisitos, dados ou funcionalidade e não apresente mocks como comportamento real.

## Agentes e skills

O agente principal decide escopo, arquitetura e integração. Execute tarefas pequenas diretamente. Delegue somente partes independentes, com arquivos, critérios de aceite e entregas definidos; um arquivo crítico tem um único responsável por escrita. Preserve os papéis em `.codex/agents/` e siga `docs/AGENT_ARCHITECTURE.md` quando houver delegação. Auth, RLS, migrations, dados clínicos, financeiro, estoque, concorrência e operações destrutivas exigem revisão independente do `security_reviewer` quando disponível; sem revisão, registre o gate pendente.

Acione skills pela tarefa concreta: escolha a habilidade principal e carregue referências adicionais apenas para uma dúvida específica. O roteiro em `docs/AGENT_ARCHITECTURE.md` distingue QA no navegador, revisão de UI, design, desempenho React e Supabase/Postgres. Não carregue várias skills de UI por padrão nem introduza bibliotecas sugeridas por uma skill sem necessidade do projeto.

## Segurança e banco

Use somente dados fictícios em desenvolvimento e testes. Não exponha paciente, prontuário, CID, PDF, Storage privado, URL assinada, senha, JWT, token, TOTP, chave ou connection string em logs, diffs ou relatórios. Nunca ponha segredo no bundle ou no Git nem faça signup público ou confirmação arbitrária de e-mail para contornar testes. Autorização pertence ao servidor/banco; preserve guards SSR, sessões, MFA/AAL2, RLS e limites de papel. `user_metadata` não é autoridade para perfil. `service_role` é server-side e requer autorização prévia na aplicação.

Migration aplicada é imutável; correção vai em nova migration. Toda tabela sensível nasce com RLS. Em SQL, examine grants, policies, `SECURITY DEFINER`, `search_path`, papéis, constraints, concorrência, transações e falhas parciais. Não crie bypass de segurança. Confirme o estado remoto de 0030/0031 antes de plano de aplicação; trate 0031 como bloqueada até comprovar seus gates de homologação.

`git commit`, push, merge, rebase, `reset --hard`, limpeza destrutiva, migration remota, escrita/cleanup em Supabase, alteração de Auth/secrets/DNS, deploy e mudanças em Production exigem instrução explícita para a ação concreta. Autorização para um passo não autoriza o seguinte; prepare impacto antes de solicitar uma decisão. Não execute integração, seed ou homologação remota por hábito.

## Aceite e entrega

Defina resultado observável, limites, teste focado e revisão antes de implementar. Reutilize os scripts de `package.json` e o CI existente; conforme o impacto, rode lint, typecheck, `npm test`, build e `git diff --check`. `npm run test:integration` requer autorização específica e ambiente fictício isolado. Para UI, siga o roteiro visual de `docs/TESTING.md`. Diferencie teste local, inspeção visual e homologação remota.

Conclua com diff e escopo revisados, validações reais e riscos residuais claros. Relate de forma curta: resultado, arquivos alterados, comandos executados e resultados, revisão de segurança quando aplicável e pendências. Não declare gate concluído sem evidência. Para comportamento de Next.js dependente da versão, consulte a documentação da versão instalada. Siga as convenções existentes: npm, código TypeScript/React em inglês e nomes SQL em português com `snake_case`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
