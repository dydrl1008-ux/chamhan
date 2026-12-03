-- 0123 오늘의 콜 리스트 추가 배분 (평일 12:30) + 콜 리스트 관리 화면용 집계
--   · 아침 10:00 이후에 수집된 하락 업체만 얹는다. 이미 나간 건은 회수하지 않는다
create or replace function leads_assign_more(
  p_date date default (now() at time zone 'Asia/Seoul')::date)
returns int
language plpgsql security definer
set search_path = public as $f$
declare
  src text := coalesce((select replace(value, '"', '')
    from app_settings where key = 'lead_source'), 'ykad');
  d0 timestamptz := (p_date::text || ' 00:00:00+09')::timestamptz;
  n int := 0; np int; r record; pick uuid; i int := 0;
begin
  if auth.uid() is not null and not can_see_all() then
    raise exception '권한 없음';
  end if;
  if src not in ('rank', 'both') then return 0; end if;
  perform leads_from_drops(p_date);
  perform leads_rescore();
  perform leads_exclude_ours();

  create temp table if not exists _more(
    id uuid primary key, name text, ord int,
    got int default 0) on commit drop;
  delete from _more where true;
  insert into _more(id, name, ord)
  select sp.id, sp.name,
    row_number() over (order by sp.name, sp.id) - 1
  from lead_recipients() sp;
  select count(*) into np from _more;
  if np = 0 then return 0; end if;

  for r in
    select l.id, l.rejected_by from leads l
    where l.status = 'new' and l.drop_at >= d0
    order by (l.rank_prev <= 40) desc,
      (l.rank_now - l.rank_prev) desc, l.id
  loop
    select _more.id into pick from _more
    where _more.id is distinct from r.rejected_by
    order by got asc, ((ord - (i % np)) + np) % np, name
    limit 1;
    if pick is null then continue; end if;
    update leads set status = 'assigned', assigned_to = pick,
      assigned_date = p_date where id = r.id;
    update _more set got = got + 1 where id = pick;
    i := i + 1; n := n + 1;
  end loop;

  insert into notifications(user_id, kind, title, body, link)
  select id, 'lead', '오늘의 콜 리스트 추가 ' || got || '건',
    '오전에 수집된 순위 하락 업체가 더 들어왔습니다.', '/calls'
  from _more where got > 0;
  return n;
end $f$;
revoke all on function leads_assign_more(date)
  from public, anon;
grant execute on function leads_assign_more(date)
  to authenticated, service_role;

do $f$
begin
  perform cron.unschedule('leads_assign_more');
exception when others then null;
end $f$;
select cron.schedule('leads_assign_more', '30 3 * * 1-5',
  $f$select leads_assign_more()$f$);

-- 콜 리스트 관리 화면: 상태별 전체 건수 · 오늘 배분 현황 (화면 권한은 페이지에서 확인)
create or replace function leads_status_counts()
returns table (status text, cnt int)
language sql stable security definer
set search_path = public as $f$
  select status, count(*)::int from leads group by status
$f$;
create or replace function leads_today_counts(p_date date)
returns table (assigned_to uuid, status text, cnt int)
language sql stable security definer
set search_path = public as $f$
  select assigned_to, status, count(*)::int from leads
  where assigned_date = p_date group by 1, 2
$f$;
revoke all on function leads_status_counts()
  from public, anon, authenticated;
revoke all on function leads_today_counts(date)
  from public, anon, authenticated;
grant execute on function leads_status_counts() to service_role;
grant execute on function leads_today_counts(date) to service_role;
