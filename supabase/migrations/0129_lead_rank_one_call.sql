-- 0129 콜 리스트 순위 수집 — 무거운 함수 3개를 한 번에 받기
-- 지금까지는 결과를 1,000줄씩 나눠 받았는데, 그때마다 함수가 처음부터 다시 돌아 화면 한 번에 수십 초가 걸렸다.
-- 계산은 그대로 두고(기존 함수를 그대로 부른다) 결과만 한 덩어리로 돌려준다. 표·데이터는 바꾸지 않는다.
create or replace function lead_kw_done_all(p_day date) returns jsonb
language sql stable security definer set search_path = public as $f$
  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from lead_kw_done(p_day) t
$f$;
create or replace function lead_kw_big_all(p_day date, p_big text[]) returns jsonb
language sql stable security definer set search_path = public as $f$
  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from lead_kw_big(p_day, p_big) t
$f$;
create or replace function lead_drop_contacts_all(p_day date) returns jsonb
language sql stable security definer set search_path = public as $f$
  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from lead_drop_contacts(p_day) t
$f$;
revoke all on function lead_kw_done_all(date) from public, anon, authenticated;
revoke all on function lead_kw_big_all(date, text[]) from public, anon, authenticated;
revoke all on function lead_drop_contacts_all(date) from public, anon, authenticated;
grant execute on function lead_kw_done_all(date) to service_role;
grant execute on function lead_kw_big_all(date, text[]) to service_role;
grant execute on function lead_drop_contacts_all(date) to service_role;
notify pgrst, 'reload schema';
select string_agg(line, E'\n' order by ord) from (
  select 1 as ord, '함수 ' || count(*) || '개 (3개면 정상)' as line from pg_proc where proname in ('lead_kw_done_all', 'lead_kw_big_all', 'lead_drop_contacts_all')
  union all select 2, '오늘 미연락 계산 줄 수: ' || jsonb_array_length(lead_kw_done_all((now() at time zone 'Asia/Seoul')::date))
  union all select 3, '오늘 하락 업체 연락처 줄 수: ' || jsonb_array_length(lead_drop_contacts_all((now() at time zone 'Asia/Seoul')::date))
) s;
