-- 0119 콜 리스트 순위 수집 — 키워드별 "이미 연락했거나 누가 가져간 몰" 수 (왼쪽 목록 미연락 계산용)
create or replace function lead_kw_done(p_day date)
returns table (keyword text, done int)
language sql stable security definer
set search_path = public as $f$
  with c as (
    select mall from lead_calls where result <> ''
    union
    select mall from lead_claims where until > now()
  )
  select s.keyword, count(distinct c.mall)::int
  from lead_kw_snap s
  cross join lateral jsonb_array_elements(s.items) x
  join c on c.mall = x->>'m'
  where s.day = p_day
  group by s.keyword
$f$;
revoke all on function lead_kw_done(date)
  from public, anon, authenticated;
grant execute on function lead_kw_done(date) to service_role;
