-- Caisse Claire 1.1 — any business: shops, supermarkets, logistics, offices (and Maison Relais as before).
-- Run after 0001 and 0002: Dashboard → SQL Editor → paste → Run. Safe to run twice.

-- ---------- structures: business type, modules and limits ----------
alter table public.structures add column if not exists business_type text not null default 'childcare';
alter table public.structures add column if not exists modules text[] not null default array['advances'];
alter table public.structures add column if not exists cash_limit numeric(12,2) not null default 0;
alter table public.structures add column if not exists refund_limit numeric(10,2) not null default 0;
alter table public.structures add column if not exists short_tolerance numeric(10,2) not null default 0;
do $$ begin
  alter table public.structures add constraint structures_business_type_check check (business_type in ('childcare','shop','supermarket','logistics','office'));
  alter table public.structures add constraint structures_modules_check check (modules <@ array['advances','tills','stock','cod','bills']::text[] and cardinality(modules) > 0);
  alter table public.structures add constraint structures_limits_check check (cash_limit >= 0 and refund_limit >= 0 and short_tolerance >= 0 and short_tolerance <= 100);
exception when duplicate_object then null; end $$;
alter table public.structures alter column budget type numeric(12,2);

-- ---------- transactions: new movement types ----------
alter table public.transactions drop constraint if exists transactions_type_check;
alter table public.transactions add constraint transactions_type_check
  check (type in ('topup','advance','reimburse','count','sale','expense','refund','deposit','withdrawal','bill','cod','shift'));
alter table public.transactions drop constraint if exists transactions_cat_check;
alter table public.transactions add constraint transactions_cat_check
  check (cat in ('food','craft','outing','transport','hygiene','goods','supplies','cleaning','maintenance','office','fuel','postage','sales','other'));
alter table public.transactions alter column amount type numeric(12,2);
alter table public.transactions alter column counted type numeric(12,2);
alter table public.transactions alter column expected type numeric(12,2);
alter table public.transactions alter column diff type numeric(12,2);
alter table public.transactions add column if not exists shift_id uuid references public.transactions(id);
alter table public.transactions add column if not exists card numeric(12,2) check (card >= 0);
alter table public.transactions add column if not exists drops numeric(12,2) check (drops >= 0);
alter table public.transactions add column if not exists due_date date;
alter table public.transactions add column if not exists method text check (method in ('cash','bank'));
do $$ begin
  alter table public.transactions add constraint money_shape check (type not in ('sale','expense','deposit','withdrawal') or amount > 0);
  alter table public.transactions add constraint refund_shape check (type <> 'refund' or (amount > 0 and person is not null and length(coalesce(note,'')) > 0));
  alter table public.transactions add constraint bill_shape check (type <> 'bill' or (amount > 0 and length(coalesce(activity,'')) > 0 and status is not null));
  alter table public.transactions add constraint cod_shape check (type <> 'cod' or (amount > 0 and person is not null and status is not null));
  alter table public.transactions add constraint shift_shape check (type <> 'shift' or (given is not null and person is not null and length(coalesce(activity,'')) > 0 and status is not null));
exception when duplicate_object then null; end $$;
create index if not exists transactions_shift_idx on public.transactions(shift_id) where shift_id is not null;

create or replace function public.tx_before_insert() returns trigger language plpgsql as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.voided := false; new.void_reason := null; new.voided_by := null; new.voided_at := null;
  new.settled_by := null; new.settled_at := null;
  if new.type in ('advance','shift','cod','bill') then
    new.status := 'open'; new.settle_date := null; new.spent := null; new.change_returned := null; new.reimb := null; new.gap := null;
    if new.type = 'shift' then new.amount := null; new.card := null; new.drops := null; new.counted := null; new.expected := null; new.diff := null; end if;
    if new.type = 'cod' then new.counted := null; new.expected := null; new.diff := null; end if;
    if new.type = 'bill' then new.method := null; end if;
  else
    new.status := null; new.settle_date := null;
  end if;
  if new.type = 'count' then
    new.diff := round(new.counted - new.expected, 2);
    if abs(new.diff) > 0.004 and coalesce(new.note,'') = '' then raise exception 'count_needs_note'; end if;
  end if;
  if new.type = 'refund' and coalesce(new.note,'') = '' then raise exception 'refund_needs_reason'; end if;
  if new.type = 'shift' and exists (select 1 from public.transactions t where t.structure_id = new.structure_id and t.type = 'shift'
       and t.status = 'open' and not t.voided and t.activity = new.activity) then
    raise exception 'till_already_open';
  end if;
  if new.shift_id is not null then
    if new.type not in ('refund','expense','sale') then raise exception 'shift_link_not_allowed'; end if;
    if not exists (select 1 from public.transactions t where t.id = new.shift_id and t.structure_id = new.structure_id
                   and t.type = 'shift' and t.status = 'open' and not t.voided) then
      raise exception 'shift_closed';
    end if;
  end if;
  return new;
end $$;

create or replace function public.tx_before_update() returns trigger language plpgsql as $$
declare
  closing boolean := coalesce(old.status = 'open' and new.status = 'settled', false);
  tol numeric;
  outs numeric;
begin
  -- identity of an entry never changes after it is written
  if new.structure_id is distinct from old.structure_id or new.type is distinct from old.type
     or new.date is distinct from old.date or new.person is distinct from old.person
     or new.given is distinct from old.given or new.adjust is distinct from old.adjust
     or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
     or new.activity is distinct from old.activity or new.cat is distinct from old.cat
     or new.shift_id is distinct from old.shift_id or new.due_date is distinct from old.due_date then
    raise exception 'entry_is_immutable';
  end if;
  -- money is only written once: at creation, or when an open entry is closed
  if not (closing and old.type = 'shift') and new.amount is distinct from old.amount then raise exception 'entry_is_immutable'; end if;
  if not (closing and old.type in ('shift','cod'))
     and (new.counted is distinct from old.counted or new.expected is distinct from old.expected or new.diff is distinct from old.diff) then
    raise exception 'entry_is_immutable';
  end if;
  if not (closing and old.type = 'shift') and (new.card is distinct from old.card or new.drops is distinct from old.drops) then raise exception 'entry_is_immutable'; end if;
  if not (closing and old.type = 'bill') and new.method is distinct from old.method then raise exception 'entry_is_immutable'; end if;

  if old.voided and (not new.voided or new.void_reason is distinct from old.void_reason) then raise exception 'void_is_final'; end if;
  if new.voided and not old.voided then new.voided_by := auth.uid(); new.voided_at := now(); end if;

  if closing and old.type = 'advance' then
    if new.spent is null or new.settle_date is null then raise exception 'settle_needs_spent_and_date'; end if;
    if new.spent > old.given then
      new.change_returned := 0; new.reimb := round(new.spent - old.given, 2); new.gap := 0;
    else
      new.change_returned := coalesce(new.change_returned, 0); new.reimb := 0;
      new.gap := round(old.given - new.spent - new.change_returned, 2);
    end if;
    if abs(new.gap) > 0.004 and coalesce(new.note,'') = '' then raise exception 'gap_needs_note'; end if;
    new.settled_by := auth.uid(); new.settled_at := now();
  elsif closing and old.type = 'shift' then
    -- the server computes what the drawer should hold: float + cash sales − refunds/paid-outs − safe drops
    if new.amount is null or new.amount < 0 or new.counted is null or new.settle_date is null then raise exception 'close_needs_totals'; end if;
    select coalesce(sum(t.amount), 0) into outs from public.transactions t
      where t.shift_id = old.id and not t.voided and t.type in ('refund','expense');
    new.card := coalesce(new.card, 0); new.drops := coalesce(new.drops, 0);
    new.expected := round(old.given + new.amount - outs - new.drops, 2);
    new.diff := round(new.counted - new.expected, 2);
    select greatest(s.short_tolerance, 0.004) into tol from public.structures s where s.id = old.structure_id;
    if abs(new.diff) > tol and coalesce(new.note,'') = '' then raise exception 'shift_needs_note'; end if;
    new.spent := null; new.change_returned := null; new.reimb := null; new.gap := null;
    new.settled_by := auth.uid(); new.settled_at := now();
  elsif closing and old.type = 'cod' then
    if new.counted is null or new.settle_date is null then raise exception 'close_needs_totals'; end if;
    new.expected := old.amount;
    new.diff := round(new.counted - old.amount, 2);
    if abs(new.diff) > 0.004 and coalesce(new.note,'') = '' then raise exception 'cod_needs_note'; end if;
    new.settled_by := auth.uid(); new.settled_at := now();
  elsif closing and old.type = 'bill' then
    if new.method is null or new.settle_date is null then raise exception 'bill_needs_method'; end if;
    new.settled_by := auth.uid(); new.settled_at := now();
  elsif new.status is distinct from old.status or new.settle_date is distinct from old.settle_date
     or new.spent is distinct from old.spent or new.change_returned is distinct from old.change_returned
     or new.reimb is distinct from old.reimb or new.gap is distinct from old.gap
     or new.settled_by is distinct from old.settled_by or new.settled_at is distinct from old.settled_at then
    raise exception 'settlement_is_final';
  elsif new.note is distinct from old.note then
    raise exception 'note_is_final';
  end if;
  return new;
end $$;

-- ---------- stock ----------
create table if not exists public.products (
  id            uuid primary key default gen_random_uuid(),
  structure_id  uuid not null references public.structures(id) on delete restrict,
  name          text not null check (length(name) between 1 and 120),
  sku           text check (length(sku) <= 60),
  barcode       text check (length(barcode) <= 60),
  unit          text check (length(unit) <= 20),
  cost          numeric(12,3) not null default 0 check (cost >= 0),
  price         numeric(12,3) not null default 0 check (price >= 0),
  min_qty       numeric(12,3) not null default 0 check (min_qty >= 0),
  active        boolean not null default true,
  created_by    uuid not null default auth.uid(),
  created_at    timestamptz not null default now()
);
create unique index if not exists products_barcode_uq on public.products(structure_id, barcode) where barcode is not null;
create index if not exists products_structure_idx on public.products(structure_id);

create table if not exists public.stock_moves (
  id            uuid primary key default gen_random_uuid(),
  structure_id  uuid not null references public.structures(id) on delete restrict,
  product_id    uuid not null references public.products(id) on delete restrict,
  date          date not null,
  kind          text not null check (kind in ('in','out','count')),
  reason        text check (reason in ('received','sale','waste','damaged','expired','theft','use','transfer','return')),
  qty           numeric(12,3) not null check (qty >= 0),
  invoiced_qty  numeric(12,3) check (invoiced_qty >= 0),
  unit_cost     numeric(12,3) check (unit_cost >= 0),
  expiry        date,
  supplier      text check (length(supplier) <= 120),
  receipt_no    text check (length(receipt_no) <= 60),
  person        text check (person ~ '^[A-Z0-9À-Ý._-]{1,8}$'),
  counted       numeric(12,3) check (counted >= 0),
  expected      numeric(12,3),
  diff          numeric(12,3),
  note          text check (length(note) <= 500),
  voided        boolean not null default false,
  void_reason   text check (length(void_reason) <= 300),
  voided_by     uuid,
  voided_at     timestamptz,
  created_by    uuid not null default auth.uid(),
  created_at    timestamptz not null default now(),
  constraint move_shape check ((kind = 'count' and counted is not null) or (kind <> 'count' and qty > 0)),
  constraint out_needs_reason check (kind <> 'out' or reason is not null),
  constraint move_void_needs_reason check (not voided or length(coalesce(void_reason,'')) > 0)
);
create index if not exists stock_moves_product_idx on public.stock_moves(product_id, date);

create or replace function public.product_qty(p uuid) returns numeric language sql stable as $$
  select coalesce(sum(case kind when 'in' then qty when 'out' then -qty else coalesce(diff,0) end), 0)
  from public.stock_moves where product_id = p and not voided;
$$;

create or replace function public.mv_before() returns trigger language plpgsql as $$
declare onhand numeric; ps uuid;
begin
  if tg_op = 'INSERT' then
    -- one product at a time, so two phones cannot take the same last item
    select structure_id into ps from public.products where id = new.product_id for update;
    if ps is null or ps <> new.structure_id then raise exception 'product_not_found'; end if;
    new.created_by := auth.uid(); new.created_at := now();
    new.voided := false; new.void_reason := null; new.voided_by := null; new.voided_at := null;
    onhand := public.product_qty(new.product_id);
    if new.kind = 'in' then
      new.reason := 'received'; new.invoiced_qty := coalesce(new.invoiced_qty, new.qty); new.counted := null; new.expected := null; new.diff := null;
    elsif new.kind = 'out' then
      if new.qty > onhand + 0.0005 then raise exception 'not_enough_stock'; end if;
      new.counted := null; new.expected := null; new.diff := null; new.invoiced_qty := null; new.expiry := null;
    else
      new.expected := onhand; new.diff := round(new.counted - onhand, 3); new.qty := new.counted; new.reason := null;
    end if;
    return new;
  end if;
  if (to_jsonb(new) - array['voided','void_reason','voided_by','voided_at']) is distinct from (to_jsonb(old) - array['voided','void_reason','voided_by','voided_at']) then
    raise exception 'move_is_immutable';
  end if;
  if old.voided and (not new.voided or new.void_reason is distinct from old.void_reason) then raise exception 'void_is_final'; end if;
  if new.voided and not old.voided then new.voided_by := auth.uid(); new.voided_at := now(); end if;
  return new;
end $$;
drop trigger if exists mv_b on public.stock_moves;
create trigger mv_b before insert or update on public.stock_moves for each row execute function public.mv_before();

create or replace function public.pr_before() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.created_by := auth.uid(); new.created_at := now(); return new; end if;
  if new.structure_id is distinct from old.structure_id or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then
    raise exception 'product_owner_is_immutable';
  end if;
  return new;
end $$;
drop trigger if exists pr_b on public.products;
create trigger pr_b before insert or update on public.products for each row execute function public.pr_before();

alter table public.products    enable row level security;
alter table public.stock_moves enable row level security;
drop policy if exists p_read on public.products;
create policy p_read on public.products for select to authenticated using (public.has_role(structure_id, array['admin','contributor','viewer']));
drop policy if exists p_ins on public.products;
create policy p_ins on public.products for insert to authenticated with check (public.has_role(structure_id, array['admin','contributor']));
drop policy if exists p_upd on public.products;
create policy p_upd on public.products for update to authenticated using (public.has_role(structure_id, array['admin','contributor'])) with check (public.has_role(structure_id, array['admin','contributor']));
drop policy if exists sm_read on public.stock_moves;
create policy sm_read on public.stock_moves for select to authenticated using (public.has_role(structure_id, array['admin','contributor','viewer']));
drop policy if exists sm_ins on public.stock_moves;
create policy sm_ins on public.stock_moves for insert to authenticated with check (public.has_role(structure_id, array['admin','contributor']));
drop policy if exists sm_upd on public.stock_moves;
create policy sm_upd on public.stock_moves for update to authenticated using (public.has_role(structure_id, array['admin','contributor'])) with check (public.has_role(structure_id, array['admin','contributor']));
-- no delete policies: products are deactivated, moves are voided with a reason

grant select, insert, update on public.products, public.stock_moves to authenticated;
grant execute on function public.product_qty(uuid) to authenticated;

-- ---------- create a structure of a given type ----------
create or replace function public.create_structure_typed(p_name text, p_type text)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid; t text := coalesce(nullif(p_type,''), 'childcare');
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  insert into public.structures(name, created_by, business_type, modules, budget, cap, cash_limit, refund_limit, short_tolerance)
  values (trim(p_name), auth.uid(), t,
    case t when 'childcare' then array['advances'] when 'logistics' then array['cod','stock','bills','advances'] when 'office' then array['bills','advances'] else array['tills','stock','bills','advances'] end,
    case t when 'childcare' then 600 when 'shop' then 1500 when 'supermarket' then 5000 when 'logistics' then 2000 else 800 end,
    case t when 'childcare' then 150 when 'supermarket' then 300 when 'logistics' then 250 when 'shop' then 200 else 150 end,
    case t when 'childcare' then 0 when 'shop' then 1500 when 'supermarket' then 3000 when 'logistics' then 2000 else 1000 end,
    case t when 'shop' then 50 when 'supermarket' then 80 else 0 end,
    case t when 'shop' then 2 when 'supermarket' then 5 when 'logistics' then 2 else 0 end)
  returning id into sid;
  insert into public.members(structure_id, user_id, role) values (sid, auth.uid(), 'admin');
  return sid;
end $$;
grant execute on function public.create_structure_typed(text, text) to authenticated;
revoke execute on function public.create_structure_typed(text, text) from anon;
