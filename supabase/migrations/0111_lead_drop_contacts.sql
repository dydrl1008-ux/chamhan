-- 0111 하락 업체에 이미 갖고 있는 연락처 붙이기 — 몰 이름(norm_name)으로 키워드 콜 리스트 · 콜 리스트(leads) · 메일 발송 대상에서 찾는다. 새로 수집하지 않음
create or replace function lead_drop_contacts(p_day date) returns table (mall text, phone text, email text, src text, lead_status text)
language sql stable security definer set search_path = public as $$
  with d as (select distinct mall, norm_name(mall) as nk from lead_kw_drop where day = p_day),
  k as (select distinct on (norm_name(store_name)) norm_name(store_name) as nk, phone, email from kw_contacts where phone <> '' or email <> '' order by norm_name(store_name), id desc),
  l as (select distinct on (name_key) name_key as nk, phone, status from leads where name_key <> '' order by name_key, (phone <> '') desc, id desc),
  m as (select distinct on (norm_name(store_name)) norm_name(store_name) as nk, phone, email from mail_targets where phone <> '' or email <> '' order by norm_name(store_name), id desc)
  select d.mall,
    coalesce(nullif(k.phone, ''), nullif(l.phone, ''), nullif(m.phone, ''), '') as phone,
    coalesce(nullif(k.email, ''), nullif(m.email, ''), '') as email,
    case when nullif(k.phone, '') is not null or nullif(k.email, '') is not null then '키워드 콜 리스트' when nullif(l.phone, '') is not null then '콜 리스트' when m.nk is not null then '메일 발송 대상' else '' end as src,
    coalesce(l.status, '') as lead_status
  from d left join k on k.nk = d.nk and d.nk <> '' left join l on l.nk = d.nk and d.nk <> '' left join m on m.nk = d.nk and d.nk <> ''
$$;
revoke all on function lead_drop_contacts(date) from public, anon, authenticated;
grant execute on function lead_drop_contacts(date) to service_role;
