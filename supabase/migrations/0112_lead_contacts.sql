-- 0112 하락 업체 연락처 직접 올리기 — 엑셀(몰 이름 · 전화 · 이메일)을 올리면 몰 이름으로 하락표에 붙는다. 올린 연락처가 기존 표(키워드 콜 리스트 등)보다 먼저
-- (표 이름은 lead_mall_contacts — lead_contacts 는 이미 콜 이력 표로 쓰고 있음)
create table if not exists lead_mall_contacts (
  nk         text primary key,                     -- norm_name(몰 이름)
  mall       text not null,
  phone      text not null default '',
  email      text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles(id) on delete set null
);
alter table lead_mall_contacts enable row level security;
create or replace function lead_contacts_upsert(p_rows jsonb, p_by uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with x as (
    select distinct on (norm_name(r->>'mall')) norm_name(r->>'mall') as nk, trim(r->>'mall') as mall, coalesce(r->>'phone', '') as phone, lower(coalesce(r->>'email', '')) as email
    from jsonb_array_elements(p_rows) r where norm_name(r->>'mall') <> '' and (coalesce(r->>'phone', '') <> '' or coalesce(r->>'email', '') <> '')
    order by norm_name(r->>'mall')
  ), u as (
    insert into lead_mall_contacts(nk, mall, phone, email, updated_by) select nk, mall, phone, email, p_by from x
    on conflict (nk) do update set mall = excluded.mall, phone = coalesce(nullif(excluded.phone, ''), lead_mall_contacts.phone), email = coalesce(nullif(excluded.email, ''), lead_mall_contacts.email), updated_at = now(), updated_by = p_by
    returning 1
  ) select count(*) into n from u;
  return n;
end $$;
revoke all on function lead_contacts_upsert(jsonb, uuid) from public, anon, authenticated;
grant execute on function lead_contacts_upsert(jsonb, uuid) to service_role;

create or replace function lead_drop_contacts(p_day date) returns table (mall text, phone text, email text, src text, lead_status text)
language sql stable security definer set search_path = public as $$
  with d as (select distinct mall, norm_name(mall) as nk from lead_kw_drop where day = p_day),
  u as (select nk, phone, email from lead_mall_contacts),
  k as (select distinct on (norm_name(store_name)) norm_name(store_name) as nk, phone, email from kw_contacts where phone <> '' or email <> '' order by norm_name(store_name), id desc),
  l as (select distinct on (name_key) name_key as nk, phone, status from leads where name_key <> '' order by name_key, (phone <> '') desc, id desc),
  m as (select distinct on (norm_name(store_name)) norm_name(store_name) as nk, phone, email from mail_targets where phone <> '' or email <> '' order by norm_name(store_name), id desc)
  select d.mall,
    coalesce(nullif(u.phone, ''), nullif(k.phone, ''), nullif(l.phone, ''), nullif(m.phone, ''), '') as phone,
    coalesce(nullif(u.email, ''), nullif(k.email, ''), nullif(m.email, ''), '') as email,
    case when u.nk is not null then '올린 연락처' when nullif(k.phone, '') is not null or nullif(k.email, '') is not null then '키워드 콜 리스트' when nullif(l.phone, '') is not null then '콜 리스트' when m.nk is not null then '메일 발송 대상' else '' end as src,
    coalesce(l.status, '') as lead_status
  from d left join u on u.nk = d.nk and d.nk <> '' left join k on k.nk = d.nk and d.nk <> '' left join l on l.nk = d.nk and d.nk <> '' left join m on m.nk = d.nk and d.nk <> ''
$$;
revoke all on function lead_drop_contacts(date) from public, anon, authenticated;
grant execute on function lead_drop_contacts(date) to service_role;
