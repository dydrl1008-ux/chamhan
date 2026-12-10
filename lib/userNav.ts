// 내 메뉴 · 홈 위젯 — 사람별 저장값 읽기 (0127 user_nav). 서버 전용
// 표가 아직 없거나(SQL 실행 전) 못 읽으면 ready=false → 왼쪽 메뉴 · 홈은 예전 그대로 보인다 (☆ · 내 메뉴 · 위젯이 안 나옴). 메뉴가 깨지는 일은 없게
import { cache } from 'react';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { isMeta } from '@/lib/meta';
import { metaDeployed } from '@/lib/metaEdu';
import { canBrief } from '@/lib/brief';
import type { Profile } from '@/lib/auth/session';
import type { MenuCtx } from '@/lib/menu';

/** menu 내 메뉴(주소, 순서대로) · order 홈 위젯 순서 · off 위젯만 꺼 둔 주소 */
export type UserNav = { ready: boolean; menu: string[]; order: string[]; off: string[] };
const strs = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const NONE: UserNav = { ready: false, menu: [], order: [], off: [] };

/** 한 요청 안에서는 한 번만 읽는다 (레이아웃과 홈이 같이 씀) */
export const getUserNav = cache(async (userId: string): Promise<UserNav> => {
  try {
    const { data, error } = await supabaseAdmin().from('user_nav').select('menu,w_order,w_off').eq('user_id', userId).maybeSingle();
    if (error) return NONE;
    return { ready: true, menu: strs(data?.menu), order: strs(data?.w_order), off: strs(data?.w_off) };
  } catch { return NONE; }
});

/** 이 사람에게 어떤 메뉴가 보이는지 정하는 값 (lib/menu 의 menuGroups 에 넘긴다) */
export const menuCtxOf = cache(async (p: Profile): Promise<MenuCtx> => {
  const meta = await isMeta(p);
  const metaEduOnly = meta && p.role === 'staff' && !(await metaDeployed(p));   // 교육 중인 메타팀 사원 — 인바운드 DB 메뉴는 투입 승인 후에 열린다
  return { role: p.role, isMgmt: !!p.is_mgmt, meta, metaEduOnly, brief: canBrief(p) };
});
