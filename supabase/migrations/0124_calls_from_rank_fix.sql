-- 0124 오늘의 콜 리스트 ← 순위 수집: 실제 규모에서 드러난 오류 수정 + 안전장치
--   · 같은 전화번호·같은 스토어 주소를 가진 몰이 여러 개면 넣는 단계에서 오류가 나 배분 전체가 취소되던 문제 → 한 줄만 남김
--   · 가져오기가 실패하거나 가져온 업체가 0곳이면 예전 방식으로 배분하고 총괄·대표에게 알림 (아침에 리스트가 비는 일 방지)
create or replace function leads_from_drops(p_day date)
returns int
language plpgsql security definer
set search_path = public as $f$
declare
  n int := 0; m int := 0;
  recontact int := coalesce((select value::int from app_settings
    where key = 'lead_recontact_days'), 3);
  big text[] := array[
    'g마켓','지마켓','옥션','11번가','쿠팡','ssg','ssg.com','쓱닷컴',
    '신세계몰','이마트몰','롯데on','롯데온','롯데홈쇼핑','롯데백화점',
    '롯데마트','인터파크','위메프','티몬','gsshop','gs샵','gs홈쇼핑',
    'cj온스타일','cjonstyle','현대hmall','hmall','현대홈쇼핑',
    '더현대닷컴','현대백화점','신세계백화점','신세계라이브쇼핑','ak몰',
    'akmall','갤러리아몰','홈플러스','ns홈쇼핑','nsmall','공영쇼핑',
    '홈앤쇼핑','sk스토아','k쇼핑','하이마트','롯데하이마트','전자랜드',
    '알리익스프레스','테무','카카오톡선물하기','카카오톡쇼핑하기',
    '올리브영','다이소몰','무신사','오늘의집','컬리','마켓컬리'];
begin
  if auth.uid() is not null and not can_see_all() then
    raise exception '권한 없음';
  end if;
  drop table if exists _dr;
  create temp table _dr(
    nk text primary key, mall text, keyword text, url text,
    rank_prev int, rank_now int,
    phone text, pk text, store_url text, dk text, lead_id bigint
  ) on commit drop;

  -- 몰마다 한 줄: 1페이지(40위 안)에 있던 건 먼저, 그다음 하락 폭 큰 키워드
  insert into _dr(nk, mall, keyword, url, rank_prev, rank_now)
  select distinct on (z.nk) z.nk, z.mall, z.keyword, z.url,
    z.rank_prev, z.rank_now
  from (
    select norm_name(d.mall) as nk, d.*,
      lower(regexp_replace(d.mall,
        '\s|\(주\)|주식회사|공식|스토어$', '', 'g')) as k
    from lead_drops_all(p_day) d
  ) z
  where z.nk <> '' and not (z.k = any(big))
    and z.k !~ '^(g마켓|지마켓|옥션|11번가)'
  order by z.nk, (z.rank_prev <= 40) desc,
    (z.rank_now - z.rank_prev) desc, z.rank_prev, z.keyword;

  -- 010 번호: 올린 연락처 → 키워드 콜 리스트 → 콜 리스트 → 메일 발송 대상
  update _dr d set phone = c.phone,
    pk = regexp_replace(c.phone, '\D', '', 'g'),
    store_url = c.store_url
  from (
    select distinct on (y.nk) y.nk, y.phone, y.store_url
    from (
      select u.nk, u.phone, u.store_url, 1 as pri
      from lead_mall_contacts u
      union all
      select norm_name(k.store_name), k.phone, k.store_url, 2
      from kw_contacts k where k.phone <> ''
      union all
      select l.name_key, l.phone, l.store_url, 3
      from leads l where l.phone <> ''
      union all
      select norm_name(t.store_name), t.phone, t.store_url, 4
      from mail_targets t where t.phone <> ''
    ) y
    where regexp_replace(y.phone, '\D', '', 'g') ~ '^010\d{8}$'
    order by y.nk, y.pri
  ) c
  where c.nk = d.nk;
  delete from _dr where phone is null;

  -- 누가 가져갔거나, 최근에 결과를 남겼거나, 계약된 업체는 뺀다
  delete from _dr d where exists (
    select 1 from lead_claims c
    where c.nk = d.nk and c.until > now());
  delete from _dr d where exists (
    select 1 from lead_calls c
    where c.nk = d.nk and c.result <> ''
      and (c.result = '계약' or c.result_at >
        now() - make_interval(days => recontact)));
  -- 콜 리스트에서 이미 진행 중(배분·부재·관심·거절·계약·제외)인 업체도 뺀다
  delete from _dr d where exists (
    select 1 from leads l
    where l.status <> 'new'
      and l.name_key <> '' and l.name_key = d.nk);
  delete from _dr d where exists (
    select 1 from leads l
    where l.status <> 'new' and l.phone_key = d.pk);

  -- 같은 전화번호(한 판매자의 여러 스토어)는 한 줄만 남긴다
  delete from _dr d where d.nk in (
    select z.nk from (
      select x.nk, row_number() over (partition by x.pk
        order by (x.rank_prev <= 40) desc,
          (x.rank_now - x.rank_prev) desc, x.rank_prev, x.nk) as rn
      from _dr x) z
    where z.rn > 1);
  -- 넣을 때 쓰는 키(스토어 주소 > 전화번호)도 겹치지 않게
  update _dr d set dk = coalesce(
    nullif(lower(regexp_replace(coalesce(d.store_url, ''),
      '^https?://(www\.|m\.)?|/+$|\?.*$', '', 'g')), ''),
    'p:' || d.pk);
  delete from _dr d where d.nk in (
    select z.nk from (
      select x.nk, row_number() over (partition by x.dk
        order by (x.rank_prev <= 40) desc,
          (x.rank_now - x.rank_prev) desc, x.rank_prev, x.nk) as rn
      from _dr x) z
    where z.rn > 1);

  -- 이미 콜 리스트에 대기 중이면 그 줄을 갱신 (이름 → 전화 순으로 찾는다)
  update _dr d set lead_id = (
    select min(l.id) from leads l
    where l.status = 'new' and l.name_key = d.nk)
  where d.nk <> '';
  update _dr d set lead_id = (
    select min(l.id) from leads l
    where l.status = 'new' and l.phone_key = d.pk)
  where d.lead_id is null;
  -- 두 몰이 같은 대기 줄에 걸리면 한 몰만 그 줄을 쓴다
  delete from _dr d where d.lead_id is not null and d.nk in (
    select z.nk from (
      select x.nk, row_number() over (partition by x.lead_id
        order by (x.rank_prev <= 40) desc,
          (x.rank_now - x.rank_prev) desc, x.rank_prev, x.nk) as rn
      from _dr x where x.lead_id is not null) z
    where z.rn > 1);

  update leads l set
    rank_prev = d.rank_prev, rank_now = d.rank_now,
    keyword = d.keyword,
    product_url = coalesce(nullif(d.url, ''), l.product_url),
    phone = case when l.phone_key ~ '^010\d{8}$'
      then l.phone else d.phone end,
    drop_day = p_day, drop_at = now(), updated_at = now()
  from _dr d
  where l.id = d.lead_id
    and (l.drop_day is null or l.drop_day < p_day);
  get diagnostics n = row_count;

  -- 없으면 새로 넣는다. 같은 키의 줄이 이미 있으면(대기 중일 때만) 갱신
  insert into leads(store_name, store_url, product_url, keyword,
    phone, rank_now, rank_prev, source, dedupe_key,
    drop_day, drop_at)
  select d.mall, coalesce(d.store_url, ''), d.url, d.keyword,
    d.phone, d.rank_now, d.rank_prev, '순위 수집', d.dk,
    p_day, now()
  from _dr d
  where d.lead_id is null
  on conflict (dedupe_key) do update set
    rank_prev = excluded.rank_prev, rank_now = excluded.rank_now,
    keyword = excluded.keyword,
    product_url = coalesce(nullif(excluded.product_url, ''),
      leads.product_url),
    drop_day = excluded.drop_day, drop_at = excluded.drop_at
  where leads.status = 'new'
    and (leads.drop_day is null
      or leads.drop_day < excluded.drop_day);
  get diagnostics m = row_count;
  return n + m;
end $f$;
revoke all on function leads_from_drops(date)
  from public, anon;
grant execute on function leads_from_drops(date)
  to authenticated, service_role;

-- 매일 배분: 가져오기가 실패하거나 0곳이면 예전 방식으로 배분하고 알린다
create or replace function leads_assign_today(
  p_date date default (now() at time zone 'Asia/Seoul')::date)
returns int
language plpgsql security definer
set search_path = public as $f$
declare
  per int := coalesce((select value::int from app_settings
    where key = 'lead_daily_per_person'), 0);
  recontact int := coalesce((select value::int from app_settings
    where key = 'lead_recontact_days'), 3);
  only_drop boolean := coalesce((select value from app_settings
    where key = 'lead_only_rank_drop'), 'true') = 'true';
  src text := coalesce((select replace(value, '"', '')
    from app_settings where key = 'lead_source'), 'ykad');
  d0 timestamptz := (p_date::text || ' 00:00:00+09')::timestamptz;
  n int := 0; np int; r record; pick uuid; i int := 0;
  imp_err text := null; n_drop int := 0; fell_back boolean := false;
begin
  if auth.uid() is not null and not can_see_all() then
    raise exception '권한 없음';
  end if;
  -- 회수: 약속 팔로업은 관심으로 되돌리고, 나머지는 배분 대기로
  update leads set
    status = case when next_contact_on is not null
      then 'interested' else 'new' end,
    assigned_to = case when next_contact_on is not null
      then assigned_to else null end,
    assigned_date = null
  where status = 'assigned';
  update leads set status = 'new', assigned_to = null,
    assigned_date = null,
    rejected_by = case when status = 'rejected'
      then last_contact_by else rejected_by end
  where status in ('called', 'rejected')
    and last_result_at < now() - make_interval(days => recontact);

  -- 순위 수집에서 하락 업체 가져오기 (어제 늦게 수집된 것 → 오늘 것 순서)
  if src in ('rank', 'both') then
    begin
      perform leads_from_drops(p_date - 1);
      perform leads_from_drops(p_date);
    exception when others then
      imp_err := sqlerrm;
    end;
    select count(*) into n_drop from leads
    where status = 'new' and drop_at >= d0;
    if src = 'rank' and n_drop = 0 then
      src := 'both'; fell_back := true;
    end if;
  end if;
  perform leads_rescore();
  perform leads_exclude_ours();

  delete from notifications
  where kind = 'lead' and link = '/calls'
    and created_at::date = p_date and read_at is null;
  -- 약속일 된 관심 업체 → 그 직원에게 (맨 위에 뜸)
  update leads set status = 'assigned',
    assigned_to = coalesce(last_contact_by, assigned_to),
    assigned_date = p_date
  where status = 'interested' and next_contact_on is not null
    and next_contact_on <= p_date
    and coalesce(last_contact_by, assigned_to) is not null;

  create temp table if not exists _need(
    id uuid primary key, name text, ord int, remain int,
    got int default 0) on commit drop;
  delete from _need where true;
  insert into _need(id, name, ord, remain)
  select sp.id, sp.name,
    row_number() over (order by sp.name, sp.id) - 1,
    case when per <= 0 then 1000000
      else per - (select count(*) from leads x
        where x.assigned_to = sp.id
          and x.assigned_date = p_date) end
  from lead_recipients() sp;
  delete from _need where remain <= 0;
  select count(*) into np from _need;
  if np > 0 then
    for r in
      select l.id, l.rejected_by from leads l
      where l.status = 'new'
        and (
          (src in ('rank', 'both') and l.drop_at >= d0)
          or (src in ('ykad', 'both') and (l.contact_round > 0
            or not only_drop
            or (l.rank_now is not null and l.rank_prev is not null
              and l.rank_now > l.rank_prev)))
        )
      order by
        (src <> 'ykad' and l.drop_at >= d0) desc nulls last,
        case when src = 'ykad' then l.contact_round else 0 end desc,
        case when src <> 'ykad' and l.drop_at >= d0
          then (l.rank_prev <= 40)::int else 0 end desc,
        case when src <> 'ykad' and l.drop_at >= d0
          then l.rank_now - l.rank_prev else 0 end desc,
        l.contact_round desc, l.score desc, l.id
    loop
      select _need.id into pick from _need
      where remain > 0 and _need.id is distinct from r.rejected_by
      order by got asc, ((ord - (i % np)) + np) % np, name
      limit 1;
      if pick is null then exit; end if;
      update leads set status = 'assigned', assigned_to = pick,
        assigned_date = p_date where id = r.id;
      update _need set remain = remain - 1, got = got + 1
      where id = pick;
      i := i + 1;
    end loop;
  end if;
  insert into notifications(user_id, kind, title, body, link)
  select assigned_to, 'lead',
    '오늘의 콜 리스트 ' || count(*) || '건'
      || case when count(*) filter
        (where next_contact_on is not null) > 0
        then ' · 약속 팔로업 ' || count(*) filter
          (where next_contact_on is not null) || '건'
        else '' end,
    case when src = 'ykad' or fell_back
      then '점수 높은 순으로 정리돼 있습니다.'
      else '어제보다 순위가 내려간 업체입니다.' end,
    '/calls'
  from leads
  where assigned_date = p_date and status = 'assigned'
  group by assigned_to;
  -- 가져오기에 문제가 있었으면 총괄·대표에게 알린다
  if imp_err is not null or fell_back then
    insert into notifications(user_id, kind, title, body, link)
    select p.id, 'alert',
      case when fell_back
        then '순위 수집에서 가져온 업체가 없어 예전 방식으로 배분했습니다'
        else '순위 수집 가져오기 중 오류가 있었습니다' end,
      left(coalesce(imp_err, '가져온 업체 0곳 (수집이 아직 안 됐거나 010 번호가 없습니다)'), 300),
      '/leads'
    from profiles p
    where p.role in ('admin', 'head') and p.is_active;
  end if;
  select count(*) into n from leads
  where assigned_date = p_date and status = 'assigned';
  return n;
end $f$;

-- 12:30 추가 배분: 가져오기가 실패하면 조용히 넘어가고 총괄·대표에게만 알린다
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
  imp_err text := null;
begin
  if auth.uid() is not null and not can_see_all() then
    raise exception '권한 없음';
  end if;
  if src not in ('rank', 'both') then return 0; end if;
  begin
    perform leads_from_drops(p_date);
  exception when others then
    imp_err := sqlerrm;
  end;
  if imp_err is not null then
    insert into notifications(user_id, kind, title, body, link)
    select p.id, 'alert', '12:30 추가 배분: 순위 수집 가져오기 오류',
      left(imp_err, 300), '/leads'
    from profiles p
    where p.role in ('admin', 'head') and p.is_active;
    return 0;
  end if;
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
