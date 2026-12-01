-- 0116 콜 리스트 순위 수집 — 낮에 「지금 다시 조회」한 순위를 아침 기록과 따로 보관 (하락 판정은 아침 기록 그대로)
alter table lead_kw_snap add column if not exists now_items jsonb;
alter table lead_kw_snap add column if not exists now_at timestamptz;
alter table lead_kw_snap add column if not exists now_by uuid references profiles(id) on delete set null;
