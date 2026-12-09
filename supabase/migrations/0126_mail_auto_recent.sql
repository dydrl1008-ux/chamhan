-- 0126 메일 후보: 직원 자동 발송이 볼 '금지 기간 안의 발송'을 따로 준다 (auto_by · auto_at)
--   recent_by · recent_at = 지금 그대로. 금지 기간 안의 모든 기록 — 수동 발송 엑셀로 뽑은 것('수동 엑셀' 표시) 포함. 수동 뽑기가 다시 뽑지 않을 때 본다
--   auto_by   · auto_at   = 그중 '수동 엑셀' 표시가 없는 기록만. 직원 자동 발송은 이것만 본다 → 수동으로 뽑은 기록은 자동 발송을 막지 않는다
-- 반환 열이 늘어서 지우고 다시 만든다 (mail_candidates_json 은 그대로 — 새 열이 자동으로 같이 나감)
drop function if exists mail_candidates(text, int);
create or replace function mail_candidates(p_keyword text, p_days int default 3)
returns table (id bigint, store_name text, store_url text, email text, phone text, rank_now int, review_cnt int,
               optout boolean, replied boolean, ours text, interest text, recent_by text, recent_at timestamptz, manual_only boolean,
               auto_by text, auto_at timestamptz)
language sql stable security definer set search_path = public as $$
  select t.id, t.store_name, t.store_url, t.email, t.phone, t.rank_now, t.review_cnt,
    exists (select 1 from email_optouts o where o.email = lower(t.email)) as optout,
    exists (select 1 from mail_queue q where lower(q.to_email) = lower(t.email) and q.replied_at is not null) as replied,
    (select why from our_customer_keys() k where k.k = 'n:' || norm_name(t.store_name)
        or (length(regexp_replace(t.phone, '\D', '', 'g')) = 11 and k.k = 'p:' || regexp_replace(t.phone, '\D', '', 'g')) limit 1) as ours,
    (select coalesce(p.name, '') || case when l.status = 'won' then ' 계약' else ' 관심' end
       from leads l left join profiles p on p.id = coalesce(l.assigned_to, l.last_contact_by)
      where l.status in ('interested', 'won')
        and (l.dedupe_key = t.store_key or (l.name_key <> '' and l.name_key = norm_name(t.store_name))
             or (length(regexp_replace(t.phone, '\D', '', 'g')) = 11 and l.phone_key = regexp_replace(t.phone, '\D', '', 'g')))
      order by l.last_result_at desc nulls last limit 1) as interest,
    (select p.name from mail_queue q join profiles p on p.id = q.sender_id
      where lower(q.to_email) = lower(t.email) and q.status in ('queued','sending','sent') and q.queued_at > now() - make_interval(days => p_days)
      order by q.queued_at desc limit 1) as recent_by,
    (select max(q.queued_at) from mail_queue q where lower(q.to_email) = lower(t.email) and q.status in ('queued','sending','sent') and q.queued_at > now() - make_interval(days => p_days)) as recent_at,
    t.manual_only,
    (select p.name from mail_queue q join profiles p on p.id = q.sender_id
      where lower(q.to_email) = lower(t.email) and q.status in ('queued','sending','sent') and q.error is distinct from '수동 엑셀' and q.queued_at > now() - make_interval(days => p_days)
      order by q.queued_at desc limit 1) as auto_by,
    (select max(q.queued_at) from mail_queue q where lower(q.to_email) = lower(t.email) and q.status in ('queued','sending','sent') and q.error is distinct from '수동 엑셀' and q.queued_at > now() - make_interval(days => p_days)) as auto_at
  from mail_targets t
  where p_keyword = any(t.keywords) and t.email <> ''
  order by coalesce(t.rank_now, 999), t.id
$$;
revoke all on function mail_candidates(text, int) from public, anon;
grant execute on function mail_candidates(text, int) to authenticated;

-- 확인용 (한 칸): 금지 기간과, 키워드 몇 개의 자동 발송 가능 수
select '금지 기간 ' || d.days || '일' || E'\n' || coalesce(string_agg(s.line, E'\n' order by s.kw), '아래 키워드로 등록된 메일 대상이 없습니다')
from (select coalesce((select nullif(regexp_replace(value, '\D', '', 'g'), '')::int from app_settings where key = 'mail_recontact_days'), 3) as days) d
left join lateral (
  select kw, kw || ': 이메일 업체 ' || count(*) || '곳 · 추출기로 올린 곳 ' || count(*) filter (where c.manual_only)
         || ' · 자동 발송 가능 ' || count(*) filter (where not c.optout and not c.replied and c.ours is null and c.interest is null and c.auto_by is null)
         || ' (금지 기간 안에 자동으로 보낸 곳 ' || count(*) filter (where c.auto_by is not null)
         || ' · 수동 뽑기 기록만 있는 곳 ' || count(*) filter (where c.recent_by is not null and c.auto_by is null) || ')' as line
  from unnest(array['안토시아닌', '여성용장갑', '여성장갑', '여아패딩조끼', '연양갱', '온도습도계']) kw
  cross join lateral mail_candidates(kw, d.days) c group by kw) s on true
group by d.days;
