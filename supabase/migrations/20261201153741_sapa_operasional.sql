-- Internal tables have no API grants. All client operations go through checked RPCs.
create schema sapa_ops;
revoke all on schema sapa_ops from public,anon,authenticated;
create table sapa_ops.assignment (
  user_id uuid primary key references auth.users(id),
  role_name text not null check(role_name in ('store','dss','importer')),
  scope text not null check(btrim(scope)<>'')
);
create table sapa_ops.policy (
  singleton boolean primary key default true check(singleton),
  include_45 boolean not null default true,
  require_condition boolean not null default true,
  cutoff time not null default '21:00'
);
insert into sapa_ops.policy default values;
create table sapa_ops.batch (
  region text not null, capture timestamptz not null, digest text not null,
  complete boolean not null, imported_by uuid not null, published timestamptz not null default now(),
  records integer not null, primary key(region,capture)
);
create table sapa_ops.shipment (
  id text primary key, store text not null, name text not null, branch text not null, region text not null,
  status text not null, sla integer not null check(sla between 1 and 7), day date not null,
  last_seen timestamptz not null, visible boolean not null
);
create index shipment_region on sapa_ops.shipment(region);
create table sapa_ops.task (
  id bigint generated always as identity primary key, shipment text not null references sapa_ops.shipment(id),
  day date not null, store text not null, region text not null, cutoff_at timestamptz not null,
  unique(shipment,day)
);
create index task_region on sapa_ops.task(region,day,id);
create index task_store on sapa_ops.task(store,day,id);
create table sapa_ops.condition (
  store text not null, day date not null, version integer not null, officer text not null,
  staff integer not null check(staff between 0 and 200), motor text not null check(motor in ('Baik','Rusak','Tidak tersedia')),
  broken integer check(broken>=0), note text not null, actor uuid not null, saved timestamptz not null default now(),
  primary key(store,day,version)
);
create table sapa_ops.submission (
  actor uuid not null, key uuid not null, contents text not null, primary key(actor,key)
);
create table sapa_ops.revision (
  task bigint not null references sapa_ops.task(id), version integer not null, actor uuid not null, group_id uuid not null,
  saved timestamptz not null default now(), condition_version integer, condition_day date,
  payload jsonb not null, reason text not null, primary key(task,version)
);
do $$ declare t text; begin
  foreach t in array array['assignment','policy','batch','shipment','task','condition','submission','revision'] loop
    execute format('alter table sapa_ops.%I enable row level security',t);
  end loop;
end $$;
create function public.sapa_session() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('role',a.role_name,'scope',a.scope,'today',(now() at time zone 'Asia/Jakarta')::date,
   'now',now() at time zone 'Asia/Jakarta','require_condition',p.require_condition,'cutoff',p.cutoff)
 from sapa_ops.assignment a cross join sapa_ops.policy p where a.user_id=auth.uid()
$$;
create function public.sapa_import(p_capture timestamptz,p_complete boolean,p_rows jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare scope_region text; row_count integer; fingerprint text; prior text; monitor_day date; cfg sapa_ops.policy; begin
 select scope into strict scope_region from sapa_ops.assignment where user_id=auth.uid() and role_name='importer';
 if p_complete is null or p_capture is null or not isfinite(p_capture) or p_capture>now()+interval '5 minutes' or jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Invalid import'; end if;
 row_count:=jsonb_array_length(p_rows);
 if row_count not between 1 and 50000 or octet_length(p_rows::text)>16000000 then raise exception 'Invalid batch size'; end if;
 perform pg_advisory_xact_lock(hashtextextended(scope_region,1));
 if exists(select from jsonb_array_elements(p_rows) e where jsonb_typeof(e)<>'object'
   or not e ?& array['id','store','name','branch','region','status','sla','day']
   or e-array['id','store','name','branch','region','status','sla','day']<>'{}'::jsonb
   or exists(select from jsonb_each(e) v where v.key<>'sla' and (jsonb_typeof(v.value)<>'string' or length(btrim(v.value#>>'{}')) not between 1 and 160))
   or e->>'region' is distinct from scope_region or (e->>'day') !~ '^\d{4}-\d{2}-\d{2}$'
   or jsonb_typeof(e->'sla')<>'number' or (e->>'sla') !~ '^[1-7]$'
   or e->>'status' not in ('New','Proses','Antarkan Pesanan','Packing','Siap Kirim','Dalam Pengiriman','Sampai Tujuan'))
   or (select count(distinct e->>'id') from jsonb_array_elements(p_rows) e)<>row_count then raise exception 'Invalid source rows'; end if;
 select encode(sha256(convert_to(jsonb_agg(e order by e->>'id')::text || p_complete::text,'UTF8')),'hex') into fingerprint from jsonb_array_elements(p_rows) e;
 select digest into prior from sapa_ops.batch where region=scope_region and capture=p_capture;
 if found then if prior=fingerprint then return row_count; end if; raise exception 'Capture conflict'; end if;
 if exists(select from sapa_ops.batch where region=scope_region and capture>p_capture) then raise exception 'Stale capture'; end if;
 monitor_day:=(p_capture at time zone 'Asia/Jakarta')::date;
 select * into strict cfg from sapa_ops.policy;
 insert into sapa_ops.shipment as s
 select r.id,r.store,r.name,r.branch,r.region,r.status,r.sla,r.day,p_capture,true
 from jsonb_to_recordset(p_rows) r(id text,store text,name text,branch text,region text,status text,sla integer,day date)
 order by r.id
 on conflict(id) do update set name=excluded.name,branch=excluded.branch,status=excluded.status,sla=excluded.sla,day=excluded.day,last_seen=p_capture,visible=true
 where s.region=excluded.region and s.store=excluded.store;
 if (select count(*) from sapa_ops.shipment where region=scope_region and last_seen=p_capture)<>row_count then raise exception 'Store or region identity conflict'; end if;
 if p_complete then update sapa_ops.shipment set visible=false where region=scope_region and last_seen<p_capture and visible; end if;
 insert into sapa_ops.task(shipment,day,store,region,cutoff_at)
 select s.id,monitor_day,s.store,s.region,(monitor_day+cfg.cutoff) at time zone 'Asia/Jakarta'
 from sapa_ops.shipment s where (p_capture at time zone 'Asia/Jakarta')::time < cfg.cutoff and s.region=scope_region and s.status<>'Sampai Tujuan' and
 ((s.last_seen=p_capture and s.sla>=case when cfg.include_45 then 3 else 4 end) or
 exists(select from sapa_ops.task t where t.shipment=s.id and t.day=(select max(t2.day) from sapa_ops.task t2 where t2.shipment=s.id and t2.day<monitor_day)
 and not exists(select from sapa_ops.revision v where v.task=t.id)))
 on conflict(shipment,day) do nothing;
 insert into sapa_ops.batch(region,capture,digest,complete,imported_by,records) values(scope_region,p_capture,fingerprint,p_complete,auth.uid(),row_count);
 return row_count;
end $$;
create function public.sapa_tasks(p_day date,p_after bigint default 0,p_query text default '',p_reported boolean default null) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from (
 select t.id,t.shipment,t.day,(s.day<t.day) as carry,s.name,s.store,s.region,s.status,s.sla,s.visible,s.last_seen,t.cutoff_at,
 v.version,v.payload,(select min(h.saved) from sapa_ops.revision h where h.task=t.id) first_at
 from sapa_ops.assignment a join sapa_ops.task t on
 ((a.role_name='store' and a.scope=t.store and p_day between (now() at time zone 'Asia/Jakarta')::date-1 and (now() at time zone 'Asia/Jakarta')::date)
 or (a.role_name in ('dss','importer') and a.scope=t.region))
 join sapa_ops.shipment s on s.id=t.shipment left join lateral(select version,payload from sapa_ops.revision where task=t.id order by version desc limit 1) v on true
 where a.user_id=auth.uid() and t.day=p_day and t.id>p_after and (p_reported is null or (v.version is not null)=p_reported) and
 (strpos(lower(s.id),lower(p_query))>0 or strpos(lower(s.name),lower(p_query))>0 or strpos(lower(s.store),lower(p_query))>0 or p_query='')
 order by t.id limit 51) x
$$;
create function public.sapa_snapshot(p_after text default '',p_query text default '') returns jsonb
language sql stable security definer set search_path='' as $$
 with access as (select scope from sapa_ops.assignment where user_id=auth.uid() and role_name in ('dss','importer')),
 latest as (select b.capture,b.records,b.published,b.complete from sapa_ops.batch b join access a on a.scope=b.region order by capture desc limit 1),
 page as (select s.id,s.name,s.store,s.branch,s.status,s.sla,s.last_seen,s.visible from sapa_ops.shipment s join access a on s.region=a.scope
 where s.id>p_after and (p_query='' or strpos(lower(s.id),lower(p_query))>0 or strpos(lower(s.name),lower(p_query))>0 or strpos(lower(s.store),lower(p_query))>0)
 order by s.id limit 51)
 select jsonb_build_object('latest',(select to_jsonb(l) from latest l),'rows',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from page p),'[]'::jsonb))
$$;
create function public.sapa_condition() returns jsonb language sql stable security definer set search_path='' as $$
 select to_jsonb(c)-'actor' from sapa_ops.condition c join sapa_ops.assignment a on a.scope=c.store and a.role_name='store'
 where a.user_id=auth.uid() and c.day=(now() at time zone 'Asia/Jakarta')::date order by version desc limit 1
$$;
create function public.sapa_save_condition(p_version integer,p_officer text,p_staff integer,p_motor text,p_broken integer,p_note text,p_zero boolean) returns integer
language plpgsql security definer set search_path='' as $$
declare sc text; d date:=(now() at time zone 'Asia/Jakarta')::date; v integer; begin
 select scope into strict sc from sapa_ops.assignment where user_id=auth.uid() and role_name='store';
 perform pg_advisory_xact_lock(hashtextextended(sc,2));
 select coalesce(max(version),0) into v from sapa_ops.condition where store=sc and day=d;
 if p_version is distinct from v or length(btrim(p_officer)) not between 2 and 100 or length(p_note)>500 or (p_staff=0 and p_zero is not true) then raise exception 'Invalid or stale condition'; end if;
 insert into sapa_ops.condition(store,day,version,officer,staff,motor,broken,note,actor)
 values(sc,d,v+1,btrim(p_officer),p_staff,p_motor,case when p_motor='Rusak' then p_broken end,p_note,auth.uid()); return v+1;
end $$;
create function public.sapa_report(p_tasks jsonb,p_payload jsonb,p_key uuid,p_reason text) returns integer
language plpgsql security definer set search_path='' as $$
declare sc text; d date:=(now() at time zone 'Asia/Jakarta')::date; cv integer; n integer;
 item record; prev sapa_ops.revision; first_day date; fingerprint text; prior text; begin
 select scope into strict sc from sapa_ops.assignment where user_id=auth.uid() and role_name='store';
 perform pg_advisory_xact_lock(hashtextextended(sc,2));
 n:=jsonb_array_length(p_tasks);
 if n is null or n not between 1 and 50 or (select count(distinct e->>'id') from jsonb_array_elements(p_tasks) e)<>n or p_key is null then raise exception 'Invalid selection'; end if;
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(p_tasks,p_payload,p_reason)::text,'UTF8')),'hex');
 select contents into prior from sapa_ops.submission where actor=auth.uid() and key=p_key;
 if found then if fingerprint=prior then return n; end if; raise exception 'Retry conflict'; end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or not p_payload ?& array['position','category','reason','note']
 or p_payload-array['position','category','reason','note','arrival','slaClaim']<>'{}'::jsonb
 or exists(select from jsonb_each(p_payload) where jsonb_typeof(value)<>'string')
 or p_payload->>'position' not in ('Belum diproses','Packing','Siap kirim','Dalam pengiriman','Sudah diterima pelanggan','Pengajuan pembatalan','Pengajuan penundaan','Tidak diketahui')
 or p_payload->>'category' not in ('Operasional toko','Kendala pengiriman','Lainnya')
 or length(p_payload->>'note')>1000 or (p_payload->>'category'='Lainnya' and btrim(p_payload->>'note')='')
 or (p_payload->>'position'='Pengajuan pembatalan' and p_payload->>'reason' not in ('Stok kosong','Permintaan pembatalan','Kendala operasional'))
 or (p_payload->>'position'<>'Pengajuan pembatalan' and p_payload->>'reason'<>'')
 or coalesce(p_payload->>'slaClaim','') not in ('','Sebelum batas','Setelah batas','Tidak diketahui')
 or (p_payload->>'position'<>'Sudah diterima pelanggan' and (coalesce(p_payload->>'arrival','')<>'' or coalesce(p_payload->>'slaClaim','')<>''))
 or p_reason is null or length(p_reason)>500 then raise exception 'Invalid report'; end if;
 if coalesce(p_payload->>'arrival','')<>'' and ((p_payload->>'arrival') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$' or (p_payload->>'arrival')::timestamp > now() at time zone 'Asia/Jakarta') then raise exception 'Invalid arrival'; end if;
 select max(version) into cv from sapa_ops.condition where day=d and store=sc;
 for item in select t.id,t.day,t.cutoff_at,r.version from jsonb_to_recordset(p_tasks) r(id bigint,version integer) join sapa_ops.task t on t.id=r.id where t.store=sc and t.day between d-1 and d order by t.id loop
 select * into prev from sapa_ops.revision where task=item.id order by version desc limit 1;
 if item.version is distinct from coalesce(prev.version,0) or (first_day is not null and first_day<>item.day)
 or (prev.version is not null and (n<>1 or btrim(p_reason)=''))
 or (prev.version is null and ((item.day=d and now()>=item.cutoff_at) or (cv is null and (select require_condition from sapa_ops.policy)))) then raise exception 'Stale, closed or incomplete task'; end if;
 first_day:=item.day;
 insert into sapa_ops.revision(task,version,actor,group_id,condition_version,condition_day,payload,reason)
 values(item.id,item.version+1,auth.uid(),p_key,case when prev.version is null then cv else prev.condition_version end,case when prev.version is null then d else prev.condition_day end,p_payload,p_reason);
 n:=n-1;
 end loop;
 if n<>0 then raise exception 'Task outside scope'; end if;
 insert into sapa_ops.submission values(auth.uid(),p_key,fingerprint); return jsonb_array_length(p_tasks);
end $$;
do $$ declare f regprocedure; begin
 foreach f in array array['public.sapa_session()'::regprocedure,'public.sapa_snapshot(text,text)'::regprocedure,'public.sapa_import(timestamptz,boolean,jsonb)'::regprocedure,'public.sapa_tasks(date,bigint,text,boolean)'::regprocedure,'public.sapa_condition()'::regprocedure,'public.sapa_save_condition(integer,text,integer,text,integer,text,boolean)'::regprocedure,'public.sapa_report(jsonb,jsonb,uuid,text)'::regprocedure] loop
 execute format('revoke all on function %s from public, anon, authenticated, service_role',f);
 execute format('grant execute on function %s to authenticated',f);
 end loop;
end $$;
