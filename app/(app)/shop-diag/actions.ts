'use server';
import { getProfile } from '@/lib/auth/session';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { runDiag, kwTalks, kwReport, type Diag, type KwRep } from '@/lib/shopDiag';
import { kwContext, type KwCtx } from '@/lib/kwContext';
type R<T = {}> = ({ ok: true; msg: string } & T) | { ok: false; msg: string };
export type Prices = { shop: number; place: number };
const DEF: Prices = { shop: 35000, place: 40000 };
const KEY = 'shop_diag_prices';
async function prices(): Promise<Prices> { const { data } = await supabaseAdmin().from('app_settings').select('value').eq('key', KEY).maybeSingle(); try { const j = JSON.parse(String(data?.value ?? '')); return { shop: Number(j.shop) || DEF.shop, place: Number(j.place) || DEF.place }; } catch { return DEF; } }

export async function sdRun(v: { url: string; keywords: string; name: string; honor: string }): Promise<R<{ diag: Diag; ctx: KwCtx | null; rep: KwRep | null }>> {
  const me = await getProfile(); if (!me || !me.is_active) return { ok: false, msg: '로그인 필요' };
  try { const diag = await runDiag({ url: v.url, keywords: String(v.keywords ?? '').split(/[,\n]+/), name: v.name, honor: v.honor }, me.id);
    let ctx: KwCtx | null = null; try { const k = (diag.rows.find(r => !r.err) ?? diag.rows[0])?.keyword; if (k) ctx = await kwContext(k, { cases: true }); } catch { /* 참고 정보 실패는 진단에 영향 없음 */ }
    let rep: KwRep | null = null; try { const k = (diag.rows.find(r => !r.err) ?? diag.rows[0])?.keyword; if (k) rep = await kwReport(k, me.id); } catch { /* 리포트 이미지용 — 실패해도 진단은 그대로 (방금 조회한 키워드라 저장된 결과를 쓴다) */ }
    return { ok: true, msg: `진단 완료${diag.lookups ? ` · 새 조회 ${diag.lookups}회` : ' · 캐시 사용'}`, diag, ctx, rep }; }
  catch (e: any) { return { ok: false, msg: String(e?.message ?? e).slice(0, 200) }; }
}
export async function sdPrices(): Promise<Prices> { const me = await getProfile(); if (!me) return DEF; return prices(); }
export async function sdSavePrices(p: Prices): Promise<R> {
  const me = await getProfile(); if (!me || me.role !== 'head') return { ok: false, msg: '총괄만' };
  const v = { shop: Math.max(0, Math.round(Number(p.shop) || 0)), place: Math.max(0, Math.round(Number(p.place) || 0)) }; if (!v.shop || !v.place) return { ok: false, msg: '단가를 숫자로 적어 주세요' };
  const { error } = await supabaseAdmin().from('app_settings').upsert({ key: KEY, value: JSON.stringify(v), updated_at: new Date().toISOString() });
  return error ? { ok: false, msg: error.message } : { ok: true, msg: '단가 저장됨' };
}

/** 키워드로 보기 — 그 키워드 100위 안 업체별 문구. 24시간 안에 조회된 키워드(콜 리스트 순위 수집 포함)는 저장된 결과를 쓴다 */
export async function sdKw(v: { keyword: string; honor: string }): Promise<R<{ res: Awaited<ReturnType<typeof kwTalks>>; ctx: KwCtx | null }>> {
  const me = await getProfile(); if (!me || !me.is_active) return { ok: false, msg: '로그인 필요' };
  try { let ctx: KwCtx | null = null; try { ctx = await kwContext(v.keyword, { cases: true }); } catch { /* 참고 정보 실패는 무시 */ }
    const res = await kwTalks(v.keyword, me.id, v.honor, ctx?.lines ?? []); return { ok: true, msg: `업체 ${res.rows.length}곳${res.cached ? ' · 저장된 결과 사용' : ' · 새 조회 1회'}`, res, ctx }; }
  catch (e: any) { return { ok: false, msg: String(e?.message ?? e).slice(0, 200) }; }
}
