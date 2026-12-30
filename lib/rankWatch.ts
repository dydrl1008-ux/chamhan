// 순위 체크 — 워크허브 자체 기능. 항목(rank_watch_items)·순위(rank_watch_ranks)·이력(rank_watch_hist) 모두 워크허브 DB.
//   순위는 지수 프로그램(lib/nsc)으로 키워드당 한 번 조회해 상위 100 안에서 찾는다. 단일 = 상품 번호, 원부 = 카탈로그 번호로 매칭.
//   ykreward 는 예전 항목·이력을 한 번 가져올 때만 읽는다 (계정 연결 불필요)
import { supabaseAdmin } from '@/lib/supabase/admin';
import { search } from '@/lib/nsc';
import { ykr, ykrReady } from '@/lib/ykreward';
import { BULK_MAX, KW_MAX } from '@/lib/rankWatchBulk';

export type WatchRow = { id: string; user_id: string; owner: string; group: string; keyword: string; title: string | null; store: string | null; url: string | null; memo: string | null; cur_rank: number | null; cur_at: string | null; prev_rank: number | null; diff: number | null; trend: string | null; active: boolean; q_status: string | null; mid: string | null; mid_type: string | null; cmp_mid: string | null; image_url: string | null; click?: number | null; prev_click?: number | null; sale?: number | null; prev_sale?: number | null; quality?: number | null; prev_quality?: number | null };
export type HistPt = { t: string; r: number | null };
export const GROUP_NONE = '(미분류)';
const DROP_ALERT = 10;   // 직전 조회보다 이만큼 이상 떨어지면 급하락 알림
const needSql = (m: string) => /rank_watch_items/.test(m) ? '0097 SQL(순위 체크 항목 표)을 먼저 실행해 주세요' : /rank_watch_(ranks|hist)/.test(m) ? '0096 SQL(순위 체크 표)을 먼저 실행해 주세요' : m;

/** 상품 주소 → 단일(상품 번호) / 원부(카탈로그 번호) */
export function parseTarget(url: string): { ok: true; mid: string; type: '단일' | '원부'; url: string } | { ok: false; msg: string } {
  const u = url.trim(); if (!u) return { ok: false, msg: '상품 URL이 없습니다' };
  const c = u.match(/\/catalog\/(\d+)/i); if (c) return { ok: true, mid: c[1], type: '원부', url: u.split('#')[0] };
  const m = u.match(/\/products\/(\d+)/i); if (m) return { ok: true, mid: m[1], type: '단일', url: u.split(/[?#]/)[0] };
  return { ok: false, msg: '상품 링크(…/products/숫자) 또는 가격비교 원부 링크(…/catalog/숫자)만 등록할 수 있습니다' };
}

/** 예전 ykreward 순위 체크 항목을 한 번만 워크허브로 가져온다 (연결돼 있던 계정 → 워크허브 사용자). id 를 그대로 써서 ★·리포트·이력이 이어진다 */
export async function importOnce(): Promise<string> {
  const wh = supabaseAdmin(); const { data: f } = await wh.from('ai_settings').select('value').eq('key', 'rankwatch_imported').maybeSingle(); if (f?.value) return 'done';
  const mark = (v: string) => wh.from('ai_settings').upsert({ key: 'rankwatch_imported', value: v, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (!ykrReady()) { await mark('no-ykr'); return 'no ykr'; }
  const { data: links } = await wh.from('reward_watch_links').select('user_id,login_id'); if (!links?.length) { await mark('no-links'); return 'no links'; }
  const yk = ykr(); const { data: accs } = await yk.from('accounts').select('id,login_id').in('login_id', links.map((l: any) => l.login_id)); const u = new Map<string, string>();
  for (const a of accs ?? []) { const l = links.find((x: any) => x.login_id === a.login_id); if (l) u.set(a.id, l.user_id); }
  if (!u.size) { await mark('no-accounts'); return 'no accounts'; }
  const rows: any[] = [];
  for (let off = 0; ; off += 1000) { const { data, error } = await yk.from('v_rank_watch').select('id,owner_id,url,mid,cmp_mid,image_url,keyword,title,store,memo,cur_rank,cur_at,prev_rank,group_name,group_order,sort_order,created_at').eq('active', true).in('owner_id', [...u.keys()]).order('id').range(off, off + 999); if (error) throw new Error('예전 항목 가져오기 실패: ' + error.message); rows.push(...(data ?? [])); if ((data ?? []).length < 1000) break; }
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500);
    const { error } = await wh.from('rank_watch_items').upsert(part.map(x => ({ id: x.id, user_id: u.get(x.owner_id), url: x.url ?? '', mid: String(x.cmp_mid || x.mid || ''), mid_type: x.cmp_mid ? '원부' : '단일', keyword: x.keyword, group_name: x.group_name, group_order: x.group_order, sort_order: x.sort_order ?? 0, memo: x.memo, title: x.title, store: x.store, image_url: x.image_url, active: true, created_at: x.created_at })), { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw new Error(needSql(error.message));
    await wh.from('rank_watch_ranks').upsert(part.filter(x => x.cur_at).map(x => ({ watch_id: String(x.id), cur_rank: x.cur_rank > 0 && x.cur_rank <= 100 ? x.cur_rank : 0, cur_at: x.cur_at, prev_rank: x.prev_rank > 0 && x.prev_rank <= 100 ? x.prev_rank : (x.prev_rank == null ? null : 0), title: x.title ?? '', store: x.store ?? '' })), { onConflict: 'watch_id', ignoreDuplicates: true });
  }
  await mark(`${new Date().toISOString()} ${rows.length}`); return `imported ${rows.length}`;
}

/** 화면 순서 계산에 쓰는 칸 */
export type WatchOrd = { id: string; user_id: string; group_name: string | null; group_order: number | null; sort_order: number | null };
const gname = (v: string | null | undefined) => v?.trim() || GROUP_NONE;
const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** 화면 순서를 여기 한 곳에서 정한다 (목록 · 리포트 · 순서 저장이 모두 이 순서를 쓴다).
 *  - 상품: 업체 안에서 sort_order → id. 업체 순서값(group_order)은 보지 않는다
 *  - 업체: 그 업체 상품들이 가장 많이 가진 업체 순서값(없으면 맨 뒤) → 맨 앞 상품의 sort_order → 그 상품 id
 *  한 업체 안에 업체 순서값이 섞여 있어도(나중에 추가한 상품은 값이 비어 있고, 다른 업체에서 옮겨 온 상품은 예전 업체 값을 달고 있을 수 있다)
 *  업체 안 순서가 그 값에 끌려가지 않게 한다 — 예전에는 DB 정렬(group_order → sort_order)을 그대로 써서, 순서를 바꿔 저장해도 새로 읽으면 제자리로 돌아갔다 */
export function watchGroups<T extends WatchOrd>(items: T[]): { user_id: string; name: string; go: number | null; items: T[] }[] {
  const m = new Map<string, { user_id: string; name: string; go: number | null; items: T[] }>();
  for (const x of items) { const name = gname(x.group_name); const k = `${x.user_id}|${name}`; let g = m.get(k); if (!g) { g = { user_id: x.user_id, name, go: null, items: [] }; m.set(k, g); } g.items.push(x); }
  const out = [...m.values()];
  for (const g of out) {
    g.items.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || cmpStr(String(a.id), String(b.id)));
    const cnt = new Map<number, number>(); for (const x of g.items) if (x.group_order != null) cnt.set(x.group_order, (cnt.get(x.group_order) ?? 0) + 1);
    let n = 0; for (const [v, c] of cnt) if (c > n || (c === n && g.go != null && v < g.go)) { g.go = v; n = c; }
  }
  return out.sort((a, b) => (a.go == null ? 1 : 0) - (b.go == null ? 1 : 0) || (a.go ?? 0) - (b.go ?? 0) || (a.items[0].sort_order ?? 0) - (b.items[0].sort_order ?? 0) || cmpStr(String(a.items[0].id), String(b.items[0].id)));
}

/** 항목 + 현재 순위. users 를 주면 그 사람들 것만, 비우면 전체 */
export async function watchRows(users?: string[]): Promise<WatchRow[]> {
  if (users && !users.length) return []; const wh = supabaseAdmin();
  try { await importOnce(); } catch { /* 가져오기 실패해도 워크허브 항목은 보여 준다 */ }
  const items: any[] = [];
  for (let off = 0; ; off += 1000) { let q = wh.from('rank_watch_items').select('id,user_id,url,mid,mid_type,keyword,group_name,group_order,sort_order,memo,title,store,image_url').eq('active', true).order('group_order', { ascending: true, nullsFirst: false }).order('sort_order').order('id').range(off, off + 999); if (users) q = q.in('user_id', users);
    const { data, error } = await q; if (error) throw new Error(needSql(error.message)); items.push(...(data ?? [])); if ((data ?? []).length < 1000) break; }
  const rk = new Map<string, any>(); const ids = items.map(x => String(x.id));
  for (let i = 0; i < ids.length; i += 300) { let { data, error } = await wh.from('rank_watch_ranks').select('watch_id,cur_rank,cur_at,prev_rank,title,store,cur_click,prev_click,cur_sale,prev_sale,cur_quality,prev_quality').in('watch_id', ids.slice(i, i + 300)) as { data: any[] | null; error: any };
    if (error) ({ data } = await wh.from('rank_watch_ranks').select('watch_id,cur_rank,cur_at,prev_rank,title,store').in('watch_id', ids.slice(i, i + 300)) as any);   // 0098 실행 전
    for (const r of data ?? []) rk.set(r.watch_id, r); }
  const uids = [...new Set(items.map(x => x.user_id))]; const nm = new Map<string, string>(); if (uids.length) { const { data } = await wh.from('profiles').select('id,name').in('id', uids); for (const p of data ?? []) nm.set(p.id, p.name); }
  return watchGroups(items).flatMap(g => g.items).map(x => { const o = rk.get(String(x.id)); const cur = o && o.cur_rank > 0 ? o.cur_rank : null, prev = o && o.prev_rank > 0 ? o.prev_rank : null;
    const trend = !o?.cur_at ? '미수집' : o.prev_rank == null ? 'NEW' : !cur && !prev ? '변동 없음' : !cur ? '이탈' : !prev ? '진입' : cur === prev ? '변동 없음' : cur < prev ? '상승' : '하락';
    return { id: x.id, user_id: x.user_id, owner: nm.get(x.user_id) ?? '', group: x.group_name?.trim() || GROUP_NONE, keyword: x.keyword, title: o?.title || x.title, store: o?.store || x.store, url: x.url, memo: x.memo, cur_rank: cur, cur_at: o?.cur_at ?? null, prev_rank: prev, diff: cur && prev ? prev - cur : null, trend, active: true, q_status: null, mid: x.mid, mid_type: x.mid_type, cmp_mid: x.mid_type === '원부' ? x.mid : null, image_url: x.image_url, click: o?.cur_click ?? null, prev_click: o?.prev_click ?? null, sale: o?.cur_sale ?? null, prev_sale: o?.prev_sale ?? null, quality: o?.cur_quality ?? null, prev_quality: o?.prev_quality ?? null }; });
}

/** 순위 체크 항목이 있는 사람들 (담당자 선택 목록용). 한 번에 1,000줄까지만 오므로 사람 순서로 읽고,
 *  1,000줄이 꽉 차면 마지막에 받은 사람 다음부터 이어서 읽는다 — 항목이 아무리 많아도 요청은 사람 수를 넘지 않는다 */
export async function watchOwners(deps: { wh?: any } = {}): Promise<Set<string>> {
  const wh = deps.wh ?? supabaseAdmin(); const out = new Set<string>(); let after = '';
  for (let i = 0; i < 1000; i++) {
    let q = wh.from('rank_watch_items').select('user_id').eq('active', true); if (after) q = q.gt('user_id', after);
    const { data, error } = await q.order('user_id').limit(1000); if (error) throw new Error(needSql(error.message));
    for (const o of data ?? []) out.add(o.user_id); if ((data ?? []).length < 1000) break;
    after = data[data.length - 1].user_id;
  }
  return out;
}

/** 순위 이력 (최근 N일) — 워크허브 조회 기록, 그 이전 구간은 예전 ykreward 기록으로 채움 */
export async function watchHistory(ids: string[], days = 30): Promise<Record<string, HistPt[]>> {
  if (!ids.length) return {}; const since = new Date(Date.now() - days * 864e5).toISOString(); const wh = supabaseAdmin(); const mine: Record<string, HistPt[]> = {}, old: Record<string, HistPt[]> = {};
  for (let i = 0; i < ids.length; i += 100) for (let off = 0; ; off += 1000) { const { data } = await wh.from('rank_watch_hist').select('watch_id,rank,checked_at').in('watch_id', ids.slice(i, i + 100).map(String)).gte('checked_at', since).order('checked_at').range(off, off + 999); for (const h of data ?? []) (mine[h.watch_id] ??= []).push({ t: h.checked_at, r: h.rank > 0 ? h.rank : null }); if (!data || data.length < 1000) break; }
  if (ykrReady()) try { const yk = ykr();
    for (let i = 0; i < ids.length; i += 100) for (let off = 0; ; off += 1000) { const { data } = await yk.from('rank_watch_history').select('watch_id,rank,checked_at,checked_ok').in('watch_id', ids.slice(i, i + 100)).gte('checked_at', since).order('checked_at').range(off, off + 999); for (const h of data ?? []) { if (h.checked_ok === false) continue; (old[h.watch_id] ??= []).push({ t: h.checked_at, r: h.rank && h.rank > 0 && h.rank <= 100 ? h.rank : null }); } if (!data || data.length < 1000) break; }
  } catch { /* 예전 기록을 못 읽어도 워크허브 기록은 보여 준다 */ }
  const out: Record<string, HistPt[]> = {}; for (const id of new Set([...Object.keys(old), ...Object.keys(mine)])) { const m = mine[id] ?? []; out[id] = m.length ? [...(old[id] ?? []).filter(p => p.t < m[0].t), ...m] : (old[id] ?? []); }
  return out;
}

/** 순위 조회 — 키워드별로 묶어 지수 프로그램을 키워드당 한 번만 새로 조회, 그 키워드를 쓰는 항목 전부에 순위 기록. 0 = 100위 밖 */
const GAP_MS = 2500;   // 지수 프로그램 조회 간격
export async function checkWatch(rows: WatchRow[], budgetMs = 40000): Promise<{ ok: boolean; msg: string; n: number; left: number; failed?: string[] }> {
  if (!rows.length) return { ok: false, msg: '대상 없음', n: 0, left: 0 };
  const wh = supabaseAdmin(); const t0 = Date.now(); const by = new Map<string, WatchRow[]>();
  for (const w of rows) { const k = String(w.keyword ?? '').trim().replace(/\s+/g, ' '); if (!k || k.length > 40 || !w.mid) continue; by.set(k, [...(by.get(k) ?? []), w]); }
  // 키워드를 하나씩, 조회 시작 간격 2.5초로 (동시에 여러 개 넣으면 지수 프로그램이 「너무 빠른 조회」로 막는다). 한 키워드가 실패해도 나머지는 계속. 1인 하루 조회 한도는 적용하지 않는다
  let n = 0, kws = 0, err = '', cooled = false; const failed: string[] = []; const tries = new Map<string, number>(); const queue = [...by]; const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
  const one = async ([kw, list]: [string, WatchRow[]]) => {
    let prods: any[] = []; let got = false;
    for (let t = 0; t < 2 && !got; t++) {   // 지수 프로그램이 「너무 빠른 조회」로 막으면 8초 쉬고 한 번 더. 또 막히면 이번 실행은 여기서 멈춘다(남은 건 5분 뒤 이어서)
      try { prods = ((await search(kw, list[0].user_id, true, true)).products ?? []) as any[]; got = true; }
      catch (e: any) { const m = String(e?.message ?? e); const fast = /빠른|잠시 후|429|too many/i.test(m);
        if (fast && t === 0 && Date.now() - t0 + 9000 < budgetMs) { await sleep(8000); continue; }
        if (fast) { cooled = true; queue.unshift([kw, list]); return; }
        if ((tries.get(kw) ?? 0) < 1) { tries.set(kw, 1); queue.push([kw, list]); return; }   // 다른 키워드를 먼저 돌고 맨 뒤에서 한 번 더
        failed.push(kw); if (!err) err = `「${kw}」 조회 실패: ${m.slice(0, 80)}`; return; }
    }
    const at = new Date().toISOString(); const ids = list.map(w => String(w.id));
    const { data: old } = await wh.from('rank_watch_ranks').select('watch_id,cur_rank').in('watch_id', ids); const was = new Map<string, number | null>((old ?? []).map((o: any) => [o.watch_id, o.cur_rank]));
    const { data: oc } = await wh.from('rank_watch_ranks').select('watch_id,cur_click,cur_sale,cur_quality').in('watch_id', ids); const wasC = new Map<string, any>((oc ?? []).map((o: any) => [o.watch_id, o]));   // 0098 실행 전엔 빈 값
    const num = (v: unknown) => v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
    const ups: any[] = [], hs: any[] = [], imgs: { id: string; image_url: string }[] = [];
    for (const w of list) {
      const hit = prods.filter(p => w.mid_type === '원부' ? String(p.nvmid ?? '') === String(w.mid) : String(p.link ?? '').includes(`/products/${w.mid}`)).sort((a, b) => a.rank - b.rank)[0]; const rk = hit ? Number(hit.rank) || 0 : 0;
      ups.push({ watch_id: String(w.id), cur_rank: rk, cur_at: at, prev_rank: was.has(String(w.id)) ? was.get(String(w.id)) : null, title: hit ? String(hit.productTitle ?? '').slice(0, 200) : (w.title ?? ''), store: hit ? String(hit.mallName ?? '').slice(0, 80) : (w.store ?? ''), cur_click: hit ? num(hit.hitStarScore) : null, prev_click: wasC.get(String(w.id))?.cur_click ?? null, cur_sale: hit ? num(hit.saleStarScore) : null, prev_sale: wasC.get(String(w.id))?.cur_sale ?? null, cur_quality: hit ? num(hit.qualityStarScore) : null, prev_quality: wasC.get(String(w.id))?.cur_quality ?? null });
      hs.push({ watch_id: String(w.id), rank: rk, checked_at: at, click: hit ? num(hit.hitStarScore) : null, sale: hit ? num(hit.saleStarScore) : null, quality: hit ? num(hit.qualityStarScore) : null }); if (hit?.imageUrl && !w.image_url) imgs.push({ id: String(w.id), image_url: String(hit.imageUrl) });
    }
    let { error } = await wh.from('rank_watch_ranks').upsert(ups, { onConflict: 'watch_id' });
    if (error && /click|sale|quality/.test(error.message)) { ({ error } = await wh.from('rank_watch_ranks').upsert(ups.map(({ cur_click, prev_click, cur_sale, prev_sale, cur_quality, prev_quality, ...r }) => r), { onConflict: 'watch_id' })); await wh.from('rank_watch_hist').insert(hs.map(({ click, sale, quality, ...r }) => r)); }   // 0098 실행 전 — 지수 없이 저장
    else if (!error) await wh.from('rank_watch_hist').insert(hs);
    if (error) { failed.push(kw); if (!err) err = needSql(error.message); return; }
    for (const im of imgs) await wh.from('rank_watch_items').update({ image_url: im.image_url }).eq('id', im.id);
    n += list.length; kws++;
  };
  while (queue.length && !cooled && Date.now() - t0 < budgetMs) { const s0 = Date.now(); await one(queue.shift()!); if (queue.length && !cooled) await sleep(Math.max(0, GAP_MS - (Date.now() - s0))); }
  const left = queue.length;   // 시간 안에 손도 못 댄 키워드 수 (실패한 건 다음 회차에 다시)
  if (cooled && !n && !err) err = '지수 프로그램이 「너무 빠른 조회」로 막고 있습니다 — 잠시 후 이어서 조회합니다';
  if (err && !n) return { ok: false, msg: err, n: 0, left, failed };
  return { ok: true, msg: `${n}건 순위 조회 (키워드 ${kws}개)` + (left ? ` · 남은 키워드 ${left}개${cooled ? ' (조회 속도 제한으로 잠시 쉼)' : ''}` : '') + (failed.length ? ` · 실패 ${failed.length}개(${failed.slice(0, 3).join(', ')}) — ${err} · 실패한 건 5분 뒤 다시 조회` : ''), n, left, failed };
}

/** 등록 — 상품 링크(단일) 또는 원부 링크 + 키워드 여러 개. 같은 상품·키워드는 건너뛰고, 등록하자마자 첫 순위를 조회 */
export async function addWatch(p: { userId: string; url: string; keywords: string[]; group: string; memo: string }): Promise<{ ok: boolean; msg: string; n: number }> {
  const r = parseTarget(p.url); if (!r.ok) return { ok: false, msg: r.msg, n: 0 };
  const kws = [...new Set(p.keywords.map(k => k.trim()).filter(Boolean))]; if (!kws.length) return { ok: false, msg: '키워드를 입력하세요', n: 0 };
  const wh = supabaseAdmin();
  const { data: dup, error: e0 } = await wh.from('rank_watch_items').select('keyword').eq('user_id', p.userId).eq('mid', r.mid).eq('active', true).in('keyword', kws); if (e0) return { ok: false, msg: needSql(e0.message), n: 0 };
  const have = new Set((dup ?? []).map((x: any) => x.keyword)); const todo = kws.filter(k => !have.has(k)); if (!todo.length) return { ok: false, msg: '이미 등록된 상품·키워드입니다', n: 0 };
  const { data: mx } = await wh.from('rank_watch_items').select('sort_order').eq('user_id', p.userId).order('sort_order', { ascending: false }).limit(1); let so = Number(mx?.[0]?.sort_order ?? 0);
  const group = p.group.trim() && p.group.trim() !== GROUP_NONE ? p.group.trim() : null;
  const { data: ins, error } = await wh.from('rank_watch_items').insert(todo.map(k => ({ user_id: p.userId, url: r.url, mid: r.mid, mid_type: r.type, keyword: k, group_name: group, memo: p.memo.trim() || null, sort_order: (so += 100) }))).select('id,keyword,mid,mid_type,url,user_id');
  if (error) return { ok: false, msg: '등록 실패: ' + needSql(error.message), n: 0 };
  let first = ''; try { const c = await checkWatch((ins ?? []).map((w: any) => ({ ...w, title: null, store: null, image_url: null }) as WatchRow), 25000); first = c.ok ? ' · 첫 순위 조회 완료' : ` · 첫 순위는 「재체크」로 (${c.msg})`; } catch { first = ' · 첫 순위는 「재체크」로'; }
  return { ok: true, msg: `${ins?.length ?? 0}개 등록 (${r.type})${first}${have.size ? ` · 이미 있던 ${have.size}개 제외` : ''}`, n: ins?.length ?? 0 };
}
/** 대량 등록 — 여러 상품을 한 번에 (엑셀·시트에서 붙여 넣은 줄). 본인 담당에 이미 있는 상품·키워드는 건너뛴다.
 *  첫 순위는 시간이 되는 만큼만 바로 조회하고, 남은 건은 자동 조회(5분마다)가 이어서 조회한다 */
export async function addWatchBulk(p: { userId: string; rows: { url: string; keywords: string[]; group: string; memo: string }[] }, deps: { wh?: any; check?: typeof checkWatch } = {}): Promise<{ ok: boolean; msg: string; n: number }> {
  const wh = deps.wh ?? supabaseAdmin(); const check = deps.check ?? checkWatch; const norm = (k: unknown) => String(k ?? '').trim().replace(/\s+/g, ' ');
  const want: { url: string; mid: string; type: string; keyword: string; group: string | null; memo: string | null }[] = []; const seen = new Set<string>(); let badUrl = 0;
  for (const r of p.rows) { const t = parseTarget(String(r.url ?? '')); if (!t.ok) { badUrl++; continue; }
    const g = String(r.group ?? '').trim(); const group = g && g !== GROUP_NONE ? g.slice(0, 60) : null; const memo = String(r.memo ?? '').trim().slice(0, 200) || null;
    for (const k0 of r.keywords ?? []) { const k = norm(k0); if (!k || k.length > KW_MAX) continue; const key = `${t.type}|${t.mid}|${k}`; if (seen.has(key)) continue; seen.add(key); want.push({ url: t.url, mid: t.mid, type: t.type, keyword: k, group, memo }); } }
  if (!want.length) return { ok: false, msg: '등록할 상품·키워드가 없습니다' + (badUrl ? ` (주소를 읽지 못한 줄 ${badUrl}개)` : ''), n: 0 };
  if (want.length > BULK_MAX) return { ok: false, msg: `한 번에 ${BULK_MAX.toLocaleString()}개까지 등록할 수 있습니다 (지금 ${want.length.toLocaleString()}개) — 나눠서 넣어 주세요`, n: 0 };
  // 이미 등록된 것 — 본인 담당 · 같은 상품 번호 · 같은 키워드. 1,000줄씩 끝까지 읽는다
  const mids = [...new Set(want.map(w => w.mid))]; const have = new Set<string>();
  for (let i = 0; i < mids.length; i += 100) for (let off = 0; ; off += 1000) {
    const { data, error } = await wh.from('rank_watch_items').select('id,mid,mid_type,keyword').eq('user_id', p.userId).eq('active', true).in('mid', mids.slice(i, i + 100)).order('id').range(off, off + 999);
    if (error) return { ok: false, msg: needSql(error.message), n: 0 };
    for (const x of data ?? []) have.add(`${x.mid_type}|${x.mid}|${norm(x.keyword)}`); if ((data ?? []).length < 1000) break; }
  const todo = want.filter(w => !have.has(`${w.type}|${w.mid}|${w.keyword}`)); const dup = want.length - todo.length;
  if (!todo.length) return { ok: false, msg: '전부 이미 등록된 상품·키워드입니다', n: 0 };
  const { data: mx } = await wh.from('rank_watch_items').select('sort_order').eq('user_id', p.userId).order('sort_order', { ascending: false }).limit(1); let so = Number(mx?.[0]?.sort_order ?? 0);
  const ins: any[] = []; let insErr = '';
  for (let i = 0; i < todo.length && !insErr; i += 500) {
    const { data, error } = await wh.from('rank_watch_items').insert(todo.slice(i, i + 500).map(w => ({ user_id: p.userId, url: w.url, mid: w.mid, mid_type: w.type, keyword: w.keyword, group_name: w.group, memo: w.memo, sort_order: (so += 100) }))).select('id,keyword,mid,mid_type,url,user_id');
    if (error) insErr = needSql(error.message); else ins.push(...(data ?? [])); }
  if (!ins.length) return { ok: false, msg: '등록 실패: ' + insErr, n: 0 };
  let first = '';
  try { const c = await check(ins.map((w: any) => ({ ...w, title: null, store: null, image_url: null }) as WatchRow), 20000); const left = ins.length - (c.n ?? 0);
    first = (c.n ? ` · 첫 순위 ${c.n}건 조회` : '') + (left > 0 ? ` · 남은 ${left}건은 5분마다 이어서 조회됩니다 (10~19시)` : '');
    if (left > 0) await wh.from('ai_settings').upsert({ key: 'rankwatch_slot_done', value: '', updated_at: new Date().toISOString() }, { onConflict: 'key' });   // 이번 회차가 이미 끝났어도 새로 넣은 건을 자동 조회가 이어서 돌게
  } catch { first = ' · 첫 순위는 자동 조회나 「재체크」로';
    try { await wh.from('ai_settings').upsert({ key: 'rankwatch_slot_done', value: '', updated_at: new Date().toISOString() }, { onConflict: 'key' }); } catch { /* 다음 회차에 조회된다 */ } }
  const prods = new Set(ins.map((w: any) => `${w.mid_type}|${w.mid}`)).size;
  return { ok: true, n: ins.length, msg: `${ins.length}개 등록 (상품 ${prods}개)${first}${dup ? ` · 이미 있던 ${dup}개 제외` : ''}${badUrl ? ` · 주소를 읽지 못한 ${badUrl}줄 제외` : ''}${insErr ? ` · 일부는 등록하지 못했습니다(${insErr}) — 같은 내용을 다시 넣으면 빠진 것만 들어갑니다` : ''}` };
}
// ── 순서 저장 · 업체 이동 — 한 사람의 항목을 읽어 「화면에 보일 최종 순서」를 먼저 정한 다음, 지금 값과 다른 칸만 고친다 ──
type Want = { group_name: string | null; group_order: number; sort_order: number };
/** 한 사람의 항목 (순서 계산에 필요한 칸만) */
async function ownItems(wh: any, userId: string): Promise<WatchOrd[]> {
  const out: WatchOrd[] = [];
  for (let off = 0; ; off += 1000) { const { data, error } = await wh.from('rank_watch_items').select('id,user_id,group_name,group_order,sort_order').eq('user_id', userId).eq('active', true).order('id').range(off, off + 999); if (error) throw new Error(needSql(error.message)); out.push(...(data ?? [])); if ((data ?? []).length < 1000) break; }
  return out;
}
/** 업체 순서값 정하기 — 지금 값이 이미 「업체마다 한 값 · 보이는 순서대로 커지는 값」이면 그대로 두고(고칠 줄이 없다), 아니면 10, 20, 30 … 으로 새로 매긴다.
 *  상품이 없는 업체(옮겨 갈 새 업체)는 앞 업체 값 + 10 */
function groupNumbers(gs: { items: WatchOrd[] }[]): number[] {
  const out: number[] = []; let last = 0;
  for (const g of gs) {
    if (!g.items.length) { last += 10; out.push(last); continue; }
    const v = g.items[0].group_order; if (v == null || v <= last || g.items.some(x => x.group_order !== v)) return gs.map((_, i) => (i + 1) * 10);
    out.push(v); last = v;
  }
  return out;
}
/** 지금 값과 다른 칸만 고친다. 업체 순서값만 다른 줄은 같은 값끼리 묶어 한 번에, 나머지는 한 줄씩 — 8개씩 동시에 */
async function applyOrder(wh: any, userId: string, cur: WatchOrd[], want: Map<string, Want>): Promise<string> {
  const jobs: (() => PromiseLike<{ error: any }>)[] = []; const byGo = new Map<number, string[]>();
  for (const x of cur) {
    const w = want.get(x.id); if (!w) continue;
    const dName = w.group_name !== x.group_name, dGo = w.group_order !== x.group_order, dSo = w.sort_order !== x.sort_order;
    if (dName || dSo) { const patch: Record<string, unknown> = {}; if (dName) patch.group_name = w.group_name; if (dGo) patch.group_order = w.group_order; if (dSo) patch.sort_order = w.sort_order; jobs.push(() => wh.from('rank_watch_items').update(patch).eq('id', x.id).eq('user_id', userId)); }
    else if (dGo) byGo.set(w.group_order, [...(byGo.get(w.group_order) ?? []), x.id]);
  }
  for (const [v, ids] of byGo) for (let i = 0; i < ids.length; i += 150) jobs.push(() => wh.from('rank_watch_items').update({ group_order: v }).eq('user_id', userId).in('id', ids.slice(i, i + 150)));
  for (let i = 0; i < jobs.length; i += 8) { const rs = await Promise.all(jobs.slice(i, i + 8).map(j => j())); const bad = rs.find(r => r?.error); if (bad) return needSql(String(bad.error?.message ?? bad.error)); }
  return '';
}
/** 업체 이동 — 옮긴 상품은 옮겨 간 업체의 맨 아래에 붙는다 (before 를 주면 그 상품 자리로 들어간다). 본인 담당(userId) 항목만.
 *  옮기는 상품이 예전 업체의 순서값을 달고 가면 새 업체 안에서 맨 위·맨 아래에 박히고 업체 카드 자리까지 흔들리므로, 업체 순서값·상품 순서값을 함께 맞춘다 */
export async function setWatchGroup(p: { userId: string; ids: string[]; group: string; before?: string | null }, deps: { wh?: any } = {}): Promise<{ ok: boolean; msg: string }> {
  const wh = deps.wh ?? supabaseAdmin(); const t = String(p.group ?? '').trim(); const target = t && t !== GROUP_NONE ? t : GROUP_NONE; const name = target === GROUP_NONE ? null : target;
  let all: WatchOrd[]; try { all = await ownItems(wh, p.userId); } catch (e: any) { return { ok: false, msg: e?.message ?? String(e) }; }
  const asked = new Set((p.ids ?? []).map(String)); const gs = watchGroups(all);
  const mine = gs.flatMap(g => g.items).filter(x => asked.has(String(x.id)));   // 화면 순서대로
  if (!mine.length) return { ok: false, msg: '본인 담당 건만 옮길 수 있습니다' };
  const moved = p.before ? mine : mine.filter(x => gname(x.group_name) !== target);
  if (!moved.length) return { ok: false, msg: `이미 「${target}」에 있는 상품입니다 — 옮길 업체명을 바꿔 주세요` };
  const mv = new Set(moved.map(x => x.id));
  const next = gs.map(g => ({ name: g.name, items: g.items.filter(x => !mv.has(x.id)) })).filter(g => g.items.length || g.name === target);   // 상품이 다 빠진 업체는 뺀다
  let ti = next.findIndex(g => g.name === target); if (ti < 0) { next.push({ name: target, items: [] }); ti = next.length - 1; }   // 새 업체는 맨 뒤
  const nums = groupNumbers(next); const want = new Map<string, Want>();
  next.forEach((g, gi) => { for (const x of g.items) want.set(x.id, { group_name: x.group_name, group_order: nums[gi], sort_order: x.sort_order ?? 0 }); });
  const stay = next[ti].items; const at = p.before ? stay.findIndex(x => String(x.id) === String(p.before)) : -1;
  if (at >= 0) [...stay.slice(0, at), ...moved, ...stay.slice(at)].forEach((x, k) => want.set(x.id, { group_name: mv.has(x.id) ? name : x.group_name, group_order: nums[ti], sort_order: (k + 1) * 100 }));
  else { let so = stay.reduce((a, x) => Math.max(a, x.sort_order ?? 0), 0); for (const x of moved) want.set(x.id, { group_name: name, group_order: nums[ti], sort_order: (so += 100) }); }
  const err = await applyOrder(wh, p.userId, all, want);
  return err ? { ok: false, msg: err } : { ok: true, msg: `${moved.length}건 → ${target}` };
}
export async function removeWatch(ids: string[]): Promise<{ ok: boolean; msg: string }> {
  const { error } = await supabaseAdmin().from('rank_watch_items').update({ active: false }).in('id', ids); return error ? { ok: false, msg: error.message } : { ok: true, msg: `${ids.length}건 삭제` };
}
/** 끌어서 바꾼 순서 저장 — groups: 업체 이름을 새 순서대로 / items: 한 업체의 상품 id 를 새 순서대로.
 *  어느 쪽이든 업체 순서값을 지금 화면 순서로 맞춰 둔다 (값이 비어 있거나 섞인 채로 두면, 상품 순서만 바꿔도 다음에 읽을 때 업체 카드 자리가 바뀐다) */
export async function saveWatchOrder(p: { userId: string; groups?: string[]; items?: string[] }, deps: { wh?: any } = {}): Promise<{ ok: boolean; msg: string }> {
  const wh = deps.wh ?? supabaseAdmin();
  let all: WatchOrd[]; try { all = await ownItems(wh, p.userId); } catch (e: any) { return { ok: false, msg: e?.message ?? String(e) }; }
  let gs = watchGroups(all);
  if (p.groups?.length) { const pos = new Map<string, number>(); p.groups.forEach((g, i) => { const k = gname(g); if (!pos.has(k)) pos.set(k, i); });
    gs = [...gs].sort((a, b) => (pos.get(a.name) ?? 1e9) - (pos.get(b.name) ?? 1e9)); }   // 목록에 없는 업체는 지금 순서대로 뒤에 (sort 는 같은 값끼리 원래 순서를 지킨다)
  const nums = groupNumbers(gs); const want = new Map<string, Want>();
  gs.forEach((g, gi) => { for (const x of g.items) want.set(x.id, { group_name: x.group_name, group_order: nums[gi], sort_order: x.sort_order ?? 0 }); });
  if (p.items?.length) { const pos = new Map<string, number>(); p.items.forEach((id, i) => { if (!pos.has(String(id))) pos.set(String(id), i); });
    for (const g of gs) { if (!g.items.some(x => pos.has(String(x.id)))) continue;   // 받은 상품이 들어 있는 업체만 다시 매긴다. 목록에 없는 상품(그사이 추가된 것)은 지금 순서대로 뒤에
      [...g.items].sort((a, b) => (pos.get(String(a.id)) ?? 1e9) - (pos.get(String(b.id)) ?? 1e9)).forEach((x, k) => { want.get(x.id)!.sort_order = (k + 1) * 100; }); } }
  const err = await applyOrder(wh, p.userId, all, want);
  return err ? { ok: false, msg: err } : { ok: true, msg: '순서 저장' };
}

/** 자동 조회 — 매일(주말 포함) 10시·14시. 이번 회차에 아직 안 찍힌 항목만 키워드별로 조회, 다 끝나면 급하락 알림 */
export async function rankWatchTick(budgetMs = 20000): Promise<string> {
  const now = new Date(Date.now() + 9 * 3600e3); const today = now.toISOString().slice(0, 10); const hm = now.toISOString().slice(11, 16);
  if (hm < '10:00' || hm >= '19:00') return 'off';   // 주말에도 돈다
  const hh = hm < '14:00' ? '10' : '14'; const slotKey = `${today} ${hh}`; const slot = new Date(`${today}T${hh}:00:00+09:00`).toISOString();
  const wh = supabaseAdmin(); const { data: st } = await wh.from('ai_settings').select('key,value').in('key', ['rankwatch_slot_done', 'rankwatch_alert_done', 'rankwatch_fail']); const cfg = new Map<string, string>((st ?? []).map((x: any) => [x.key, x.value]));
  if (cfg.get('rankwatch_slot_done') === slotKey) return 'done';
  const setKey = (key: string, value: string) => wh.from('ai_settings').upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  // 이 회차에 실패한 키워드와 횟수 — 실패한 건 회차가 끝날 때까지 5분마다 계속 다시 조회한다 (다른 키워드를 먼저 돌고 맨 뒤에서)
  let fail: Record<string, number> = {}; try { const f = JSON.parse(cfg.get('rankwatch_fail') || '{}'); if (f.slot === slotKey) fail = f.c ?? {}; } catch { /* 처음 */ }
  const kwOf = (w: WatchRow) => String(w.keyword ?? '').trim().replace(/\s+/g, ' ');
  const all = await watchRows(); const stale = (list: WatchRow[]) => list.filter(w => (!w.cur_at || w.cur_at < slot) && !!w.mid && !!kwOf(w) && kwOf(w).length <= 40);   // 조회할 수 없는 줄(상품 번호 · 키워드 없음)은 대상에서 뺀다
  const todo = stale(all).sort((a, b) => (fail[kwOf(a)] ?? 0) - (fail[kwOf(b)] ?? 0) || String(a.cur_at ?? '').localeCompare(String(b.cur_at ?? '')));   // 실패 없던 것 · 오래 안 본 것부터
  let msg = '', rest: WatchRow[] = [], waiting = 0;
  if (todo.length) {
    const r = await checkWatch(todo, budgetMs); const nf: Record<string, number> = {}; for (const k of r.failed ?? []) nf[k] = (fail[k] ?? 0) + 1; for (const k of Object.keys(fail)) if (!(k in nf) && todo.some(w => kwOf(w) === k)) nf[k] = fail[k];   // 아직 차례가 안 온 실패 건은 횟수 유지
    rest = stale(await watchRows()); for (const k of Object.keys(nf)) if (!rest.some(w => kwOf(w) === k)) delete nf[k];   // 조회된 건 지움
    fail = nf; await setKey('rankwatch_fail', JSON.stringify({ slot: slotKey, c: fail }).slice(0, 8000));
    waiting = new Set(rest.filter(w => (fail[kwOf(w)] ?? 0) < 3).map(kwOf)).size;   // 아직 제대로 시도 못 했거나 실패 3번 미만인 키워드
    const stuck = Object.keys(fail).filter(k => fail[k] >= 3);
    await setKey('rankwatch_last', `${new Date().toISOString()} ${r.msg}${stuck.length ? ` · 계속 실패 ${stuck.length}개(${stuck.slice(0, 5).join(', ')}) — 회차 끝까지 5분마다 다시 조회` : ''}`.slice(0, 400));   // 화면에서 마지막 실행 결과를 볼 수 있게
    msg = r.ok ? `rank ${r.n}rows left ${r.left}kw fail ${Object.keys(fail).length}kw` : 'err ' + r.msg.slice(0, 80);
  }
  if (!rest.length) await setKey('rankwatch_slot_done', slotKey);
  // 급하락 알림 — 다 조회됐거나, 남은 게 계속 실패(3번 이상)하는 키워드뿐이면 그때 한 번 보낸다. 실패 건은 그 뒤에도 계속 다시 조회
  if (waiting || cfg.get('rankwatch_alert_done') === slotKey) return msg || 'done';
  await setKey('rankwatch_alert_done', slotKey);
  let sent = 0;
  try { const by = new Map<string, string[]>();
    for (const w of todo.length ? await watchRows() : all) { if (!w.cur_at || w.cur_at < slot || w.prev_rank == null) continue; const out = w.cur_rank == null; const d = out ? 0 : (w.cur_rank as number) - w.prev_rank; if (!out && d < DROP_ALERT) continue;
      by.set(w.user_id, [...(by.get(w.user_id) ?? []), `▼ ${w.group !== GROUP_NONE ? w.group + ' · ' : ''}${w.keyword}  ${w.prev_rank}위 → ${out ? '100위 밖' : `${w.cur_rank}위 (${d}↓)`}`]); }
    const rows = [...by].map(([user_id, arr]) => ({ user_id, kind: 'alert', title: `순위 급하락 ${arr.length}건 — ${hh}시 조회`, body: arr.slice(0, 30).join('\n').slice(0, 1500), link: '/rank-watch' }));
    if (rows.length) { await wh.from('notifications').insert(rows); sent = rows.length; }
  } catch { /* 알림 실패는 조회에 영향 없음 */ }
  return `${msg || 'done'} alert ${sent}`;
}

/** ★ 주요 업체 순위 변동 알림 — 마지막 알림 순위 대비 delta 이상 변동 또는 100위 안↔밖 */
export async function rankAlerts(wh: { from: (t: string) => any }, delta: number): Promise<{ users: number; checked: number; notified: number; items: string[] }> {
  const { data: stars } = await wh.from('reward_watch_stars').select('user_id,group_key'); if (!stars?.length) return { users: 0, checked: 0, notified: 0, items: [] };
  const starSet = new Set((stars as any[]).map(x => `${x.user_id}|${x.group_key}`)); const users = [...new Set((stars as any[]).map(x => x.user_id))];
  const rows = await watchRows(users); const { data: snaps } = await wh.from('reward_watch_snap').select('watch_id,rank,cur_at'); const snap = new Map<string, any>((snaps ?? []).map((x: any) => [x.watch_id, x]));
  const upserts: any[] = []; const byUser = new Map<string, string[]>(); let checked = 0;
  for (const w of rows) {
    if (!starSet.has(`${w.user_id}|${w.group}`)) continue; checked++;
    const sn = snap.get(w.id); const cur = w.cur_rank;
    if (!sn) { upserts.push({ watch_id: w.id, user_id: w.user_id, rank: cur, cur_at: w.cur_at }); continue; }
    if (w.cur_at && sn.cur_at && w.cur_at <= sn.cur_at) continue;
    const prev: number | null = sn.rank > 0 ? sn.rank : null; const changed = (prev === null) !== (cur === null) || (prev !== null && cur !== null && Math.abs(cur - prev) >= delta); if (!changed) continue;
    const up = cur !== null && (prev === null || cur < prev);
    byUser.set(w.user_id, [...(byUser.get(w.user_id) ?? []), `${up ? '▲' : '▼'} ${w.group !== GROUP_NONE ? w.group + ' · ' : ''}${w.keyword} ${prev ?? '100위 밖'} → ${cur ?? '100위 밖'}${w.store ? ` (${w.store})` : ''}`]);
    upserts.push({ watch_id: w.id, user_id: w.user_id, rank: cur, cur_at: w.cur_at });
  }
  const items: string[] = []; let notified = 0;
  for (const [uid, arr] of byUser) { const downs = arr.filter(x => x.startsWith('▼')).length; const ups = arr.length - downs;
    const { error } = await wh.from('notifications').insert({ user_id: uid, kind: downs ? 'alert' : 'info', title: `주요 업체 순위 변동 ${arr.length}건${downs ? ` · 하락 ${downs}` : ''}${ups ? ` · 상승 ${ups}` : ''}`, body: arr.join('\n'), link: '/rank-watch' }); if (!error) { notified++; items.push(...arr); } }
  if (upserts.length) await wh.from('reward_watch_snap').upsert(upserts.map(u => ({ ...u, notified_at: new Date().toISOString() })), { onConflict: 'watch_id' });
  return { users: users.length, checked, notified, items };
}
