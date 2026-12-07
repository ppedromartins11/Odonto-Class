# Modelo de Dados

## Validade, lotes e esterilizacao (Sprint 15)

`0017_validade_esterilizacao.sql` adiciona `materiais_lotes` e
`movimentacoes_lotes`. Para material controlado, `materiais_estoque` guarda o
saldo agregado e a soma dos lotes guarda o mesmo saldo fisico; RPCs com lock
atualizam os dois lados e verificam o invariante antes do commit. O saldo
disponivel exclui lotes vencidos/inativos sem apagar ou reduzir o saldo fisico.

`movimentacoes_lotes` e detalhe 1..N de `movimentacoes_estoque`, permitindo
uma futura baixa FEFO com varios lotes sem redesenho. FEFO nao e executado nesta
versao: `finalize_attendance()` falha antes de qualquer mudanca se o snapshot
clinico contiver material controlado por lote.

`equipamentos_esterilizacao`, `ciclos_esterilizacao` e
`pacotes_esterilizacao` modelam o processo operacional sem vinculo com paciente
ou prontuario. Pacotes so ficam ativos quando o ciclo termina como concluido;
ciclo reprovado/cancelado descarta os pacotes pendentes. Validade e situacao
sao derivadas com a data da clinica em `America/Cuiaba`.

`0018_esterilizacao_equipamentos_edicao.sql` adiciona somente a RPC
`update_sterilization_equipment`. Ela corrige metadados do equipamento sob
lock, inclusive quando inativo, sem alterar o status nem ciclos/pacotes. Como
os ciclos consultam o equipamento por JOIN, exibem o cadastro atual; esta
migration nao cria snapshot retroativo.

`controle_validade` permanece legado/WIP das migrations `0007/0008`, sem rota
ou escrita nova, apenas para compatibilidade historica.

## Odontograma FDI (Sprint 14)

`0016_odontograma.sql` adiciona `procedimento_dentes`, relação 0..N entre um
procedimento e os 32 códigos FDI/ISO válidos da dentição permanente. A chave
única `(procedimento_id, dente_fdi)` impede duplicidade; o campo textual
`procedimentos.dente` permanece intacto para compatibilidade histórica.

`set_procedure_teeth()` substitui a seleção de forma idempotente e atômica,
somente pelo dentista ativo responsável e enquanto o atendimento está em
andamento. Dentes não alteram `quantidade`, `valor_aplicado_centavos`, snapshot
de materiais ou consumo do estoque. Superfícies, condições, diagnóstico e
odontograma infantil permanecem fora desta versão.

## Servicos e consumo de estoque (Sprint 13)

`0015_servicos_atendimento_estoque.sql` adiciona o catalogo administrativo
`servicos`, sua composicao em `servico_materiais` e o snapshot imutavel
`procedimento_materiais_consumo`. Procedimentos de catalogo guardam o
servico, a quantidade e o valor aplicado em centavos; procedimentos antigos
de texto livre continuam validos. A composicao e copiada no registro do
procedimento e nunca e recalculada a partir do catalogo depois disso.

`finalize_attendance()` le exclusivamente esse snapshot, bloqueia materiais
em ordem deterministica e registra a saida automatica junto da finalizacao.
Qualquer saldo insuficiente ou material inativo faz a transacao inteira falhar:
atendimento, agenda, saldo, movimentacoes e auditoria nao ficam parciais.

## Estoque (Sprint 12)

`0014_estoque.sql` adiciona `materiais_estoque` e `movimentacoes_estoque`.
O primeiro guarda somente o saldo atual e dados administrativos; o segundo e
o historico append-only de entrada, saida e ajuste, incluindo saldos
anterior/posterior. A quantidade nunca e alterada diretamente pela aplicacao.

As tabelas usam RLS. Clientes autenticados recebem somente `SELECT`
autorizado; `INSERT`, `UPDATE` e `DELETE` diretos sao revogados. As RPCs
transacionais bloqueiam a linha do material antes de atualizar o saldo, para
impedir saidas concorrentes de gerar estoque negativo.

> Na verificacao daquela sprint, as migrations `0001`-`0016` estavam alinhadas
> na homologacao ficticia. A `0016` foi aplicada via CLI apos migration
> list/dry-run; o dry-run posterior confirmou o banco remoto naquela data,
> nao seu estado atual.
> As migrations `0007` e `0008` sao historicas e foram preservadas sem
> reescrita. Todas as migrations aplicadas permanecem imutaveis.

## Premissas

- Autenticacao via `auth.users` (Supabase); `public.usuarios` guarda o
  perfil de aplicacao em relacao 1:1 com `auth.users.id`.
- Perfis fixos (`administrador`, `dentista`, `recepcao`) como `ENUM`
  nesta fase.
- Nomes de tabela em portugues, snake_case.
- Tabelas ligadas a paciente usam exclusao logica; nunca `DELETE` fisico
  de prontuario (PAV-17).
- Campos de auditoria padrao: `created_at`, `updated_at`, `created_by`,
  `updated_by`.

## Tabelas implementadas no main

`usuarios`, `profissionais`, `pacientes`, `paciente_alertas_clinicos`,
`agendamentos`, `atendimentos`,
`procedimentos`, `documentos`, `retornos`, `tarefas`, `arquivos_paciente`,
`auditoria`, `orcamentos`, `orcamento_itens`, `pagamentos`, `materiais_estoque`,
`movimentacoes_estoque`, `servicos`, `servico_materiais`,
`procedimento_materiais_consumo`, `procedimento_dentes`, `materiais_lotes`,
`movimentacoes_lotes`, `equipamentos_esterilizacao`,
`ciclos_esterilizacao` e `pacotes_esterilizacao`.

`controle_validade` existe nas migrations historicas `0007` e `0008`, mas foi
classificada como legado/WIP. O modulo operacional nao consulta essa tabela.

## Orcamentos (migration 0011)

- `orcamentos`: numero sequencial interno unico, paciente, profissional,
  data, validade opcional em rascunho, observacao administrativa, status e
  total em centavos. O total e derivado exclusivamente dos itens ativos.
- `orcamento_itens`: descricao livre, quantidade, valor unitario em centavos,
  total gerado e `ativo` para remocao logica. Nao existe catalogo de
  procedimentos nesta fase.
- Status: `rascunho -> enviado -> aprovado|rejeitado`; somente aprovado pode
  virar `convertido`. Enviado cuja validade ja passou e tratado como
  `expirado` no servidor e nao pode ser aprovado. `convertido` e marcador
  comercial, sem criar atendimento, procedimento ou pagamento.
- Escrita direta e `DELETE` sao revogados para usuarios autenticados. As
  mutacoes passam pelas RPCs transacionais de criacao, edicao, itens e status.

## Pagamentos (migrations 0012 e 0013)

- `pagamentos` guarda somente valores inteiros em centavos, paciente
  obrigatorio, forma, data, status e observacao administrativa curta.
- Um pagamento referencia no maximo um de `atendimento_id` ou `orcamento_id`;
  tambem pode ficar somente vinculado ao paciente (PAV-10).
- Novos pagamentos nascem `pago`; valor, forma, data e vinculo sao imutaveis.
  Correcao operacional ocorre somente por `cancelado` ou `estornado`, ambos
  preservando o registro para historico e auditoria.
- Indices atendem a paginação/filtros por paciente e data. Indices parciais
  impedem dois pagamentos `pago` para o mesmo atendimento ou orçamento nesta
  fase sem parcelamento.
- A `0013` remove assinaturas legadas do WIP que permitiam editar pagamentos;
  nao altera migrations anteriores nem dados de producao.

## Tarefas (migrations 0009 e 0010)

- `prioridade`: enum com `baixa`, `media`, `alta` e `urgente`, obrigatoria e
  com default `media`, preservando tarefas preexistentes.
- `removida_em` e `removida_por`: remocao logica consistente por constraint;
  a policy e as queries excluem tarefas removidas da listagem normal.
- `status_tarefa`: inclui `pendente`, `em_andamento`, `concluida` e
  `cancelada`. Transicoes e autorizacao continuam exclusivamente na RPC
  `set_task_status`.
- A assinatura anterior de `create_task` foi mantida para clientes em
  transicao; ela usa o default de prioridade sem expor privilegios adicionais.

Campos principais, PK/FK, constraints e indices: ver especificacao
tecnica aprovada (secao 5.2) - reproduzidos aqui de forma resumida com
os ajustes das decisoes PAV-09 a PAV-17:

- **pacientes.documento_identificacao**: nullable, sem validacao de
  formato (PAV-09).
- **pacientes.telefone_contato**: nullable e em formato livre; uma coluna
  gerada somente com digitos apoia a busca sem alterar a apresentacao.
- **paciente_alertas_clinicos**: relacao 1:1 com `pacientes`; alergias,
  intolerancias e medicamentos em uso representam apenas o estado atual.
  O acesso e exclusivo de dentista ativo com vinculo profissional ativo.
  Administrador puro e recepcao nao recebem essas colunas.
- **pagamentos**: `atendimento_id` e `orcamento_id` nullable, com CHECK
  garantindo no maximo um dos dois preenchido (PAV-10).
- **orcamento_itens**: `descricao` texto livre + `quantidade` +
  `valor_unitario` + `valor_total`; sem FK para catalogo de
  procedimentos nesta fase (PAV-11).
- **controle_validade**: estrutura historica das migrations `0007/0008`, sem
  `jsonb` e sem relacao suficiente com estoque/ciclos. Foi preservada, mas nao
  e fonte do modulo funcional da Sprint 15.
- **agendamentos**: constraint de nao-overlap por profissional sem
  excecao de encaixe (PAV-13); a interface pode expor uma lista de
  "consultas a confirmar" para apoiar a confirmacao manual (PAV-14).
- **atendimentos.agendamento_id**: nullable - atendimento pode existir
  sem agendamento previo (PAV-15).
- **procedimentos.dente**: texto livre; convencao proposta FDI (PAV-16),
  preservado como legado. A seleção estruturada FDI usa
  `procedimento_dentes` e não tenta interpretar esse texto.
- **pacientes** e demais tabelas clinicas: sem exclusao fisica (PAV-17);
  usar `ativo=false`/status equivalente.
- **auditoria**: append-only - RLS deve impedir `UPDATE`/`DELETE` por
  qualquer perfil de aplicacao.

## Modelo implementado no bloco clinico

- `agendamentos`: paciente/profissional, `inicio`/`fim` em `timestamptz`,
  status fechado e observacao exclusivamente administrativa. Exclusion
  constraint GiST em `[inicio,fim)` bloqueia concorrencia para estados
  agendado/confirmado/atendido; cancelado e falta preservam o registro e
  liberam o intervalo.
- `atendimentos`: paciente/profissional, agendamento opcional, estado
  `em_andamento|finalizado`, evolucao sensivel e timestamps. Um agendamento
  origina no maximo um atendimento. Atendimento finalizado e imutavel.
- `procedimentos`: pertence ao atendimento; descricao, dente/regiao em texto
  livre, material, cor e detalhes opcionais. Para catalogo, referencia
  `servico_id`, quantidade e valor aplicado em centavos; o consumo fica no
  snapshot separado. So pode mudar enquanto o atendimento estiver em andamento;
  nenhuma exclusao fisica pela aplicacao.
- Indices cobrem agenda por inicio/profissional/paciente, historico de
  atendimento por paciente/profissional e procedimentos por atendimento.
- Escritas diretas e `DELETE` estao revogados. RPCs fazem autorizacao,
  validacao, auditoria e transicoes atomicas.

## ERD

```mermaid
erDiagram
    USUARIOS {
        uuid id PK
        text nome
        text email
        enum perfil
        enum status
    }
    PROFISSIONAIS {
        uuid id PK
        uuid usuario_id FK
        text registro_profissional
        enum status
    }
    PACIENTES {
        uuid id PK
        text nome
        date data_nascimento
        text documento_identificacao
        bool ativo
    }
    PACIENTE_ALERTAS_CLINICOS {
        uuid paciente_id PK,FK
        text alergias
        text intolerancias
        text medicamentos_em_uso
    }
    AGENDAMENTOS {
        uuid id PK
        uuid paciente_id FK
        uuid profissional_id FK
        timestamptz inicio
        timestamptz fim
        enum status
    }
    ATENDIMENTOS {
        uuid id PK
        uuid agendamento_id FK
        uuid paciente_id FK
        uuid profissional_id FK
        text evolucao
    }
    PROCEDIMENTOS {
        uuid id PK
        uuid atendimento_id FK
        text dente
        numeric valor
    }
    DOCUMENTOS {
        uuid id PK
        uuid paciente_id FK
        uuid atendimento_id FK
        enum tipo
        enum status
    }
    RETORNOS {
        uuid id PK
        uuid paciente_id FK
        uuid atendimento_origem_id FK
        date data_prevista
        enum status
    }
    TAREFAS {
        uuid id PK
        uuid responsavel_id FK
        uuid paciente_id FK
        enum status
    }
    PAGAMENTOS {
        uuid id PK
        uuid paciente_id FK
        uuid atendimento_id FK
        uuid orcamento_id FK
        numeric valor
        enum status
    }
    ORCAMENTOS {
        uuid id PK
        uuid paciente_id FK
        numeric valor_total
        enum status
    }
    ORCAMENTO_ITENS {
        uuid id PK
        uuid orcamento_id FK
        numeric valor_total
    }
    CONTROLE_VALIDADE {
        uuid id PK
        uuid responsavel_id FK
        enum categoria
        date validade
        jsonb detalhes
    }
    ARQUIVOS_PACIENTE {
        uuid id PK
        uuid paciente_id FK
        uuid usuario_id FK
        enum tipo
    }
    AUDITORIA {
        uuid id PK
        uuid usuario_id FK
        text entidade
        text evento
    }

    USUARIOS ||--o| PROFISSIONAIS : "pode ser"
    USUARIOS ||--o{ TAREFAS : responsavel
    USUARIOS ||--o{ AUDITORIA : gera
    USUARIOS ||--o{ ARQUIVOS_PACIENTE : "faz upload"
    USUARIOS ||--o{ CONTROLE_VALIDADE : responsavel
    PACIENTES ||--o{ AGENDAMENTOS : possui
    PACIENTES ||--o| PACIENTE_ALERTAS_CLINICOS : "alertas atuais"
    PACIENTES ||--o{ ATENDIMENTOS : possui
    PACIENTES ||--o{ DOCUMENTOS : possui
    PACIENTES ||--o{ RETORNOS : possui
    PACIENTES ||--o{ PAGAMENTOS : possui
    PACIENTES ||--o{ ORCAMENTOS : possui
    PACIENTES ||--o{ ARQUIVOS_PACIENTE : possui
    PACIENTES ||--o{ TAREFAS : "vinculo opcional"
    PROFISSIONAIS ||--o{ AGENDAMENTOS : atende
    PROFISSIONAIS ||--o{ ATENDIMENTOS : realiza
    PROFISSIONAIS ||--o{ DOCUMENTOS : emite
    AGENDAMENTOS ||--o| ATENDIMENTOS : origina
    AGENDAMENTOS ||--o{ TAREFAS : "vinculo opcional"
    ATENDIMENTOS ||--o{ PROCEDIMENTOS : contem
    ATENDIMENTOS ||--o{ DOCUMENTOS : "gera (opcional)"
    ATENDIMENTOS ||--o| RETORNOS : "origina (opcional)"
    ATENDIMENTOS ||--o{ PAGAMENTOS : "vinculo opcional"
    ORCAMENTOS ||--o{ ORCAMENTO_ITENS : contem
    ORCAMENTOS ||--o{ PAGAMENTOS : "vinculo opcional"
```

## RLS e consistencia (Sprint 1.5)

`usuarios` e `profissionais` tem RLS habilitada desde a criacao (nunca
existiu um momento em que essas tabelas ficaram sem RLS). Padrao usado:

- Funcoes `public.is_admin()` e `public.is_active_user()` (`SECURITY
  DEFINER`, `search_path = ''`) para permitir que
  policies de `usuarios` verifiquem o perfil do usuario logado sem cair
  em recursao de avaliacao de RLS (a policy nao pode consultar
  diretamente a propria tabela que ela protege).
- `usuarios`: SELECT proprio para autenticado e SELECT geral para admin.
  Sem `INSERT/UPDATE/DELETE` direto para `authenticated`; alteracao passa
  por `update_user_access()`, que protege o ultimo admin e audita.
- `profissionais`: SELECT apenas para usuario ativo. Escritas diretas de
  usuario foram revogadas; a RPC sincroniza perfil/status.
- Trigger em `auth.users` provisiona convite em uma unica transacao e
  sincroniza alteracao de e-mail. A migration recusa contas Auth
  preexistentes sem perfil para impedir saneamento silencioso.
- `auditoria`: append-only; somente admin le, usuario autenticado nao
  escreve nem altera. Indices cobrem usuario/tempo e entidade/tempo.

Ver `docs/SECURITY.md` para o racional completo.

## Estado de validacao

`0001`-`0015`, lint SQL e as suites RLS/RPC sao validados exclusivamente na
homologacao ficticia. As migrations historicas permanecem imutaveis.

## Documentos oficiais e PDFs emitidos (migration 0019)

`documentos` recebe de forma aditiva atendimento, finalidade, comparecimento,
afastamento estruturado, acompanhante, `layout_version` e `pdf_sha256`.
`profissional_id` é o autor; `created_by` é o preparador. Registros legados
continuam válidos com os novos campos nulos/default.

`documento_cid` mantém código e evidência mínima de autorização fora da linha
administrativa, com RLS exclusiva do dentista autor. `orcamento_pdf_versoes`
é append-only e guarda versão, path privado, hash, layout, tamanho e emissor.
Unique `(orcamento_id, versao)` e lock do orçamento serializam N+1.

As RPCs novas são `list_document_author_attendances`,
`create_official_document` e `register_budget_pdf_version`. DML direto é
revogado. `create_document_metadata` permanece para compatibilidade do schema,
mas sem `EXECUTE` para `authenticated`.

## Sprint 22.7 — delta aditivo (registro historico)

Esta secao descreve as migrations locais da Sprint 22.7; a situacao remota de
`0030` e `0031` exige verificacao propria antes de qualquer plano de aplicacao.

`0030_release_authorization_hardening.sql` adiciona `convites_provisionamento`
(RLS sem DML de cliente; token hash, email único normalizado, perfil, autor,
expiração e consumo), RPCs `prepare_user_invitation`, `revoke_user_invitation`
e `get_document_download_path`; endurece trigger Auth, agenda, ajuste, cancelamento
e auditoria; revoga todos overloads de `update_budget_status`.

`0031_lot_transition_consistency.sql` atualiza a implementação interna da
ativação de lotes e o estorno clínico, preservando wrapper AAL2 e invariantes.
Nenhuma alteração nas migrations 0001–0029. [Detalhes](SPRINT_22_7.md).
