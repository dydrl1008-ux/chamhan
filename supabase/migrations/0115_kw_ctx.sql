-- 0115 키워드 참고 정보 저장 (월 검색량 · 시즌 흐름) — 화면을 열 때마다 외부 API 를 부르지 않게 며칠 보관
create table if not exists kw_ctx (
  keyword   text primary key,
  vol_pc    int,
  vol_mo    int,
  vol_at    timestamptz,
  season    jsonb,
  season_at timestamptz
);
alter table kw_ctx enable row level security;
