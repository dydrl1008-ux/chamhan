-- 0122 오늘의 콜 리스트 ← 순위 수집
--   · 순위 수집 기록에서 "전날보다 순위가 내려간 몰" 전부 (1위라도 내려갔으면 포함, 100위 밖 이탈 포함)
--   · 그중 010 번호가 있는 곳만 콜 리스트(leads)에 넣고, 평일 10:00 에 그 업체들만 배분
--   · app_settings.lead_source: rank(순위 수집만) · ykad(예전 방식) · both(둘 다)
alter table leads add column if not exists drop_day date;
alter table leads add column if not exists drop_at timestamptz;
create index if not exists leads_drop_day_idx on leads(drop_day);

insert into app_settings(key, value) values ('lead_source', 'rank')
on conflict (key) do nothing;

-- 그날 기록과 그 전 기록(최근 3일 안)을 비교해 내려간 몰 전부
create or replace function lead_drops_all(p_day date)
returns table (keyword text, mall text, url text,
  rank_prev int, rank_now int)
language sql stable security definer
set search_path = public as $f$
  with t as (
    select s.keyword, s.items,
      (select max((x->>'r')::int)
       from jsonb_array_elements(s.items) x) as mx
    from lead_kw_snap s
    where s.day = p_day and s.n >= 40
  ),
  p as (
    select t.keyword, t.items as now_items, t.mx,
      pv.items as prev_items
    from t
    cross join lateral (
      select s.items from lead_kw_snap s
      where s.keyword = t.keyword and s.day < p_day
        and s.day >= p_day - 3 and s.n >= 40
      order by s.day desc limit 1
    ) pv
  ),
  a as (
    select p.keyword, x->>'m' as mall,
      min((x->>'r')::int) as r,
      (array_agg(x->>'u' order by (x->>'r')::int))[1] as url
    from p cross join lateral jsonb_array_elements(p.prev_items) x
    where coalesce(x->>'m', '') <> ''
    group by 1, 2
  ),
  b as (
    select p.keyword, x->>'m' as mall,
      min((x->>'r')::int) as r
    from p cross join lateral jsonb_array_elements(p.now_items) x
    where coalesce(x->>'m', '') <> ''
    group by 1, 2
  ),
  j as (
    select a.keyword, a.mall, a.url, a.r as rp, b.r as rn, p.mx
    from a
    join p on p.keyword = a.keyword
    left join b on b.keyword = a.keyword and b.mall = a.mall
  ),
  bad as (
    select j.keyword from j
    where j.rp <= 40
    group by j.keyword
    having count(*) filter (where j.rn is null) > count(*) * 0.5
  )
  select j.keyword, j.mall, coalesce(j.url, ''),
    j.rp, coalesce(j.rn, 101)
  from j
  where j.keyword not in (select bad.keyword from bad)
    and ((j.rn is null and j.mx >= 100) or j.rn > j.rp)
$f$;
revoke all on function lead_drops_all(date)
  from public, anon, authenticated;
grant execute on function lead_drops_all(date) to service_role;

-- 하락 몰 중 010 번호가 있는 곳을 콜 리스트에 넣는다 (들어가거나 갱신된 건수)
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
  create temp table if not exists _dr(
    nk text primary key, mall text, keyword text, url text,
    rank_prev int, rank_now int,
    phone text, pk text, store_url text, lead_id bigint
  ) on commit drop;
  delete from _dr where true;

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
      and ((l.name_key <> '' and l.name_key = d.nk)
        or l.phone_key = d.pk));

  -- 이미 콜 리스트에 대기 중이면 그 줄을 갱신
  update _dr d set lead_id = (
    select min(l.id) from leads l
    where l.status = 'new'
      and ((l.name_key <> '' and l.name_key = d.nk)
        or l.phone_key = d.pk));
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

  -- 없으면 새로 넣는다
  insert into leads(store_name, store_url, product_url, keyword,
    phone, rank_now, rank_prev, source, dedupe_key,
    drop_day, drop_at)
  select d.mall, coalesce(d.store_url, ''), d.url, d.keyword,
    d.phone, d.rank_now, d.rank_prev, '순위 수집',
    coalesce(nullif(lower(regexp_replace(coalesce(d.store_url, ''),
      '^https?://(www\.|m\.)?|/+$|\?.*$', '', 'g')), ''),
      'p:' || d.pk),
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

-- 매일 배분: lead_source 가 rank 면 오늘 들어온 하락 업체만 배분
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
    perform leads_from_drops(p_date - 1);
    perform leads_from_drops(p_date);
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
        (src <> 'ykad' and l.drop_at >= d0) desc,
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
    case when src = 'ykad' then '점수 높은 순으로 정리돼 있습니다.'
      else '어제보다 순위가 내려간 업체입니다.' end,
    '/calls'
  from leads
  where assigned_date = p_date and status = 'assigned'
  group by assigned_to;
  select count(*) into n from leads
  where assigned_date = p_date and status = 'assigned';
  return n;
end $f$;

-- 순위 수집 화면에서 "오늘 다른 직원에게 배분된 몰"을 가리기 위한 조회
create or replace function lead_assigned_for(p_malls text[])
returns table (mall text, user_id uuid, user_name text)
language sql stable security definer
set search_path = public as $f$
  select q.mall, l.assigned_to, coalesce(pr.name, '')
  from (select distinct x as mall, norm_name(x) as nk
        from unnest(p_malls) x) q
  join leads l on l.name_key = q.nk and q.nk <> ''
    and l.status = 'assigned'
    and l.assigned_date = (now() at time zone 'Asia/Seoul')::date
  left join profiles pr on pr.id = l.assigned_to
$f$;
revoke all on function lead_assigned_for(text[])
  from public, anon, authenticated;
grant execute on function lead_assigned_for(text[]) to service_role;

-- 배분 시각 09:00 → 10:00 (아침 순위 수집이 더 모인 뒤)
do $f$
begin
  perform cron.unschedule('leads_assign_today');
exception when others then null;
end $f$;
select cron.schedule('leads_assign_today', '0 1 * * 1-5',
  $f$select leads_assign_today()$f$);
