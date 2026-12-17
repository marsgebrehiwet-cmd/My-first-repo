-- Business features (migration 0003). Run after 00_local_stubs.sql + migrations 0001-0003 on a local Postgres.
\set QUIET on
create or replace function pg_temp.as_user(u text, em text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false), set_config('request.jwt.claims', json_build_object('email',em)::text, false) $$;
create or replace function pg_temp.expect_fail(q text, label text) returns text language plpgsql as $$ begin execute q; return 'FAIL (no error): '||label; exception when others then return 'ok  '||label||' -> '||sqlerrm; end $$;
create or replace function pg_temp.expect_ok(q text, label text) returns text language plpgsql as $$ begin execute q; return 'ok  '||label; exception when others then return 'FAIL '||label||' -> '||sqlerrm; end $$;
create or replace function pg_temp.check(c boolean, label text) returns text language sql as $$ select case when c then 'ok  ' else 'FAIL ' end || label $$;
set role authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a','adj@mr.lu');
select public.create_structure_typed('Épicerie Test', 'shop') as sid \gset
select pg_temp.check((select business_type = 'shop' and modules = array['tills','stock','bills','advances'] and short_tolerance = 2 and refund_limit = 50 from structures where id = :'sid'), 'shop created with its modules and limits');
select pg_temp.expect_fail(format($$update structures set modules = array['magic'] where id = %L$$, :'sid'), 'unknown module refused');
select pg_temp.expect_fail(format($$update structures set business_type = 'casino' where id = %L$$, :'sid'), 'unknown business type refused');
insert into public.invites(structure_id,email,role) values (:'sid','edu@mr.lu','contributor'),(:'sid','boss@mr.lu','viewer');
select pg_temp.expect_ok(format($$insert into transactions(structure_id,type,date,amount) values (%L,'topup','2026-12-01',300)$$, :'sid'), 'top-up');

-- tills
select pg_temp.expect_ok(format($$insert into transactions(structure_id,type,date,person,activity,given,status,amount,counted) values (%L,'shift','2026-12-02','MA','Caisse 1',150,'settled',999,999)$$, :'sid'), 'open shift (status and totals forced)');
select pg_temp.check((select status = 'open' and amount is null and counted is null from transactions where type = 'shift'), 'shift starts open with no totals');
select pg_temp.expect_fail(format($$insert into transactions(structure_id,type,date,person,activity,given) values (%L,'shift','2026-12-02','JL','Caisse 1',150)$$, :'sid'), 'same till cannot be opened twice');
select pg_temp.expect_fail(format($$insert into transactions(structure_id,type,date,person,amount) values (%L,'refund','2026-12-02','MA',20)$$, :'sid'), 'refund without reason refused');
select pg_temp.expect_ok(format($$insert into transactions(structure_id,type,date,person,amount,note,shift_id) select %L,'refund','2026-12-02','MA',20,'défaut',id from transactions where type='shift'$$, :'sid'), 'refund through the open till');
select pg_temp.expect_fail($$update transactions set status='settled', settle_date='2026-12-02', amount=600, card=900, drops=300, counted=420 where type='shift'$$, 'shortage beyond tolerance needs a note');
select pg_temp.expect_ok($$update transactions set status='settled', settle_date='2026-12-02', amount=600, card=900, drops=300, counted=429, expected=0, diff=0 where type='shift'$$, 'close within tolerance (server computes)');
select pg_temp.check((select expected = 430 and diff = -1 and settled_by is not null from transactions where type='shift'), 'expected 150 + 600 − 20 − 300 = 430, diff −1');
select pg_temp.expect_fail($$update transactions set counted = 430 where type='shift'$$, 'closed shift cannot be changed');
select pg_temp.expect_fail(format($$insert into transactions(structure_id,type,date,person,amount,note,shift_id) select %L,'refund','2026-12-03','MA',5,'x',id from transactions where type='shift'$$, :'sid'), 'cannot add to a closed till');

-- money in and out
select pg_temp.expect_ok(format($$insert into transactions(structure_id,type,date,amount,cat) values (%L,'expense','2026-12-03',30,'cleaning')$$, :'sid'), 'paid-out with business category');
select pg_temp.expect_fail(format($$insert into transactions(structure_id,type,date,amount) values (%L,'deposit','2026-12-03',0)$$, :'sid'), 'zero deposit refused');
select pg_temp.expect_ok(format($$insert into transactions(structure_id,type,date,amount,receipt_no) values (%L,'deposit','2026-12-03',500,'B-1')$$, :'sid'), 'bank deposit');
select pg_temp.expect_ok(format($$insert into transactions(structure_id,type,date,amount) values (%L,'sale','2026-12-03',15)$$, :'sid'), 'cash sale');

-- supplier invoices
select pg_temp.expect_ok(format($$insert into transactions(structure_id,type,date,activity,amount,due_date,receipt_no) values (%L,'bill','2026-12-01','Grossiste',200,'2026-12-10','F-1')$$, :'sid'), 'supplier invoice');
select pg_temp.expect_fail($$update transactions set status='settled', settle_date='2026-12-04' where type='bill'$$, 'payment needs cash or bank');
select pg_temp.expect_fail($$update transactions set due_date='2027-01-31' where type='bill'$$, 'due date cannot be pushed back afterwards');
select pg_temp.expect_ok($$update transactions set status='settled', settle_date='2026-12-04', method='cash' where type='bill'$$, 'invoice paid in cash');
select pg_temp.expect_fail($$update transactions set method='bank' where type='bill'$$, 'payment method is final');

-- cash on delivery
select pg_temp.expect_ok(format($$insert into transactions(structure_id,type,date,person,activity,amount) values (%L,'cod','2026-12-01','D-01','LIV-1',100)$$, :'sid'), 'cash-on-delivery order');
select pg_temp.expect_fail($$update transactions set status='settled', settle_date='2026-12-02', counted=95 where type='cod'$$, 'short hand-in needs a note');
select pg_temp.expect_ok($$update transactions set status='settled', settle_date='2026-12-02', counted=95, diff=0, note='litige' where type='cod'$$, 'hand-in with note');
select pg_temp.check((select expected = 100 and diff = -5 from transactions where type='cod'), 'COD diff computed by server = −5');

-- stock
select pg_temp.expect_ok(format($$insert into products(id,structure_id,name,barcode,cost,price,min_qty) values ('22222222-2222-2222-2222-222222222222',%L,'Lait','5410000000013',0.82,1.29,12)$$, :'sid'), 'product');
select pg_temp.expect_fail(format($$insert into products(structure_id,name,barcode) values (%L,'Copie','5410000000013')$$, :'sid'), 'duplicate barcode refused');
select pg_temp.expect_ok(format($$insert into stock_moves(structure_id,product_id,date,kind,qty,invoiced_qty,unit_cost,supplier) values (%L,'22222222-2222-2222-2222-222222222222','2026-12-01','in',24,30,0.82,'Laiterie')$$, :'sid'), 'goods received (24 of 30 invoiced)');
select pg_temp.expect_fail(format($$insert into stock_moves(structure_id,product_id,date,kind,qty,reason) values (%L,'22222222-2222-2222-2222-222222222222','2026-12-02','out',25,'sale')$$, :'sid'), 'cannot take out more than on hand');
select pg_temp.expect_fail(format($$insert into stock_moves(structure_id,product_id,date,kind,qty) values (%L,'22222222-2222-2222-2222-222222222222','2026-12-02','out',2)$$, :'sid'), 'stock out needs a reason');
select pg_temp.expect_ok(format($$insert into stock_moves(structure_id,product_id,date,kind,qty,reason) values (%L,'22222222-2222-2222-2222-222222222222','2026-12-02','out',20,'sale')$$, :'sid'), 'sale out');
select pg_temp.expect_ok(format($$insert into stock_moves(structure_id,product_id,date,kind,qty,counted,expected,diff) values (%L,'22222222-2222-2222-2222-222222222222','2026-12-03','count',0,3,999,999)$$, :'sid'), 'shelf count');
select pg_temp.check((select expected = 4 and diff = -1 and qty = 3 from stock_moves where kind='count'), 'count expected 4 computed by server, diff −1');
select pg_temp.check(public.product_qty('22222222-2222-2222-2222-222222222222') = 3, 'on hand after count = 3');
select pg_temp.expect_fail($$update stock_moves set qty = 1 where kind='in'$$, 'stock move cannot be edited');
select pg_temp.expect_fail($$update stock_moves set voided = true where kind='in'$$, 'void needs reason');
select pg_temp.expect_ok($$update stock_moves set voided = true, void_reason = 'saisie en double' where kind='out'$$, 'void stock move with reason');
select pg_temp.check(public.product_qty('22222222-2222-2222-2222-222222222222') = 23, 'voided move no longer counts (24 − 1 count gap)');

-- other people
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b','edu@mr.lu'); select 'B joined: '||public.accept_invites();
select pg_temp.expect_ok(format($$insert into stock_moves(structure_id,product_id,date,kind,qty,reason,person) values (%L,'22222222-2222-2222-2222-222222222222','2026-12-04','out',1,'waste','JL')$$, :'sid'), 'contributor records waste');
select pg_temp.expect_ok(format($$update structures set modules = array['advances'] where id = %L$$, :'sid'), 'contributor update of modules is ignored by RLS');
select pg_temp.check((select modules = array['tills','stock','bills','advances'] from structures where id = :'sid'), 'modules unchanged');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c','boss@mr.lu'); select 'C joined: '||public.accept_invites();
select pg_temp.check((select count(*) from products) = 1 and (select count(*) from stock_moves) = 4, 'viewer reads stock');
select pg_temp.expect_fail(format($$insert into products(structure_id,name) values (%L,'X')$$, :'sid'), 'viewer cannot add products');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d','stranger@x.lu');
select pg_temp.check((select count(*) from products) = 0 and (select count(*) from stock_moves) = 0, 'stranger sees no stock');
select pg_temp.expect_fail(format($$insert into stock_moves(structure_id,product_id,date,kind,qty,reason) values (%L,'22222222-2222-2222-2222-222222222222','2026-12-04','out',1,'theft')$$, :'sid'), 'stranger cannot write stock');
-- old structures keep working: a childcare structure created the old way
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a','adj@mr.lu');
select public.create_structure('Maison Relais') as mr \gset
select pg_temp.check((select business_type = 'childcare' and modules = array['advances'] from structures where id = :'mr'), 'old create_structure gives a childcare structure');
select pg_temp.expect_ok(format($$insert into transactions(structure_id,type,date,person,given,activity,cat) values (%L,'advance','2026-12-01','SI',60,'Cupcakes','food')$$, :'mr'), 'childcare advance still works');
select pg_temp.expect_ok(format($$update transactions set status='settled', spent=52.40, change_returned=5, settle_date='2026-12-02', note='pièces' where structure_id=%L$$, :'mr'), 'childcare settle still works');
select pg_temp.check((select gap = 2.60 from transactions where structure_id = :'mr'), 'childcare gap still 2,60');
