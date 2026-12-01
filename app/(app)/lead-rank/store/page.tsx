import { redirect } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';
import { getProfile } from '@/lib/auth/session';
import { PageHeader, Section, Empty } from '@/components/ui';
import { mallLookup, claimsFor, rankIn, kstNow, LEAD_ST, PAGE1, MIN_DROP, type Item } from '@/lib/leadRank';
import ClaimBtn from '../ClaimBtn';
import RecheckBtn from '../RecheckBtn';
import CopyBtn from '../CopyBtn';
import KwCtxCard from '@/components/KwCtxCard';
import { kwContext } from '@/lib/kwContext';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const G = '#12B76A', R = '#F04438', M = '#667085';
const md = (d?: string | null) => d ? String(d).slice(5, 10).replace('-', '/') : '';
const kstDay = (s: string) => new Date(new Date(s).getTime() + 9 * 3600e3).toISOString().slice(0, 10);
const f1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1); const num = (n: number) => Math.round(n).toLocaleString('ko-KR');
const med = (a: number[]) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); if (!s.length) return 0; const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const nkOf = (t: string) => t.replace(/\s|\(주\)|주식회사|스토어|store|공식|몰$/g, '').toLowerCase();   // SQL norm_name 과 같은 규칙 (대소문자는 마지막에)

/** 한 장 요약 — 업체 하나의 순위 변화 · 10위권 대비 · 다른 키워드 · 제친 곳 · 이전 기록 · 통화 포인트 (전 직원, 추가 조회 없음) */
export default async function Page({ searchParams }: { searchParams: { mall?: string; kw?: string } }) {
  const p = await getProfile(); if (!p) redirect('/login'); if (!p.is_active) redirect('/');
  const mall = String(searchParams.mall ?? '').trim().slice(0, 120), kw = String(searchParams.kw ?? '').trim().slice(0, 40);
  if (!mall || !kw) return <div style={{ display: 'grid', gap: 14 }}><PageHeader title="한 장 요약" /><div className="card"><Empty>순위표에서 업체의 「요약」을 눌러 들어와 주세요.</Empty></div></div>;
  const boss = p.role === 'admin' || p.role === 'head';
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const [{ data: snapsD }, look, claims, { data: up }, ctx] = await Promise.all([
    sb.from('lead_kw_snap').select('day,items,fetched_at').eq('keyword', kw).order('day', { ascending: false }).limit(8),
    mallLookup(sb, [mall]), claimsFor(sb, [mall]),
    sb.from('lead_mall_contacts').select('company,rep,store_url,biz_no').eq('mall', mall).limit(1),
    kwContext(kw, { cases: true }),
  ]);
  const c0 = look.get(mall);
  const biz: string = c0?.biz || String(((up ?? [])[0] as any)?.biz_no ?? '');
  const claim = claims.get(mall); if (claim && !boss && claim.user_id !== p.id) return <div style={{ display: 'grid', gap: 14 }}><PageHeader title="한 장 요약" /><div className="card"><Empty>다른 직원이 가져간 업체입니다.</Empty></div></div>;
  const snaps = (snapsD ?? []) as { day: string; items: Item[]; fetched_at: string }[]; const cur = snaps[0], prev = snaps[1];
  // 지금 순위 — 오늘 「지금 다시 조회」한 기록이 있으면 (0116 실행 전이면 없음)
  let nowR: number | null | undefined, nowAt = ''; if (cur && cur.day === kstNow().day) { const { data: nw } = await sb.from('lead_kw_snap').select('now_items,now_at').eq('keyword', kw).eq('day', cur.day).maybeSingle();
    if (nw?.now_at) { nowAt = new Date(new Date(nw.now_at).getTime() + 9 * 3600e3).toISOString().slice(11, 16); const m0 = [...cur.items].filter(x => x.m === mall).sort((a, b) => a.r - b.r)[0] ?? ([...(prev?.items ?? [])].filter(x => x.m === mall)[0]); nowR = rankIn(nw.now_items as Item[], { p: m0?.p, m: mall }); } }
  const mine = (sn?: { items: Item[] }) => sn ? [...sn.items].filter(x => x.m === mall).sort((a, b) => a.r - b.r)[0] ?? null : null;
  const me = mine(cur), was = mine(prev); const series = [...snaps].reverse().map(sn => ({ day: sn.day, r: mine(sn)?.r ?? null }));
  const c = look.get(mall); const phone = c?.phone ?? '', email = c?.email ?? ''; const info = (up ?? [])[0] as any;
  // 지수 — 기록에 없으면(변경 전 조회분) 같은 날 지수 프로그램 저장 결과에서 채운다
  let items: Item[] = cur?.items ?? [];
  if (cur && items.length && items[0].c == null) { const { data: ns } = await sb.from('nsc_searches').select('data,fetched_at').eq('keyword', kw).maybeSingle();
    if (ns && kstDay(ns.fetched_at) === cur.day) { const by = new Map<number, any>(); ((ns.data as any)?.products ?? []).forEach((q: any) => by.set(Number(q.rank), q));
      items = items.map(x => { const q = by.get(x.r); return q ? { ...x, c: Number(q.hitStarScore) || 0, s: Number(q.saleStarScore) || 0, k: Number(q.keepCnt) || 0, w: Number(q.lowPrice) || 0 } : x; }); } }
  const meS = items.find(x => x.m === mall && x.r === me?.r) ?? null; const hasS = !!meS && meS.c != null;
  let g = items.filter(x => x.r >= 8 && x.r <= 12 && x.c != null); if (g.length < 3) g = items.filter(x => x.c != null).slice(0, 10);
  const base = g.length ? { c: med(g.map(x => x.c ?? 0)), s: med(g.map(x => x.s ?? 0)), v: Math.round(med(g.map(x => x.v))), k: Math.round(med(g.map(x => x.k ?? 0))), w: Math.round(med(g.map(x => x.w ?? 0).filter(v => v > 0))) } : null;
  const cmp: { name: string; mine: string; base: string; ok: boolean; tail: string }[] = [];
  if (hasS && base && meS) {
    cmp.push({ name: '클릭 지수', mine: f1(meS.c!), base: f1(base.c), ok: meS.c! >= base.c, tail: meS.c! >= base.c ? '충분' : '부족' });
    cmp.push({ name: '판매 지수', mine: f1(meS.s ?? 0), base: f1(base.s), ok: (meS.s ?? 0) >= base.s, tail: (meS.s ?? 0) >= base.s ? '충분' : '부족' });
    cmp.push({ name: '리뷰', mine: num(meS.v) + '개', base: num(base.v) + '개', ok: meS.v >= base.v, tail: meS.v >= base.v ? '충분' : '부족' });
    cmp.push({ name: '찜', mine: num(meS.k ?? 0), base: num(base.k), ok: (meS.k ?? 0) >= base.k, tail: (meS.k ?? 0) >= base.k ? '충분' : '부족' });
    if (base.w > 0 && (meS.w ?? 0) > 0) cmp.push({ name: '가격', mine: num(meS.w!) + '원', base: num(base.w) + '원', ok: meS.w! <= base.w * 1.15, tail: meS.w! <= base.w * 1.15 ? '비슷하거나 낮음' : '높은 편' });
  }
  const wasS = was && was.c != null ? was : null; const scDrop: string[] = [];
  if (hasS && wasS && meS) { if (meS.c! < wasS.c! - 0.049) scDrop.push(`클릭 ${f1(wasS.c!)}→${f1(meS.c!)}`); if ((meS.s ?? 0) < (wasS.s ?? 0) - 0.049) scDrop.push(`판매 ${f1(wasS.s ?? 0)}→${f1(meS.s ?? 0)}`); }
  // 다른 키워드 — 최근 이틀 기록 중 이 몰이 들어 있는 것
  const others: { keyword: string; now: number | null; was: number | null }[] = [];
  if (cur) { const days = [cur.day, prev?.day].filter(Boolean) as string[];
    const { data: os } = await sb.from('lead_kw_snap').select('keyword,day,items').in('day', days).contains('items', [{ m: mall }]).neq('keyword', kw).limit(120);
    const by = new Map<string, { now: number | null; was: number | null }>();
    (os ?? []).forEach((s: any) => { const r = [...(s.items as Item[])].filter(x => x.m === mall).sort((a, b) => a.r - b.r)[0]?.r ?? null; const o = by.get(s.keyword) ?? { now: null, was: null }; if (s.day === cur.day) o.now = r; else o.was = r; by.set(s.keyword, o); });
    by.forEach((v, keyword) => others.push({ keyword, ...v })); others.sort((a, b) => (a.now ?? 999) - (b.now ?? 999)); }
  // 제친 곳 — 어제는 이 업체보다 아래였는데 오늘은 위에 있는 몰
  const over: { m: string; was: number; now: number }[] = [];
  if (cur && prev && was) { const pm = new Map<string, number>(); prev.items.forEach(x => { if (x.m && !pm.has(x.m)) pm.set(x.m, x.r); }); const seen = new Set<string>(); const myNow = me?.r ?? 101;
    [...cur.items].sort((a, b) => a.r - b.r).forEach(x => { if (!x.m || x.m === mall || seen.has(x.m)) return; seen.add(x.m); const w = pm.get(x.m); if (x.r < myNow && (w == null ? false : w > was.r)) over.push({ m: x.m, was: w!, now: x.r }); }); }
  // 이전 기록 — 콜 리스트(스토어명 기준) · 키워드 콜 리스트(스토어명 또는 전화)
  const nk = nkOf(mall); const digits = phone.replace(/\D/g, ''); const hist: { at: string; who: string; what: string; note: string; src: string }[] = [];
  const { data: ls } = nk ? await sb.from('leads').select('id,status,keyword').eq('name_key', nk).limit(20) : { data: [] as any[] };
  const leadIds = (ls ?? []).map((l: any) => l.id); const leadSt = (ls ?? []).map((l: any) => l.status as string);
  const { data: lc } = leadIds.length ? await sb.from('lead_contacts').select('user_id,status,note,created_at').in('lead_id', leadIds).order('created_at', { ascending: false }).limit(10) : { data: [] as any[] };
  const kq = sb.from('kw_contacts').select('id,result,memo,result_at,claimed_by'); const { data: kc } = await (digits.length >= 9 ? kq.or(`store_name.eq.${JSON.stringify(mall)},phone.eq.${phone}`) : kq.eq('store_name', mall)).limit(10);
  const kIds = (kc ?? []).map((k: any) => k.id); const { data: kl } = kIds.length ? await sb.from('kw_contact_logs').select('user_id,result,memo,created_at').in('contact_id', kIds).neq('result', '').order('created_at', { ascending: false }).limit(10) : { data: [] as any[] };
  const uids = [...new Set([...(lc ?? []).map((x: any) => x.user_id), ...(kl ?? []).map((x: any) => x.user_id), ...(kc ?? []).map((x: any) => x.claimed_by)].filter(Boolean))];
  const { data: us } = uids.length ? await sb.from('profiles').select('id,name').in('id', uids) : { data: [] as any[] }; const nm = new Map<string, string>((us ?? []).map((u: any) => [u.id, u.name]));
  (lc ?? []).forEach((x: any) => hist.push({ at: x.created_at, who: nm.get(x.user_id) ?? '', what: LEAD_ST[x.status] ?? x.status, note: x.note ?? '', src: '콜 리스트' }));
  (kl ?? []).forEach((x: any) => hist.push({ at: x.created_at, who: nm.get(x.user_id) ?? '', what: x.result, note: x.memo ?? '', src: '키워드 콜' }));
  (kc ?? []).forEach((x: any) => { if (x.result && x.result_at) hist.push({ at: x.result_at, who: nm.get(x.claimed_by) ?? '', what: x.result, note: x.memo ?? '', src: '키워드 콜' }); });
  { const { data: cl } = await sb.from('lead_call_logs').select('user_id,result,memo,created_at').eq('mall', mall).order('created_at', { ascending: false }).limit(10);   // 순위 수집 화면에서 남긴 결과 (0117 전이면 없음)
    const ids2 = [...new Set((cl ?? []).map((x: any) => x.user_id).filter((u: any) => u && !nm.has(u)))]; if (ids2.length) { const { data: u2 } = await sb.from('profiles').select('id,name').in('id', ids2); (u2 ?? []).forEach((u: any) => nm.set(u.id, u.name)); }
    (cl ?? []).forEach((x: any) => { if (x.result || x.memo) hist.push({ at: x.created_at, who: nm.get(x.user_id) ?? '', what: x.result || '메모', note: x.memo ?? '', src: '순위 수집' }); }); }
  hist.sort((a, b) => b.at.localeCompare(a.at)); const rejected = leadSt.includes('rejected') || hist.some(h => /거절/.test(h.what)); const won = leadSt.includes('won') || hist.some(h => /계약/.test(h.what));
  // 통화 포인트 — 숫자 규칙으로만
  const pts: string[] = [];
  if (was && me && me.r - was.r >= 1) pts.push(`'${kw}' ${md(prev!.day)} ${was.r}위에서 ${md(cur!.day)} ${me.r}위로 내려갔습니다`);
  else if (was && !me && cur) pts.push(`'${kw}' ${md(prev!.day)} ${was.r}위였는데 ${md(cur.day)} 100위 안에서 보이지 않습니다`);
  else if (me && was && was.r - me.r >= 1) pts.push(`'${kw}' ${was.r}위에서 ${me.r}위로 올라왔습니다`);
  else if (me) pts.push(`'${kw}' 현재 ${me.r}위입니다`);
  const okN = cmp.filter(x => x.ok && x.name !== '가격').map(x => x.name), gapN = cmp.filter(x => !x.ok && x.name !== '가격').map(x => x.name);
  if (gapN.length) pts.push(`${okN.length ? okN.join('·') + '은(는) 10위권 수준인데 ' : ''}${gapN.join('·')}이(가) 비어 있습니다`); else if (cmp.length) pts.push('주요 항목이 모두 10위권 수준입니다');
  if (scDrop.length) pts.push(`전날보다 지수가 내려갔습니다 (${scDrop.join(', ')})`);
  const oDrop = others.filter(o => o.was != null && (o.now == null || o.now - o.was >= MIN_DROP)); if (oDrop.length) pts.push(`다른 키워드에서도 같이 내려갔습니다 (${oDrop.slice(0, 3).map(o => o.keyword).join(', ')})`);
  ctx.lines.slice(0, 2).forEach(t => pts.push(`'${kw}' ${t}`));
  if (won) pts.push('계약 이력이 있는 업체입니다 — 통화 전 확인'); else if (rejected) pts.push('거절 이력이 있습니다 — 통화 전 확인');
  // 콜 스크립트 — 위 숫자를 문장 틀에 끼워 넣는다 (순위 약속·작업 방식·비용 문구 없음). 업체 기록이 없으면 만들지 않는다
  const script: { h: string; t: string }[] = [];
  if (me || was) { const today = kstNow().day; const dd = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400e3);
    const nowW = cur!.day === today ? '오늘' : `${md(cur!.day)} 기준`; const prevW = prev ? (cur!.day === today && dd(cur!.day, prev.day) === 1 ? '어제' : `${md(prev.day)}에`) : '';
    const dropped = !!(was && me && me.r > was.r), gone = !!(was && !me);
    script.push({ h: '첫마디', t: `안녕하세요 대표님, 참한기획 ${p.name || ''}입니다.\n네이버쇼핑 '${kw}' 순위 보다가 연락드렸습니다. 잠깐 통화 괜찮으실까요?` });
    script.push({ h: '연락 이유', t: gone ? `${prevW} ${was!.r}위에 계셨는데 ${nowW} 100위 안에서 안 보여서요.\n혹시 알고 계셨나요?`
      : dropped ? (was!.r <= PAGE1 && me!.r > PAGE1 ? `${prevW} 1페이지 ${was!.r}위에 계셨는데 ${nowW} ${me!.r}위로 2페이지로 넘어가 있어서요.` : `${prevW} ${was!.r}위에 계셨는데 ${nowW} ${me!.r}위로 내려가 있어서요.`) + '\n혹시 알고 계셨나요?'
      : `${nowW} '${kw}' ${me!.r}위에 계신데, 상품 상태를 항목별로 보다가 말씀드릴 게 있어서요.` });
    if (cmp.length) script.push({ h: '짚어 줄 것', t: gapN.length ? `상품을 보니 ${okN.length ? okN.slice(0, 2).join('·') + ' 쪽은 10위권 수준인데, ' : ''}${gapN[0]} 쪽${okN.length ? '만' : '이'} 10위권 대비 낮게 나옵니다.` : dropped ? '상품을 보니 항목은 다 10위권 수준인데 순위만 내려가 있는 상태입니다.' : '상품을 보니 주요 항목은 10위권 수준으로 나옵니다.' });
    if (ctx.vol && ctx.vol.total > 0) { const sl = ctx.lines.find(t => /지금이 검색이 많은|다음 달부터 검색이 늘어나는/.test(t));
      script.push({ h: '시기', t: `'${kw}'가 한 달에 약 ${num(ctx.vol.total)}번 검색되는 키워드${sl ? `인데,\n${/지금이/.test(sl) ? '지금이 검색이 많은 시기' : '다음 달부터 검색이 늘어나는 시기'}라 지금 자리가 중요합니다.` : '입니다.'}` }); }
    script.push({ h: '요청', t: '통화로 길게 말씀드리기보다, 지금 상태를 항목별로 정리해서 카톡으로 보내 드려도 될까요?\n보시고 판단하시면 됩니다.' }); }
  const scriptText = script.map((x, i) => `${i + 1}. ${x.h}\n${x.t}`).join('\n\n');
  const tone = (r: number | null) => r == null ? '#98A2B3' : r <= 10 ? '#039855' : r <= PAGE1 ? '#4E5BA6' : r <= 70 ? '#B54708' : R;
  const daysLeft = (u: string) => Math.max(0, Math.ceil((new Date(u).getTime() - Date.now()) / 86400e3));
  const prod = me ?? was; const sub = { fontSize: 12.5, color: M } as const;
  return <div style={{ display: 'grid', gap: 16, maxWidth: 920 }}>
    <PageHeader title={mall} desc={`한 장 요약 · '${kw}' 기준 · 매일 수집한 기록으로 만듭니다 (새 조회 없음)`} />
    <div className="card" style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        {phone ? <b className="num" style={{ fontSize: 18 }}>☎ {phone}</b> : <b style={{ color: R }}>전화 없음</b>}{email && <span>✉ {email}</span>}{info?.rep && <span>대표 {info.rep}</span>}{biz && <CopyBtn text={biz.replace(/\D/g, '')} label={`사업자 ${biz}`} />}{info?.company && <span style={sub}>{info.company}</span>}
        <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6, alignItems: 'center' }}>
          {claim ? <span className="pill" style={{ background: '#E0EAFF', color: '#3538CD' }}>{claim.user_id === p.id ? '내 DB' : `${claim.user_name || '직원'} 가져감`}{claim.paid ? ' · 결제' : ` · ${daysLeft(claim.until)}일 남음`}</span>
            : <ClaimBtn keyword={kw} mall={mall} phone={phone} url={prod?.u || ''} note={me ? `'${kw}' ${me.r}위 (${md(cur?.day)})` : `'${kw}' 100위 밖 (${md(cur?.day)})`} />}
          <a className="btn ghost xs" href={`/shop-diag?kw=${encodeURIComponent(kw)}&mall=${encodeURIComponent(mall)}`} target="_blank">진단 멘트</a>
          <a className="btn ghost xs" href={`/lead-rank?kw=${encodeURIComponent(kw)}`}>← 순위표</a></span>
      </div>
      <div style={sub}>{c?.src ? `연락처 출처: ${c.src}` : '연락처 없음'}{(look as any).err ? ` · 연락처 조회 실패 (${(look as any).err})` : ''}{info?.store_url && <> · <a href={info.store_url} target="_blank" rel="noreferrer">스토어 열기 ↗</a></>}</div>
    </div>
    <Section title="통화 포인트" sub="숫자 규칙으로 자동 생성">
      {pts.length ? <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6, fontWeight: 600 }}>{pts.map((t, i) => <li key={i} style={/이력/.test(t) ? { color: R } : undefined}>{t}</li>)}</ul> : <Empty>이 키워드 기록에서 업체를 찾지 못했습니다.</Empty>}
    </Section>
    {script.length > 0 && <Section title="콜 스크립트" sub="위 숫자로 자동 생성 · 상황에 맞게 고쳐 쓰세요" right={<CopyBtn text={scriptText} label="스크립트 복사" />}>
      <div style={{ display: 'grid', gap: 12 }}>{script.map((x, i) => <div key={i}><div style={{ fontSize: 12.5, fontWeight: 700, color: M }}>{i + 1}. {x.h}</div><div style={{ whiteSpace: 'pre-wrap', marginTop: 2 }}>“{x.t}”</div></div>)}
        {(won || rejected) && <div style={{ color: R, fontWeight: 700 }}>※ 통화 전 확인: {won ? '계약 이력이 있는 업체입니다' : '거절 이력이 있습니다'}</div>}</div>
    </Section>}
    <Section title={`지금 상황 ('${kw}')`} sub={cur ? `${md(cur.day)} 조회${prev ? ` · ${md(prev.day)} 기록과 비교` : ' · 비교할 전날 기록 없음'}` : '아직 조회한 기록이 없습니다'}>
      {cur ? <div style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'baseline', flexWrap: 'wrap' }}>
          <b className="num" style={{ fontSize: 28, color: tone(me?.r ?? null) }}>{me ? `${me.r}위` : '100위 밖'}</b>
          {was && <span>{md(prev!.day)} {was.r}위 {me ? me.r !== was.r && <b style={{ color: me.r > was.r ? R : G }}>{me.r > was.r ? `▼${me.r - was.r}` : `▲${was.r - me.r}`}</b> : <b style={{ color: R }}>이탈</b>}</span>}
        
          {nowAt ? <span style={{ padding: '2px 10px', borderRadius: 999, background: '#EEF4FF', fontWeight: 700 }}>지금 {nowR != null ? `${nowR}위` : '100위 밖'} <span style={{ fontWeight: 500, color: M }}>({nowAt} 조회)</span></span> : null}
          <RecheckBtn keyword={kw} small />
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{series.map(s => <span key={s.day} className="chip"><span style={sub}>{md(s.day)}</span> <b className="num" style={{ color: tone(s.r) }}>{s.r ?? '–'}</b></span>)}</div>
        {prod && <div style={sub}>상품: {prod.u ? <a href={prod.u} target="_blank" rel="noreferrer">{prod.t || '상품 열기'} ↗</a> : prod.t}</div>}
      </div> : <Empty>이 키워드는 아직 조회되지 않았습니다.</Empty>}
    </Section>
    <Section title="10위권 대비" sub={cmp.length ? '10위권 = 8~12위 상품들의 중간값' : '지수 기록이 없습니다 (100위 밖이거나 조회 전)'}>
      {cmp.length ? <div style={{ display: 'grid', gap: 6 }}>{cmp.map(x => <div key={x.name} style={{ display: 'grid', gridTemplateColumns: '90px 1fr 120px', gap: 10, alignItems: 'center' }}><span>{x.name}</span><span className="num"><b>{x.mine}</b> <span style={sub}>/ {x.base}</span></span><b style={{ color: x.ok ? '#067647' : '#B54708' }}>{x.tail}</b></div>)}
        {scDrop.length > 0 && <div style={{ color: R, fontWeight: 700, marginTop: 4 }}>전날 대비 지수: {scDrop.join(' · ')} ▼</div>}</div> : <Empty>비교할 지수가 없습니다.</Empty>}
    </Section>
    <KwCtxCard ctx={ctx} />
    <Section title="다른 키워드에서도" sub="수집 중인 키워드 가운데 이 스토어가 100위 안에 있는 곳 (최근 이틀)">
      {others.length ? <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{others.slice(0, 30).map(o => { const d = o.now != null && o.was != null ? o.now - o.was : null;
        return <a key={o.keyword} className="chip" href={`/lead-rank/store?kw=${encodeURIComponent(o.keyword)}&mall=${encodeURIComponent(mall)}`}>{o.keyword} <b className="num">{o.was != null ? `${o.was}위→` : ''}{o.now != null ? `${o.now}위` : '밖'}</b>{d != null && d !== 0 && <b style={{ color: d > 0 ? R : G, marginLeft: 4 }}>{d > 0 ? `▼${d}` : `▲${-d}`}</b>}</a>; })}</div> : <Empty>다른 키워드에서는 보이지 않습니다.</Empty>}
    </Section>
    <Section title="이 업체를 제친 곳" sub="어제는 이 업체보다 아래였는데 오늘은 위에 있는 스토어">
      {over.length ? <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{over.slice(0, 8).map(o => <span key={o.m} className="chip">{o.m} <b className="num">{o.was}위→{o.now}위</b></span>)}</div> : <Empty>{prev ? '없습니다.' : '전날 기록이 쌓이면 나옵니다.'}</Empty>}
    </Section>
    <Section title="이전 기록" sub="콜 리스트 · 키워드 콜 리스트의 통화 결과 (스토어명·전화로 찾음 — 이름이 다르게 적힌 기록은 안 나올 수 있습니다)">
      {hist.length ? <div style={{ display: 'grid', gap: 6 }}>{hist.slice(0, 12).map((h, i) => <div key={i} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}><span className="num" style={sub}>{md(kstDay(h.at))}</span><b style={{ color: /거절/.test(h.what) ? R : /관심|계약/.test(h.what) ? '#067647' : undefined }}>{h.what}</b><span>{h.who}</span>{h.note && <span style={sub}>“{h.note.slice(0, 80)}”</span>}<span style={sub}>{h.src}</span></div>)}</div>
        : <Empty>{leadSt.length ? `통화 기록 없음 · 콜 리스트 상태: ${[...new Set(leadSt)].map(s => LEAD_ST[s] ?? s).join(', ')}` : '기록이 없습니다.'}</Empty>}
    </Section>
  </div>;
}
