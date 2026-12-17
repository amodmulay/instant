-- Instant: anonymous sponsor-reach counters + opt-in feature stats.
-- Tables live in a private schema ("instant", never exposed to the API). Only the functions below are callable.
create schema if not exists instant;
revoke all on schema instant from public, anon, authenticated;

create table if not exists instant.sponsors (id text primary key, name text not null, url text, active boolean not null default true, token_hash text);
create table if not exists instant.admin (token_hash text primary key);
create table if not exists instant.counts (
  day date not null, kind text not null, key text not null default '', sponsor_id text not null default '',
  country text not null default 'XX', platform text not null default 'other', n bigint not null default 0,
  primary key (day, kind, key, sponsor_id, country, platform));
-- Daily-salted visitor hashes, used only to count unique visitors per day. Purged after 2 days; cannot be linked across days.
create table if not exists instant.seen (day date not null, h text not null, sponsor_id text not null default '', primary key (day, h, sponsor_id));
-- Opt-in only ("Accept all"): random install ID, not linked to a person.
create table if not exists instant.installs (cid uuid primary key, first_day date not null, last_day date not null, platform text, country text);
create table if not exists instant.active_days (cid uuid not null, day date not null, primary key (cid, day));
alter table instant.sponsors enable row level security; alter table instant.admin enable row level security;
alter table instant.counts enable row level security; alter table instant.seen enable row level security;
alter table instant.installs enable row level security; alter table instant.active_days enable row level security;

create or replace function instant.bump(d date, k text, key text, sid text, c text, pf text, inc bigint) returns void language sql as $$
  insert into instant.counts(day,kind,key,sponsor_id,country,platform,n) values (d,k,key,sid,c,pf,inc)
  on conflict (day,kind,key,sponsor_id,country,platform) do update set n = instant.counts.n + inc $$;

create or replace function public.instant_impr(p_placement text, p_hash text, p_country text, p_platform text, p_sponsors text[], p_ms int, p_skipped boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare d date := (now() at time zone 'utc')::date; c text; pf text; sid text; ins int;
begin
  if p_placement not in ('splash','band') or p_hash is null or length(p_hash) <> 64 then return; end if;
  c := case when p_country ~ '^[A-Z]{2}$' then p_country else 'XX' end;
  pf := case when p_platform in ('ios','android','desktop') then p_platform else 'other' end;
  foreach sid in array coalesce(p_sponsors[1:4], '{}') loop
    if not exists (select 1 from instant.sponsors where id = sid and active) then continue; end if;
    if p_placement = 'splash' then
      perform instant.bump(d,'impression','',sid,c,pf,1);
      if coalesce(p_skipped,false) then perform instant.bump(d,'skipped','',sid,c,pf,1); end if;
      if coalesce(p_ms,0) >= 2000 then perform instant.bump(d,'viewed','',sid,c,pf,1); end if;
    else perform instant.bump(d,'band','',sid,c,pf,1); end if;
    insert into instant.seen(day,h,sponsor_id) values (d,p_hash,sid) on conflict do nothing;
    get diagnostics ins = row_count;
    if ins > 0 then perform instant.bump(d,'unique','',sid,c,pf,1); end if;
  end loop;
  if p_placement = 'splash' then
    insert into instant.seen(day,h,sponsor_id) values (d,p_hash,'') on conflict do nothing; get diagnostics ins = row_count;
    if ins > 0 then perform instant.bump(d,'visitor','','',c,pf,1); end if;
  end if;
  if random() < 0.02 then delete from instant.seen where day < d - 2; end if;
end $$;

create or replace function public.instant_event(p_cid uuid, p_country text, p_platform text, p_standalone boolean, p_name text, p_prop text)
returns void language plpgsql security definer set search_path = '' as $$
declare d date := (now() at time zone 'utc')::date; c text; pf text; k text;
begin
  if p_cid is null or p_name !~ '^(app_open|photo_loaded|preset|format|caption|datestamp|rotate|straighten|crop|save|share|sample|install|adjust_[a-z]{3,12})$' then return; end if;
  if coalesce(p_prop,'') !~ '^[A-Za-z0-9& _-]{0,24}$' then p_prop := ''; end if;
  c := case when p_country ~ '^[A-Z]{2}$' then p_country else 'XX' end;
  pf := case when p_platform in ('ios','android','desktop') then p_platform else 'other' end;
  k := p_name || case when coalesce(p_prop,'') <> '' then ':' || p_prop else '' end;
  perform instant.bump(d,'event',k,'',c,pf,1);
  if p_name = 'app_open' and p_standalone then perform instant.bump(d,'event','app_open:installed','',c,pf,1); end if;
  insert into instant.installs(cid,first_day,last_day,platform,country) values (p_cid,d,d,pf,c)
    on conflict (cid) do update set last_day = d, platform = pf, country = c;
  insert into instant.active_days(cid,day) values (p_cid,d) on conflict do nothing;
end $$;

create or replace function public.instant_click(p_sponsor text, p_country text, p_platform text, p_count boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare d date := (now() at time zone 'utc')::date; u text; c text; pf text;
begin
  select url into u from instant.sponsors where id = p_sponsor and active and url ~ '^https?://';
  if u is null then return null; end if;
  if p_count then
    c := case when p_country ~ '^[A-Z]{2}$' then p_country else 'XX' end;
    pf := case when p_platform in ('ios','android','desktop') then p_platform else 'other' end;
    perform instant.bump(d,'click','',p_sponsor,c,pf,1);
  end if;
  return u;
end $$;

create or replace function public.instant_report(p_token text, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare h text := encode(extensions.digest(convert_to(coalesce(p_token,''),'utf8'),'sha256'),'hex'); isadmin boolean; sid text;
begin
  select exists (select 1 from instant.admin where token_hash = h) into isadmin;
  if not isadmin then
    select id into sid from instant.sponsors where token_hash = h;
    if sid is null then return jsonb_build_object('error','forbidden'); end if;
  end if;
  p_from := coalesce(p_from, current_date - 29); p_to := coalesce(p_to, current_date);
  return jsonb_build_object('from',p_from,'to',p_to,'admin',isadmin,
    'sponsors', coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,
      'totals', (select coalesce(jsonb_object_agg(kind,t),'{}'::jsonb) from (select kind, sum(n) t from instant.counts c where c.sponsor_id=s.id and c.day between p_from and p_to and kind in ('impression','viewed','skipped','band','click','unique') group by kind) x),
      'by_day', (select coalesce(jsonb_agg(jsonb_build_object('day',day,'impressions',imp,'viewed',v,'skipped',sk,'unique',u) order by day),'[]'::jsonb) from (select day, sum(n) filter (where kind='impression') imp, sum(n) filter (where kind='viewed') v, sum(n) filter (where kind='skipped') sk, sum(n) filter (where kind='unique') u from instant.counts c where c.sponsor_id=s.id and c.day between p_from and p_to group by day) x),
      'by_country', (select coalesce(jsonb_agg(jsonb_build_object('country',country,'n',t) order by t desc),'[]'::jsonb) from (select country, sum(n) t from instant.counts c where c.sponsor_id=s.id and kind='impression' and c.day between p_from and p_to group by country order by 2 desc limit 15) x),
      'by_platform', (select coalesce(jsonb_agg(jsonb_build_object('platform',platform,'n',t) order by t desc),'[]'::jsonb) from (select platform, sum(n) t from instant.counts c where c.sponsor_id=s.id and kind='impression' and c.day between p_from and p_to group by platform) x)
    ) order by s.id) from instant.sponsors s where isadmin or s.id = sid), '[]'::jsonb),
    'app', case when isadmin then jsonb_build_object(
      'visitors_by_day', (select coalesce(jsonb_agg(jsonb_build_object('day',day,'n',t) order by day),'[]'::jsonb) from (select day, sum(n) t from instant.counts where kind='visitor' and day between p_from and p_to group by day) x),
      'visitors_by_country', (select coalesce(jsonb_agg(jsonb_build_object('country',country,'n',t) order by t desc),'[]'::jsonb) from (select country, sum(n) t from instant.counts where kind='visitor' and day between p_from and p_to group by country order by 2 desc limit 15) x),
      'features', (select coalesce(jsonb_agg(jsonb_build_object('key',key,'n',t) order by t desc),'[]'::jsonb) from (select key, sum(n) t from instant.counts where kind='event' and day between p_from and p_to group by key) x),
      'opted_in_installs', (select count(*) from instant.installs),
      'active_7d', (select count(distinct cid) from instant.active_days where day > current_date - 7),
      'active_30d', (select count(distinct cid) from instant.active_days where day > current_date - 30)
    ) else null end);
end $$;

revoke all on function public.instant_impr(text,text,text,text,text[],int,boolean), public.instant_event(uuid,text,text,boolean,text,text), public.instant_click(text,text,text,boolean), public.instant_report(text,date,date) from public, anon, authenticated;
grant execute on function public.instant_impr(text,text,text,text,text[],int,boolean), public.instant_event(uuid,text,text,boolean,text,text), public.instant_click(text,text,text,boolean), public.instant_report(text,date,date) to anon;
