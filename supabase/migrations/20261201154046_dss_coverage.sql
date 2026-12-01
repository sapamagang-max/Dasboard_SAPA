-- Only project administrators manage assignments in this private schema.
create table sapa_ops.dss_coverage (
 user_id uuid not null references sapa_ops.assignment(user_id) on delete cascade,
 region text not null check(length(btrim(region)) between 1 and 160),
 branch text not null default '' check(length(branch)<=160),
 primary key(user_id,region,branch)
);
alter table sapa_ops.dss_coverage enable row level security;
revoke all on sapa_ops.dss_coverage from public, anon, authenticated;
insert into sapa_ops.dss_coverage(user_id,region)
 select user_id,scope from sapa_ops.assignment where role_name='dss';
create or replace function public.sapa_tasks(p_day date,p_after bigint default 0,p_query text default '',p_reported boolean default null) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from (
 select t.id,t.shipment,t.day,(s.day<t.day) as carry,s.name,s.store,s.region,s.status,s.sla,s.visible,s.last_seen,t.cutoff_at,
 v.version,v.payload,(select min(h.saved) from sapa_ops.revision h where h.task=t.id) first_at
 from sapa_ops.assignment a join sapa_ops.task t on
 ((a.role_name='store' and a.scope=t.store and p_day between (now() at time zone 'Asia/Jakarta')::date-1 and (now() at time zone 'Asia/Jakarta')::date)
 or (a.role_name='importer' and a.scope=t.region) or a.role_name='dss')
 join sapa_ops.shipment s on s.id=t.shipment left join lateral(select version,payload from sapa_ops.revision where task=t.id order by version desc limit 1) v on true
 where a.user_id=auth.uid() and (a.role_name<>'dss' or exists (select from sapa_ops.dss_coverage c where c.user_id=a.user_id and c.region=t.region and (c.branch='' or c.branch=s.branch))) and t.day=p_day and t.id>p_after and (p_reported is null or (v.version is not null)=p_reported) and
 (strpos(lower(s.id),lower(p_query))>0 or strpos(lower(s.name),lower(p_query))>0 or strpos(lower(s.store),lower(p_query))>0 or p_query='')
 order by t.id limit 51) x
$$;
create or replace function public.sapa_snapshot(p_after text default '',p_query text default '') returns jsonb
language sql stable security definer set search_path='' as $$
 with access as (select scope as region, ''::text as branch from sapa_ops.assignment where user_id=auth.uid() and role_name='importer'
 union all select c.region,c.branch from sapa_ops.assignment a join sapa_ops.dss_coverage c using(user_id) where a.user_id=auth.uid() and a.role_name='dss'),
 latest as (select b.capture,b.records,b.published,b.complete from sapa_ops.batch b where exists(select from access a where a.region=b.region and a.branch='') and (select count(distinct region) from access)=1 order by capture desc limit 1),
 page as (select s.id,s.name,s.store,s.branch,s.status,s.sla,s.last_seen,s.visible from sapa_ops.shipment s where exists(select from access a where a.region=s.region and (a.branch='' or a.branch=s.branch))
 and s.id>p_after and (p_query='' or strpos(lower(s.id),lower(p_query))>0 or strpos(lower(s.name),lower(p_query))>0 or strpos(lower(s.store),lower(p_query))>0)
 order by s.id limit 51)
 select jsonb_build_object('latest',(select to_jsonb(l) from latest l),'rows',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from page p),'[]'::jsonb))
$$;
