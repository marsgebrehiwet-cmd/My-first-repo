\set QUIET on
create or replace function pg_temp.as_user(u text, em text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false), set_config('request.jwt.claims', json_build_object('email',em)::text, false) $$;
create or replace function pg_temp.expect_fail(q text, label text) returns text language plpgsql as $$ begin execute q; return 'FAIL (no error): '||label; exception when others then return 'ok  '||label||' -> '||sqlerrm; end $$;
create or replace function pg_temp.expect_ok(q text, label text) returns text language plpgsql as $$ begin execute q; return 'ok  '||label; exception when others then return 'FAIL '||label||' -> '||sqlerrm; end $$;
set role authenticated;
-- A = adjoint creates structure
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a','adj@mr.lu');
select public.create_structure('Maison Relais Test') as sid \gset
insert into public.invites(structure_id,email,role) values (:'sid','edu@mr.lu','contributor'),(:'sid','boss@mr.lu','viewer');
select pg_temp.expect_ok($$insert into transactions(structure_id,type,date,amount,note) select id,'topup','2026-12-01',400,'safe' from structures$$,'admin top-up');
select pg_temp.expect_fail($$insert into transactions(structure_id,type,date,person,given,status) select id,'advance','2026-12-01','Simona Rossi',60,'open' from structures$$,'full name refused');
select pg_temp.expect_ok($$insert into transactions(structure_id,type,date,person,given,status,activity,cat) select id,'advance','2026-12-01','SI',60,'settled','Cupcakes','food' from structures$$,'advance (status forced open)');
select 'status after insert: '||status from transactions where type='advance';
-- B educator joins
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b','edu@mr.lu');
select 'B joined: '||public.accept_invites();
select 'B sees tx: '||count(*) from transactions;
select pg_temp.expect_fail($$update transactions set given=10 where type='advance'$$,'change amount refused');
select pg_temp.expect_fail($$update transactions set status='settled',spent=52.40,change_returned=5,settle_date='2026-12-02' where type='advance'$$,'gap without note refused');
select pg_temp.expect_ok($$update transactions set status='settled',spent=52.40,change_returned=5,settle_date='2026-12-02',gap=0,reimb=99,note='pièces perdues' where type='advance'$$,'settle with note (server computes)');
select 'settled: spent '||spent||' change '||change_returned||' reimb '||reimb||' gap '||gap||' settled_by B: '||(settled_by='00000000-0000-0000-0000-00000000000b') from transactions where type='advance';
select pg_temp.expect_fail($$update transactions set spent=60 where type='advance'$$,'re-settle refused');
select pg_temp.expect_ok($$delete from transactions$$,'delete statement runs');
select 'rows left after delete: '||count(*) from transactions;
select pg_temp.expect_fail($$update structures set cap=999$$,'contributor cannot change settings') ;
select 'cap still: '||cap from structures;
-- overspend
select pg_temp.expect_ok($$insert into transactions(structure_id,type,date,person,given,status) select id,'advance','2026-12-02','TO',40,'open' from structures$$,'advance TO');
select pg_temp.expect_ok($$update transactions set status='settled',spent=46.80,change_returned=3,settle_date='2026-12-02' where person='TO'$$,'overspend settle');
select 'overspend: change '||change_returned||' reimb '||reimb||' gap '||gap from transactions where person='TO';
-- receipts + storage
select pg_temp.expect_ok(format($$insert into receipts(id,structure_id,storage_path,content_type,total) values ('11111111-1111-1111-1111-111111111111',%L,%L,'image/jpeg',52.40)$$, :'sid', :'sid'||'/r1.jpg'),'receipt row');
select pg_temp.expect_fail(format($$insert into receipts(structure_id,storage_path,content_type) values (%L,'other/r2.jpg','image/jpeg')$$, :'sid'),'path outside structure refused');
select pg_temp.expect_ok(format($$insert into storage.objects(bucket_id,name) values ('receipts',%L)$$, :'sid'||'/r1.jpg'),'contributor upload file');
select pg_temp.expect_ok($$select link_receipt('11111111-1111-1111-1111-111111111111',(select id from transactions where person='SI'))$$,'link receipt');
select 'linked: '||(receipt_id is not null) from transactions where person='SI';
select pg_temp.expect_fail($$update receipts set voided=true where id='11111111-1111-1111-1111-111111111111'$$,'remove linked receipt refused');
-- C viewer
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c','boss@mr.lu'); select 'C joined: '||public.accept_invites();
select 'C sees tx: '||count(*) from transactions;
select pg_temp.expect_fail(format($$insert into transactions(structure_id,type,date,amount) values (%L,'topup','2026-12-02',10)$$, :'sid'),'viewer cannot write');
select pg_temp.expect_fail(format($$insert into storage.objects(bucket_id,name) values ('receipts',%L)$$, :'sid'||'/x.jpg'),'viewer cannot upload');
select 'C can read file: '||count(*) from storage.objects;
-- D stranger
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d','stranger@x.lu');
select 'D sees structures/tx/receipts/files: '||(select count(*) from structures)||'/'||(select count(*) from transactions)||'/'||(select count(*) from receipts)||'/'||(select count(*) from storage.objects);
select pg_temp.expect_fail(format($$insert into transactions(structure_id,type,date,amount) values (%L,'topup','2026-12-02',10)$$, :'sid'),'stranger cannot write');
-- A voids, count
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a','adj@mr.lu');
select pg_temp.expect_fail($$update transactions set voided=true where person='TO'$$,'void without reason refused');
select pg_temp.expect_ok($$update transactions set voided=true, void_reason='saisie en double' where person='TO'$$,'void with reason');
select pg_temp.expect_fail($$update transactions set voided=false where person='TO'$$,'un-void refused');
select pg_temp.expect_fail($$insert into transactions(structure_id,type,date,counted,expected,diff) select id,'count','2026-12-02',340,345,0 from structures$$,'count mismatch needs note');
select pg_temp.expect_ok($$insert into transactions(structure_id,type,date,counted,expected,diff,note) select id,'count','2026-12-02',340,345,0,'compté' from structures$$,'count with note');
select 'count diff (server computed): '||diff from transactions where type='count';
select pg_temp.expect_fail($$delete from members where user_id=auth.uid()$$,'x') ;
select 'A still admin: '||count(*) from members where user_id=auth.uid() and role='admin';
