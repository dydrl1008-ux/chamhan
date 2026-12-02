-- 0121 메타 DB 연락 기록에 카톡 캡처 이미지 첨부 — 비공개 저장소, 로그인한 담당자·팀장에게만 1시간짜리 주소로 보여 준다
alter table meta_contacts
  add column if not exists imgs text[] not null default '{}';
insert into storage.buckets (id, name, public)
  values ('meta-chat', 'meta-chat', false)
  on conflict (id) do nothing;
