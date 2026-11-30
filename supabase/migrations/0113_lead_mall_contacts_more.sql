-- 0113 올린 연락처에 수집기 결과의 나머지 항목도 저장 (상호 · 대표자 · 소재지 · 사업자번호 · 통판신고번호 · 스토어 주소)
create table if not exists lead_mall_contacts (
  nk         text primary key,
  mall       text not null,
  phone      text not null default '',
  email      text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles(id) on delete set null
);
alter table lead_mall_contacts enable row level security;
alter table lead_mall_contacts add column if not exists company   text not null default '';
alter table lead_mall_contacts add column if not exists rep       text not null default '';
alter table lead_mall_contacts add column if not exists addr      text not null default '';
alter table lead_mall_contacts add column if not exists biz_no    text not null default '';
alter table lead_mall_contacts add column if not exists mail_no   text not null default '';
alter table lead_mall_contacts add column if not exists store_url text not null default '';

drop function if exists lead_contacts_upsert(jsonb, uuid);
create or replace function lead_contacts_upsert(p_rows jsonb, p_by uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with x as (
    select distinct on (norm_name(r->>'mall')) norm_name(r->>'mall') as nk, trim(r->>'mall') as mall, coalesce(r->>'phone', '') as phone, lower(coalesce(r->>'email', '')) as email,
      coalesce(r->>'company', '') as company, coalesce(r->>'rep', '') as rep, coalesce(r->>'addr', '') as addr, coalesce(r->>'biz_no', '') as biz_no, coalesce(r->>'mail_no', '') as mail_no, coalesce(r->>'store_url', '') as store_url
    from jsonb_array_elements(p_rows) r where norm_name(r->>'mall') <> '' and (coalesce(r->>'phone', '') <> '' or coalesce(r->>'email', '') <> '')
    order by norm_name(r->>'mall')
  ), u as (
    insert into lead_mall_contacts(nk, mall, phone, email, company, rep, addr, biz_no, mail_no, store_url, updated_by)
    select nk, mall, phone, email, company, rep, addr, biz_no, mail_no, store_url, p_by from x
    on conflict (nk) do update set mall = excluded.mall,
      phone = coalesce(nullif(excluded.phone, ''), lead_mall_contacts.phone), email = coalesce(nullif(excluded.email, ''), lead_mall_contacts.email),
      company = coalesce(nullif(excluded.company, ''), lead_mall_contacts.company), rep = coalesce(nullif(excluded.rep, ''), lead_mall_contacts.rep),
      addr = coalesce(nullif(excluded.addr, ''), lead_mall_contacts.addr), biz_no = coalesce(nullif(excluded.biz_no, ''), lead_mall_contacts.biz_no),
      mail_no = coalesce(nullif(excluded.mail_no, ''), lead_mall_contacts.mail_no), store_url = coalesce(nullif(excluded.store_url, ''), lead_mall_contacts.store_url),
      updated_at = now(), updated_by = p_by
    returning 1
  ) select count(*) into n from u;
  return n;
end $$;
revoke all on function lead_contacts_upsert(jsonb, uuid) from public, anon, authenticated;
grant execute on function lead_contacts_upsert(jsonb, uuid) to service_role;

drop function if exists lead_drop_contacts(date);
create or replace function lead_drop_contacts(p_day date) returns table (mall text, phone text, email text, src text, lead_status text, company text, rep text, store_url text)
language sql stable security definer set search_path = public as $$
  with d as (select distinct mall, norm_name(mall) as nk from lead_kw_drop where day = p_day),
  u as (select * from lead_mall_contacts),
  k as (select distinct on (norm_name(store_name)) norm_name(store_name) as nk, phone, email, company, rep from kw_contacts where phone <> '' or email <> '' order by norm_name(store_name), id desc),
  l as (select distinct on (name_key) name_key as nk, phone, status from leads where name_key <> '' order by name_key, (phone <> '') desc, id desc),
  m as (select distinct on (norm_name(store_name)) norm_name(store_name) as nk, phone, email from mail_targets where phone <> '' or email <> '' order by norm_name(store_name), id desc)
  select d.mall,
    coalesce(nullif(u.phone, ''), nullif(k.phone, ''), nullif(l.phone, ''), nullif(m.phone, ''), '') as phone,
    coalesce(nullif(u.email, ''), nullif(k.email, ''), nullif(m.email, ''), '') as email,
    case when u.nk is not null then '올린 연락처' when nullif(k.phone, '') is not null or nullif(k.email, '') is not null then '키워드 콜 리스트' when nullif(l.phone, '') is not null then '콜 리스트' when m.nk is not null then '메일 발송 대상' else '' end as src,
    coalesce(l.status, '') as lead_status,
    coalesce(nullif(u.company, ''), k.company, '') as company, coalesce(nullif(u.rep, ''), k.rep, '') as rep, coalesce(u.store_url, '') as store_url
  from d left join u on u.nk = d.nk and d.nk <> '' left join k on k.nk = d.nk and d.nk <> '' left join l on l.nk = d.nk and d.nk <> '' left join m on m.nk = d.nk and d.nk <> ''
$$;
revoke all on function lead_drop_contacts(date) from public, anon, authenticated;
grant execute on function lead_drop_contacts(date) to service_role;

-- 몰 이름 → 갖고 있는 연락처 (올린 연락처 > 키워드 콜 리스트 > 콜 리스트 > 메일 발송 대상). 순위표·연락처 현황이 같이 쓴다
create or replace view lead_mall_phone as
  select nk, max(phone) filter (where phone <> '') as phone, max(email) filter (where email <> '') as email, min(pr) as pr from (
    select nk, phone, email, 1 as pr from lead_mall_contacts
    union all select norm_name(store_name), phone, email, 2 from kw_contacts where phone <> '' or email <> ''
    union all select name_key, phone, '', 3 from leads where name_key <> '' and phone <> ''
    union all select norm_name(store_name), phone, email, 4 from mail_targets where phone <> '' or email <> ''
  ) x where nk <> '' group by nk;
revoke all on lead_mall_phone from public, anon, authenticated;

create or replace function lead_mall_lookup(p_malls text[]) returns table (mall text, phone text, email text, src text)
language sql stable security definer set search_path = public as $$
  select m, coalesce(c.phone, ''), coalesce(c.email, ''), case c.pr when 1 then '올린 연락처' when 2 then '키워드 콜 리스트' when 3 then '콜 리스트' when 4 then '메일 발송 대상' else '' end
  from unnest(p_malls) m left join lead_mall_phone c on c.nk = norm_name(m) and norm_name(m) <> ''
$$;
revoke all on function lead_mall_lookup(text[]) from public, anon, authenticated;
grant execute on function lead_mall_lookup(text[]) to service_role;

-- 키워드별 연락처 현황: 그날 기록의 상위 100위 중 몰 이름이 있는 곳(가격비교 제외) 몇 곳, 그중 전화 있는 곳 몇 곳
alter table lead_kw add column if not exists cov_day date;
alter table lead_kw add column if not exists cov_malls int;
alter table lead_kw add column if not exists cov_phone int;
create or replace function lead_kw_coverage_refresh(p_day date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int; tm bigint; tp bigint;
begin
  create temp table _mp on commit drop as select nk from lead_mall_phone where phone is not null;
  create index on _mp(nk);
  with it as (
    select s.keyword, norm_name(x->>'m') as nk from lead_kw_snap s, jsonb_array_elements(s.items) x where s.day = p_day and coalesce(x->>'m', '') <> ''
  ), g as (
    select keyword, count(distinct nk) as malls, count(distinct nk) filter (where exists (select 1 from _mp where _mp.nk = it.nk)) as ph from it where nk <> '' group by keyword
  ), u as (
    update lead_kw k set cov_day = p_day, cov_malls = g.malls, cov_phone = g.ph from g where k.keyword = g.keyword returning g.malls, g.ph
  ) select count(*), coalesce(sum(malls), 0), coalesce(sum(ph), 0) into n, tm, tp from u;
  return jsonb_build_object('keywords', n, 'malls', tm, 'phone', tp);
end $$;
revoke all on function lead_kw_coverage_refresh(date) from public, anon, authenticated;
grant execute on function lead_kw_coverage_refresh(date) to service_role;
