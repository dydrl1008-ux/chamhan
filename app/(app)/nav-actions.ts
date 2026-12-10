'use server';
// 내 메뉴 · 홈 위젯 저장 — 본인 줄만 (0127 user_nav). 표는 RLS 로 막혀 있어 여기서만 읽고 쓴다
import { getProfile } from '@/lib/auth/session';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { cleanPins } from '@/lib/menu';
import { menuCtxOf } from '@/lib/userNav';
type R<T = {}> = ({ ok: true; msg: string } & T) | { ok: false; msg: string };
const needSql = (m: string) => /user_nav/.test(m) ? '0127 SQL(내 메뉴 저장 칸)을 먼저 실행해 주세요' : m;
const strs = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const uniq = (a: string[]) => a.filter((x, i) => a.indexOf(x) === i);
const active = async () => { const me = await getProfile(); return me && me.is_active ? me : null; };

/** 내 메뉴 저장 — 담기 · 빼기 · 순서 바꾸기 모두 '전체 목록'을 통째로 보낸다. 본인에게 보이는 메뉴만, 12개까지 남는다 */
export async function saveMyMenu(hrefs: string[]): Promise<R<{ menu: string[] }>> {
  const me = await active(); if (!me) return { ok: false, msg: '로그인이 필요합니다' };
  const menu = cleanPins(hrefs, await menuCtxOf(me)); const sb = supabaseAdmin();
  const { data: cur, error: e0 } = await sb.from('user_nav').select('w_order,w_off').eq('user_id', me.id).maybeSingle();
  if (e0) return { ok: false, msg: needSql(e0.message) };
  const keep = (a: unknown) => uniq(strs(a).filter(h => menu.includes(h)));   // 내 메뉴에서 뺀 항목은 위젯 설정에서도 지운다 (다시 담으면 위젯도 다시 나온다)
  const { error } = await sb.from('user_nav').upsert({ user_id: me.id, menu, w_order: keep(cur?.w_order), w_off: keep(cur?.w_off), updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) return { ok: false, msg: needSql(error.message) };
  return { ok: true, msg: '저장됨', menu };
}

/** 홈 위젯 순서 · 숨김 저장 — 내 메뉴에 담긴 주소만 남는다 */
export async function saveMyWidgets(order: string[], off: string[]): Promise<R<{ order: string[]; off: string[] }>> {
  const me = await active(); if (!me) return { ok: false, msg: '로그인이 필요합니다' };
  const sb = supabaseAdmin();
  const { data: cur, error: e0 } = await sb.from('user_nav').select('menu').eq('user_id', me.id).maybeSingle();
  if (e0) return { ok: false, msg: needSql(e0.message) };
  const menu = cleanPins(cur?.menu, await menuCtxOf(me)); const keep = (a: unknown) => uniq(strs(a).filter(h => menu.includes(h)));
  const o = keep(order), f = keep(off);
  if (!cur) return { ok: true, msg: '저장됨', order: [], off: [] };   // 내 메뉴가 아직 없으면 저장할 위젯도 없다
  const { error } = await sb.from('user_nav').update({ w_order: o, w_off: f, updated_at: new Date().toISOString() }).eq('user_id', me.id);
  if (error) return { ok: false, msg: needSql(error.message) };
  return { ok: true, msg: '저장됨', order: o, off: f };
}
