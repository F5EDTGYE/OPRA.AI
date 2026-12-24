create table organizations (id uuid primary key default gen_random_uuid(), name text not null check (length(trim(name)) > 0), created_at timestamptz not null default now());
create table organization_members (org_id uuid not null references organizations on delete cascade, user_id uuid not null references auth.users on delete cascade, role text not null default 'owner' check (role in ('owner','member')), primary key (org_id, user_id));
create table customers (id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade, name text not null, phone text, created_at timestamptz not null default now(), unique (id, org_id));
create table products (id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade, name text not null, price_cents integer not null check (price_cents >= 0), stock integer not null default 0 check (stock >= 0), created_at timestamptz not null default now(), unique (id, org_id));
create table orders (id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade, customer_id uuid not null, total_cents bigint not null, created_at timestamptz not null default now(), unique (id, org_id), foreign key (customer_id, org_id) references customers (id, org_id));
create table order_items (id uuid primary key default gen_random_uuid(), org_id uuid not null, order_id uuid not null, product_id uuid not null, quantity integer not null check (quantity > 0), unit_price_cents integer not null, foreign key (order_id, org_id) references orders (id, org_id) on delete cascade, foreign key (product_id, org_id) references products (id, org_id));
create table inventory_movements (id uuid primary key default gen_random_uuid(), org_id uuid not null references organizations on delete cascade, product_id uuid not null references products on delete cascade, change integer not null, created_at timestamptz not null default now());
create index on organization_members (user_id);
create index on customers (org_id); create index on products (org_id); create index on orders (org_id);
create index on order_items (order_id); create index on inventory_movements (org_id);

create function is_member(o uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from organization_members where org_id = o and user_id = auth.uid()) $$;

create function create_org(org_name text) returns uuid language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into organizations (name) values (org_name) returning id into new_id;
  insert into organization_members (org_id, user_id) values (new_id, auth.uid());
  return new_id;
end $$;

create function place_order(p_org uuid, p_customer uuid, p_product uuid, p_qty integer) returns uuid language plpgsql security definer set search_path = public as $$
declare price integer; new_id uuid;
begin
  if not coalesce(is_member(p_org), false) then raise exception 'Not allowed'; end if;
  if p_qty is null or p_qty < 1 then raise exception 'Quantity must be at least 1'; end if;
  update products set stock = stock - p_qty where id = p_product and org_id = p_org and stock >= p_qty returning price_cents into price;
  if not found then raise exception 'Not enough stock'; end if;
  insert into orders (org_id, customer_id, total_cents) values (p_org, p_customer, price::bigint * p_qty) returning id into new_id;
  insert into order_items (org_id, order_id, product_id, quantity, unit_price_cents) values (p_org, new_id, p_product, p_qty, price);
  return new_id;
end $$;

create function log_stock() returns trigger language plpgsql security definer set search_path = public as $$
declare diff integer := new.stock;
begin
  if tg_op = 'UPDATE' then diff := new.stock - old.stock; end if;
  if diff <> 0 then insert into inventory_movements (org_id, product_id, change) values (new.org_id, new.id, diff); end if;
  return new;
end $$;
create trigger products_stock after insert or update of stock on products for each row execute function log_stock();

do $$ declare t text; begin
  foreach t in array array['organizations','organization_members','customers','products','orders','order_items','inventory_movements'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('grant select on %I to authenticated', t);
  end loop;
end $$;
create policy read on organizations for select using (is_member(id));
create policy read on organization_members for select using (is_member(org_id));
create policy read on orders for select using (is_member(org_id));
create policy read on order_items for select using (is_member(org_id));
create policy read on inventory_movements for select using (is_member(org_id));
create policy members on customers for all using (is_member(org_id)) with check (is_member(org_id));
create policy members on products for all using (is_member(org_id)) with check (is_member(org_id));
grant insert, update on customers, products to authenticated;

revoke execute on function create_org(text), place_order(uuid,uuid,uuid,integer) from public, anon;
grant execute on function create_org(text), place_order(uuid,uuid,uuid,integer) to authenticated;
