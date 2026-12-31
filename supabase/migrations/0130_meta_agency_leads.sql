-- 0130 메타 대행사 문의 — 대행사용 인스턴트 양식(「셀팜 대행사 디비」·「셀팜 플레이스 대행사 디비」 탭)으로 들어온 문의를 메타팀 DB(meta_leads)와 섞지 않고 따로 받는다.
-- 총괄·대표만 본다 (화면: 메타 DB → 대행사). 표는 RLS 로 막아 두고 서버에서만 읽고 쓴다
create table if not exists meta_agency_leads (
  id bigint generated always as identity primary key,
  ext_id text not null unique,                 -- 메타 리드 ID (l:… 에서 l: 을 뗀 값)
  received_at timestamptz not null,            -- 접수 시각
  kind text not null default '',               -- 쇼핑 / 플레이스 (들어온 탭)
  campaign text not null default '',           -- 캠페인 이름
  ad_name text not null default '',
  form_name text not null default '',
  platform text not null default '',           -- ig / fb …
  company text not null default '',            -- 업체명 (양식 답변)
  name text not null default '',
  phone text not null default '',
  phone_key text not null default '',
  status text not null default '미연락',
  memo text not null default '',
  updated_by uuid references profiles(id),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists meta_agency_leads_at on meta_agency_leads(received_at desc);
alter table meta_agency_leads enable row level security;
select '0130 완료 — meta_agency_leads 줄 수: ' || count(*) as result from meta_agency_leads;
