-- 0110 콜 리스트용 순위 수집을 워크허브가 직접 (지수 프로그램) — 1단계: 수집·기록·하락 미리보기만. 콜 리스트(leads)·배분에는 아직 연결하지 않는다
create table if not exists lead_kw (
  keyword   text primary key,
  active    boolean not null default true,
  prio      int not null default 0,              -- 클수록 먼저 조회 (콜 리스트에 업체가 많은 키워드)
  added_at  timestamptz not null default now(),
  last_day  date,                                -- 마지막으로 조회에 성공한 날 (KST)
  last_at   timestamptz,
  last_n    int,                                 -- 그때 받은 상품 수
  last_ms   int,                                 -- 그때 걸린 시간
  try_day   date,                                -- 마지막으로 시도한 날
  fail      int not null default 0,              -- try_day 에 실패한 횟수
  last_err  text
);
create index if not exists lead_kw_todo on lead_kw(prio desc, keyword) where active;
alter table lead_kw enable row level security;

create table if not exists lead_kw_snap (         -- 키워드 × 날짜 한 줄. items = [{r 순위, p 상품번호, m 몰, u 주소, t 상품명, v 리뷰}]
  keyword    text not null,
  day        date not null,
  items      jsonb not null,
  n          int not null default 0,
  fetched_at timestamptz not null default now(),
  primary key (keyword, day)
);
create index if not exists lead_kw_snap_day on lead_kw_snap(day);
alter table lead_kw_snap enable row level security;

create table if not exists lead_kw_drop (         -- 하락 미리보기: 40위 안에 있다가 10위 이상 밀렸거나 100위 밖으로 나간 몰 (기존 push_leads.py 와 같은 규칙)
  day       date not null,
  keyword   text not null,
  mall      text not null,
  pid       text not null default '',
  url       text not null default '',
  title     text not null default '',
  rank_prev int not null,
  rank_now  int not null,                        -- 101 = 100위 밖
  prev_day  date not null,
  primary key (day, keyword, mall)
);
alter table lead_kw_drop enable row level security;

-- 키워드 처음 채우기: 지금 콜 리스트에 있는 키워드 전부, 업체 수가 많은 키워드부터
insert into lead_kw(keyword, prio)
select trim(keyword), count(*) from leads where trim(keyword) <> '' group by trim(keyword)
on conflict (keyword) do update set prio = excluded.prio;
