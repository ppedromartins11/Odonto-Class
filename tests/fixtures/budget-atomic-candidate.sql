-- CANDIDATE ONLY. Executed exclusively in an empty disposable local database.
-- Not a migration; no application calls this RPC yet.
begin;
create or replace function public.update_budget(p_orcamento_id uuid,p_paciente_id uuid,p_profissional_id uuid,p_validade_em date,p_observacao_administrativa text default null)
returns public.orcamentos language plpgsql security definer set search_path = '' as $$
declare v_actor uuid:=auth.uid(); v_before public.orcamentos%rowtype; v_result public.orcamentos%rowtype;
begin
  select * into v_before from public.orcamentos where id=p_orcamento_id for update;
  if not found then raise exception 'Orcamento nao encontrado.' using errcode='P0002'; end if;
  if not public.can_manage_budgets() and not public.can_access_own_budget(p_orcamento_id) then raise exception 'Acesso negado.' using errcode='42501'; end if;
  if not public.is_active_user() or (not public.can_manage_budgets() and p_profissional_id is distinct from public.current_professional_id()) then raise exception 'Acesso negado.' using errcode='42501'; end if;
  if v_before.status <> 'rascunho' then raise exception 'Somente rascunhos podem ser editados.' using errcode='23514'; end if;
  if not exists(select 1 from public.pacientes where id=p_paciente_id and ativo) then raise exception 'Paciente invalido.' using errcode='23514'; end if;
  if not exists(select 1 from public.profissionais p join public.usuarios u on u.id=p.usuario_id where p.id=p_profissional_id and p.status='ativo' and u.status='ativo' and u.perfil='dentista') then raise exception 'Profissional invalido.' using errcode='23514'; end if;
  update public.orcamentos set paciente_id=p_paciente_id,profissional_id=p_profissional_id,validade_em=p_validade_em,observacao_administrativa=nullif(btrim(p_observacao_administrativa),''),updated_by=v_actor where id=p_orcamento_id returning * into v_result;
  insert into public.auditoria(usuario_id,evento,entidade,entidade_id,dados) values(v_actor,'orcamento_atualizado','orcamentos',v_result.id,jsonb_build_object('campos_alterados',jsonb_build_array('paciente_id','profissional_id','validade_em','observacao_administrativa')));
  return v_result;
end; $$;
create or replace function public.update_budget_item(p_item_id uuid,p_descricao text,p_quantidade integer,p_valor_unitario_centavos integer)
returns public.orcamento_itens language plpgsql security definer set search_path = '' as $$
declare v_actor uuid:=auth.uid(); v_item public.orcamento_itens%rowtype; v_budget public.orcamentos%rowtype;
begin
  select * into v_item from public.orcamento_itens where id=p_item_id;
  if not found then raise exception 'Item nao encontrado.' using errcode='P0002'; end if;
  select * into v_budget from public.orcamentos where id=v_item.orcamento_id for update;
  if not found then raise exception 'Orcamento nao encontrado.' using errcode='P0002'; end if;
  select * into v_item from public.orcamento_itens where id=p_item_id and orcamento_id=v_budget.id for update;
  if not found or not v_item.ativo then raise exception 'Item nao encontrado.' using errcode='P0002'; end if;
  if not public.can_manage_budgets() and not public.can_access_own_budget(v_budget.id) then raise exception 'Acesso negado.' using errcode='42501'; end if;
  if v_budget.status <> 'rascunho' then raise exception 'Somente rascunhos podem ser editados.' using errcode='23514'; end if;
  update public.orcamento_itens set descricao=btrim(coalesce(p_descricao,'')),quantidade=p_quantidade,valor_unitario_centavos=p_valor_unitario_centavos,updated_by=v_actor where id=v_item.id returning * into v_item;
  perform public.refresh_budget_total(v_budget.id); insert into public.auditoria(usuario_id,evento,entidade,entidade_id,dados) values(v_actor,'orcamento_item_atualizado','orcamento_itens',v_item.id,jsonb_build_object('orcamento_id',v_budget.id,'campos_alterados',jsonb_build_array('descricao','quantidade','valor_unitario_centavos'))); return v_item;
end; $$;

create or replace function public.remove_budget_item(p_item_id uuid)
returns public.orcamento_itens language plpgsql security definer set search_path = '' as $$
declare v_actor uuid:=auth.uid(); v_item public.orcamento_itens%rowtype; v_budget public.orcamentos%rowtype;
begin
  select * into v_item from public.orcamento_itens where id=p_item_id;
  if not found then raise exception 'Item nao encontrado.' using errcode='P0002'; end if;
  select * into v_budget from public.orcamentos where id=v_item.orcamento_id for update;
  if not found then raise exception 'Orcamento nao encontrado.' using errcode='P0002'; end if;
  select * into v_item from public.orcamento_itens where id=p_item_id and orcamento_id=v_budget.id for update;
  if not found or not v_item.ativo then raise exception 'Item nao encontrado.' using errcode='P0002'; end if;
  if not public.can_manage_budgets() and not public.can_access_own_budget(v_budget.id) then raise exception 'Acesso negado.' using errcode='42501'; end if;
  if v_budget.status <> 'rascunho' then raise exception 'Somente rascunhos podem ser editados.' using errcode='23514'; end if;
  update public.orcamento_itens set ativo=false,updated_by=v_actor where id=v_item.id returning * into v_item; perform public.refresh_budget_total(v_budget.id);
  insert into public.auditoria(usuario_id,evento,entidade,entidade_id,dados) values(v_actor,'orcamento_item_removido','orcamento_itens',v_item.id,jsonb_build_object('orcamento_id',v_budget.id)); return v_item;
end; $$;

create schema budget_atomic_lab_private;
revoke all on schema budget_atomic_lab_private from public, anon, authenticated, service_role;
create table budget_atomic_lab_private.requests (
  actor_id uuid not null,
  request_id uuid not null,
  payload_hash bytea not null,
  budget_id uuid,
  primary key(actor_id, request_id)
);
alter table budget_atomic_lab_private.requests enable row level security;
revoke all on table budget_atomic_lab_private.requests from public, anon, authenticated, service_role;

create function public.save_budget_atomic(
  p_request_id uuid,
  p_orcamento_id uuid,
  p_expected_updated_at timestamptz,
  p_paciente_id uuid,
  p_profissional_id uuid,
  p_validade_em date,
  p_observacao_administrativa text,
  p_itens jsonb,
  p_status public.status_orcamento
) returns uuid language plpgsql security definer set search_path = '' as $function$
declare
  v_actor uuid := auth.uid();
  v_budget public.orcamentos%rowtype;
  v_request budget_atomic_lab_private.requests%rowtype;
  v_hash bytea;
  v_row jsonb;
  v_id uuid;
  v_seen uuid[] := array[]::uuid[];
  v_removed boolean;
  v_qty numeric;
  v_cents numeric;
  v_total numeric := 0;
  v_active int := 0;
begin
  if v_actor is null or not coalesce(public.is_active_user(), false)
     or not (coalesce(public.can_manage_budgets(), false) or coalesce(public.is_active_dentist(), false)) then
    raise exception 'Acesso negado.' using errcode='42501';
  end if;
  if not public.can_manage_budgets() and p_profissional_id is distinct from public.current_professional_id() then
    raise exception 'Acesso negado.' using errcode='42501';
  end if;
  if p_request_id is null or p_status is null or p_status not in ('rascunho','enviado') then
    raise exception 'Solicitacao invalida.' using errcode='23514';
  end if;
  if (p_orcamento_id is null) <> (p_expected_updated_at is null) then
    raise exception 'Versao obrigatoria para edicao.' using errcode='23514';
  end if;
  if p_status='enviado' and p_validade_em is null then raise exception 'Validade obrigatoria.' using errcode='23514'; end if;
  if coalesce(jsonb_typeof(p_itens),'null') <> 'array' then raise exception 'Lista invalida.' using errcode='23514'; end if;
  if jsonb_array_length(p_itens) not between 1 and 100 then raise exception 'Lista invalida.' using errcode='23514'; end if;
  if octet_length(p_itens::text) > 200000 then raise exception 'Lista muito extensa.' using errcode='23514'; end if;

  v_hash := extensions.digest(convert_to(jsonb_build_object('id',p_orcamento_id,'version',p_expected_updated_at,'patient',p_paciente_id,'professional',p_profissional_id,'validity',p_validade_em,'observation',p_observacao_administrativa,'items',p_itens,'status',p_status)::text,'UTF8'),'sha256');
  insert into budget_atomic_lab_private.requests(actor_id,request_id,payload_hash)
    values(v_actor,p_request_id,v_hash) on conflict(actor_id,request_id) do nothing;
  select * into strict v_request from budget_atomic_lab_private.requests where actor_id=v_actor and request_id=p_request_id for update;
  if v_request.payload_hash is distinct from v_hash then raise exception 'Solicitacao reutilizada com dados diferentes.' using errcode='23514'; end if;
  if v_request.budget_id is not null then
    if not exists(select 1 from public.orcamentos where id=v_request.budget_id)
       or not (public.can_manage_budgets() or public.can_access_own_budget(v_request.budget_id)) then raise exception 'Acesso negado.' using errcode='42501'; end if;
    return v_request.budget_id;
  end if;

  if p_orcamento_id is not null then
    if not (public.can_manage_budgets() or public.can_access_own_budget(p_orcamento_id)) then raise exception 'Acesso negado.' using errcode='42501'; end if;
    select * into v_budget from public.orcamentos where id=p_orcamento_id for update;
    if not found or not (public.can_manage_budgets() or public.can_access_own_budget(p_orcamento_id)) then raise exception 'Acesso negado.' using errcode='42501'; end if;
    if v_budget.status <> 'rascunho' or v_budget.updated_at is distinct from p_expected_updated_at then
      raise exception 'Orcamento alterado. Recarregue antes de salvar.' using errcode='40001';
    end if;
  end if;

  for v_row in select value from jsonb_array_elements(p_itens) loop
    if jsonb_typeof(v_row) <> 'object' then raise exception 'Item invalido.' using errcode='23514'; end if;
    if v_row ? 'id' and jsonb_typeof(v_row->'id') <> 'string' then raise exception 'ID invalido.' using errcode='23514'; end if;
    v_id := (v_row->>'id')::uuid;
    if v_row ? 'removed' and jsonb_typeof(v_row->'removed') <> 'boolean' then raise exception 'Remocao invalida.' using errcode='23514'; end if;
    v_removed := coalesce((v_row->>'removed')::boolean,false);
    if v_id is not null then
      if v_id=any(v_seen) or p_orcamento_id is null or not exists(select 1 from public.orcamento_itens where id=v_id and orcamento_id=p_orcamento_id and ativo) then
        raise exception 'Item repetido ou nao pertence ao orcamento.' using errcode='23514';
      end if;
      v_seen := array_append(v_seen,v_id);
    end if;
    if v_removed then continue; end if;
    if coalesce(jsonb_typeof(v_row->'descricao'),'null') <> 'string'
      or char_length(btrim(v_row->>'descricao')) not between 2 and 300
      or coalesce(jsonb_typeof(v_row->'quantidade'),'null') <> 'number'
      or coalesce(jsonb_typeof(v_row->'valorUnitarioCentavos'),'null') <> 'number'
      or coalesce(v_row->>'quantidade','') !~ '^[0-9]+$'
      or coalesce(v_row->>'valorUnitarioCentavos','') !~ '^[0-9]+$' then
      raise exception 'Campos do item invalidos.' using errcode='23514';
    end if;
    v_qty := (v_row->>'quantidade')::numeric;
    v_cents := (v_row->>'valorUnitarioCentavos')::numeric;
    if v_qty not between 1 and 999 or v_cents not between 0 and 100000000 then raise exception 'Quantidade ou valor invalido.' using errcode='23514'; end if;
    v_total := v_total + v_qty*v_cents;
    v_active := v_active+1;
    if v_total > 2147483647 then raise exception 'Total excede limite de armazenamento.' using errcode='23514'; end if;
  end loop;
  if v_active=0 then raise exception 'Inclua item ativo.' using errcode='23514'; end if;
  if p_orcamento_id is not null and exists(select 1 from public.orcamento_itens where orcamento_id=p_orcamento_id and ativo and not (id=any(v_seen))) then
    raise exception 'Lista de itens desatualizada.' using errcode='40001';
  end if;

  if p_orcamento_id is null then
    v_budget := public.create_budget(p_paciente_id,p_profissional_id,p_validade_em,p_observacao_administrativa);
  else
    v_budget := public.update_budget(p_orcamento_id,p_paciente_id,p_profissional_id,p_validade_em,p_observacao_administrativa);
  end if;

  -- Removals and reductions before additions: avoid transient aggregate overflow.
  for v_row in select value from jsonb_array_elements(p_itens) where coalesce((value->>'removed')::boolean,false) and value ? 'id' loop
    perform public.remove_budget_item((v_row->>'id')::uuid);
  end loop;
  for v_row in
    select j.value from jsonb_array_elements(p_itens) j(value)
      join public.orcamento_itens i on i.id=(j.value->>'id')::uuid
      where not coalesce((j.value->>'removed')::boolean,false)
      order by ((j.value->>'quantidade')::numeric*(j.value->>'valorUnitarioCentavos')::numeric-i.total_centavos),i.id
  loop
    perform public.update_budget_item((v_row->>'id')::uuid,btrim(v_row->>'descricao'),(v_row->>'quantidade')::integer,(v_row->>'valorUnitarioCentavos')::integer);
  end loop;
  for v_row in select value from jsonb_array_elements(p_itens) where not coalesce((value->>'removed')::boolean,false) and not (value ? 'id') loop
    perform public.add_budget_item(v_budget.id,btrim(v_row->>'descricao'),(v_row->>'quantidade')::integer,(v_row->>'valorUnitarioCentavos')::integer);
  end loop;
  if p_status='enviado' then perform public.set_budget_status(v_budget.id,'enviado'); end if;
  update budget_atomic_lab_private.requests set budget_id=v_budget.id where actor_id=v_actor and request_id=p_request_id;
  return v_budget.id;
end;
$function$;
revoke all on function public.save_budget_atomic(uuid,uuid,timestamptz,uuid,uuid,date,text,jsonb,public.status_orcamento) from public,anon,authenticated,service_role;
grant execute on function public.save_budget_atomic(uuid,uuid,timestamptz,uuid,uuid,date,text,jsonb,public.status_orcamento) to authenticated;
commit;
