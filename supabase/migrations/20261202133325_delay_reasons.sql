-- Each configuration is immutable. Report payloads retain their original label.
create table sapa_ops.delay_reason_config (
  version integer primary key,
  labels text[] not null,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
alter table sapa_ops.delay_reason_config enable row level security;
insert into sapa_ops.delay_reason_config(version,labels)
values (1,array['Operasional toko','Kendala pengiriman','Lainnya']);

create function public.sapa_delay_reasons() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('version',version,'labels',labels)
  from sapa_ops.delay_reason_config order by version desc limit 1
$$;

create function public.sapa_manage_delay_reasons(p_version integer,p_labels text[]) returns integer
language plpgsql security definer set search_path='' as $$
declare current_version integer;
begin
  if p_labels is null or cardinality(p_labels) not between 1 and 60
     or array_ndims(p_labels)<>1
     or exists(select from unnest(p_labels) l where l is null or length(l) not between 1 and 100 or l<>btrim(l) or l ~ '[[:cntrl:]]')
     or (select count(distinct lower(l)) from unnest(p_labels) l)<>cardinality(p_labels) then
    raise exception 'Invalid reason list';
  end if;
  perform pg_advisory_xact_lock(76320031);
  select max(version) into current_version from sapa_ops.delay_reason_config;
  if p_version is distinct from current_version then raise exception 'Reload settings'; end if;
  if exists(select from sapa_ops.delay_reason_config where version=current_version and labels=p_labels) then return current_version; end if;
  insert into sapa_ops.delay_reason_config(version,labels,changed_by)
    values(current_version+1,p_labels,auth.uid());
  return current_version+1;
end $$;
revoke all on function public.sapa_delay_reasons(), public.sapa_manage_delay_reasons(integer,text[]) from public,anon,authenticated;
grant execute on function public.sapa_delay_reasons() to anon,authenticated;
grant execute on function public.sapa_manage_delay_reasons(integer,text[]) to anon,authenticated;
create or replace function public.sapa_open_report(p_store text,p_tasks jsonb,p_payload jsonb,p_key uuid,p_reason text) returns integer
language plpgsql security definer set search_path='' as $$
declare sc text; d date:=(now() at time zone 'Asia/Jakarta')::date; cv integer; n integer;
 item record; prev sapa_ops.revision; first_day date; active_labels text[]; fingerprint text; prior text; begin
 select store into strict sc from sapa_ops.shipment where store=p_store limit 1;
 perform pg_advisory_xact_lock(hashtextextended(sc,2));
 n:=jsonb_array_length(p_tasks);
 if n is null or n not between 1 and 50 or (select count(distinct e->>'id') from jsonb_array_elements(p_tasks) e)<>n or p_key is null then raise exception 'Invalid selection'; end if;
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(p_tasks,p_payload,p_reason)::text,'UTF8')),'hex');
 select contents into prior from sapa_ops.submission where actor='00000000-0000-0000-0000-000000000000'::uuid and key=p_key;
 if found then if fingerprint=prior then return n; end if; raise exception 'Retry conflict'; end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or not p_payload ?& array['position','category','reason','note']
 or p_payload-array['position','category','reason','note','arrival','slaClaim']<>'{}'::jsonb
 or exists(select from jsonb_each(p_payload) where jsonb_typeof(value)<>'string')
 or p_payload->>'position' not in ('Belum diproses','Packing','Siap kirim','Dalam pengiriman','Sudah diterima pelanggan','Pengajuan pembatalan','Pengajuan penundaan','Tidak diketahui')
 or length(p_payload->>'note')>1000 or (p_payload->>'category'='Lainnya' and btrim(p_payload->>'note')='')
 or (p_payload->>'position'='Pengajuan pembatalan' and p_payload->>'reason' not in ('Stok kosong','Permintaan pembatalan','Kendala operasional'))
 or (p_payload->>'position'<>'Pengajuan pembatalan' and p_payload->>'reason'<>'')
 or coalesce(p_payload->>'slaClaim','') not in ('','Sebelum batas','Setelah batas','Tidak diketahui')
 or (p_payload->>'position'<>'Sudah diterima pelanggan' and (coalesce(p_payload->>'arrival','')<>'' or coalesce(p_payload->>'slaClaim','')<>''))
 or p_reason is null or length(p_reason)>500 then raise exception 'Invalid report'; end if;
 if coalesce(p_payload->>'arrival','')<>'' and ((p_payload->>'arrival') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$' or (p_payload->>'arrival')::timestamp > now() at time zone 'Asia/Jakarta') then raise exception 'Invalid arrival'; end if;
 select max(version) into cv from sapa_ops.condition where day=d and store=sc;
 select labels into strict active_labels from sapa_ops.delay_reason_config order by version desc limit 1;
 for item in select t.id,t.day,t.cutoff_at,r.version from jsonb_to_recordset(p_tasks) r(id bigint,version integer) join sapa_ops.task t on t.id=r.id where t.store=sc and t.day between d-1 and d order by t.id loop
 select * into prev from sapa_ops.revision where task=item.id order by version desc limit 1;
 if item.version is distinct from coalesce(prev.version,0) or (first_day is not null and first_day<>item.day)
 or (prev.version is not null and (n<>1 or btrim(p_reason)=''))
 or (prev.version is null and ((item.day=d and now()>=item.cutoff_at) or (cv is null and (select require_condition from sapa_ops.policy)))) then raise exception 'Stale, closed or incomplete task'; end if;
 if not ((p_payload->>'category') = any(active_labels)) and (prev.payload->>'category') is distinct from (p_payload->>'category') then
   raise exception 'Inactive delay reason';
 end if;
 first_day:=item.day;
 insert into sapa_ops.revision(task,version,actor,group_id,condition_version,condition_day,payload,reason)
 values(item.id,item.version+1,'00000000-0000-0000-0000-000000000000'::uuid,p_key,case when prev.version is null then cv else prev.condition_version end,case when prev.version is null then d else prev.condition_day end,p_payload,p_reason);
 n:=n-1;
 end loop;
 if n<>0 then raise exception 'Task outside scope'; end if;
 insert into sapa_ops.submission values('00000000-0000-0000-0000-000000000000'::uuid,p_key,fingerprint); return jsonb_array_length(p_tasks);
end $$;

