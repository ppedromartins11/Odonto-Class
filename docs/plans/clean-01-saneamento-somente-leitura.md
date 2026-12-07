# CLEAN-01 — plano somente leitura para saneamento operacional

Este é um plano para uma etapa futura. Nenhuma consulta remota, escrita, seed,
cleanup ou remoção de dados foi executada na CLEAN-01. A análise deve usar uma
identidade de leitura adequada e relatórios com contagens e identificadores
internos protegidos, sem nomes, dados clínicos, arquivos, URLs assinadas,
credenciais ou conteúdo de auditoria em texto aberto.

## Pré-condições de qualquer inventário

1. Confirmar administrativamente o projeto e seu vínculo de Production, o
   responsável, a finalidade da consulta e o estado efetivo das migrations.
   Consultar o catálogo real; a presença dos SQL locais não comprova aplicação.
2. Definir janela, escopo de leitura e destino restrito do relatório. Registrar
   versão do schema, horário e método para que as contagens sejam reproduzíveis.
   Executar o inventário SQL em transação `READ ONLY` com snapshot consistente
   (`REPEATABLE READ`, quando disponível), com timeout e limites de volume;
   obter metadados de Auth e Storage apenas por operações de leitura autorizadas.
3. Suspender a investigação se não houver isolamento de credenciais, se a
   identidade permitir mutação inesperada ou se os relatórios puderem expor
   informações de pacientes.

## Inventário e classificação

1. Contar, por tabela e por período, os registros de pacientes, agenda,
   atendimentos, procedimentos, retornos, tarefas, documentos, arquivos,
   orçamentos, recebíveis, parcelas, pagamentos, materiais, lotes,
   movimentações, usuários e auditoria. Levantar Auth e Storage apenas como
   metadados autorizados; não baixar conteúdo.
2. Montar o grafo de FKs e ligações de Storage a partir do catálogo **remoto**.
   Conferir também referências indiretas e trilhas de auditoria. As migrations
   locais mostram, por exemplo, pagamentos e recebíveis ligados a pacientes,
   atendimentos e orçamentos; retornos ligados a atendimento/agendamento;
   documentos e arquivos ligados a pacientes; autorias ligadas a usuários.
3. Para cada possível registro de teste, registrar prova de origem: execução de
   QA identificada, operador responsável, janela, cadeia de criação e vínculos
   posteriores. Prefixo `QA`, data antiga ou aparência fictícia são apenas
   pistas. Origem desconhecida fica **não classificada**.
4. Cruzar a prova de origem com uso real: atendimento, documentação assinada,
   pagamento, saldo de estoque, agenda futura, Auth ativo, objeto privado e
   auditoria. Qualquer uso real ou mistura torna a raiz e seus dependentes
   sujeitos a revisão humana individual.
5. Classificar cada raiz como `fictício comprovado`, `real`, `misto` ou
   `indeterminado`, com responsável e evidência. Não derivar a classificação
   dos dependentes automaticamente da raiz.

## Retenção, integridade e recuperação

- Responsáveis clínico, financeiro, jurídico/privacidade e segurança definem
  retenção aplicável a prontuários, documentos, comprovantes e auditoria antes
  de qualquer proposta de exclusão. Se houver dúvida, preservar.
- Verificar obrigações de integridade: FKs `ON DELETE RESTRICT`, saldos e lotes,
  parcelas/pagamentos, versões de PDF, referências de Storage, Auth/MFA e
  eventos de auditoria. Não limpar Auth ou Storage antes de resolver vínculos.
- Planejar backup verificável de banco **e** Storage privado em destino
  criptografado independente, com restauração ensaiada em ambiente isolado.
  Cópias feitas em momentos diferentes exigem reconciliação; definir ponto
  lógico de corte e plano de reversão antes da janela.

## Proposta para eventual fase de execução

Produzir uma lista fechada de candidatos e dependências com decisão individual,
um dry run de impacto e plano de retenção. Validar o procedimento primeiro num
ambiente isolado com dados fictícios ou sanitizados e testes de autorização,
integridade e falha parcial. Solicitar revisão independente de segurança e
aprovação específica para cada operação remota. Interromper diante de vínculo
real, classificação indeterminada ou divergência entre inventário e execução.
Não usar reset geral de Production nem cleanup baseado apenas em nomes/datas.

## Entregas da etapa de leitura

- Mapa de ambiente e versões aplicadas, contagens e grafo de dependências.
- Matriz de proveniência/ownership com evidência e classificação por registro.
- Parecer de retenção, backup/restauração e riscos de integridade.
- Proposta de execução separada, ou conclusão de que nenhum registro pode ser
  removido com segurança. O inventário por si só não autoriza exclusão.
