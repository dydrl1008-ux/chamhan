import { redirect } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';
import { getProfile } from '@/lib/auth/session';
import { PageHeader, Section, Empty } from '@/components/ui';
import { leadRankCfg, kstNow, rankIn, RECHECK_MIN, callsFor, assignedFor, dropsWithContacts, mallLookup, claimsFor, CLAIM_DAYS, LOW_COV, LOW_MIN_MALLS, LEAD_ST, START_HM, END_HM, MAX_FAIL, PAGE1, MIN_DROP, type Item } from '@/lib/leadRank';
import Client from './Client';
import ClaimBtn from './ClaimBtn';
import RecheckBtn from './RecheckBtn';
import CallCell from './CallCell';
import { isBigMall, BIG_MALLS } from '@/lib/bigMalls';
import { unstable_cache } from 'next/cache';
import BizBtn from './BizBtn';
import KwList, { type Kw } from './KwList';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const G = '#12B76A', R = '#F04438', B = '#3B5BDB', M = '#667085';
const md = (d?: string | null) => d ? String(d).slice(5).replace('-', '/') : '';

/** 콜 리스트용 순위 수집 (1단계) — 총괄·대표만. 왼쪽 키워드, 오른쪽 그 키워드의 오늘 순위표(전날 대비). 오늘의 콜 리스트는 여기 기록에서 가져간다 (0122) */
export default async function Page({ searchParams }: { searchParams: { kw?: string } }) {
  const p = await getProfile(); if (!p) redirect('/login');
  if (!p.is_active) redirect('/');
  const boss = p.role === 'admin' || p.role === 'head';   // 설정·엑셀·연락처 올리기는 총괄·대표만. 순위표 보기와 「내 DB로 가져가기」는 전 직원
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { day } = kstNow(); const cfg = await leadRankCfg(sb);
  // 키워드 전부 (1,000줄씩) + 오늘 하락 건수
  const kwAll: any[] = []; for (let i = 0; i < 8; i++) { const { data } = await sb.from('lead_kw').select('*').order('keyword').range(i * 1000, i * 1000 + 999); kwAll.push(...(data ?? [])); if ((data ?? []).length < 1000) break; }
  const { rows: dropRaw, hasFn } = await dropsWithContacts(sb, day); const dropAll = dropRaw.filter(d => !isBigMall(d.mall));   // G마켓·11번가 같은 오픈마켓·대형몰은 영업 대상이 아니라 뺀다 const withPhone = dropAll.filter(d => d.phone).length;
  const dropBy: Record<string, number> = {}; dropAll.forEach(d => { dropBy[d.keyword] = (dropBy[d.keyword] ?? 0) + 1; });
  const act = kwAll.filter(k => k.active); const total = act.length; const doneK = act.filter(k => k.last_day === day); const done = doneK.length;
  const failK = act.filter(k => k.last_day !== day && k.try_day === day && k.fail > 0); const failed = failK.filter(k => k.fail >= MAX_FAIL).length; const left = Math.max(0, total - done - failed);
  const ms = doneK.map(k => k.last_ms).filter(Boolean) as number[]; const avg = ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length / 1000 : 0;
  const times = doneK.map(k => k.last_at).filter(Boolean).sort(); const hm = (s?: string) => s ? new Date(new Date(s).getTime() + 9 * 3600e3).toISOString().slice(11, 16) : '';
  const pct = total ? Math.round(done / total * 100) : 0;
  const list: Kw[] = kwAll.map(k => ({ keyword: k.keyword, active: k.active, state: !k.active ? 'off' : k.last_day === day ? 'done' : (k.try_day === day && k.fail > 0) ? 'fail' : 'wait', drops: dropBy[k.keyword] ?? 0, prio: k.prio ?? 0, last: md(k.last_day), err: k.last_err ?? '', malls: k.cov_day === day ? (k.cov_malls ?? 0) : -1, phone: k.cov_day === day ? (k.cov_phone ?? 0) : 0, open: 0 }));
  const cov = act.filter(k => k.cov_day === day); const covM = cov.reduce((a, k) => a + (k.cov_malls ?? 0), 0), covP = cov.reduce((a, k) => a + (k.cov_phone ?? 0), 0);
  const lowN = cov.filter(k => (k.cov_malls ?? 0) >= LOW_MIN_MALLS && k.cov_phone / k.cov_malls < LOW_COV).length;
  // 고른 키워드의 순위표: 가장 최근 기록 + 그 전 기록
  const sel = (searchParams.kw ?? '').trim(); let cur: any = null, prev: any = null;
  let snaps: any[] = [];
  if (sel) { let { data, error } = await sb.from('lead_kw_snap').select('day,items,n,fetched_at,now_items,now_at').eq('keyword', sel).order('day', { ascending: false }).limit(8);
    if (error) ({ data } = await sb.from('lead_kw_snap').select('day,items,n,fetched_at').eq('keyword', sel).order('day', { ascending: false }).limit(8) as any);   // 0116 실행 전에도 화면은 뜨게
    snaps = data ?? []; cur = snaps[0] ?? null; prev = snaps[1] ?? null; }
  const rows: (Item & { was: number | null })[] = []; const gone: Item[] = [];
  if (cur) {
    const pPid = new Map<string, number>(), pMall = new Map<string, number>(); ((prev?.items ?? []) as Item[]).forEach(x => { if (x.p && !pPid.has(x.p)) pPid.set(x.p, x.r); if (x.m && !pMall.has(x.m)) pMall.set(x.m, x.r); });
    const nPid = new Set<string>(), nMall = new Set<string>(); (cur.items as Item[]).forEach(x => { if (x.p) nPid.add(x.p); if (x.m) nMall.add(x.m); rows.push({ ...x, was: prev ? ((x.p && pPid.get(x.p)) || (x.m && pMall.get(x.m)) || null) : null }); });
    ((prev?.items ?? []) as Item[]).forEach(x => { if (x.r <= PAGE1 && !(x.p && nPid.has(x.p)) && !(x.m && nMall.has(x.m))) gone.push(x); });
  }
  const selDrops = dropAll.filter(d => d.keyword === sel);
  // 날짜별 순위 (상품번호 우선, 없으면 몰 이름) — rank-ykad 처럼 상품 한 줄에 날짜가 옆으로
  const idx = snaps.map(sn => { const byP = new Map<string, number>(), byM = new Map<string, number>(), byT = new Map<string, number>(), byMT = new Map<string, number>(), cntM = new Map<string, number>();
    (sn.items as Item[]).forEach(x => { if (x.p && !byP.has(x.p)) byP.set(x.p, x.r); if (x.m) { cntM.set(x.m, (cntM.get(x.m) ?? 0) + 1); if (!byM.has(x.m)) byM.set(x.m, x.r); const k = x.m + '|' + x.t; if (!byMT.has(k)) byMT.set(k, x.r); } if (!x.m && x.t && !byT.has(x.t)) byT.set(x.t, x.r); }); return { byP, byM, byT, byMT, cntM }; });
  // 같은 줄 찾기 — 상품번호 → (같은 몰의) 상품명 → 그 몰 상품이 하나뿐일 때만 몰 이름. 가격비교(몰 이름 없음)는 상품명.
  // 상품번호가 없는 몰(G마켓·옥션·자체몰 등)의 상품 여러 개가 몰의 최고 순위 하나로 똑같이 찍히던 것을 막는다
  const rankAt = (x: Item, i: number): number | null => (x.p && idx[i].byP.get(x.p)) || (x.m ? idx[i].byMT.get(x.m + '|' + x.t) ?? (idx[i].cntM.get(x.m) === 1 ? idx[i].byM.get(x.m) : undefined) : idx[i].byT.get(x.t)) || null;
  const grid: Item[] = [...rows, ...gone];
  const look = sel && cur ? await mallLookup(sb, grid.map(x => x.m)) : new Map<string, { phone: string; email: string; src: string; biz: string }>();
  // 누가 들고 있는지 — 다른 직원이 가져간 업체는 숨긴다 (총괄·대표는 전부 보고, 본인 것은 표시만)
  const claims = await claimsFor(sb, sel ? grid.map(x => x.m) : dropAll.map(d => d.mall));
  const asg = await assignedFor(sb, sel ? grid.map(x => x.m) : dropAll.map(d => d.mall));   // 오늘의 콜 리스트로 오늘 다른 직원에게 배분된 업체도 숨긴다
  const calls = await callsFor(sb, sel ? grid.map(x => x.m) : dropAll.map(d => d.mall)); const meC = { id: p.id, boss };
  // 키워드별 미연락 — 그 키워드 순위표의 몰 수(전화 유무와 무관)에서, 이미 결과를 남겼거나 누가 가져간 몰 수를 뺀다 (0119 lead_kw_done)
  { const doneBy = new Map<string, number>(); let okFn = true;
    for (let i = 0; i < 8; i++) { const { data, error } = await sb.rpc('lead_kw_done', { p_day: day }).range(i * 1000, i * 1000 + 999); if (error) { okFn = false; break; } (data ?? []).forEach((x: any) => doneBy.set(x.keyword, x.done ?? 0)); if ((data ?? []).length < 1000) break; }
    // 오픈마켓·대형몰 수는 하루 동안 거의 안 바뀌고 계산이 무거워 30분 저장해 둔다 (0120 lead_kw_big)
    const bigRows = okFn ? await unstable_cache(async (d: string) => { const out: [string, number][] = [];
      for (let i = 0; i < 8; i++) { const { data, error } = await sb.rpc('lead_kw_big', { p_day: d, p_big: BIG_MALLS }).range(i * 1000, i * 1000 + 999); if (error) throw new Error(error.message); (data ?? []).forEach((x: any) => out.push([x.keyword, x.big ?? 0])); if ((data ?? []).length < 1000) break; }
      return out; }, ['lead-kw-big'], { revalidate: 1800 })(day).catch(() => null) : null;
    const bigBy = new Map(bigRows ?? []); if (!bigRows) okFn = false;
    list.forEach(k => { k.open = okFn && k.malls > 0 ? Math.max(0, k.malls - (bigBy.get(k.keyword) ?? 0) - (doneBy.get(k.keyword) ?? 0)) : -1; }); }
  // 하락 업체 순서 — 영업사원은 사람마다 다른 순서(그날 하루는 고정)로 섞어 같은 업체에 몰리지 않게 한다. 총괄·대표는 순위 높던 순
  const hash = (t: string) => { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const dropOrder = (a: any, b: any) => boss ? a.rank_prev - b.rank_prev : hash(p.id + day + a.keyword + a.mall) - hash(p.id + day + b.keyword + b.mall);
  const hidden = (m: string) => { if (boss) return false; const c = claims.get(m); const a = asg.get(m); return (!!c && c.user_id !== p.id) || (!!a && a.user_id !== p.id); };
  const daysLeft = (u: string) => Math.max(0, Math.ceil((new Date(u).getTime() - Date.now()) / 86400e3));
  const claimTag = (m: string) => { const c = claims.get(m); if (!c) return null; const mine = c.user_id === p.id;
    return <span className="pill" style={{ marginLeft: 10, background: '#E0EAFF', color: '#3538CD' }}>{mine ? '내 DB' : `${c.user_name || '직원'} 가져감`}{c.paid ? ' · 결제' : ` · ${daysLeft(c.until)}일 남음`}</span>; };
  const nowItems: Item[] | null = cur?.now_at && cur.day === day ? (cur.now_items as Item[]) : null; const nowAt: string = cur?.now_at ?? '';
  // 하락표 — 오늘 다시 조회된 키워드의 지금 순위
  const nowBy = new Map<string, { items: Item[]; at: string }>();
  if (!sel && dropAll.length) { const kws = [...new Set(dropAll.map(d => d.keyword))];
    for (let i = 0; i < kws.length && nowBy.size < 150; i += 100) { const { data, error } = await sb.from('lead_kw_snap').select('keyword,now_items,now_at').eq('day', day).not('now_at', 'is', null).in('keyword', kws.slice(i, i + 100)); if (error) break;
      (data ?? []).forEach((x: any) => nowBy.set(x.keyword, { items: x.now_items as Item[], at: x.now_at })); } }
  const nowCell = (was: number | null, now: number | null, gone = '100위 밖') => { if (now == null) return <b style={{ color: R }}>{gone}</b>; const d = was != null && was <= 100 ? now - was : null;
    return <><b>{now}위</b>{d != null && d !== 0 && <span style={{ marginLeft: 4, fontSize: 11.5, fontWeight: 700, color: d > 0 ? R : G }}>{d > 0 ? `▼${d}` : `▲${-d}`}</span>}</>; };
  // 같은 스토어 상품 묶기 — 표는 오늘 순위 순이라 처음 나오는 줄이 그 스토어의 가장 높은 순위
  const firstOf = new Map<string, number>(); const moreOf = new Map<string, { r: number | null; t: string; u: string }[]>();
  grid.forEach((x, gi) => { if (!x.m) return; if (!firstOf.has(x.m)) { firstOf.set(x.m, gi); return; } const a = moreOf.get(x.m) ?? []; a.push({ r: gi < rows.length ? x.r : null, t: x.t, u: x.u }); moreOf.set(x.m, a); });
  const lookErr = (look as any).err as string | undefined;
  // 지수(클릭·판매) — 기록에 없으면(11/30 변경 전 조회분) 같은 날 지수 프로그램 저장 결과에서 순위로 채운다
  const sc = new Map<number, { c: number; s: number }>(); (cur?.items as Item[] ?? []).forEach(x => { if (x.c != null) sc.set(x.r, { c: x.c, s: x.s ?? 0 }); });
  if (sel && cur && !sc.size) { const { data: ns } = await sb.from('nsc_searches').select('data,fetched_at').eq('keyword', sel).maybeSingle();
    if (ns && new Date(new Date(ns.fetched_at).getTime() + 9 * 3600e3).toISOString().slice(0, 10) === cur.day) ((ns.data as any)?.products ?? []).forEach((q: any) => { const r = Number(q.rank) || 0; if (r > 0 && !sc.has(r)) sc.set(r, { c: Number(q.hitStarScore) || 0, s: Number(q.saleStarScore) || 0 }); }); }
  const pSc = new Map<string, { c: number; s: number }>(); ((prev?.items ?? []) as Item[]).forEach(x => { if (x.c == null) return; const k = x.p || (x.m ? 'm:' + x.m : 't:' + x.t); if (!pSc.has(k)) pSc.set(k, { c: x.c, s: x.s ?? 0 }); });
  const f1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
  const scCell = (x: Item, out: boolean, key: 'c' | 's') => { const now = out ? undefined : sc.get(x.r)?.[key]; const was = pSc.get(x.p || (x.m ? 'm:' + x.m : 't:' + x.t))?.[key]; if (now == null) return '-';
    return was != null && now < was - 0.049 ? <span style={{ color: R, fontWeight: 700 }}>{f1(was)}→{f1(now)} ▼</span> : f1(now); };
  const phoneOf = new Map<string, string>(); look.forEach((v, k) => { if (v.phone) phoneOf.set(k, v.phone); }); selDrops.forEach(d => { if (d.phone) phoneOf.set(d.mall, d.phone); });
  const selMalls = [...new Set(rows.map(x => x.m).filter(m => m && !isBigMall(m)))]; const selPhone = selMalls.filter(m => phoneOf.has(m)).length;
  const tone = (r: number | null) => r == null ? '#98A2B3' : r <= 10 ? '#039855' : r <= PAGE1 ? '#4E5BA6' : r <= 70 ? '#B54708' : '#B42318';
  const card = (k: string, v: React.ReactNode, s: React.ReactNode, color = '#101828') => <div key={k} className="card" style={{ padding: '14px 16px' }}><div style={{ fontSize: 12.5, color: M, fontWeight: 600 }}>{k}</div><div className="num" style={{ fontSize: 26, fontWeight: 800, color, lineHeight: 1.25 }}>{v}</div><div style={{ fontSize: 12, color: M }}>{s}</div></div>;
  return <div style={{ display: 'grid', gap: 18 }}>
    <PageHeader title="콜 리스트 순위 수집" badge={<span className="pill">1단계 · 시험</span>}
      desc={`키워드별 상위 100위를 하루 한 번 조회해 전날과 비교합니다 · ${START_HM}~${END_HM} 사이 5분마다 이어서 조회 · 전날보다 내려간 업체 중 010 번호 있는 곳은 평일 10:00(추가 12:30) 오늘의 콜 리스트로 배분됩니다`}
      help={<>「내 DB로 가져가기」를 누르면 내 DB에 담기고 {CLAIM_DAYS}일 동안 다른 직원 화면에서 빠집니다. 그 안에 결제로 바꾸지 않으면 다시 풀립니다. 조회 1건마다 비용이 발생합니다. 하락 기준: {PAGE1}위 안에 있던 몰이 {MIN_DROP}위 이상 밀렸거나 100위 밖으로 나간 경우. 몰 이름이 없는 가격비교 상품은 기록만 하고 하락 대상에는 넣지 않습니다. 「너무 빠른 조회」가 나오면 잠깐 쉬었다가 그 키워드를 뒤에서 다시 조회합니다.</>} />
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
      {card('오늘 조회', <>{done.toLocaleString()}<span style={{ fontSize: 14, color: M, fontWeight: 600 }}> / {total.toLocaleString()}</span></>, times.length ? `${hm(times[0])} ~ ${hm(times[times.length - 1])}` : '아직 없음', B)}
      {card('남음', left.toLocaleString(), avg && left ? `지금 속도로 약 ${Math.max(1, Math.round(left * avg / cfg.conc / 60 / 0.75))}분` : cfg.on ? '자동 수집 켜짐' : '자동 수집 꺼짐')}
      {card('하락 업체', dropAll.length.toLocaleString(), `키워드 ${Object.keys(dropBy).length.toLocaleString()}개에서`, dropAll.length ? R : '#101828')}
      {card('전화 보유율', covM ? `${Math.round(covP / covM * 100)}%` : '-', covM ? `몰 ${covM.toLocaleString()}곳 중 ${covP.toLocaleString()}곳 · 전화 부족 키워드 ${lowN.toLocaleString()}개` : !hasFn ? 'SQL 0113 실행 전' : '수집이 끝나면 계산 (아래 「연락처 현황 다시 계산」)', covM && covP / covM < LOW_COV ? R : G)}
      {card('실패', failed.toLocaleString(), `${MAX_FAIL}번 실패하면 오늘은 건너뜀`, failed ? R : '#101828')}
      {card('조회 1건 평균', avg ? `${avg.toFixed(1)}초` : '-', `동시 ${cfg.conc}개`)}
    </div>
    <div className="card" style={{ padding: '10px 16px', display: 'flex', gap: 12, alignItems: 'center' }}>
      <b style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{day.slice(5).replace('-', '/')} 진행 {pct}%</b>
      <div style={{ flex: 1, height: 10, borderRadius: 999, background: '#EEF1F6', overflow: 'hidden', display: 'flex' }}><div style={{ width: `${pct}%`, background: G }} /><div style={{ width: `${total ? failed / total * 100 : 0}%`, background: R }} /></div>
      <span style={{ fontSize: 12.5, color: M, whiteSpace: 'nowrap' }}><span style={{ color: G }}>■</span> 완료 <span style={{ color: R, marginLeft: 6 }}>■</span> 실패</span>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 320px) minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
      <KwList rows={list} sel={sel} />
      <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
        {!sel ? <Section title="오늘 하락 업체" sub={`${dropAll.length.toLocaleString()}곳 · ${boss ? '순위 높던 순' : '순서는 사람마다 다르게 섞여 나옵니다 (하루 동안 고정)'} · 왼쪽에서 키워드를 고르면 그 키워드의 순위표가 나옵니다`} flush right={boss && dropAll.length ? <span style={{ display: 'inline-flex', gap: 6 }}><a className="btn ghost xs" href={`/lead-rank/export?day=${day}`}>엑셀 받기 (전체)</a><a className="btn ghost xs" href={`/lead-rank/export?day=${day}&only=nophone`}>전화 없는 곳만</a><a className="btn xs" href={`/lead-rank/export?day=${day}&only=collector`}>수집기용 (CSV)</a></span> : undefined}>
          {dropAll.length ? <div className="tbl-wrap" style={{ maxHeight: 720, overflow: 'auto' }}><table><thead><tr><th>키워드</th><th>몰</th><th>상품</th><th className="num">이전</th><th className="num">오늘</th><th className="num">변동</th><th className="num">지금</th><th>연락처</th><th style={{ minWidth: 250 }}>결과 · 메모</th></tr></thead><tbody>
            {[...dropAll].filter(d => !hidden(d.mall)).sort(dropOrder).slice(0, 400).map((d: any) => <tr key={d.keyword + d.mall} style={calls.get(d.mall)?.result === '거절' ? { opacity: .55 } : undefined}><td><a href={`/lead-rank?kw=${encodeURIComponent(d.keyword)}`} style={{ fontWeight: 700 }}>{d.keyword}</a></td><td><a href={`/lead-rank/store?kw=${encodeURIComponent(d.keyword)}&mall=${encodeURIComponent(d.mall)}`} target="_blank" style={{ fontWeight: 700 }}>{d.mall}</a><div style={{ display: 'flex', gap: 6, marginTop: 4 }}><a className="btn ghost xs" href={`/lead-rank/store?kw=${encodeURIComponent(d.keyword)}&mall=${encodeURIComponent(d.mall)}`} target="_blank">요약</a><a className="btn ghost xs" href={`/shop-diag?kw=${encodeURIComponent(d.keyword)}&mall=${encodeURIComponent(d.mall)}`} target="_blank">진단 멘트</a></div></td><td className="cell-sub" style={{ maxWidth: 320 }}>{d.url ? <a href={d.url} target="_blank" rel="noreferrer">{d.title || '상품 열기'}</a> : d.title}</td><td className="num">{d.rank_prev}위</td><td className="num" style={{ fontWeight: 700 }}>{d.rank_now > 100 ? '100위 밖' : `${d.rank_now}위`}</td><td className="num" style={{ color: R, fontWeight: 800 }}>{d.rank_now > 100 ? '이탈' : `▼${d.rank_now - d.rank_prev}`}</td><td className="num" style={{ whiteSpace: 'nowrap' }}>{nowBy.has(d.keyword) ? <>{nowCell(d.rank_now, rankIn(nowBy.get(d.keyword)!.items, { p: d.pid, m: d.mall }))}<div className="cell-sub">{hm(nowBy.get(d.keyword)!.at)}</div></> : <RecheckBtn keyword={d.keyword} label="현 순위" small />}</td><td style={{ whiteSpace: 'nowrap' }}>{d.phone ? <span className="num" style={{ fontWeight: 700 }}>{d.phone}</span> : <span style={{ color: M }}>없음</span>}{d.email && <div className="cell-sub">{d.email}</div>}{(d.rep || d.company) && <div className="cell-sub">{[d.company, d.rep].filter(Boolean).join(' · ')}</div>}{d.biz_no && <div style={{ marginTop: 3 }}><BizBtn biz={String(d.biz_no)} /></div>}{(d.src || d.lead_status) && <div className="cell-sub">{[d.src, LEAD_ST[d.lead_status]].filter(Boolean).join(' · ')}</div>}</td><td><CallCell keyword={d.keyword} mall={d.mall} me={meC} rec={calls.get(d.mall)} /><div style={{ marginTop: 6 }}>{claims.has(d.mall) ? claimTag(d.mall) : <ClaimBtn keyword={d.keyword} mall={d.mall} phone={d.phone || ''} url={d.url || ''} note={`'${d.keyword}' ${d.rank_prev}위 → ${d.rank_now > 100 ? '100위 밖' : d.rank_now + '위'} (${md(day)})`} />}</div></td></tr>)}
          </tbody></table></div> : <div style={{ padding: 24 }}><Empty>아직 없습니다. 같은 키워드를 이틀 이상 조회해야 비교할 수 있습니다.</Empty></div>}
        </Section> : <>
          <Section title={<>‘{sel}’ <a href="/lead-rank" style={{ fontSize: 12.5, fontWeight: 500, marginLeft: 8 }}>← 전체 하락 업체</a><span style={{ marginLeft: 12 }}><RecheckBtn keyword={sel} small /></span>{nowAt && cur?.day === day && <span style={{ fontSize: 12.5, fontWeight: 500, marginLeft: 8, color: M }}>지금 순위 {hm(nowAt)} 조회 · {RECHECK_MIN}분 안에는 같은 결과</span>}</>} sub={cur ? `${md(cur.day)} ${hm(cur.fetched_at)} 조회 · ${cur.n}개${prev ? ` · ${md(prev.day)} 기록과 비교` : ' · 비교할 전날 기록 없음'}` : '아직 조회한 기록이 없습니다'}>
            {cur ? <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <span className="pill" style={{ background: '#FEE4E2', color: '#B42318' }}>하락 {selDrops.filter(d => d.rank_now <= 100).length}</span>
              <span className="pill" style={{ background: '#FEF0C7', color: '#B54708' }}>{PAGE1}위 안에서 이탈 {gone.length}</span>
              <span className="pill" style={{ background: '#D1FADF', color: '#027A48' }}>상승 {rows.filter(x => x.was != null && x.was - x.r >= MIN_DROP).length}</span>
              <span className="pill">새로 들어옴 {prev ? rows.filter(x => x.was == null).length : '-'}</span>
              <span className="pill" style={selMalls.length && selPhone / selMalls.length < LOW_COV ? { background: '#FEE4E2', color: '#B42318' } : { background: '#E0EAFF', color: '#3538CD' }}>전화 있음 {selPhone} / 몰 {selMalls.length} (가격비교·오픈마켓 제외)</span>
            </div> : <Empty>이 키워드는 아직 조회되지 않았습니다.</Empty>}
          </Section>
          {cur && <Section title="순위표" sub={`오늘 순위 순 · 날짜별 순위 (최근 ${snaps.length}일) · 화살표는 그 전 기록 대비 · 같은 스토어 상품은 가장 높은 순위 한 줄로 묶음 · 아래쪽은 ${PAGE1}위 안에 있다가 100위 밖으로 나간 곳`} flush>
            {lookErr && <div style={{ padding: '10px 16px', color: R, fontWeight: 600 }}>연락처를 불러오지 못했습니다 — 아래 「전화 없음」은 실제로 없는 게 아닐 수 있습니다 ({lookErr})</div>}
            <div className="tbl-wrap" style={{ maxHeight: 780, overflow: 'auto' }}><table style={{ minWidth: 980 + snaps.length * 64 }}><thead><tr><th style={{ position: 'sticky', left: 0, background: '#F9FAFB', zIndex: 1, minWidth: 320 }}>상품 · 몰</th>{nowItems && <th className="num" style={{ width: 84, background: '#EEF4FF' }}>지금 {hm(nowAt)}</th>}{snaps.map(sn => <th key={sn.day} className="num" style={{ width: 64 }}>{md(sn.day)}</th>)}<th className="num">리뷰</th><th className="num">클릭 지수</th><th className="num">판매 지수</th><th style={{ minWidth: 250 }}>결과 · 메모</th></tr></thead><tbody>
              {grid.map((x, gi) => { const out = gi >= rows.length; const rs = snaps.map((_, i) => i === 0 && !out ? x.r : rankAt(x, i));   /* 오늘 칸은 그 줄 자기 순위 그대로 */ const d0 = rs[0] != null && rs[1] != null ? rs[1]! - rs[0]! : null; const big = !!x.m && ((out) || (d0 != null && d0 <= -MIN_DROP && rs[1]! <= PAGE1));
                if (x.m && isBigMall(x.m)) return null;   // G마켓·옥션 같은 오픈마켓 줄은 아예 빼고 보여 준다
                if (x.m && firstOf.get(x.m) !== gi) return null;   // 같은 스토어의 다른 상품은 가장 높은 순위 줄 아래에 묶어 보여 준다
                if (x.m && hidden(x.m)) return null;
                return <tr key={gi + x.p} style={{ ...(big ? { background: '#FFF5F4' } : {}), ...(x.m && calls.get(x.m)?.result === '거절' ? { opacity: .55 } : {}) }}>
                  <td style={{ position: 'sticky', left: 0, background: big ? '#FFF5F4' : '#fff', zIndex: 1, maxWidth: 380 }}>
                    <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.u ? <a href={x.u} target="_blank" rel="noreferrer">{x.t || '상품 열기'}</a> : x.t}</div>
                    {x.m && isBigMall(x.m) ? <div className="cell-sub">{x.m} <span style={{ marginLeft: 6, padding: '1px 7px', borderRadius: 999, border: '1px solid #D0D5DD', fontSize: 11.5 }}>오픈마켓 · 영업 대상 아님</span></div> : null}
                    <div className="cell-sub" hidden={!!x.m && isBigMall(x.m)}>{x.m || '가격비교'}{x.m ? phoneOf.get(x.m) ? <span className="num" style={{ marginLeft: 8, fontWeight: 700, color: '#101828' }}>{phoneOf.get(x.m)}</span> : <span style={{ marginLeft: 8, color: R, fontWeight: 600 }}>전화 없음</span> : null}{x.m && look.get(x.m)?.biz ? <span style={{ marginLeft: 8 }}><BizBtn biz={look.get(x.m)!.biz} /></span> : null}{x.m ? <a href={`/shop-diag?kw=${encodeURIComponent(sel)}&mall=${encodeURIComponent(x.m)}`} target="_blank" style={{ marginLeft: 10 }}>진단 멘트</a> : null}{x.m ? <a href={`/lead-rank/store?kw=${encodeURIComponent(sel)}&mall=${encodeURIComponent(x.m)}`} target="_blank" style={{ marginLeft: 10, fontWeight: 700 }}>요약</a> : null}{x.m ? claims.has(x.m) ? claimTag(x.m) : <ClaimBtn keyword={sel} mall={x.m} phone={phoneOf.get(x.m) ?? ''} url={x.u || ''} note={`'${sel}' ${out ? '100위 밖으로 이탈' : x.r + '위'} (${md(cur.day)})`} /> : null}</div>
                    {x.m && moreOf.has(x.m) ? <div className="cell-sub" style={{ marginTop: 3, color: '#7A5AF8' }}>같은 스토어 상품 {moreOf.get(x.m)!.length}개 더: {moreOf.get(x.m)!.slice(0, 6).map((o, k) => <span key={k}>{k ? ' · ' : ''}{o.u ? <a href={o.u} target="_blank" rel="noreferrer" title={o.t} style={{ color: 'inherit' }}>{o.r != null ? `${o.r}위` : '100위 밖'}</a> : <span title={o.t}>{o.r != null ? `${o.r}위` : '100위 밖'}</span>}</span>)}{moreOf.get(x.m)!.length > 6 ? ' …' : ''}</div> : null}
                  </td>
                  {nowItems && <td className="num" style={{ background: '#F5F8FF', whiteSpace: 'nowrap' }}>{nowCell(rs[0] ?? null, rankIn(nowItems, x), '밖')}</td>}
                  {rs.map((r, i) => { const older = rs[i + 1]; const dd = r != null && older != null ? older - r : null; const outNow = r == null && i < snaps.length && (i === 0 ? out : false);
                    return <td key={i} className="num" style={{ fontWeight: 800, color: tone(r), whiteSpace: 'nowrap' }}>{r ?? (outNow ? '밖' : '–')}{dd != null && dd !== 0 && <span style={{ color: dd > 0 ? G : R, fontSize: 11.5, marginLeft: 1 }}>{dd > 0 ? '↑' : '↓'}</span>}</td>; })}
                  <td className="num">{x.v ? x.v.toLocaleString() : '-'}</td><td className="num" style={{ whiteSpace: 'nowrap' }}>{scCell(x, out, 'c')}</td><td className="num" style={{ whiteSpace: 'nowrap' }}>{scCell(x, out, 's')}</td><td>{x.m && !isBigMall(x.m) ? <CallCell keyword={sel} mall={x.m} me={meC} rec={calls.get(x.m)} /> : null}</td></tr>; })}
            </tbody></table></div>
          </Section>}
        </>}
      </div>
    </div>
    {boss && <Client on={cfg.on} conc={cfg.conc} note={cfg.note} />}
  </div>;
}
