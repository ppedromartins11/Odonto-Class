# Seguranca e LGPD

## Hardening da Sprint 22.7 — registro historico

Esta secao descreve o hardening daquela sprint; nao confirma o estado remoto
atual de `0030`, `0031` ou da configuracao de Auth.

0030 separa autorização de metadata e binário documental: atestados/legado
genérico só para dentista autor; declarações factuais sem CID preservam acesso
administrativo. RPC legada de status de orçamento perde EXECUTE. Agenda não
troca paciente/profissional após atendimento iniciado; retorno de atendimento
confere novamente autoria/paciente. Ajuste de estoque, cancelamento de plano e
leitura de auditoria exigem AAL2 no banco.

Provisionamento usa autorização de convite criada por admin AAL2, token de uso
único, hash persistido, expiração e e-mail normalizado. Nenhum privilégio deriva
de user_metadata. Desabilitar signup público manualmente é gate obrigatório
antes do próximo deploy, além da proteção estrutural. O registro da sprint nao
comprova se a configuracao remota foi alterada depois.

0031 bloqueia ativação de lotes com consumo sem lote ainda reversível e impede
estorno legado incompatível, sem reconstruir rastreabilidade histórica.
Detalhes e evidências de teste: [Sprint 22.7](SPRINT_22_7.md).

## Matriz do modulo Estoque (Sprint 12)

| Acao | Administrador ativo | Recepcao ativa | Dentista ativo | Inativo/sem perfil |
|---|---:|---:|---:|---:|
| Consultar materiais | Sim | Sim | Sim | Nao |
| Criar/editar/ativar material | Sim | Nao | Nao | Nao |
| Entrada | Sim | Sim | Nao | Nao |
| Saida | Sim | Sim | Sim, motivo obrigatorio | Nao |
| Ajuste | Sim, motivo obrigatorio | Nao | Nao | Nao |
| Historico | Completo | Completo | Somente proprio | Nao |
| Resumo no Dashboard | Sim | Sim | Nao | Nao |

`materiais_estoque` e `movimentacoes_estoque` negam DML direto. As RPCs validam sessao, usuario ativo, perfil, limites de quantidade e saldo. A movimentacao usa bloqueio de linha e e imutavel; a auditoria guarda somente IDs, tipo e saldos, sem motivo ou conteudo clinico.

## Matriz do modulo Servicos e consumo (Sprint 13)

| Acao | Administrador ativo | Dentista ativo | Recepcao ativa | Inativo/sem perfil |
|---|---:|---:|---:|---:|
| Criar, editar, ativar servico | Sim | Nao | Nao | Nao |
| Configurar composicao | Sim | Nao | Nao | Nao |
| Listar servicos ativos | Sim | Sim | Nao | Nao |
| Registrar servico em atendimento proprio | Nao | Sim | Nao | Nao |
| Ver preview/finalizar atendimento proprio | Nao | Sim | Nao | Nao |

As tabelas de catalogo e snapshot negam DML direto para `authenticated`.
As RPCs `SECURITY DEFINER` usam `search_path = ''`, derivam o profissional da
sessao e verificam atendimento em andamento antes da escrita. O consumo usa o
snapshot, nunca o catalogo atual, e sua movimentacao automatica e protegida por
indice unico em `procedimento_material_consumo_id`.

## Matriz do Odontograma (Sprint 14)

| Ação | Dentista responsável ativo | Outro dentista | Administrador puro | Recepção | Inativo/sem perfil |
|---|---:|---:|---:|---:|---:|
| Consultar dentes do procedimento | Sim | Não | Não | Não | Não |
| Substituir/remover dentes em atendimento em andamento | Sim | Não | Não | Não | Não |
| Alterar após atendimento finalizado | Não | Não | Não | Não | Não |
| DML direto | Não | Não | Não | Não | Não |

`procedimento_dentes` nasce com RLS e somente `SELECT` autorizado. Escritas
ocorrem exclusivamente pela RPC `set_procedure_teeth`, que deriva o dentista
da sessão, bloqueia procedimento/atendimento e registra apenas IDs e quantidade
de dentes. A auditoria não recebe evolução, descrição ou outros dados clínicos.

Este documento e uma analise tecnica, nao um parecer juridico. Pontos
marcados como "requer validacao profissional" precisam de confirmacao
com advogado/contador especializado em regulacao de saude antes de
serem tratados como definitivos.

## Principios adotados

| Tema | Abordagem |
|---|---|
| Autenticacao | Supabase Auth (e-mail + senha), SSR/PKCE; MFA/AAL2 obrigatorio para administrador, implementado e homologado na Sprint 22.1 (PAV-20). |
| Autorizacao | Sempre verificada no backend/banco (RLS) - nunca apenas ocultando UI. |
| RBAC | Perfil gravado em `usuarios.perfil`; policies de RLS leem `auth.uid()`. |
| Isolamento de dados | RLS em toda tabela com dado clinico/pessoal. |
| Secrets | Apenas em variaveis de ambiente; nunca commitados. `.env.local` no `.gitignore`. |
| Sessoes | Gerenciadas pelo Supabase Auth (JWT + refresh token); logout explicito. |
| Logs | Nunca registrar dado clinico sensivel em logs de aplicacao/erro. |
| Auditoria | Tabela `auditoria` append-only criada na migration `0002`. Eventos de identidade/acesso da Sprint 1.5 estao fechados em PAV-18; eventos clinicos entram antes do modulo correspondente. |
| Uploads | Bucket privado `arquivos-paciente`; PDF/JPEG/PNG ate 10 MiB, URL assinada temporaria de cinco minutos e autorizacao server-side. |
| Backups | Backups automaticos do Postgres gerenciado; teste de restauracao obrigatorio antes de producao (RNF-07). Ver `docs/BACKUP_RESTORE.md`. |
| Retencao | Logs de auditoria seguem a politica operacional provisoria abaixo; retencao de prontuario e prazo legal exato requerem validacao profissional. |
| Exclusao | Exclusao logica por padrao; exclusao fisica de prontuario esta desabilitada por decisao (PAV-17) e **requer validacao profissional** antes de qualquer mudanca. |
| Exposicao de dados sensiveis | Minimizacao de campos coletados (PAV-09); segregacao entre dado administrativo e clinico onde possivel. |

## Regra transversal

Nenhum ambiente de desenvolvimento ou teste deve conter dados reais de
paciente (RN-09). Dados ficticios apenas.

## Governanca inicial dos logs de auditoria

Esta e uma politica operacional provisoria, nao uma afirmacao de obrigacao
legal. Ate revisao juridica e aprovacao formal antes de dados reais, a tabela
append-only `auditoria` nao possui descarte automatico. O baseline de retencao
e de **24 meses**, com revisao anual de capacidade, finalidade e prazo. Se a
revisao juridica exigir periodo maior, prevalece o maior prazo aprovado.

- Finalidade: seguranca, investigacao de incidentes, rastreabilidade de
  identidade, operacoes administrativas e eventos clinicos minimizados.
- Consulta: somente administrador ativo em AAL2, pelas interfaces/RPCs
  autorizadas; service role apenas em procedimento operacional controlado.
- Exportacao: solicitacao registrada e aprovada pelo responsavel da clinica;
  filtro pelo periodo/finalidade minima; exportacao server-side em arquivo
  criptografado, com SHA-256 e inventario, sem incluir secrets ou conteudo
  clinico que nao exista legitimamente no log.
- Protecao: transferencia por canal seguro, acesso nominal e registro de quem
  gerou/recebeu. Arquivos de trabalho locais devem ser eliminados em ate 24
  horas apos entrega e verificacao.
- Descarte: somente apos expirar a politica aplicavel, com autorizacao formal,
  backup/hold investigativo verificado e evidencia sanitizada da operacao.
  A interface administrativa de exportacao/descarte permanece P2; nao ha
  `DELETE` disponivel ao cliente autenticado.

## Base implementada nas Sprints 1 e 1.5

Implementado:
- Autenticacao via Supabase Auth (e-mail + senha), sessao via cookies
  (`@supabase/ssr`), com refresh automatico no `proxy.ts`.
- Recuperacao de senha (RF-01): fluxo de e-mail com link de redefinicao
  (`app/esqueci-senha`, `app/auth/*`, `app/redefinir-senha`). Requer as Redirect URLs
  correspondente configurada no painel do Supabase - ver
  `docs/DEPLOYMENT.md`.
- Logout real (menu do usuario no Header).
- RLS em `usuarios` e `profissionais` desde a criacao das tabelas (ver
  `docs/DATABASE.md`).
- Protecao de rota em DUAS camadas independentes, nunca so uma:
  1. `proxy.ts` - bloqueia antes de qualquer pagina
     renderizar, quem nao tem sessao valida.
  2. `requireUser()`/`requireAdmin()` (`lib/auth/session.ts`) - checagem
     de novo dentro de cada pagina/layout protegido, incluindo o perfil
     (RBAC) para a pagina de Usuarios.
- Criacao de usuario via convite administrativo (Supabase Admin API,
  chave de servico isolada em `lib/supabase/admin.ts`, importada com
  `server-only` para nunca vazar para o bundle do cliente). A checagem
  de "e admin?" acontece no server action ANTES de chamar a API
  privilegiada - nunca dependemos so da tela estar escondida do menu.

## MFA/AAL2 administrativo (Sprint 22.1)

Administradores ativos precisam atingir AAL2 com TOTP oficial do Supabase
antes de acessar a area autenticada ou executar mutacoes administrativas
sensíveis. O fluxo usa `/auth/mfa/setup` para cadastrar um fator e
`/auth/mfa/challenge` para confirmar um fator ja verificado. Dentista e
recepcao mantem o fluxo de autenticacao atual.

O segredo TOTP e o QR Code existem somente em memoria no navegador durante o
cadastro; nao sao registrados no banco da aplicacao, auditoria ou logs. As
RPCs que ja exigiam exclusivamente administrador validam o claim JWT `aal` no
banco e retornam apenas `MFA_REQUIRED` para sessao AAL1. Operacoes
compartilhadas com dentista ou recepcao preservam o RBAC anterior.

Nao ha recuperacao publica de MFA. Em perda total do autenticador, a clinica
deve validar a identidade por procedimento externo e um operador autorizado
deve remover o fator pela Admin API ou Console do Supabase; a nova sessao
volta ao setup. A service role jamais vai ao navegador. Recomenda-se cadastrar
um segundo autenticador TOTP de backup.

O modulo de arquivos
ja limita PDF/JPEG/PNG a 10 MiB, valida MIME, extensao e magic bytes e usa
bucket privado com URL assinada temporaria. Antes de qualquer acesso
privilegiado ao Storage, o servidor executa o preflight de autorizacao; o
cliente nunca recebe service role nem acesso direto ao bucket.

## Headers e configuracoes externas

- A aplicacao envia `X-Content-Type-Options`, `X-Frame-Options`,
  `Referrer-Policy` e `Permissions-Policy` por `next.config.ts`.
- CSP com nonce, HSTS, rate limiting, MFA/AAL2, SMTP, Redirect URLs, dominio,
  backup e restauracao dependem de configuracao e validacao externas. Eles nao
  foram considerados configurados apenas por existirem no codigo.
- Falha de escrita de auditoria e registrada sem dados sensiveis. A decisao de
  bloquear ou nao uma operacao de identidade quando a auditoria estiver
  indisponivel permanece um requisito operacional a confirmar.

## Hardening da Sprint 1.5

- `proxy.ts` renova a sessao e replica cookies **e headers** retornados
  pelo `setAll` do `@supabase/ssr`, inclusive `Cache-Control: private,
  no-store`, evitando cache compartilhado de resposta autenticada.
- Conta inativa, conta Auth sem perfil e erro de consulta sao estados
  distintos e fail-closed. O login encerra a sessao nesses estados para
  evitar o ciclo `/login` <-> `/dashboard`.
- Convite/recuperacao usam callback SSR PKCE e contexto temporario em
  cookie HttpOnly assinado; conhecer apenas a URL de `/redefinir-senha`
  nao autoriza troca de senha.
- Desativacao combina RLS (`is_active_user()`) e suspensao no Auth. A
  primeira barreira bloqueia os dados mesmo enquanto um JWT antigo ainda
  nao expirou.
- Funcoes `SECURITY DEFINER` usam `search_path = ''`, referencias
  qualificadas e privilegio minimo de `EXECUTE`.
- `auditoria` nao aceita `INSERT`, `UPDATE` ou `DELETE` de usuario
  autenticado. Escrita ocorre por trigger/RPC controlada ou helper
  server-only; senha, token e conteudo clinico nunca entram em `dados`.

## Matriz vigente antes dos modulos clinicos

| Recurso/acao | Administrador ativo | Dentista ativo | Recepcao ativa | Inativo/sem perfil |
|---|---:|---:|---:|---:|
| Ler o proprio perfil | Sim | Sim | Sim | Apenas o proprio perfil, para detectar bloqueio; sem dado clinico |
| Listar todos os usuarios | Sim | Nao | Nao | Nao |
| Convidar/alterar/desativar usuario | Sim | Nao | Nao | Nao |
| Listar profissionais | Sim | Sim | Sim | Nao |
| Consultar auditoria | Sim | Nao | Nao | Nao |

Todo recurso de Sprint 2 em diante nasce negado e recebe matriz por
modulo/acao/campo antes de sua migration. A recepcao tera somente
financeiro operacional; indicadores gerenciais serao exclusivos do
administrador, conforme PAV-21.

## Matriz do modulo Financeiro basico (Sprint 11)

| Acao | Administrador ativo | Recepcao ativa | Dentista ativo | Inativo/sem perfil |
|---|---:|---:|---:|---:|
| Consultar pagamentos | Todos | Todos os operacionais | Somente dos proprios atendimentos | Nao |
| Registrar pagamento | Sim | Sim | Nao | Nao |
| Cancelar/estornar pagamento pago | Sim | Nao | Nao | Nao |
| Ver indicadores agregados | Sim | Nao | Nao | Nao |

`pagamentos` aceita somente `SELECT` sob RLS; `INSERT`, `UPDATE` e `DELETE`
diretos para clientes autenticados sao revogados. As RPCs validam usuario
ativo, perfil, paciente, vinculo com atendimento/orcamento e a regra de no
maximo uma referencia. Auditoria armazena somente IDs, forma e transicao de
status, nunca observacao administrativa.

## Matriz do modulo Orcamentos (Sprint 10)

| Acao | Administrador ativo | Recepcao ativa | Dentista ativo | Inativo/sem perfil |
|---|---:|---:|---:|---:|
| Listar/consultar | Todos | Todos | Somente os proprios | Nao |
| Criar rascunho | Sim | Sim | Somente com ele como responsavel | Nao |
| Editar rascunho/itens | Sim | Sim | Somente os proprios | Nao |
| Enviar/aprovar/rejeitar/convertir | Sim | Sim | Somente os proprios, conforme transicao | Nao |
| Gerar PDF | Sim | Sim | Somente os proprios | Nao |

As tabelas aceitam apenas `SELECT` sob RLS. RPCs com `SECURITY DEFINER`
possuem `search_path = ''`, validam usuario ativo, perfil, profissional e
transicao antes de qualquer gravacao. O PDF e gerado sob rota autenticada,
sem Storage, URL publica ou conteudo sensivel na auditoria.

## Matriz do modulo Pacientes (Sprint 2)

| Recurso/acao | Administrador ativo | Dentista ativo + profissional ativo | Recepcao ativa | Inativo/sem perfil |
|---|---:|---:|---:|---:|
| Listar/buscar dados administrativos | Sim | Sim | Sim | Nao |
| Criar/editar dados administrativos | Sim | Sim | Sim | Nao |
| Ler/alterar alertas clinicos atuais | Nao | Sim | Nao | Nao |
| Inativar/reativar paciente | Sim | Nao | Nao | Nao |
| Excluir fisicamente pela aplicacao | Nao | Nao | Nao | Nao |

Administrador nao recebe autorizacao clinica por inferencia. O modelo atual
tem um unico perfil e inativa `profissionais` quando o usuario deixa de ser
dentista; representar administrador + dentista e uma pendencia futura, caso
a clinica confirme a necessidade.

As escritas passam pelas RPCs `create_patient`, `update_patient`,
`update_patient_clinical_alerts` e `set_patient_active`, com autorizacao e
auditoria na mesma transacao. Escrita direta e `DELETE` estao revogados.
A UI nao consulta `paciente_alertas_clinicos` para administrador/recepcao,
e a RLS repete o bloqueio contra chamadas diretas.

## Matriz do bloco Agenda / Atendimento / Procedimentos

| Recurso/acao | Administrador ativo | Dentista ativo + profissional ativo | Recepcao ativa | Inativo/sem perfil |
|---|---:|---:|---:|---:|
| Ver agenda geral | Sim | Nao | Sim | Nao |
| Ver propria agenda | Sim | Sim | Sim | Nao |
| Criar/editar/remarcar/confirmar/cancelar/falta | Sim | Nao | Sim | Nao |
| Iniciar atendimento agendado proprio | Nao | Sim | Nao | Nao |
| Criar atendimento direto proprio | Nao | Sim | Nao | Nao |
| Ler/alterar evolucao e procedimentos proprios | Nao | Sim | Nao | Nao |
| Ler clinico de outro dentista | Nao | Nao | Nao | Nao |
| Escrita direta ou DELETE | Nao | Nao | Nao | Nao |

Agenda e dado administrativo. Evolucao e procedimentos sao segregados em
tabelas com RLS propria; consultas de administrador/recepcao retornam zero
linhas, portanto o conteudo nao chega a HTML, payload ou CSS oculto. As RPCs
clinicas derivam o profissional de `auth.uid()` e nao aceitam profissional
arbitrario. Finalizacao, auditoria e mudanca para `agendamento.atendido`
ocorrem na mesma transacao.

Auditoria nunca armazena evolucao, descricao/material/detalhes do procedimento
ou observacao administrativa. Apenas IDs, transicoes, horarios e nomes de
campos necessarios para rastreabilidade operacional.

## Matriz de Validade/Lotes/Esterilizacao (Sprint 15)

| Acao | Administrador | Recepcao | Dentista | Inativo/sem perfil |
|---|---:|---:|---:|---:|
| Consultar lotes, ciclos, pacotes e equipamentos | Sim | Sim | Sim | Nao |
| Entrada/saida operacional por lote | Sim | Sim | Nao | Nao |
| Ajuste, correcao e inativacao de lote | Sim | Nao | Nao | Nao |
| Cadastrar, editar ou inativar equipamento | Sim | Nao | Nao | Nao |
| Iniciar/finalizar ciclo e criar/usar pacote | Sim | Sim | Nao | Nao |
| Resumo agregado no Dashboard | Sim | Sim | Nao | Nao |

Novas tabelas usam RLS e nao aceitam `INSERT`, `UPDATE` ou `DELETE` direto de
`authenticated`. Mutacoes passam por RPCs `SECURITY DEFINER` com
`search_path = ''`, usuario ativo e perfil verificados. Auditoria recebe IDs,
quantidades e transicoes, nunca motivo livre, observacoes de ciclo ou secrets.

## Matriz de documentos oficiais (migration 0019)

| Ação | Admin | Recepção | Dentista autor | Outro dentista | Inativo/sem perfil |
|---|---:|---:|---:|---:|---:|
| Emitir atestado | Não | Não | Sim, com atendimento e CRO | Não | Não |
| Preparar declaração | Sim | Sim | Sim, própria | Não | Não |
| Ler CID | Não | Não | Sim, somente próprio | Não | Não |
| Emitir versão de orçamento | Todos autorizados pelo orçamento | Todos autorizados pelo orçamento | Somente próprio | Não | Não |
| DML direto | Não | Não | Não | Não | Não |

`create_official_document` resolve autoria por atendimento e repete toda a
autorização no banco. A execução de `create_document_metadata` foi revogada de
`authenticated`, fechando o bypass legado sem apagar documentos antigos.
`documento_cid` isola o dado clínico da leitura operacional. PDFs permanecem
em bucket privado; downloads usam RLS e URL assinada de 300 segundos.
