-- 0114 순위표에서 「내 DB로 가져가기」 — 가져간 업체는 다른 직원 화면에서 빠지고, 7일 안에 결제(계약)로 안 바뀌면 다시 풀린다
create table if not exists lead_claims (
  nk         text primary key,
  mall       text not null,
  user_id    uuid not null references profiles(id) on delete cascade,
  keyword    text not null default '',
  db_id      bigint references my_db(id) on delete set null,
  claimed_at timestamptz not null default now(),
  until      timestamptz not null
);
create index if not exists lead_claims_user on lead_claims(user_id);
alter table lead_claims enable row level security;

create or replace function lead_claim(
  p_user uuid, p_mall text, p_keyword text, p_phone text,
  p_url text, p_note text, p_days int
) returns jsonb
language plpgsql security definer set search_path = public as $f$
declare v_nk text; v_user uuid; v_until timestamptz; v_db bigint;
  v_status text; v_del timestamptz; v_id bigint;
begin
  v_nk := norm_name(p_mall);
  if coalesce(v_nk, '') = '' then
    return jsonb_build_object('ok', false, 'msg', '몰 이름이 없습니다');
  end if;
  select c.user_id, c.until, c.db_id into v_user, v_until, v_db
    from lead_claims c where c.nk = v_nk for update;
  if found then
    select d.status, d.deleted_at into v_status, v_del from my_db d where d.id = v_db;
    if v_del is null and (v_until > now() or v_status = '결제') then
      if v_user = p_user then
        return jsonb_build_object('ok', false, 'msg', '이미 내 DB에 있습니다');
      end if;
      return jsonb_build_object('ok', false, 'msg', '다른 직원이 먼저 가져갔습니다');
    end if;
  end if;
  select d.id into v_id from my_db d
    where d.owner_id = p_user and d.src_ref = 'rank:' || v_nk and d.deleted_at is null
    order by d.id desc limit 1;
  if v_id is null then
    insert into my_db (owner_id, created_by, source, src_ref, contact_date,
      name, phone, phone_key, kind, item, url, note1)
    values (p_user, p_user, '순위수집', 'rank:' || v_nk,
      (now() at time zone 'Asia/Seoul')::date,
      trim(p_mall), coalesce(p_phone, ''),
      regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'),
      '스토어', coalesce(p_keyword, ''), coalesce(p_url, ''), coalesce(p_note, ''))
    returning id into v_id;
  end if;
  insert into lead_claims (nk, mall, user_id, keyword, db_id, claimed_at, until)
  values (v_nk, trim(p_mall), p_user, coalesce(p_keyword, ''), v_id, now(),
    now() + make_interval(days => greatest(1, p_days)))
  on conflict (nk) do update set mall = excluded.mall, user_id = excluded.user_id,
    keyword = excluded.keyword, db_id = excluded.db_id,
    claimed_at = excluded.claimed_at, until = excluded.until;
  return jsonb_build_object('ok', true, 'id', v_id);
end $f$;
revoke all on function lead_claim(uuid, text, text, text, text, text, int) from public, anon, authenticated;
grant execute on function lead_claim(uuid, text, text, text, text, text, int) to service_role;

-- 몰 이름 목록 → 지금 누가 들고 있는지 (기한 안이거나 결제된 것만 · 내 DB 에서 지운 건 풀린 것으로 본다)
create or replace function lead_claims_for(p_malls text[])
returns table (mall text, user_id uuid, user_name text, until timestamptz, paid boolean)
language sql stable security definer set search_path = public as $f$
  select m, c.user_id, coalesce(p.name, ''), c.until, coalesce(d.status = '결제', false)
  from unnest(p_malls) m
  join lead_claims c on c.nk = norm_name(m)
  left join my_db d on d.id = c.db_id
  left join profiles p on p.id = c.user_id
  where d.deleted_at is null and (c.until > now() or d.status = '결제')
$f$;
revoke all on function lead_claims_for(text[]) from public, anon, authenticated;
grant execute on function lead_claims_for(text[]) to service_role;
