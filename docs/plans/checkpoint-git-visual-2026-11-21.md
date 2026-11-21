# Checkpoint Git e auditoria visual local — 21/11/2026

## Escopo e proteção

Branch `teste/odonto-g1-s1`; HEAD inicial `e2e0bb393d4e5eb5d5b1bd30cf4b2350cc60e2df`; remote `origin` verificado. O usuário confirmou manualmente login localhost e MFA administrativo. Esta revisão não repetiu a autenticação, não submeteu formulários e não fez escrita em Supabase. O localhost usa o projeto hospedado de Production; GETs podem consultar Auth e dados, portanto o navegador de teste foi usado sem sessão autenticada e só em páginas públicas ou redirect anônimo.

## Revisão do worktree e seleção para commit

- Diff rastreado revisado: agenda e teste de concorrência, imports operacionais, tratamento de login, allowlist de MFA, manifesto/lockfile PostCSS, comentário de configuração e plano da agenda.
- Arquivos novos revisados: configuração `.vscode`, teste de login e planos de auditoria estrutural e MFA. Revisão independente de segurança: PASS estático do código pendente, sem segredo ou dado clínico detectado nos arquivos selecionados.
- Preservar sem stage: `next-env.d.ts` (mudança gerada pelo Next entre tipos de dev e build) e o plano não rastreado de infraestrutura Production (inclui identificador e inventário operacional; requer revisão editorial antes de versionar).
- Preservar ignorados: `.env*.local`, `.backups/`, `.dr/`, `.vercel/`, `artifacts/homologacao/`, `scripts/tmp/` e evidências de QA. `.backups/` não pôde ser inspecionada por ACL; nada foi alterado nela.
- Migration 0035 já está no HEAD e não foi modificada. Nenhuma migration, script de homologação ou integração remota foi executada.
- Uma expressão de inspeção do navegador foi interpretada incorretamente pelo PowerShell e criou o arquivo vazio `x.tagName)})` na raiz. A tentativa de remover somente esse arquivo foi bloqueada pela revisão automática (`blocked by policy`); ele fica fora do commit, pendente de remoção manual.

## Validação local

`npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd test` (63 arquivos, 370 PASS, 1 skipped), `npm.cmd run build` (Next 16.4.6, 35 páginas estáticas) e `git diff --check` passaram. Testes de integração não foram executados porque exigem ambiente fictício isolado e podem escrever no Supabase. O build não prova compatibilidade do código local com o schema remoto.

## Páginas e componentes verificados

| Alvo | Método e resultado |
| --- | --- |
| `/login` | Browser sem sessão em 1280×800 e 390×844; formulário, link de recuperação, layout e console sem erro observado; sem overflow horizontal a 390 px. |
| `/esqueci-senha` | Browser sem sessão em 390×844; formulário e retorno ao login visíveis; navegação de ida e volta por links funcionou; nenhum envio. |
| `/redefinir-senha` | Browser sem token; estado de link inválido e caminho para novo link renderizados. |
| `/dashboard` | Navegação anônima redirecionou para `/login`. |
| Layout protegido, `Sidebar`, `Header`, `UserMenu` | Revisão estática de navegação, menu móvel, rótulos, foco e áreas responsivas. Os módulos protegidos não foram vistos com sessão nesta execução. |

A auditoria automática de acessibilidade do navegador não iniciou por falha de resolução de rede; o resultado abaixo vem do DOM observado e do código. Capturas de páginas públicas foram mantidas apenas no diretório temporário local, fora do commit.

## Achados priorizados

| Prioridade | Módulo | Evidência | Próximo passo |
| --- | --- | --- | --- |
| P2 — gate funcional | Agenda, documentos, arquivos | O plano de ambiente indica que o schema remoto ainda não tem RPCs de migrations locais 0034/0035; GET visual não testa escrita. | Homologar em laboratório fictício isolado e coordenar migrations/release em etapa autorizada. |
| P3 — acessibilidade | Recuperação de senha | `app/esqueci-senha/page.tsx` e `app/redefinir-senha/page.tsx` usam `<h2>` como primeiro e único título da página; o snapshot confirmou nível 2. | Promover o título principal a `<h1>` em correção de UI e repetir auditoria assistiva. |
| P3 — validação pendente | Navegação autenticada | Menu lateral, menu do usuário, módulos e responsividade interna só foram inspecionados estaticamente; não houve sessão de teste no navegador isolado. | Executar roteiro visual com conta autorizada e método que não exponha dados clínicos nem submeta formulários. |

Nenhum erro de renderização ou overflow foi observado nas páginas públicas verificadas. Isso não equivale a aceite visual dos módulos protegidos.

## Próximos passos

Revisar editorialmente o plano de infraestrutura antes de eventual commit separado. Criar laboratório de dados fictícios para testar autorização, RPCs, agenda e documentos sem escrever em Production. Fazer inspeção autenticada somente leitura com protocolo de privacidade aprovado, cobrindo menus, teclado, mobile e desktop. Não executar push ou deploy como parte deste checkpoint.
