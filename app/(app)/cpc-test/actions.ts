'use server';
import { getProfile } from '@/lib/auth/session';
import { fetchPowerlink } from '@/lib/powerlink';
import { siteContacts } from '@/lib/siteContact';
import { mallLookup } from '@/lib/leadRank';
import { createClient } from '@supabase/supabase-js';
import { ftcLookup, normHost } from '@/lib/ftc';
export async function plTest(keyword: string, maxPages: number) {
  const p = await getProfile(); if (!p || p.role !== 'admin' || !p.is_active) return { ok: false as const, msg: '어드민 전용' };
  try { const t0 = Date.now(); const r = await fetchPowerlink(keyword, maxPages); return { ok: true as const, msg: '', ...r, ms: Date.now() - t0, at: new Date().toISOString() }; }
  catch (e: any) { return { ok: false as const, msg: String(e?.message ?? e) }; }
}
/** 홈페이지 하단 사업자정보 읽기 — 한 번에 8곳까지 (서버 시간 제한 60초 안) */
export async function plContacts(urls: string[]) {
  const p = await getProfile(); if (!p || p.role !== 'admin' || !p.is_active) return { ok: false as const, msg: '어드민 전용' };
  try { return { ok: true as const, msg: '', list: await siteContacts(urls.slice(0, 8), 8) }; } catch (e: any) { return { ok: false as const, msg: String(e?.message ?? e) }; }
}
/** 우리 DB(올린 연락처·키워드 콜 리스트·콜 리스트·메일 발송 대상)에서 업체명으로 연락처 찾기 — 스토어·블로그·홈페이지 못 읽은 곳 */
export async function plDbMatch(names: string[]) {
  const p = await getProfile(); if (!p || p.role !== 'admin' || !p.is_active) return { ok: false as const, msg: '어드민 전용' };
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const m = await mallLookup(sb, names.slice(0, 300)); if (m.err) return { ok: false as const, msg: 'DB 조회 실패: ' + m.err };
  return { ok: true as const, msg: '', found: Object.fromEntries([...m.entries()].filter(([, v]) => v.phone || v.email)) };
}
/** 공정위 파일(ftc_mail_biz)에서 도메인·사업자번호로 찾기 */
export async function plFtc(hosts: string[], brnos: string[]) {
  const p = await getProfile(); if (!p || p.role !== 'admin' || !p.is_active) return { ok: false as const, msg: '어드민 전용' };
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const keys = hosts.map(normHost);
  const r = await ftcLookup(sb, keys.filter(Boolean), brnos); if (r.err) return { ok: false as const, msg: '공정위 데이터 조회 실패: ' + r.err };
  return { ok: true as const, msg: '', byUrl: Object.fromEntries(hosts.map((h, i) => [h, r.byHost[keys[i]]]).filter(([, v]) => v)), byBrno: r.byBrno };
}
