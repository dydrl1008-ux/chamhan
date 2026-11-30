'use server';
import { createClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import { getProfile } from '@/lib/auth/session';
import { leadRankCfg, setCfg, runBatch, todo, kstNow, refreshCoverage } from '@/lib/leadRank';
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
