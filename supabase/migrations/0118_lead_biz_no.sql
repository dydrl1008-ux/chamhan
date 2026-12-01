-- 0118 콜 리스트 순위 수집 — 연락처 조회에 사업자등록번호 포함 (올린 연락처 → 키워드 콜 리스트 순)
drop function if exists lead_mall_lookup(text[]);
create or replace function lead_mall_lookup(p_malls text[])
returns table (mall text, phone text, email text, src text, biz_no text)
language sql stable security definer set search_path = public as $f$
  with d as (
    select m as mall, norm_name(m) as nk from unnest(p_malls) m
  )
  select d.mall,
    coalesce(nullif(u.phone, ''), k.phone, l.phone, t.phone, '') as phone,
    coalesce(nullif(u.email, ''), k.email, t.email, '') as email,
    case when u.nk is not null then '올린 연락처'
      when k.phone is not null or k.email is not null then '키워드 콜 리스트'
      when l.phone is not null then '콜 리스트'
      when t.phone is not null or t.email is not null then '메일 발송 대상'
      else '' end as src,
    coalesce(nullif(u.biz_no, ''), k.biz_no, '') as biz_no
  from d
  left join lead_mall_contacts u on u.nk = d.nk and d.nk <> ''
  left join lateral (
    select max(phone) filter (where phone <> '') as phone,
           max(email) filter (where email <> '') as email,
           max(biz_no) filter (where biz_no <> '') as biz_no
    from kw_contacts where norm_name(store_name) = d.nk and d.nk <> ''
  ) k on true
  left join lateral (
    select max(phone) filter (where phone <> '') as phone
    from leads where name_key = d.nk and d.nk <> ''
  ) l on true
  left join lateral (
    select max(phone) filter (where phone <> '') as phone,
           max(email) filter (where email <> '') as email
    from mail_targets where norm_name(store_name) = d.nk and d.nk <> ''
  ) t on true
$f$;
revoke all on function lead_mall_lookup(text[]) from public, anon, authenticated;
grant execute on function lead_mall_lookup(text[]) to service_role;

drop function if exists lead_drop_contacts(date);
create or replace function lead_drop_contacts(p_day date)
returns table (mall text, phone text, email text, src text,
  lead_status text, company text, rep text, store_url text, biz_no text)
language sql stable security definer set search_path = public as $f$
  with d as (
    select distinct mall, norm_name(mall) as nk
    from lead_kw_drop where day = p_day
  ),
  k as (
    select distinct on (norm_name(store_name))
      norm_name(store_name) as nk, phone, email, company, rep, biz_no
    from kw_contacts where phone <> '' or email <> ''
    order by norm_name(store_name), id desc
  ),
  l as (
    select distinct on (name_key) name_key as nk, phone, status
    from leads where name_key <> ''
    order by name_key, (phone <> '') desc, id desc
  ),
  m as (
    select distinct on (norm_name(store_name))
      norm_name(store_name) as nk, phone, email
    from mail_targets where phone <> '' or email <> ''
    order by norm_name(store_name), id desc
  )
  select d.mall,
    coalesce(nullif(u.phone, ''), nullif(k.phone, ''),
      nullif(l.phone, ''), nullif(m.phone, ''), '') as phone,
    coalesce(nullif(u.email, ''), nullif(k.email, ''),
      nullif(m.email, ''), '') as email,
    case when u.nk is not null then '올린 연락처'
      when nullif(k.phone, '') is not null or nullif(k.email, '') is not null
        then '키워드 콜 리스트'
      when nullif(l.phone, '') is not null then '콜 리스트'
      when m.nk is not null then '메일 발송 대상'
      else '' end as src,
    coalesce(l.status, '') as lead_status,
    coalesce(nullif(u.company, ''), k.company, '') as company,
    coalesce(nullif(u.rep, ''), k.rep, '') as rep,
    coalesce(u.store_url, '') as store_url,
    coalesce(nullif(u.biz_no, ''), k.biz_no, '') as biz_no
  from d
  left join lead_mall_contacts u on u.nk = d.nk and d.nk <> ''
  left join k on k.nk = d.nk and d.nk <> ''
  left join l on l.nk = d.nk and d.nk <> ''
  left join m on m.nk = d.nk and d.nk <> ''
$f$;
revoke all on function lead_drop_contacts(date) from public, anon, authenticated;
grant execute on function lead_drop_contacts(date) to service_role;
