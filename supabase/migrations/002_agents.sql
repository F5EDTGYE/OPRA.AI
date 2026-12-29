alter table orders add column status text not null default 'confirmed' check (status in ('confirmed','cancelled'));
create table agent_runs (id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade, user_id uuid not null, agent text, input text not null, output text, tool_calls jsonb not null default '[]', status text not null default 'running' check (status in ('running','done','error')), created_at timestamptz not null default now());
create table approvals (id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade, requested_by uuid not null, kind text not null check (kind in ('place_order','cancel_order','adjust_stock')), payload jsonb not null, status text not null default 'pending' check (status in ('pending','approved','rejected')), decided_by uuid, decided_at timestamptz, created_at timestamptz not null default now());
create index on agent_runs (org_id, user_id, created_at desc);
create index on approvals (org_id, status);
alter table agent_runs enable row level security;
alter table approvals enable row level security;
revoke all on agent_runs, approvals from anon, authenticated;
grant select, insert on agent_runs, approvals to authenticated;
grant update (agent, output, tool_calls, status) on agent_runs to authenticated;
create policy read on agent_runs for select using (is_member(org_id) and user_id = auth.uid());
create policy add on agent_runs for insert with check (is_member(org_id) and user_id = auth.uid());
create policy finish on agent_runs for update using (is_member(org_id) and user_id = auth.uid());
create policy read on approvals for select using (is_member(org_id));
create policy add on approvals for insert with check (is_member(org_id) and requested_by = auth.uid() and status = 'pending' and decided_by is null);

create function decide_approval(p_id uuid, p_approve boolean) returns void language plpgsql security definer set search_path = public as $$
declare a approvals; o uuid;
begin
  select * into a from approvals where id = p_id for update;
  if not found or not coalesce(is_member(a.org_id), false) then raise exception 'Not allowed'; end if;
  if a.status <> 'pending' then raise exception 'Already decided'; end if;
  if p_approve is null then raise exception 'Choose approve or reject'; end if;
  if p_approve then
    if a.kind = 'place_order' then
      perform place_order(a.org_id, (a.payload->>'customer_id')::uuid, (a.payload->>'product_id')::uuid, (a.payload->>'quantity')::int);
    elsif a.kind = 'cancel_order' then
      if not exists (select 1 from organization_members where org_id = a.org_id and user_id = auth.uid() and role = 'owner') then raise exception 'Only the owner can cancel orders'; end if;
      update orders set status = 'cancelled' where id = (a.payload->>'order_id')::uuid and org_id = a.org_id and status = 'confirmed' returning id into o;
      if o is null then raise exception 'Order not found or already cancelled'; end if;
      update products p set stock = p.stock + i.qty from (select product_id, sum(quantity)::int qty from order_items where order_id = o group by product_id) i where p.id = i.product_id;
    else
      update products set stock = stock + (a.payload->>'change')::int where id = (a.payload->>'product_id')::uuid and org_id = a.org_id;
      if not found then raise exception 'Product not found'; end if;
    end if;
  end if;
  update approvals set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now() where id = p_id;
end $$;
revoke execute on function decide_approval(uuid, boolean) from public, anon;
grant execute on function decide_approval(uuid, boolean) to authenticated;
