// 콜 리스트용 순위 수집 (1단계) — 키워드별 상위 100위를 지수 프로그램으로 하루 한 번 조회해 기록하고, 전날 기록과 비교해 하락 업체를 미리 뽑아 둔다.
//   · 07:00 부터 5분마다 이어서 (cron tick). 켜기 전에는 아무것도 조회하지 않는다 (조회 1건마다 비용)
//   · 오늘의 콜 리스트는 이 기록에서 가져간다 (0122 leads_from_drops — 전날보다 내려간 몰 중 010 번호 있는 곳, 평일 10:00 배분)
import { isBigMall } from '@/lib/bigMalls';
import { createClient } from '@supabase/supabase-js';
import { search } from '@/lib/nsc';
const admin = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
type Sb = ReturnType<typeof admin>;
export const PAGE1 = 40, MIN_DROP = 10, GONE = 101, MIN_ROWS = 40, MAX_GONE_RATIO = 0.5, KEEP_DAYS = 8, MAX_FAIL = 3;
export const START_HM = '07:00', END_HM = '20:30';
export type Item = { r: number; p: string; m: string; u: string; t: string; v: number; c?: number; s?: number; q?: number; k?: number; w?: number };   // c 클릭 지수 · s 판매 지수 · q 품질 지수 · k 찜 · w 가격 (11/30 부터 같이 저장 — 지수 하락 비교용)
const kst = () => { const d = new Date(Date.now() + 9 * 3600e3).toISOString(); return { day: d.slice(0, 10), hm: d.slice(11, 16) }; };
const pidOf = (u: string) => (u.match(/\/(?:products|catalog)\/(\d+)/) ?? [])[1] ?? '';

export async function leadRankCfg(sb: Sb = admin()) {
  const { data } = await sb.from('app_settings').select('key,value').in('key', ['leadrank_on', 'leadrank_conc', 'leadrank_user', 'leadrank_note']);
  const g = (k: string) => String(data?.find(x => x.key === k)?.value ?? '').replace(/"/g, '');
  return { on: g('leadrank_on') === '1', conc: Math.min(10, Math.max(1, Number(g('leadrank_conc')) || 3)), user: g('leadrank_user'), note: g('leadrank_note') };
}
export const setCfg = (sb: Sb, key: string, value: string) => sb.from('app_settings').upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });

/** 키워드 하나 조회 → 오늘 기록 저장 → 전날 기록과 비교해 하락 저장. 걸린 시간(ms) 반환 */
const toItems = (products: any[]): Item[] => products.filter(p => p.rank > 0).map(p => ({ r: p.rank, p: pidOf(p.link) || (p.nvmid ? (p.mallName ? 'n' : 'c') + p.nvmid : ''), m: (p.mallName || '').trim(), u: (p.link || '').split('?')[0].slice(0, 300), t: (p.productTitle || '').slice(0, 80), v: p.reviewCount || 0, c: p.hitStarScore || 0, s: p.saleStarScore || 0, q: p.qualityStarScore || 0, k: p.keepCnt || 0, w: p.lowPrice || 0 })).sort((a, b) => a.r - b.r);

export async function fetchOne(sb: Sb, kw: string, userId: string, day: string): Promise<{ ms: number; n: number; drops: number }> {
  const t0 = Date.now();
  // 오늘 이미 조회된 키워드(순위 체크·시크릿 지수)는 저장된 결과를 쓴다 → 같은 키워드를 하루에 두 번 과금하지 않음
  const { data: hit } = await sb.from('nsc_searches').select('fetched_at').eq('keyword', kw).maybeSingle();
  const today = !!hit && new Date(new Date(hit.fetched_at).getTime() + 9 * 3600e3).toISOString().slice(0, 10) === day;
  const res = await search(kw, userId, !today, true);
  const items: Item[] = toItems(res.products ?? []);
  if (!items.length) throw new Error('결과 없음');
  const ms = Date.now() - t0;
  await sb.from('lead_kw_snap').upsert({ keyword: kw, day, items, n: items.length, fetched_at: new Date().toISOString() }, { onConflict: 'keyword,day' });
  await sb.from('lead_kw').update({ last_day: day, last_at: new Date().toISOString(), last_n: items.length, last_ms: ms, try_day: day, fail: 0, last_err: null }).eq('keyword', kw);
  const drops = await saveDrops(sb, kw, day, items);
  return { ms, n: items.length, drops };
}

/** 하락 판정 — 기존 push_leads.py 와 같은 규칙. 전날(없으면 그 이전 가장 가까운 날) 기록과 비교 */
async function saveDrops(sb: Sb, kw: string, day: string, now: Item[]): Promise<number> {
  await sb.from('lead_kw_drop').delete().eq('day', day).eq('keyword', kw);
  const { data: prevs } = await sb.from('lead_kw_snap').select('day,items,n').eq('keyword', kw).lt('day', day).order('day', { ascending: false }).limit(3);
  const prev = (prevs ?? []).find(x => x.n >= MIN_ROWS); if (!prev || now.length < MIN_ROWS) return 0;
  const maxNow = now[now.length - 1].r; const byPid = new Map<string, number>(); const byMall = new Map<string, number>();
  now.forEach(x => { if (x.p && !byPid.has(x.p)) byPid.set(x.p, x.r); if (x.m && !byMall.has(x.m)) byMall.set(x.m, x.r); });
  const seen = new Set<string>(); const rows: any[] = []; let page1 = 0, gone = 0;
  for (const x of prev.items as Item[]) {
    if (!x.m || isBigMall(x.m) || seen.has(x.m) || x.r > PAGE1) continue; seen.add(x.m); page1++;   // 몰별 최고 순위 한 건 · 몰 이름 없는 가격비교는 대상 아님
    const r = (x.p && byPid.get(x.p)) || byMall.get(x.m) || 0;
    if (!r) { gone++; if (maxNow >= 100) rows.push({ day, keyword: kw, mall: x.m, pid: x.p, url: x.u, title: x.t, rank_prev: x.r, rank_now: GONE, prev_day: prev.day }); continue; }   // 오늘 기록이 100위까지 안 담겼으면 '사라짐'은 믿지 않음
    if (r - x.r >= MIN_DROP) rows.push({ day, keyword: kw, mall: x.m, pid: x.p, url: x.u, title: x.t, rank_prev: x.r, rank_now: r, prev_day: prev.day });
  }
  if (page1 && gone / page1 > MAX_GONE_RATIO) return 0;   // 1페이지 몰이 절반 넘게 사라졌으면 수집 이상으로 보고 버림
  if (rows.length) await sb.from('lead_kw_drop').upsert(rows, { onConflict: 'day,keyword,mall' });
  return rows.length;
}

/** 키워드 묶음을 conc 개씩 동시에 조회. deadline 넘으면 새로 시작하지 않는다 */
export async function runBatch(sb: Sb, kws: string[], userId: string, day: string, conc: number, deadline: number) {
  let i = 0, ok = 0, bad = 0, sumMs = 0, slow = 0, holdUntil = 0; const errs: string[] = []; const retry: Record<string, number> = {}; const again: string[] = [];
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
  const worker = async () => {
    while ((i < kws.length || again.length) && Date.now() < deadline) {
      if (Date.now() < holdUntil) { await sleep(holdUntil - Date.now()); continue; }   // 지수 프로그램이 '너무 빠른 조회'라고 하면 모든 줄이 같이 쉰다
      const kw = again.shift() ?? kws[i++]; if (!kw) break;
      try { const r = await fetchOne(sb, kw, userId, day); ok++; sumMs += r.ms; }
      catch (e: any) {
        const msg = String(e?.message ?? e).slice(0, 160);
        if (/빠른|too many|429|rate/i.test(msg) && (retry[kw] = (retry[kw] ?? 0) + 1) <= 3) { slow++; holdUntil = Date.now() + 4000; again.push(kw); continue; }   // 속도 제한은 실패로 세지 않고 4초 쉬었다 다시 (키워드당 3번까지)
        bad++; errs.push(msg);
        const { data: cur } = await sb.from('lead_kw').select('fail,try_day').eq('keyword', kw).maybeSingle();
        await sb.from('lead_kw').update({ try_day: day, fail: (cur?.try_day === day ? cur.fail : 0) + 1, last_err: msg }).eq('keyword', kw);
      }
    }
  };
  await Promise.all(Array.from({ length: conc }, worker));
  return { ok, bad, slow, avgMs: ok ? Math.round(sumMs / ok) : 0, errs: [...new Set(errs)].slice(0, 3) };
}

/** 오늘 아직 조회 안 된 키워드 — 우선순위 높은 순, 오늘 3번 실패한 건 제외 */
export async function todo(sb: Sb, day: string, limit: number): Promise<string[]> {
  const { data } = await sb.from('lead_kw').select('keyword,try_day,fail').eq('active', true).or(`last_day.is.null,last_day.lt.${day}`).order('prio', { ascending: false }).order('keyword').limit(limit * 2);
  return (data ?? []).filter(x => !(x.try_day === day && x.fail >= MAX_FAIL)).slice(0, limit).map(x => x.keyword);
}

/** 예약 실행 (5분마다) */
export async function leadRankTick(budgetMs: number): Promise<string> {
  if (budgetMs < 30000) return 'nobudget';
  const { day, hm } = kst(); if (hm < START_HM || hm >= END_HM) return 'off';
  const sb = admin(); const cfg = await leadRankCfg(sb); if (!cfg.on || !cfg.user) return 'paused';
  const kws = await todo(sb, day, 400); if (!kws.length) { await cleanup(sb, day); const c = await coverageOnce(sb, day); return 'done' + (c ? ' ' + c : ''); }
  const r = await runBatch(sb, kws, cfg.user, day, cfg.conc, Date.now() + budgetMs - 25000);
  // 거의 다 실패하면(막힘·한도) 동시 조회 수를 하나 줄이고, 1개에서도 실패하면 멈춘 뒤 사유를 남긴다
  if (r.bad >= 5 && r.bad > r.ok * 2) {
    if (cfg.conc > 1) { await setCfg(sb, 'leadrank_conc', String(cfg.conc - 1)); await setCfg(sb, 'leadrank_note', `${hm} 실패가 많아 동시 조회 ${cfg.conc}→${cfg.conc - 1}: ${r.errs[0] ?? ''}`); }
    else { await setCfg(sb, 'leadrank_on', '0'); await setCfg(sb, 'leadrank_note', `${hm} 계속 실패해서 멈춤: ${r.errs[0] ?? ''}`); }
  }
  // 속도 제한에 자주 걸리면 동시 조회 수를 하나 줄인다
  if (r.slow >= 5 && r.slow > r.ok / 4 && cfg.conc > 1) { await setCfg(sb, 'leadrank_conc', String(cfg.conc - 1)); await setCfg(sb, 'leadrank_note', `${hm} 속도 제한에 자주 걸려 동시 조회 ${cfg.conc}→${cfg.conc - 1}`); }
  return `ok ${r.ok} bad ${r.bad} slow ${r.slow} avg ${r.avgMs}ms x${cfg.conc}`;
}
async function cleanup(sb: Sb, day: string) {
  const cut = new Date(new Date(day + 'T00:00:00Z').getTime() - KEEP_DAYS * 86400e3).toISOString().slice(0, 10);
  await sb.from('lead_kw_snap').delete().lt('day', cut); await sb.from('lead_kw_drop').delete().lt('day', cut);
}
export const kstNow = kst;

export type DropRow = { keyword: string; mall: string; url: string; title: string; rank_prev: number; rank_now: number; prev_day: string; phone: string; email: string; src: string; lead_status: string; company: string; rep: string; store_url: string; biz_no: string };
/** 잠깐 저장 — 같은 서버에서 ttl 안에 같은 것을 또 물으면 DB에 다시 가지 않는다 (동시에 온 요청도 한 번만 조회). 실패한 결과는 저장하지 않는다 */
const _memo = new Map<string, { at: number; p: Promise<any> }>();
export function memo<T>(key: string, ttlMs: number, fn: () => Promise<T>, bad?: (v: T) => boolean): Promise<T> {
  const h = _memo.get(key); if (h && Date.now() - h.at < ttlMs) return h.p;
  if (_memo.size > 40) { const now = Date.now(); _memo.forEach((v, k) => { if (now - v.at > 600000) _memo.delete(k); }); }
  const p = fn(); _memo.set(key, { at: Date.now(), p });
  p.then(v => { if (bad?.(v) && _memo.get(key)?.p === p) _memo.delete(key); }, () => { if (_memo.get(key)?.p === p) _memo.delete(key); });
  return p;
}
const noFn = (e: any) => e?.code === 'PGRST202' || e?.code === '42883' || /could not find the function/i.test(String(e?.message ?? ''));
/** 표를 돌려주는 함수 전체 받기 — 1,000줄씩 나눠 받으면 그때마다 함수가 처음부터 다시 돌아 느리다. 한 번에 받는 <fn>_all (0129) 을 먼저 쓰고, 없을 때만 예전처럼 나눠 받는다 */
export async function rpcRows(sb: Sb, fn: string, args: Record<string, any>, maxPages = 30): Promise<{ rows: any[]; error: string | null }> {
  const one = await sb.rpc(fn + '_all', args);
  if (!one.error) return { rows: Array.isArray(one.data) ? one.data : [], error: null };
  if (!noFn(one.error)) return { rows: [], error: one.error.message };
  const rows: any[] = [];
  for (let i = 0; i < maxPages; i++) { const { data, error } = await sb.rpc(fn, args).range(i * 1000, i * 1000 + 999); if (error) return { rows: [], error: error.message }; rows.push(...(data ?? [])); if ((data ?? []).length < 1000) break; }
  return { rows, error: null };
}
/** 그날 하락 업체 전부 + 이미 갖고 있는 연락처 (0111 lead_drop_contacts — 함수가 없으면 연락처 없이). 무거워서 1분 저장 */
export function dropsWithContacts(sb: Sb, day: string): Promise<{ rows: DropRow[]; hasFn: boolean }> {
  return memo('drops:' + day, 60000, async () => {
    const list = async () => { const all: any[] = []; for (let i = 0; i < 30; i++) { const { data } = await sb.from('lead_kw_drop').select('keyword,mall,url,title,rank_prev,rank_now,prev_day').eq('day', day).order('keyword').order('rank_prev').range(i * 1000, i * 1000 + 999); all.push(...(data ?? [])); if ((data ?? []).length < 1000) break; } return all; };
    const [all, c] = await Promise.all([list(), rpcRows(sb, 'lead_drop_contacts', { p_day: day })]);
    const by = new Map<string, any>(); c.rows.forEach((x: any) => by.set(x.mall, x)); const hasFn = !c.error;
    return { hasFn, rows: all.map(d => { const c = by.get(d.mall); return { ...d, phone: c?.phone ?? '', email: c?.email ?? '', src: c?.src ?? '', lead_status: c?.lead_status ?? '', company: c?.company ?? '', rep: c?.rep ?? '', store_url: c?.store_url ?? '', biz_no: c?.biz_no ?? '' }; }) };
  }, v => !v.hasFn);
}
export const LEAD_ST: Record<string, string> = { new: '콜 리스트 대기', assigned: '배분됨', called: '부재', interested: '관심', rejected: '거절', won: '계약', excluded: '제외' };

export const LOW_COV = 0.3, LOW_MIN_MALLS = 10;   // 몰 10곳 이상인 키워드에서 전화 있는 곳이 30% 미만이면 '전화 부족'
/** 키워드별 연락처 현황 다시 계산 (0113 lead_kw_coverage_refresh) */
export async function refreshCoverage(sb: Sb, day: string): Promise<{ ok: boolean; msg: string; keywords: number; malls: number; phone: number }> {
  const { data, error } = await sb.rpc('lead_kw_coverage_refresh', { p_day: day });
  if (error) return { ok: false, msg: error.message.includes('lead_kw_coverage_refresh') ? 'SQL 0113 을 먼저 실행하세요' : error.message, keywords: 0, malls: 0, phone: 0 };
  const j = (data ?? {}) as any; return { ok: true, msg: '', keywords: Number(j.keywords) || 0, malls: Number(j.malls) || 0, phone: Number(j.phone) || 0 };
}
/** 그날 수집이 다 끝난 뒤 한 번: 현황 계산 → 전화 부족 키워드가 있으면 총괄·대표에게 알림 */
async function coverageOnce(sb: Sb, day: string): Promise<string> {
  const { data: st } = await sb.from('app_settings').select('value').eq('key', 'leadrank_cov_day').maybeSingle(); if (String(st?.value ?? '').replace(/"/g, '') === day) return '';
  const r = await refreshCoverage(sb, day); if (!r.ok) return 'cov-err';
  await setCfg(sb, 'leadrank_cov_day', day);
  const { data: low } = await sb.from('lead_kw').select('keyword,cov_malls,cov_phone').eq('active', true).eq('cov_day', day).gte('cov_malls', LOW_MIN_MALLS).order('cov_malls', { ascending: false }).limit(4000);
  const bad = (low ?? []).filter((k: any) => k.cov_phone / k.cov_malls < LOW_COV);
  if (bad.length) { const { data: us } = await sb.from('profiles').select('id').in('role', ['admin', 'head']).eq('is_active', true);
    if (us?.length) await sb.from('notifications').insert(us.map((u: any) => ({ user_id: u.id, kind: 'alert', title: `📵 전화번호가 부족한 키워드 ${bad.length}개`, body: `상위 100위 몰 중 전화 있는 곳이 ${Math.round(LOW_COV * 100)}% 미만: ${bad.slice(0, 8).map((k: any) => `${k.keyword}(${k.cov_phone}/${k.cov_malls})`).join(', ')}${bad.length > 8 ? ' 외' : ''} · 전체 ${r.phone.toLocaleString()}/${r.malls.toLocaleString()}곳`, link: '/lead-rank' }))); }
  return `cov ${r.phone}/${r.malls} low ${bad.length}`;
}
/** 몰 이름 목록 → 갖고 있는 연락처 (0113 lead_mall_lookup — 함수가 없으면 빈 값) */
export async function mallLookup(sb: Sb, malls: string[]): Promise<Map<string, { phone: string; email: string; src: string; biz: string }> & { err?: string }> {
  const out: Map<string, { phone: string; email: string; src: string; biz: string }> & { err?: string } = new Map(); const list = [...new Set(malls.filter(Boolean))]; if (!list.length) return out;
  const { data, error } = await sb.rpc('lead_mall_lookup', { p_malls: list }); if (error) { out.err = error.message.slice(0, 120); return out; }   // 실패를 '전화 없음'으로 보이게 두지 않는다
  (data ?? []).forEach((x: any) => out.set(x.mall, { phone: x.phone ?? '', email: x.email ?? '', src: x.src ?? '', biz: x.biz_no ?? '' })); return out;
}

export const CLAIM_DAYS = 7;   // 가져간 뒤 이 기간 안에 결제(계약)로 안 바뀌면 다시 풀린다
export type Claim = { user_id: string; user_name: string; until: string; paid: boolean };
/** 몰 이름 목록 → 지금 누가 들고 있는지 (0114 lead_claims_for — 함수가 없으면 빈 값) */
export async function claimsFor(sb: Sb, malls: string[]): Promise<Map<string, Claim>> {
  const out = new Map<string, Claim>(); const list = [...new Set(malls.filter(Boolean))]; if (!list.length) return out;
  for (let i = 0; i < list.length; i += 2000) { const { data, error } = await sb.rpc('lead_claims_for', { p_malls: list.slice(i, i + 2000) }); if (error) return out;
    (data ?? []).forEach((x: any) => out.set(x.mall, { user_id: x.user_id, user_name: x.user_name ?? '', until: x.until, paid: !!x.paid })); }
  return out;
}

export const RECHECK_MIN = 30;   // 같은 키워드 「지금 다시 조회」 간격 — 누가 눌렀든 이 시간 안에는 저장된 결과를 쓴다
/** 지금 순위 다시 조회 — 아침 기록(items)은 건드리지 않고 now_items 에만 담는다. 오늘 아침 기록이 아직 없으면 그 조회를 아침 기록으로 삼는다 */
export async function recheckKw(sb: Sb, kwIn: string, userId: string): Promise<{ at: string; cached: boolean; first: boolean; n: number }> {
  const kw = String(kwIn ?? '').trim().replace(/\s+/g, ' '); if (!kw) throw new Error('키워드가 없습니다'); const day = kstNow().day;
  const { data: sn, error } = await sb.from('lead_kw_snap').select('day,now_at,now_items,fetched_at,n').eq('keyword', kw).eq('day', day).maybeSingle();
  if (error) throw new Error(/now_at|now_items/.test(error.message) ? 'SQL 0116 을 먼저 실행해야 합니다 (총괄에게 알려 주세요)' : error.message);
  if (!sn) { const { data: k } = await sb.from('lead_kw').select('keyword').eq('keyword', kw).maybeSingle(); if (!k) throw new Error('수집 키워드에 없는 키워드입니다');
    const r = await fetchOne(sb, kw, userId, day); return { at: new Date().toISOString(), cached: false, first: true, n: r.n }; }
  const last = sn.now_at ?? sn.fetched_at; const fresh = !!last && Date.now() - new Date(last).getTime() < RECHECK_MIN * 60000;
  if (fresh) return { at: last, cached: true, first: !sn.now_at, n: sn.now_at ? ((sn.now_items as Item[]) ?? []).length : sn.n };
  const res = await search(kw, userId, true, true); const items = toItems(res.products ?? []); if (!items.length) throw new Error('결과 없음');
  const at = new Date().toISOString(); const { error: e2 } = await sb.from('lead_kw_snap').update({ now_items: items, now_at: at, now_by: userId }).eq('keyword', kw).eq('day', day); if (e2) throw new Error(e2.message);
  return { at, cached: false, first: false, n: items.length };
}
/** 기록(items) 안에서 그 상품·몰의 순위 — 상품번호 → 몰 이름 → (가격비교) 상품명 순 */
export function rankIn(items: Item[] | null | undefined, x: { p?: string; m?: string; t?: string }): number | null {
  if (!items) return null; let byM: number | null = null, byT: number | null = null;
  for (const y of items) { if (x.p && y.p === x.p) return y.r; if (x.m && y.m === x.m && (byM == null || y.r < byM)) byM = y.r; if (!x.m && x.t && !y.m && y.t === x.t && byT == null) byT = y.r; }
  return x.m ? byM : byT;
}

export const CALL_RESULTS = ['부재', '관심', '재연락', '거절', '계약'] as const;
export type CallRec = { user_id: string | null; user_name: string; result: string; memo: string; result_at: string | null; prev: { who: string; result: string; memo: string; at: string }[] };
/** 몰 이름 목록 → 통화 결과·메모 (0117 lead_calls_for — 함수가 없으면 빈 값) */
export async function callsFor(sb: Sb, malls: string[]): Promise<Map<string, CallRec>> {
  const out = new Map<string, CallRec>(); const list = [...new Set(malls.filter(Boolean))]; if (!list.length) return out;
  for (let i = 0; i < list.length; i += 2000) { const { data, error } = await sb.rpc('lead_calls_for', { p_malls: list.slice(i, i + 2000) }); if (error) return out;
    (data ?? []).forEach((x: any) => out.set(x.mall, { user_id: x.user_id, user_name: x.user_name ?? '', result: x.result ?? '', memo: x.memo ?? '', result_at: x.result_at, prev: Array.isArray(x.prev) ? x.prev : [] })); }
  return out;
}

/** 몰 이름 목록 → 오늘의 콜 리스트로 오늘 누구에게 배분됐는지 (0122 lead_assigned_for — 함수가 없으면 빈 값) */
export async function assignedFor(sb: Sb, malls: string[]): Promise<Map<string, { user_id: string; user_name: string }>> {
  const out = new Map<string, { user_id: string; user_name: string }>(); const list = [...new Set(malls.filter(Boolean))]; if (!list.length) return out;
  for (let i = 0; i < list.length; i += 2000) { const { data, error } = await sb.rpc('lead_assigned_for', { p_malls: list.slice(i, i + 2000) }); if (error) return out;
    (data ?? []).forEach((x: any) => out.set(x.mall, { user_id: x.user_id, user_name: x.user_name ?? '' })); }
  return out;
}
