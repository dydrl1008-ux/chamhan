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
/** 메일 수신 거부 표시용 키 — 홈페이지는 도메인, 스마트스토어·블로그·플레이스는 그 아래 첫 경로까지 (blog.naver.com 전체가 묶이지 않게) */
function blockKey(url: string): string {
  const h = normHost(url); if (!h) return '';
  if (/^(blog\.naver\.com|place\.naver\.com|map\.naver\.com)$/.test(h)) { try { const u = new URL(/^https?:/.test(url) ? url : 'https://' + url); const seg = u.pathname.split('/').filter(Boolean); return seg.length ? `${h}/${seg[seg.length > 1 && /place|entry/.test(seg[0]) ? 1 : 0]}` : h; } catch { return h; } }
  return h;
}
const sbAdmin = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
/** 광고주들의 메일 수신 거부 여부 */
export async function plBlockList(urls: string[]) {
  const p = await getProfile(); if (!p || p.role !== 'admin' || !p.is_active) return { ok: false as const, msg: '어드민 전용', map: {} as Record<string, { reason: string; at: string }> };
  const keys = urls.map(blockKey); const K = [...new Set(keys.filter(Boolean))];
  if (!K.length) return { ok: true as const, msg: '', map: {} };
  const { data, error } = await sbAdmin().from('cpc_mail_block').select('key,reason,created_at').in('key', K);
  if (error) return { ok: false as const, msg: /cpc_mail_block/.test(error.message) ? 'cpc_mail_block 테이블이 없습니다 — SQL 먼저 실행' : error.message, map: {} };
  const by = new Map((data ?? []).map((r: any) => [r.key, { reason: r.reason, at: r.created_at }]));
  return { ok: true as const, msg: '', map: Object.fromEntries(urls.map((u, i) => [u, by.get(keys[i])]).filter(([, v]) => v)) as Record<string, { reason: string; at: string }> };
}
/** 전화로 '메일 받지 않겠다'고 한 곳 체크 · 해제 — 이메일을 알면 공용 수신거부 목록(email_optouts)에도 넣어 다른 메일 발송·수동 뽑기에서도 빠지게 */
export async function plBlockSet(a: { url: string; site: string; email?: string; phone?: string }, on: boolean, reason = '전화로 메일 수신 거부') {
  const p = await getProfile(); if (!p || p.role !== 'admin' || !p.is_active) return { ok: false as const, msg: '어드민 전용' };
  const key = blockKey(a.url); if (!key) return { ok: false as const, msg: '주소를 알 수 없음' };
  const sb = sbAdmin(); const email = String(a.email ?? '').trim().toLowerCase();
  if (on) {
    const { error } = await sb.from('cpc_mail_block').upsert({ key, site: a.site.slice(0, 100), email, phone: String(a.phone ?? '').slice(0, 40), reason: reason.slice(0, 100), created_by: p.id }, { onConflict: 'key' });
    if (error) return { ok: false as const, msg: error.message };
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) await sb.from('email_optouts').upsert({ email, code: 'cpc_call' }, { onConflict: 'email', ignoreDuplicates: true });
  } else {
    const { data } = await sb.from('cpc_mail_block').select('email').eq('key', key).maybeSingle();
    const { error } = await sb.from('cpc_mail_block').delete().eq('key', key); if (error) return { ok: false as const, msg: error.message };
    const em = (data as any)?.email; if (em) await sb.from('email_optouts').delete().eq('email', em).eq('code', 'cpc_call');   // 이 체크로 들어간 것만 되돌림
  }
  return { ok: true as const, msg: '' };
}
