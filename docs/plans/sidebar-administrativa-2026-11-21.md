# Modernização da sidebar administrativa

## Objetivo e critérios de aceite

- Sidebar desktop expansível e recolhível com navegação real, indicador ativo, grupos e submenus, sem alterar rotas ou permissões.
- Barra inferior móvel preservada nas rotas principais; demais destinos em drawer acessível.
- Header e conteúdo acompanham a largura desktop; movimento reduzido, teclado, foco e safe areas respeitados.

## Estado atual e evidência

- Branch `teste/odonto-g1-s1`; antes da edição havia dois arquivos não rastreados: `docs/plans/localhost-production-clinica-2026-11-21.md` e `x.tagName)}`. Preservá-los.
- `components/layout/Sidebar.tsx` contém menu desktop fixo de 14 rem e barra móvel com popover nativo. `Header.tsx` e `app/(app)/layout.tsx` usam deslocamentos fixos de 14 rem.
- As 13 rotas de menu existem em `app/(app)/`; `/servicos` e `/usuarios` são exclusivos do administrador no menu existente. `requireUser` e `requireAdminAal2` permanecem no layout.
- Tokens azuis/neutros e redução de movimento já existem em `app/globals.css`; `lucide-react` está instalado. O anexo descreve o Animated Sidebar, mas não inclui seu código.

## Escopo e arquitetura

- Alterar somente componentes de navegação, encaixe do layout, CSS estritamente necessário e testes da navegação.
- Usar React/CSS existentes, `next/link` e `usePathname`; evitar dependência nova. Persistir preferência desktop só após montar para evitar divergência de hidratação.
- Preservar busca, novo agendamento e menu do usuário. Autorização continua no servidor e banco; a filtragem do menu é apenas apresentação.
- Não alterar Auth, Supabase, RLS, migrations, ações clínicas ou release.

## Responsáveis e etapas

| Etapa | Responsável | Estado |
| --- | --- | --- |
| Auditoria de rotas, layout e permissões | lead | concluída |
| Implementação UI e regressão focada | frontend + lead | concluída |
| Revisão de permissões da navegação | security_reviewer | concluída: PASS após correção de dois achados |
| Lint, typecheck, testes, build, diff e inspeção visual possível | lead | concluída localmente |

## Validação e limites

- Executar `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` e `git diff --check`.
- Verificar comportamento interativo em navegador somente com ambiente local isolado e usuário fictício autorizado; um servidor localhost pode apontar para Auth remoto. Se não houver isolamento comprovado, registrar a lacuna sem acessar contas reais ou ambiente remoto.
- Não executar `test:integration`, homologação, commit, push ou deploy.

## Resultado local (2026-11-22)

- `npm run lint`, `npm run typecheck`, `npm test` (64 arquivos, 373 testes passaram, 1 ignorado), `npm run build` e `git diff --check`: passaram.
- Fixture temporária com Vite, usuário fictício e sem Supabase exercitou a UI em 320, 390, 768, 1366 e 1920 px. Verificados largura expandida/recolhida 256/72 px, alinhamento de Header/main, ausência de rolagem horizontal, grupos e rota interna ativa, filtragem administrativa, persistência local, tooltip no foco, drawer com Escape/botão/overlay/destino, ciclo de Tab, bloqueio de rolagem, foco após redimensionamento e redução de movimento. Auditoria axe WCAG 2 A/AA: zero violações na fixture, drawer aberto e fechado. Fixture removida após teste.
- Revisão independente encontrou e teve corrigidos: foco preso após redimensionar com drawer aberto e cancelamento do efeito de rota em renderização extra. Segunda revisão: PASS para a alteração local.
- Limite: fixture não valida hidratação SSR real, telas autenticadas ou autorização remota. Nenhuma operação remota foi executada.
