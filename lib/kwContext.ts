// 키워드 참고 정보 — 월 검색량(검색광고 API) · 시즌 흐름(데이터랩) · 순위 체크에 등록된 같은 키워드/카테고리 상품의 최근 30일 변화(내부용).
// 한 장 요약과 쇼핑 진단이 같이 쓴다. 검색량은 7일, 시즌은 30일 보관(0115 kw_ctx — 표가 없으면 매번 새로 조회)
import { createClient } from '@supabase/supabase-js';
import { keywordVolumes, adConfigured } from '@/lib/naverAd';
import { monthTrend, datalabConfigured, type Season } from '@/lib/datalab';
import { watchHistory } from '@/lib/rankWatch';
const admin = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const kn = (s: string) => s.replace(/\s+/g, '').toLowerCase(); const num = (n: number) => Math.round(n).toLocaleString('ko-KR');
export type KwCase = { keyword: string; from: string; to: string; dir: 'up' | 'down' | 'same'; same: boolean };
export type KwCtx = { keyword: string; vol: { pc: number; mo: number; total: number } | null; volNote: string; season: Season | null; seasonNote: string; lines: string[]; cases: KwCase[]; caseNote: string };
const band = (r: number | null) => r == null ? '100위 밖' : r <= 5 ? '1~5위' : r <= 10 ? '6~10위' : r <= 20 ? '11~20위' : r <= 40 ? '21~40위' : '41~100위';
const bandNo = (r: number | null) => r == null ? 6 : r <= 5 ? 1 : r <= 10 ? 2 : r <= 20 ? 3 : r <= 40 ? 4 : 5;

/** 고객에게 그대로 말해도 되는 줄 (검색량 · 시즌) */
export function ctxLines(vol: KwCtx['vol'], season: Season | null): string[] {
  const L: string[] = [];
  if (vol && vol.total > 0) L.push(`월 검색 약 ${num(vol.total)}회 (모바일 ${num(vol.mo)} · PC ${num(vol.pc)}, 최근 한 달)`);
  if (season) { const m = new Date(Date.now() + 9 * 3600e3).getUTCMonth(); const cur = season.months[m], next = season.months[(m + 1) % 12];
    if (season.flat) L.push('연중 검색량이 고른 키워드입니다 (지난 2년 기준)');
    else { L.push(`검색이 많은 달은 ${season.peak.join('·')}월입니다 (지난 2년 기준)`);
      if (season.peak.includes(m + 1)) L.push('지금이 검색이 많은 시기입니다');
      else if (next >= cur * 1.15 && next - cur >= 5) L.push('다음 달부터 검색이 늘어나는 흐름입니다');
      else if (next <= cur * 0.85 && cur - next >= 5) L.push('다음 달부터 검색이 줄어드는 흐름입니다');
      else L.push(`이번 달 검색은 가장 많은 달의 ${cur}% 수준입니다`); } }
  return L;
}

export async function kwContext(keywordIn: string, opt: { cases?: boolean } = {}): Promise<KwCtx> {
  const keyword = String(keywordIn ?? '').trim().replace(/\s+/g, ' '); const sb = admin();
  const out: KwCtx = { keyword, vol: null, volNote: '', season: null, seasonNote: '', lines: [], cases: [], caseNote: '' }; if (!keyword) return out;
  const { data: c, error: ce } = await sb.from('kw_ctx').select('*').eq('keyword', keyword).maybeSingle(); const hasTbl = !ce;
  const fresh = (at: string | null | undefined, days: number) => !!at && Date.now() - new Date(at).getTime() < days * 864e5;
  // 월 검색량
  if (c && fresh(c.vol_at, 7)) { if (c.vol_pc != null) out.vol = { pc: c.vol_pc, mo: c.vol_mo ?? 0, total: (c.vol_pc ?? 0) + (c.vol_mo ?? 0) }; }
  else if (!adConfigured()) out.volNote = '검색광고 API 키가 없어 검색량을 못 가져옵니다';
  else try { const hit = (await keywordVolumes([keyword])).find(k => kn(k.keyword) === kn(keyword));
    if (hit) out.vol = { pc: hit.pc, mo: hit.mobile, total: hit.total }; else out.volNote = '검색량 정보가 없는 키워드입니다';
    if (hasTbl) await sb.from('kw_ctx').upsert({ keyword, vol_pc: hit?.pc ?? null, vol_mo: hit?.mobile ?? null, vol_at: new Date().toISOString() }, { onConflict: 'keyword' });
  } catch (e: any) { out.volNote = '검색량 조회 실패: ' + String(e?.message ?? e).slice(0, 80); }
  // 시즌 흐름
  if (c && fresh(c.season_at, 30)) out.season = (c.season as Season | null) ?? null;
  else if (!datalabConfigured()) out.seasonNote = '데이터랩 키가 없어 시즌 흐름을 못 가져옵니다 (Vercel 환경변수 NAVER_DATALAB_CLIENT_ID / NAVER_DATALAB_CLIENT_SECRET)';
  else try { const s = await monthTrend(keyword); out.season = s; if (!s) out.seasonNote = '검색이 적어 시즌 흐름을 판단하지 않습니다';
    if (hasTbl) await sb.from('kw_ctx').upsert({ keyword, season: s, season_at: new Date().toISOString() }, { onConflict: 'keyword' });
  } catch (e: any) { out.seasonNote = '시즌 조회 실패: ' + String(e?.message ?? e).slice(0, 80); }
  out.lines = ctxLines(out.vol, out.season);
  if (opt.cases) try { Object.assign(out, await watchCases(sb, keyword)); } catch (e: any) { out.caseNote = '사례 조회 실패: ' + String(e?.message ?? e).slice(0, 80); }
  return out;
}

/** 내부용 — 순위 체크에 등록된 상품 중 같은 키워드(없으면 같은 카테고리)의 최근 30일 순위 변화. 업체명은 싣지 않고 순위는 구간으로만 */
async function watchCases(sb: ReturnType<typeof admin>, keyword: string): Promise<{ cases: KwCase[]; caseNote: string }> {
  const items: { id: string; keyword: string }[] = []; for (let off = 0; off < 5000; off += 1000) { const { data } = await sb.from('rank_watch_items').select('id,keyword').eq('active', true).range(off, off + 999); items.push(...((data ?? []) as any[])); if ((data ?? []).length < 1000) break; }
  if (!items.length) return { cases: [], caseNote: '순위 체크에 등록된 상품이 없습니다' };
  const sameIds = new Set(items.filter(x => kn(x.keyword ?? '') === kn(keyword)).map(x => String(x.id)));
  // 카테고리 = 그 키워드 1위 상품의 카테고리 앞 두 단계 (지수 프로그램 저장 결과)
  const cat2 = (s: string | null | undefined) => String(s ?? '').split('>').map(x => x.trim()).filter(Boolean).slice(0, 2).join('>');
  const kws = [...new Set(items.map(x => String(x.keyword ?? '').trim().replace(/\s+/g, ' ')).filter(Boolean))]; const catOf = new Map<string, string>();
  for (let i = 0; i < kws.length; i += 200) { const { data } = await sb.from('nsc_searches').select('keyword,cat:data->products->0->>category').in('keyword', [...kws.slice(i, i + 200), keyword]); (data ?? []).forEach((x: any) => { const c = cat2(x.cat); if (c) catOf.set(kn(x.keyword), c); }); }
  const myCat = catOf.get(kn(keyword)) ?? '';
  const pick = items.filter(x => sameIds.has(String(x.id)) || (!!myCat && catOf.get(kn(x.keyword ?? '')) === myCat)).slice(0, 40);
  if (!pick.length) return { cases: [], caseNote: myCat ? '같은 키워드·카테고리로 등록된 상품이 없습니다' : '카테고리를 알 수 없어 같은 키워드만 찾았는데 없습니다' };
  const hist = await watchHistory(pick.map(x => String(x.id)), 30); const cases: KwCase[] = [];
  for (const x of pick) { const h = (hist[String(x.id)] ?? []); if (h.length < 2) continue; const a = h[0].r, b = h[h.length - 1].r; const d = bandNo(a) - bandNo(b);
    cases.push({ keyword: x.keyword, from: band(a), to: band(b), dir: d > 0 ? 'up' : d < 0 ? 'down' : 'same', same: sameIds.has(String(x.id)) }); }
  cases.sort((p, q) => Number(q.same) - Number(p.same));
  return { cases: cases.slice(0, 12), caseNote: cases.length ? '' : '30일 안에 기록이 두 번 이상 있는 상품이 없습니다' };
}
