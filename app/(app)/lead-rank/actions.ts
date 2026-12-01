'use server';
import { createClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import { getProfile } from '@/lib/auth/session';
import { leadRankCfg, setCfg, runBatch, todo, kstNow, refreshCoverage, CLAIM_DAYS, recheckKw, RECHECK_MIN } from '@/lib/leadRank';
const admin = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
type R = { ok: boolean; msg: string };
async function lead() { const p = await getProfile(); return p && (p.role === 'admin' || p.role === 'head') ? p : null; }

/** 자동 수집 켜기/끄기 — 켠 사람 이름으로 조회 기록이 남는다 */
export async function setLeadRankOn(on: boolean): Promise<R> {
  const p = await lead(); if (!p) return { ok: false, msg: '총괄·대표만 바꿀 수 있습니다' };
  const sb = admin(); await setCfg(sb, 'leadrank_on', on ? '1' : '0'); if (on) { await setCfg(sb, 'leadrank_user', p.id); await setCfg(sb, 'leadrank_note', ''); }
  revalidatePath('/lead-rank'); return { ok: true, msg: on ? '켰습니다 — 07:00~20:30 사이 5분마다 이어서 조회합니다' : '껐습니다' };
}
export async function setLeadRankConc(n: number): Promise<R> {
  const p = await lead(); if (!p) return { ok: false, msg: '총괄·대표만 바꿀 수 있습니다' };
  const v = Math.min(10, Math.max(1, Math.round(Number(n) || 0))); await setCfg(admin(), 'leadrank_conc', String(v));
  revalidatePath('/lead-rank'); return { ok: true, msg: `동시 조회 ${v}개` };
}
/** 시험 조회 — 아직 안 돈 키워드 n개를 지금 설정된 동시 조회 수로 돌려 실제 속도를 잰다 (조회한 만큼 비용 발생, 결과는 오늘 기록으로 저장) */
export async function testLeadRank(n: number): Promise<R> {
  const p = await lead(); if (!p) return { ok: false, msg: '총괄·대표만 할 수 있습니다' };
  const cnt = Math.min(30, Math.max(1, Math.round(Number(n) || 0))); const sb = admin(); const cfg = await leadRankCfg(sb); const { day } = kstNow();
  const kws = await todo(sb, day, cnt); if (!kws.length) return { ok: false, msg: '오늘 조회할 키워드가 남아 있지 않습니다' };
  const t0 = Date.now(); const r = await runBatch(sb, kws, p.id, day, cfg.conc, t0 + 50000); const sec = (Date.now() - t0) / 1000;
  revalidatePath('/lead-rank');
  const per = r.ok ? sec / r.ok : 0;
  return { ok: r.ok > 0, msg: `${kws.length}개 중 성공 ${r.ok} · 실패 ${r.bad} · 속도 제한으로 쉰 횟수 ${r.slow} · ${sec.toFixed(0)}초 (동시 ${cfg.conc}개, 조회 1건 평균 ${(r.avgMs / 1000).toFixed(1)}초)${r.ok ? ` → 이 속도면 1,000개에 약 ${Math.round(per * 1000 / 60)}분` : ''}${r.errs.length ? ` · 오류: ${r.errs[0]}` : ''}` };
}
/** 키워드 추가 (줄바꿈·콤마 구분). 이미 있으면 다시 켠다 */
export async function addLeadKw(text: string): Promise<R> {
  const p = await lead(); if (!p) return { ok: false, msg: '총괄·대표만 할 수 있습니다' };
  const kws = [...new Set(String(text ?? '').split(/[\n,]/).map(s => s.trim().replace(/\s+/g, ' ')).filter(s => s && s.length <= 40))].slice(0, 5000);
  if (!kws.length) return { ok: false, msg: '키워드를 넣어 주세요' };
  const sb = admin(); let n = 0;
  for (let i = 0; i < kws.length; i += 500) { const { error, count } = await sb.from('lead_kw').upsert(kws.slice(i, i + 500).map(k => ({ keyword: k, active: true })), { onConflict: 'keyword', ignoreDuplicates: true, count: 'exact' }); if (error) return { ok: false, msg: error.message }; n += count ?? 0; }
  revalidatePath('/lead-rank'); return { ok: true, msg: `${kws.length}개 중 새로 추가 ${n}개 (나머지는 이미 있음)` };
}
export async function setLeadKwActive(keyword: string, active: boolean): Promise<R> {
  const p = await lead(); if (!p) return { ok: false, msg: '총괄·대표만 할 수 있습니다' };
  const { error } = await admin().from('lead_kw').update({ active }).eq('keyword', keyword); if (error) return { ok: false, msg: error.message };
  revalidatePath('/lead-rank'); return { ok: true, msg: active ? '다시 켰습니다' : '껐습니다' };
}

/** 연락처 올리기 — 화면에서 엑셀을 읽어 [{mall, phone, email}] 로 보낸다. 몰 이름이 같으면 덮어씀(빈 칸은 기존 값 유지) */
export type UpRow = { mall: string; phone: string; email: string; company?: string; rep?: string; addr?: string; biz_no?: string; mail_no?: string; store_url?: string };
export async function uploadLeadContacts(rows: UpRow[]): Promise<R> {
  const p = await lead(); if (!p) return { ok: false, msg: '총괄·대표만 할 수 있습니다' };
  const t = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);
  const clean = (rows ?? []).slice(0, 5000).map(r => ({ mall: t(r.mall, 120), phone: String(r.phone ?? '').replace(/[^\d-]/g, '').slice(0, 20), email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(r.email ?? '').trim()) ? t(r.email, 120) : '',
    company: t(r.company, 120), rep: t(r.rep, 40), addr: t(r.addr, 200), biz_no: String(r.biz_no ?? '').replace(/[^\d-]/g, '').slice(0, 14), mail_no: t(r.mail_no, 40), store_url: /^https?:\/\//.test(String(r.store_url ?? '')) ? t(r.store_url, 200) : '' })).filter(r => r.mall && (r.phone || r.email));
  if (!clean.length) return { ok: false, msg: '올릴 줄이 없습니다 — 몰 이름과 전화(또는 이메일) 열이 있는지 확인하세요' };
  const sb = admin(); let n = 0;
  for (let i = 0; i < clean.length; i += 1000) { const { data, error } = await sb.rpc('lead_contacts_upsert', { p_rows: clean.slice(i, i + 1000), p_by: p.id }); if (error) return { ok: false, msg: error.message.includes('lead_contacts_upsert') ? 'SQL 0112 를 먼저 실행하세요' : error.message }; n += Number(data) || 0; }
  revalidatePath('/lead-rank'); return { ok: true, msg: `${rows.length}줄 중 ${n}곳 저장 (몰 이름 기준 · 같은 몰은 한 건으로)` };
}

/** 연락처 현황 다시 계산 — 오늘 조회된 키워드 기준 (연락처를 올린 뒤 눌러서 반영) */
export async function recalcCoverage(): Promise<R> {
  const p = await lead(); if (!p) return { ok: false, msg: '총괄·대표만 할 수 있습니다' };
  const r = await refreshCoverage(admin(), kstNow().day); revalidatePath('/lead-rank');
  return r.ok ? { ok: true, msg: `키워드 ${r.keywords.toLocaleString()}개 · 몰 ${r.malls.toLocaleString()}곳 중 전화 있음 ${r.phone.toLocaleString()}곳 (${r.malls ? Math.round(r.phone / r.malls * 100) : 0}%)` } : { ok: false, msg: r.msg };
}

// ── 키워드 발굴 후보(mail_kw_pool) → 수집 키워드 ──
const kn = (s: string) => s.replace(/\s+/g, '').toLowerCase();
async function poolLeft(sb: ReturnType<typeof admin>): Promise<{ keyword: string; vol: number }[]> {
  const have = new Set<string>(); for (let i = 0; i < 30; i++) { const { data } = await sb.from('lead_kw').select('keyword').order('keyword').range(i * 1000, i * 1000 + 999); (data ?? []).forEach((x: any) => have.add(kn(x.keyword))); if ((data ?? []).length < 1000) break; }
  const out: { keyword: string; vol: number }[] = []; for (let i = 0; i < 30; i++) { const { data, error } = await sb.from('mail_kw_pool').select('keyword,vol').order('vol', { ascending: false }).order('keyword').range(i * 1000, i * 1000 + 999); if (error) throw new Error(error.message);
    (data ?? []).forEach((x: any) => { const k = String(x.keyword ?? '').trim(); if (k && k.length <= 40 && !have.has(kn(k))) { have.add(kn(k)); out.push({ keyword: k, vol: Number(x.vol) || 0 }); } }); if ((data ?? []).length < 1000) break; }
  return out;
}
/** 발굴 후보 중 아직 수집 키워드에 없는 것 — 검색량 큰 순 */
export async function leadKwPool(): Promise<{ ok: boolean; msg: string; total: number; top: { keyword: string; vol: number }[]; active: number }> {
  const p = await lead(); if (!p) return { ok: false, msg: '총괄·대표만 볼 수 있습니다', total: 0, top: [], active: 0 };
  try { const sb = admin(); const all = await poolLeft(sb); const { count } = await sb.from('lead_kw').select('keyword', { count: 'exact', head: true }).eq('active', true);
    return { ok: true, msg: '', total: all.length, top: all.slice(0, 200), active: count ?? 0 }; }
  catch (e: any) { return { ok: false, msg: String(e?.message ?? e).slice(0, 160), total: 0, top: [], active: 0 }; }
}
/** 발굴 후보에서 검색량 큰 순으로 n개(최소 검색량 이상)를 수집 키워드에 넣는다 */
export async function addLeadKwFromPool(n: number, minVol: number): Promise<R> {
  const p = await lead(); if (!p) return { ok: false, msg: '총괄·대표만 할 수 있습니다' };
  const cnt = Math.min(3000, Math.max(1, Math.round(Number(n) || 0))); const mv = Math.max(0, Math.round(Number(minVol) || 0));
  try { const sb = admin(); const pick = (await poolLeft(sb)).filter(x => x.vol >= mv).slice(0, cnt); if (!pick.length) return { ok: false, msg: '넣을 후보가 없습니다' };
    for (let i = 0; i < pick.length; i += 500) { const { error } = await sb.from('lead_kw').upsert(pick.slice(i, i + 500).map(x => ({ keyword: x.keyword, active: true })), { onConflict: 'keyword', ignoreDuplicates: true }); if (error) return { ok: false, msg: error.message }; }
    revalidatePath('/lead-rank'); return { ok: true, msg: `발굴 후보 ${pick.length}개를 수집 키워드에 넣었습니다 (검색량 ${pick[pick.length - 1].vol.toLocaleString()} ~ ${pick[0].vol.toLocaleString()}) — 매일 조회 ${pick.length}건 늘어납니다` }; }
  catch (e: any) { return { ok: false, msg: String(e?.message ?? e).slice(0, 160) }; }
}

/** 내 DB로 가져가기 (전 직원) — 가져간 업체는 다른 직원 화면에서 빠지고, 7일 안에 결제로 안 바뀌면 다시 풀린다 */
export async function claimLead(v: { keyword: string; mall: string; phone: string; url: string; note: string }): Promise<R> {
  const p = await getProfile(); if (!p || !p.is_active) return { ok: false, msg: '로그인 필요' };
  const t = (s: unknown, n: number) => String(s ?? '').trim().slice(0, n); const mall = t(v.mall, 120); if (!mall) return { ok: false, msg: '몰 이름이 없습니다' };
  const { data, error } = await admin().rpc('lead_claim', { p_user: p.id, p_mall: mall, p_keyword: t(v.keyword, 40), p_phone: String(v.phone ?? '').replace(/[^\d-]/g, '').slice(0, 20), p_url: /^https?:\/\//.test(String(v.url ?? '')) ? t(v.url, 300) : '', p_note: t(v.note, 300), p_days: CLAIM_DAYS });
  if (error) return { ok: false, msg: /lead_claim/.test(error.message) ? 'SQL 0114 를 먼저 실행해야 합니다 (총괄에게 알려 주세요)' : error.message };
  const j = (data ?? {}) as any; if (!j.ok) return { ok: false, msg: j.msg || '가져가지 못했습니다' };
  revalidatePath('/lead-rank'); return { ok: true, msg: `「${mall}」 내 DB에 담았습니다 — ${CLAIM_DAYS}일 동안 다른 직원에게 안 보입니다` };
}

/** 지금 순위 다시 조회 (전 직원) — 같은 키워드는 30분 안에는 저장된 결과를 쓴다. 하락 판정(아침 기록)은 바뀌지 않는다 */
export async function recheckLeadKw(keyword: string): Promise<R> {
  const p = await getProfile(); if (!p || !p.is_active) return { ok: false, msg: '로그인 필요' };
  try { const r = await recheckKw(admin(), keyword, p.id); const t = new Date(new Date(r.at).getTime() + 9 * 3600e3).toISOString().slice(11, 16);
    revalidatePath('/lead-rank'); return { ok: true, msg: r.cached ? `${t} 조회 결과가 있어 그대로 보여 드립니다 (${RECHECK_MIN}분 안에는 다시 조회하지 않음)` : r.first ? `‘${keyword}’ 오늘 첫 조회 — ${r.n}개` : `‘${keyword}’ ${t} 기준으로 다시 조회했습니다 (${r.n}개)` }; }
  catch (e: any) { const m = String(e?.message ?? e); return { ok: false, msg: /빠른|too many|429/.test(m) ? '조회가 몰려 있습니다. 1분 뒤 다시 눌러 주세요' : m.slice(0, 160) }; }
}

/** 통화 결과·메모 저장 (전 직원) — 스토어 단위. 결과를 남긴 사람이 담당이 되고, 넘어가는 규칙은 키워드 콜 리스트와 같다 */
export async function setLeadCall(v: { keyword: string; mall: string; result: string; memo: string }): Promise<R> {
  const p = await getProfile(); if (!p || !p.is_active) return { ok: false, msg: '로그인 필요' };
  const mall = String(v.mall ?? '').trim().slice(0, 120); if (!mall) return { ok: false, msg: '몰 이름이 없습니다' };
  const { data, error } = await admin().rpc('lead_call_set', { p_user: p.id, p_mall: mall, p_keyword: String(v.keyword ?? '').trim().slice(0, 40), p_result: String(v.result ?? ''), p_memo: String(v.memo ?? '').trim().slice(0, 500), p_boss: p.role === 'admin' || p.role === 'head' });
  if (error) return { ok: false, msg: /lead_call_set/.test(error.message) ? 'SQL 0117 을 먼저 실행해야 합니다 (총괄에게 알려 주세요)' : error.message };
  const j = (data ?? {}) as any; if (!j.ok) return { ok: false, msg: j.msg || '저장하지 못했습니다' };
  return { ok: true, msg: v.result ? `「${mall}」 ${v.result} 저장` : `「${mall}」 저장` };
}
