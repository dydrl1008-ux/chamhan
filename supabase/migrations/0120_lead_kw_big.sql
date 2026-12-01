-- 0120 콜 리스트 순위 수집 — 키워드별 오픈마켓·대형몰 수 (미연락 계산에서 빼기 위함)
create or replace function lead_kw_big(p_day date, p_big text[])
returns table (keyword text, big int)
language sql stable security definer
set search_path = public as $f$
  with it as (
    select s.keyword, x->>'m' as m,
      lower(regexp_replace(x->>'m',
        '\s|\(주\)|주식회사|공식|스토어$', '', 'g')) as k
    from lead_kw_snap s
    cross join lateral jsonb_array_elements(s.items) x
    where s.day = p_day and coalesce(x->>'m', '') <> ''
  )
  select keyword, count(distinct norm_name(m))::int
  from it
  where k = any(p_big)
    or k ~ '^(g마켓|지마켓|옥션|11번가)'
  group by keyword
$f$;
revoke all on function lead_kw_big(date, text[])
  from public, anon, authenticated;
grant execute on function lead_kw_big(date, text[]) to service_role;
