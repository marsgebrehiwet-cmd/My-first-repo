-- Caisse Claire — database schema, permissions (RLS) and audit rules.
-- Run once in Supabase: Dashboard → SQL Editor → paste → Run.
-- Region: create the project in an EU region (e.g. Frankfurt) for GDPR.

create extension if not exists pgcrypto;

-- ---------- tables ----------
create table if not exists public.structures (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 120),
  stale_days  int  not null default 7   check (stale_days between 1 and 90),
  budget      numeric(10,2) not null default 600 check (budget >= 0),
  cap         numeric(10,2) not null default 150 check (cap >= 0),
  created_at  timestamptz not null default now(),
  created_by  uuid not null default auth.uid()
);

create table if not exists public.members (
  structure_id uuid not null references public.structures(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  role         text not null check (role in ('admin','contributor','viewer')),
  created_at   timestamptz not null default now(),
  primary key (structure_id, user_id)
);

create table if not exists public.invites (
  id           uuid primary key default gen_random_uuid(),
  structure_id uuid not null references public.structures(id) on delete cascade,
  email        text not null check (email = lower(email) and position('@' in email) > 1),
  role         text not null check (role in ('admin','contributor','viewer')),
  created_by   uuid not null default auth.uid(),
  created_at   timestamptz not null default now(),
  accepted_at  timestamptz,
  unique (structure_id, email)
);

create table if not exists public.profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  lang    text not null default 'fr' check (lang in ('fr','lb','de','en'))
);

-- Educator CODE only (initials or ED-04), never a full name: GDPR data minimisation.
create table if not exists public.transactions (
  id            uuid primary key default gen_random_uuid(),
  structure_id  uuid not null references public.structures(id) on delete restrict,
  type          text not null check (type in ('topup','advance','reimburse','count')),
  date          date not null,
  person        text check (person ~ '^[A-Z0-9À-Ý._-]{1,8}$'),
  activity      text check (length(activity) <= 200),
  cat           text check (cat in ('food','craft','outing','transport','hygiene','other')),
  amount        numeric(10,2) check (amount >= 0),
  given         numeric(10,2) check (given > 0),
  status        text check (status in ('open','settled')),
  settle_date   date,
  spent         numeric(10,2) check (spent >= 0),
  change_returned numeric(10,2) check (change_returned >= 0),
  reimb         numeric(10,2) check (reimb >= 0),
  gap           numeric(10,2),
  counted       numeric(10,2) check (counted >= 0),
  expected      numeric(10,2),
  diff          numeric(10,2),
  adjust        boolean not null default false,
  receipt_no    text check (length(receipt_no) <= 60),
  receipt_id    uuid,
  note          text check (length(note) <= 500),
  voided        boolean not null default false,
  void_reason   text check (length(void_reason) <= 300),
  voided_by     uuid,
  voided_at     timestamptz,
  created_by    uuid not null default auth.uid(),
  created_at    timestamptz not null default now(),
  settled_by    uuid,
  settled_at    timestamptz,
  constraint advance_shape check (type <> 'advance'   or (given is not null and person is not null and status is not null)),
  constraint reimb_shape   check (type <> 'reimburse' or (amount > 0 and person is not null)),
  constraint topup_shape   check (type <> 'topup'     or amount > 0),
  constraint count_shape   check (type <> 'count'     or (counted is not null and expected is not null and diff is not null)),
  constraint void_needs_reason check (not voided or length(coalesce(void_reason,'')) > 0)
);
create index if not exists transactions_structure_idx on public.transactions(structure_id, date);

create table if not exists public.receipts (
  id            uuid primary key default gen_random_uuid(),
  structure_id  uuid not null references public.structures(id) on delete restrict,
  storage_path  text not null unique,
  content_type  text not null check (content_type in ('image/jpeg','image/png','application/pdf')),
  name          text check (length(name) <= 120),
  person        text check (person ~ '^[A-Z0-9À-Ý._-]{1,8}$'),
  date          date,
  total         numeric(10,2),
  vendor        text check (length(vendor) <= 120),
  receipt_no    text check (length(receipt_no) <= 60),
  items         jsonb not null default '[]'::jsonb,
  ai_read       boolean not null default false,
  linked_tx     uuid references public.transactions(id),
  voided        boolean not null default false,
  voided_by     uuid,
  voided_at     timestamptz,
  uploaded_by   uuid not null default auth.uid(),
  uploaded_at   timestamptz not null default now(),
  constraint path_in_structure check (split_part(storage_path, '/', 1) = structure_id::text)
);
create index if not exists receipts_structure_idx on public.receipts(structure_id);

do $$ begin
  alter table public.transactions add constraint transactions_receipt_fk foreign key (receipt_id) references public.receipts(id);
exception when duplicate_object then null; end $$;

-- ---------- role helper ----------
create or replace function public.has_role(sid uuid, roles text[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m
                 where m.structure_id = sid and m.user_id = auth.uid() and m.role = any(roles));
$$;

-- ---------- audit rules (server is the source of truth) ----------
create or replace function public.tx_before_insert() returns trigger language plpgsql as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  new.voided := false; new.void_reason := null; new.voided_by := null; new.voided_at := null;
  new.settled_by := null; new.settled_at := null;
  if new.type = 'advance' then
    new.status := 'open'; new.settle_date := null; new.spent := null; new.change_returned := null; new.reimb := null; new.gap := null;
  end if;
  if new.type = 'count' then
    new.diff := round(new.counted - new.expected, 2);
    if abs(new.diff) > 0.004 and coalesce(new.note,'') = '' then
      raise exception 'count_needs_note';
    end if;
  end if;
  return new;
end $$;

create or replace function public.tx_before_update() returns trigger language plpgsql as $$
begin
  -- identity and money of an entry never change after it is written
  if new.structure_id is distinct from old.structure_id or new.type is distinct from old.type
     or new.date is distinct from old.date or new.person is distinct from old.person
     or new.given is distinct from old.given or new.amount is distinct from old.amount
     or new.counted is distinct from old.counted or new.expected is distinct from old.expected
     or new.diff is distinct from old.diff or new.adjust is distinct from old.adjust
     or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
     or new.activity is distinct from old.activity or new.cat is distinct from old.cat then
    raise exception 'entry_is_immutable';
  end if;
  if old.voided and (not new.voided or new.void_reason is distinct from old.void_reason) then
    raise exception 'void_is_final';
  end if;
  if new.voided and not old.voided then
    new.voided_by := auth.uid(); new.voided_at := now();
  end if;

  -- settling an advance: the server computes reimbursement and gap
  if old.type = 'advance' and old.status = 'open' and new.status = 'settled' then
    if new.spent is null or new.settle_date is null then raise exception 'settle_needs_spent_and_date'; end if;
    if new.spent > old.given then
      new.change_returned := 0;
      new.reimb := round(new.spent - old.given, 2);
      new.gap := 0;
    else
      new.change_returned := coalesce(new.change_returned, 0);
      new.reimb := 0;
      new.gap := round(old.given - new.spent - new.change_returned, 2);
    end if;
    if abs(new.gap) > 0.004 and coalesce(new.note,'') = '' then raise exception 'gap_needs_note'; end if;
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

drop trigger if exists tx_bi on public.transactions;
create trigger tx_bi before insert on public.transactions for each row execute function public.tx_before_insert();
drop trigger if exists tx_bu on public.transactions;
create trigger tx_bu before update on public.transactions for each row execute function public.tx_before_update();

create or replace function public.rc_before() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.uploaded_by := auth.uid(); new.uploaded_at := now(); new.voided := false; new.linked_tx := null;
    return new;
  end if;
  if new.structure_id is distinct from old.structure_id or new.storage_path is distinct from old.storage_path
     or new.uploaded_by is distinct from old.uploaded_by or new.uploaded_at is distinct from old.uploaded_at then
    raise exception 'receipt_file_is_immutable';
  end if;
  if old.voided and not new.voided then raise exception 'void_is_final'; end if;
  if new.voided and not old.voided then
    if old.linked_tx is not null then raise exception 'unlink_before_removing'; end if;
    new.voided_by := auth.uid(); new.voided_at := now();
  end if;
  return new;
end $$;
drop trigger if exists rc_b on public.receipts;
create trigger rc_b before insert or update on public.receipts for each row execute function public.rc_before();

-- ---------- row level security ----------
alter table public.structures   enable row level security;
alter table public.members      enable row level security;
alter table public.invites      enable row level security;
alter table public.profiles     enable row level security;
alter table public.transactions enable row level security;
alter table public.receipts     enable row level security;

drop policy if exists s_read on public.structures;
create policy s_read on public.structures for select to authenticated using (public.has_role(id, array['admin','contributor','viewer']));
drop policy if exists s_admin on public.structures;
create policy s_admin on public.structures for update to authenticated using (public.has_role(id, array['admin'])) with check (public.has_role(id, array['admin']));

drop policy if exists m_read on public.members;
create policy m_read on public.members for select to authenticated using (public.has_role(structure_id, array['admin','contributor','viewer']));
drop policy if exists m_admin_upd on public.members;
create policy m_admin_upd on public.members for update to authenticated using (public.has_role(structure_id, array['admin'])) with check (public.has_role(structure_id, array['admin']));
drop policy if exists m_admin_del on public.members;
create policy m_admin_del on public.members for delete to authenticated using (public.has_role(structure_id, array['admin']) and user_id <> auth.uid());

drop policy if exists i_admin on public.invites;
create policy i_admin on public.invites for all to authenticated using (public.has_role(structure_id, array['admin'])) with check (public.has_role(structure_id, array['admin']));

drop policy if exists p_own on public.profiles;
create policy p_own on public.profiles for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists t_read on public.transactions;
create policy t_read on public.transactions for select to authenticated using (public.has_role(structure_id, array['admin','contributor','viewer']));
drop policy if exists t_ins on public.transactions;
create policy t_ins on public.transactions for insert to authenticated with check (public.has_role(structure_id, array['admin','contributor']));
drop policy if exists t_upd on public.transactions;
create policy t_upd on public.transactions for update to authenticated using (public.has_role(structure_id, array['admin','contributor'])) with check (public.has_role(structure_id, array['admin','contributor']));
-- no delete policy: entries are never deleted, only voided with a reason

drop policy if exists r_read on public.receipts;
create policy r_read on public.receipts for select to authenticated using (public.has_role(structure_id, array['admin','contributor','viewer']));
drop policy if exists r_ins on public.receipts;
create policy r_ins on public.receipts for insert to authenticated with check (public.has_role(structure_id, array['admin','contributor']));
drop policy if exists r_upd on public.receipts;
create policy r_upd on public.receipts for update to authenticated using (public.has_role(structure_id, array['admin','contributor'])) with check (public.has_role(structure_id, array['admin','contributor']));

grant usage on schema public to authenticated;
grant select, insert, update on public.structures, public.invites, public.profiles, public.transactions, public.receipts to authenticated;
grant select, update, delete on public.members to authenticated;
grant delete on public.invites to authenticated;

-- ---------- functions the app calls ----------
create or replace function public.create_structure(p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  insert into public.structures(name, created_by) values (trim(p_name), auth.uid()) returning id into sid;
  insert into public.members(structure_id, user_id, role) values (sid, auth.uid(), 'admin');
  return sid;
end $$;

-- Called after each sign-in: joins every structure that invited this e-mail address.
create or replace function public.accept_invites()
returns int language plpgsql security definer set search_path = public as $$
declare em text := lower(coalesce(auth.jwt() ->> 'email', '')); n int;
begin
  if auth.uid() is null or em = '' then return 0; end if;
  insert into public.members(structure_id, user_id, role)
    select structure_id, auth.uid(), role from public.invites where email = em and accepted_at is null
  on conflict (structure_id, user_id) do update set role = excluded.role;
  get diagnostics n = row_count;
  update public.invites set accepted_at = now() where email = em and accepted_at is null;
  return n;
end $$;

-- Link a receipt to an entry (and free the entry's previous receipt) in one step.
create or replace function public.link_receipt(p_receipt uuid, p_tx uuid)
returns void language plpgsql security invoker set search_path = public as $$
declare rs uuid; ts uuid; rno text;
begin
  select structure_id, receipt_no into rs, rno from public.receipts where id = p_receipt and not voided;
  select structure_id into ts from public.transactions where id = p_tx and not voided;
  if rs is null or ts is null or rs <> ts then raise exception 'not_found'; end if;
  update public.receipts set linked_tx = null where linked_tx = p_tx and id <> p_receipt;
  update public.receipts set linked_tx = p_tx where id = p_receipt;
  update public.transactions set receipt_id = p_receipt, receipt_no = coalesce(nullif(receipt_no,''), rno) where id = p_tx;
end $$;

create or replace function public.unlink_receipt(p_receipt uuid)
returns void language plpgsql security invoker set search_path = public as $$
begin
  update public.transactions set receipt_id = null where receipt_id = p_receipt;
  update public.receipts set linked_tx = null where id = p_receipt;
end $$;

grant execute on function public.has_role(uuid, text[]), public.create_structure(text), public.accept_invites(),
  public.link_receipt(uuid, uuid), public.unlink_receipt(uuid) to authenticated;
revoke execute on function public.create_structure(text), public.accept_invites() from anon;
