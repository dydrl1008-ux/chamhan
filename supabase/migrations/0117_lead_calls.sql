-- 0117 콜 리스트 순위 수집 — 스토어별 통화 결과·메모 (키워드 콜 리스트와 같은 넘어가는 규칙)
create table if not exists lead_calls (
  nk         text primary key,
  mall       text not null,
  user_id    uuid references profiles(id) on delete set null,
  result     text not null default '',
  memo       text not null default '',
  keyword    text not null default '',
  result_at  timestamptz,
  updated_at timestamptz not null default now()
);
create table if not exists lead_call_logs (
  id         bigserial primary key,
  nk         text not null,
  mall       text not null,
  user_id    uuid references profiles(id) on delete set null,
  result     text not null default '',
  memo       text not null default '',
  keyword    text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists lead_call_logs_nk on lead_call_logs(nk, created_at desc);
create index if not exists lead_call_logs_mall on lead_call_logs(mall);
alter table lead_calls enable row level security;
alter table lead_call_logs enable row level security;

create or replace function lead_call_set(
  p_user uuid, p_mall text, p_keyword text, p_result text, p_memo text, p_boss boolean
) returns jsonb
language plpgsql security definer set search_path = public as $f$
declare v_nk text; c lead_calls%rowtype; v_ok boolean;
begin
  v_nk := norm_name(p_mall);
  if coalesce(v_nk, '') = '' then
    return jsonb_build_object('ok', false, 'msg', '몰 이름이 없습니다');
  end if;
  if p_result not in ('', '부재', '관심', '재연락', '거절', '계약') then
    return jsonb_build_object('ok', false, 'msg', '결과 값이 올바르지 않습니다');
  end if;
  select * into c from lead_calls where nk = v_nk for update;
  if found then
    v_ok := p_boss or c.user_id is null or c.user_id = p_user
      or c.result in ('', '부재', '거절')
      or (c.result in ('관심', '재연락')
          and (c.result_at is null or c.result_at < now() - interval '7 days'));
    if not v_ok then
      return jsonb_build_object('ok', false, 'msg', '다른 직원이 담당 중인 업체입니다');
    end if;
  end if;
  insert into lead_calls (nk, mall, user_id, result, memo, keyword, result_at, updated_at)
  values (v_nk, trim(p_mall), p_user, p_result, coalesce(p_memo, ''),
    coalesce(p_keyword, ''), now(), now())
  on conflict (nk) do update set mall = excluded.mall, user_id = excluded.user_id,
    result = excluded.result, memo = excluded.memo, keyword = excluded.keyword,
    result_at = excluded.result_at, updated_at = now();
  insert into lead_call_logs (nk, mall, user_id, result, memo, keyword)
  values (v_nk, trim(p_mall), p_user, p_result, coalesce(p_memo, ''), coalesce(p_keyword, ''));
  return jsonb_build_object('ok', true);
end $f$;
revoke all on function lead_call_set(uuid, text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function lead_call_set(uuid, text, text, text, text, boolean) to service_role;

create or replace function lead_calls_for(p_malls text[])
returns table (mall text, user_id uuid, user_name text, result text, memo text,
  result_at timestamptz, prev jsonb)
language sql stable security definer set search_path = public as $f$
  select m, c.user_id, coalesce(p.name, ''), c.result, c.memo, c.result_at,
    coalesce((
      select jsonb_agg(jsonb_build_object('who', coalesce(lp.name, ''), 'result', l.result,
        'memo', l.memo, 'at', l.created_at) order by l.created_at desc)
      from (select * from lead_call_logs g where g.nk = c.nk
            order by g.created_at desc offset 1 limit 3) l
      left join profiles lp on lp.id = l.user_id
    ), '[]'::jsonb)
  from unnest(p_malls) m
  join lead_calls c on c.nk = norm_name(m)
  left join profiles p on p.id = c.user_id
$f$;
revoke all on function lead_calls_for(text[]) from public, anon, authenticated;
grant execute on function lead_calls_for(text[]) to service_role;
