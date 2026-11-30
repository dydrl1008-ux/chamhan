-- 0109 오늘의 콜 리스트에 이메일 붙이기 — 콜 리스트 업체에는 메일·스토어 주소가 없어서 (상품 주소가 전부 smartstore.naver.com/main/products/번호)
--   ① 같은 상품번호 (메일 발송 대상)  ② 없으면 같은 전화번호 (키워드 콜 리스트 → 메일 발송 대상)
create or replace function lead_emails(p_ids bigint[]) returns table (lead_id bigint, email text, via text)
language sql stable security definer set search_path = public as $$
  with l as (
    select id, substring(product_url from '/products/(\d+)') as pno, regexp_replace(phone, '\D', '', 'g') as ph
    from leads where id = any(p_ids)
  ), a as (
    select distinct on (l.id) l.id, t.email, '상품'::text as via
    from l join mail_targets t on t.email <> '' and substring(t.product_url from '/products/(\d+)') = l.pno
    where l.pno is not null order by l.id, t.id desc
  ), b as (
    select distinct on (l.id) l.id, c.email, '전화'::text as via
    from l join kw_contacts c on c.email <> '' and regexp_replace(c.phone, '\D', '', 'g') = l.ph
    where length(l.ph) >= 9 and l.id not in (select id from a) order by l.id, c.id desc
  ), c2 as (
    select distinct on (l.id) l.id, t.email, '전화'::text as via
    from l join mail_targets t on t.email <> '' and regexp_replace(t.phone, '\D', '', 'g') = l.ph
    where length(l.ph) >= 9 and l.id not in (select id from a) and l.id not in (select id from b) order by l.id, t.id desc
  )
  select * from a union all select * from b union all select * from c2
$$;
revoke all on function lead_emails(bigint[]) from public, anon, authenticated;
grant execute on function lead_emails(bigint[]) to service_role;
