-- 0128: 월간 보고 저장이 「monthly_plan_renewals 정리 실패: canceling statement due to statement timeout」로 실패하던 문제
--   원인: 저장이 자식 표 6개를 통째로 지우고 다시 넣는데(문장 12개를 차례로), 접근 규칙(RLS)이 줄마다 권한 함수를 다시 불러
--         줄이 많은 표(연장 체크)에서는 한 문장이 필요 이상으로 오래 걸림 → DB 가 바쁠 때 8초 제한에 걸림
--   ① 자식 표 7개의 접근 규칙: 뜻은 그대로 두고 권한 함수를 문장당 한 번만 부르게 (지금 배포된 화면도 SQL 만 돌리면 바로 빨라짐)
--   ② monthly_plan_replace(): 자식 표 6개 「지우고 다시 넣기」를 한 번의 호출 · 한 트랜잭션으로
--        (중간에 실패하면 전부 되돌아가 반쯤 지워진 채로 남지 않음 · 권한 확인은 한 번 · 총괄 피드백은 DB 안에서 그대로 옮김)
--   여러 번 실행해도 됨.

-- ① 접근 규칙 — 누가 무엇을 볼 수 있고 고칠 수 있는지는 0046 · 0076 과 같다
--    읽기: 대표·총괄 / 관리팀 / 그 계획 팀의 팀장      쓰기: 대표 / 총괄 / 그 계획 팀의 팀장
--    (select 함수()) 로 감싸면 문장당 한 번만 계산된다. 팀장일 때만 줄마다 plan_team() 을 한 번 부른다
do $$ declare t text; begin
  foreach t in array array['monthly_plan_weeks','monthly_plan_members','monthly_plan_renewals','monthly_plan_pipes','monthly_plan_upsells','monthly_plan_activities','monthly_plan_member_weeks'] loop
    execute format($f$drop policy if exists %1$s_select on %1$I$f$, t);
    execute format($f$create policy %1$s_select on %1$I for select using (
      (select can_see_all()) or (select is_mgmt())
      or coalesce((select my_role()) = 'manager' and plan_team(plan_id) = (select my_team()), false))$f$, t);
    execute format($f$drop policy if exists %1$s_write on %1$I$f$, t);
    execute format($f$create policy %1$s_write on %1$I for all
      using ((select is_admin()) or coalesce((select my_role()) = 'head', false)
        or coalesce((select my_role()) = 'manager' and plan_team(plan_id) = (select my_team()), false))
      with check ((select is_admin()) or coalesce((select my_role()) = 'head', false)
        or coalesce((select my_role()) = 'manager' and plan_team(plan_id) = (select my_team()), false))$f$, t);
  end loop; end $$;

-- ② 자식 표 6개를 한 번에 바꿔 넣기. 줄의 plan_id 는 보낸 값과 상관없이 p_plan 으로 넣는다(다른 계획에 못 씀)
create or replace function monthly_plan_replace(p_plan bigint, p_members jsonb, p_renewals jsonb, p_pipes jsonb, p_upsells jsonb, p_activities jsonb, p_member_weeks jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_team int; v_fb jsonb; c_mem int; c_ren int; c_pipe int; c_up int; c_act int; c_mw int;
begin
  select team_id into v_team from monthly_plans where id = p_plan for update;          -- 같은 계획을 동시에 저장하면 차례로
  if not found then raise exception '계획서를 찾지 못했습니다' using errcode = 'P0002'; end if;
  if not coalesce(is_admin() or my_role() = 'head' or manages_team(v_team), false) then  -- 쓰기 규칙과 같은 조건
    raise exception '해당 팀 팀장만 저장할 수 있습니다' using errcode = '42501';
  end if;

  delete from monthly_plan_renewals   where plan_id = p_plan;
  delete from monthly_plan_pipes      where plan_id = p_plan;
  delete from monthly_plan_upsells    where plan_id = p_plan;
  delete from monthly_plan_activities where plan_id = p_plan;
  delete from monthly_plan_members    where plan_id = p_plan;
  -- 사람별 주차: 지우면서 총괄 피드백(내용이 있는 것)만 따로 들고 있다가 같은 사람·주차 줄에 다시 붙인다
  with d as (delete from monthly_plan_member_weeks where plan_id = p_plan returning user_id, week_no, feedback, feedback_by, feedback_at)
  select coalesce(jsonb_agg(jsonb_build_object('u', user_id, 'w', week_no, 'f', feedback, 'b', feedback_by, 'a', feedback_at)) filter (where coalesce(feedback, '') <> ''), '[]'::jsonb)
    into v_fb from d;

  insert into monthly_plan_members(plan_id, user_id, renew_amt, pipe_amt, new_amt, upsell_amt, verdict, strategy, target_note)
  select p_plan, x.user_id, coalesce(x.renew_amt, 0), coalesce(x.pipe_amt, 0), coalesce(x.new_amt, 0), coalesce(x.upsell_amt, 0), x.verdict, x.strategy, x.target_note
    from jsonb_to_recordset(coalesce(p_members, '[]'::jsonb)) as x(user_id uuid, renew_amt bigint, pipe_amt bigint, new_amt bigint, upsell_amt bigint, verdict text, strategy text, target_note text);
  get diagnostics c_mem = row_count;

  insert into monthly_plan_renewals(plan_id, user_id, settle_no, cust_name, prod_name, amount, date_to, mark)
  select p_plan, x.user_id, x.settle_no, x.cust_name, x.prod_name, coalesce(x.amount, 0), x.date_to, coalesce(x.mark, 'o')
    from jsonb_to_recordset(coalesce(p_renewals, '[]'::jsonb)) as x(user_id uuid, settle_no text, cust_name text, prod_name text, amount bigint, date_to date, mark text);
  get diagnostics c_ren = row_count;

  insert into monthly_plan_pipes(plan_id, pipeline_id, user_id, checked, amount, week_no)
  select p_plan, x.pipeline_id, x.user_id, coalesce(x.checked, false), coalesce(x.amount, 0), x.week_no
    from jsonb_to_recordset(coalesce(p_pipes, '[]'::jsonb)) as x(pipeline_id bigint, user_id uuid, checked boolean, amount bigint, week_no int);
  get diagnostics c_pipe = row_count;

  insert into monthly_plan_upsells(plan_id, user_id, cust_name, proposal, amount, week_no)
  select p_plan, x.user_id, x.cust_name, x.proposal, coalesce(x.amount, 0), x.week_no
    from rows from (jsonb_to_recordset(coalesce(p_upsells, '[]'::jsonb)) as (user_id uuid, cust_name text, proposal text, amount bigint, week_no int))
         with ordinality as x(user_id, cust_name, proposal, amount, week_no, ord)
   order by x.ord;                                                                      -- 화면이 id 순으로 보여 주므로 보낸 순서대로
  get diagnostics c_up = row_count;

  insert into monthly_plan_activities(plan_id, user_id, activity, plan, actual)
  select p_plan, x.user_id, x.activity, coalesce(x.plan, '{}'::jsonb), coalesce(x.actual, '{}'::jsonb)
    from jsonb_to_recordset(coalesce(p_activities, '[]'::jsonb)) as x(user_id uuid, activity text, plan jsonb, actual jsonb);
  get diagnostics c_act = row_count;

  insert into monthly_plan_member_weeks(plan_id, user_id, week_no, new_cnt, new_amt, keep_amt, goal, tried, judged, changed, feedback, feedback_by, feedback_at)
  select p_plan, x.user_id, x.week_no, coalesce(x.new_cnt, 0), coalesce(x.new_amt, 0), coalesce(x.keep_amt, 0), x.goal, x.tried, x.judged, x.changed, o.f, o.b, o.a
    from jsonb_to_recordset(coalesce(p_member_weeks, '[]'::jsonb)) as x(user_id uuid, week_no int, new_cnt numeric, new_amt bigint, keep_amt bigint, goal text, tried text, judged text, changed text)
    left join jsonb_to_recordset(v_fb) as o(u uuid, w int, f text, b uuid, a timestamptz) on o.u = x.user_id and o.w = x.week_no;
  get diagnostics c_mw = row_count;

  return jsonb_build_object('members', c_mem, 'renewals', c_ren, 'pipes', c_pipe, 'upsells', c_up, 'activities', c_act, 'member_weeks', c_mw);
end $$;
revoke all on function monthly_plan_replace(bigint, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function monthly_plan_replace(bigint, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated;
notify pgrst, 'reload schema';

-- 확인 (한 칸): 정책 14개 · 함수 1개가 맞는지 + 계획별 연장 체크 줄 수(많은 순) + 로그인 사용자의 문장 시간 제한
select string_agg(line, E'\n' order by ord) from (
  select 1 as ord, '0128 적용 — 접근 규칙 ' || (select count(*) from pg_policies where schemaname = 'public' and tablename like 'monthly\_plan\_%' and (policyname like '%\_select' or policyname like '%\_write')) || '개(14개면 정상) · 저장 함수 '
           || (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'monthly_plan_replace') || '개(1개면 정상)' as line
  union all
  select 2, '연장 체크 줄 수(계획별, 많은 순): ' || coalesce((select string_agg(x.s, ' · ' order by x.n desc) from (
             select coalesce(t.name, '?') || ' ' || to_char(p.month, 'YY.MM') || ' ' || c.n || '줄' as s, c.n
               from (select plan_id, count(*) as n from monthly_plan_renewals group by plan_id order by count(*) desc limit 8) c
               join monthly_plans p on p.id = c.plan_id left join teams t on t.id = p.team_id) x), '없음')
  union all
  select 3, '자식 표 전체 줄 수: ' || (select string_agg(s, ' · ') from (
             select 'renewals ' || (select count(*) from monthly_plan_renewals) union all select 'pipes ' || (select count(*) from monthly_plan_pipes)
             union all select 'member_weeks ' || (select count(*) from monthly_plan_member_weeks) union all select 'activities ' || (select count(*) from monthly_plan_activities)
             union all select 'members ' || (select count(*) from monthly_plan_members) union all select 'upsells ' || (select count(*) from monthly_plan_upsells)) y(s))
  union all
  select 4, '문장 시간 제한: ' || coalesce((select string_agg(r.rolname || ' ' || coalesce((select split_part(c, '=', 2) from unnest(r.rolconfig) c where c like 'statement_timeout=%' limit 1), '설정 없음'), ' · ' order by r.rolname)
             from pg_roles r where r.rolname in ('anon', 'authenticated', 'authenticator', 'service_role')), '?')
) s;
