-- 0127 내 메뉴 · 홈 위젯 — 사람마다 자주 쓰는 메뉴를 골라 모으고(왼쪽 메뉴 ☆), 고른 메뉴가 홈에 카드로 나온다
--   user_nav 는 한 사람 한 줄. 표는 RLS 로 막아 두고 서버에서만 '본인 줄'을 읽고 쓴다 (다른 사람 것은 볼 수 없음)
--   이 SQL 을 돌리기 전에는 왼쪽 메뉴·홈이 예전 그대로 보인다 (☆ · 내 메뉴 · 위젯이 안 나옴)
create table if not exists user_nav (
  user_id    uuid primary key references profiles(id) on delete cascade,
  menu       text[] not null default '{}',     -- 내 메뉴: 메뉴 주소(/calls …) — 보이는 순서대로
  w_order    text[] not null default '{}',     -- 홈 위젯 카드 순서 (여기 없는 주소는 내 메뉴 순서대로 뒤에 붙는다)
  w_off      text[] not null default '{}',     -- 내 메뉴에는 두고 홈 위젯만 꺼 둔 주소
  updated_at timestamptz not null default now()
);
alter table user_nav enable row level security;

-- 순위 체크 요약 (홈 위젯용) — 「순위 체크」 화면 맨 위 숫자와 같은 기준으로 한 사람의 등록 상품을 한 번에 센다
--   순위 0 = 100위 밖 (없는 것으로 본다)
--   하락   = 직전 조회보다 순위가 내려갔거나, 직전엔 100위 안이었는데 이번에 100위 밖
--   상승   = 직전 조회보다 올라갔거나, 직전엔 없었는데 이번에 100위 안
--   out100 = 조회는 됐는데 100위 밖
create or replace function rank_watch_summary(p_user uuid)
returns table (total int, down int, up int, out100 int, last_at timestamptz)
language sql stable security definer set search_path = public as $$
  select count(*)::int,
         (count(*) filter (where (cur is null and prev is not null and cur_at is not null) or (cur is not null and prev is not null and cur > prev)))::int,
         (count(*) filter (where (cur is not null and prev is null) or (cur is not null and prev is not null and cur < prev)))::int,
         (count(*) filter (where cur is null and cur_at is not null))::int,
         max(cur_at)
  from (select case when r.cur_rank > 0 then r.cur_rank end as cur, case when r.prev_rank > 0 then r.prev_rank end as prev, r.cur_at
          from rank_watch_items i left join rank_watch_ranks r on r.watch_id = i.id::text
         where i.active and i.user_id = p_user) w
$$;
revoke all on function rank_watch_summary(uuid) from public, anon, authenticated;
grant execute on function rank_watch_summary(uuid) to service_role;

-- 확인용 (한 칸): 표가 만들어졌는지 + 순위 체크 상품이 많은 5명의 요약 (「순위 체크」 화면 숫자와 같아야 한다)
select 'user_nav 표 ' || (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'user_nav') || '칸 · 저장한 사람 ' || (select count(*) from user_nav) || '명'
    || E'\n' || coalesce((
      select string_agg(p.name || ': 상품 ' || s.total || ' · 하락 ' || s.down || ' · 상승 ' || s.up || ' · 100위 밖 ' || s.out100, E'\n' order by s.total desc, p.name)
        from (select user_id from rank_watch_items where active group by user_id order by count(*) desc limit 5) u
        join profiles p on p.id = u.user_id
        cross join lateral rank_watch_summary(u.user_id) s), '순위 체크에 등록된 상품이 없습니다');
