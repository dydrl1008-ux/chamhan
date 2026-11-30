import { redirect } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';
import { getProfile } from '@/lib/auth/session';
import { PageHeader, Section, Empty } from '@/components/ui';
import { leadRankCfg, kstNow, dropsWithContacts, LEAD_ST, START_HM, END_HM, MAX_FAIL, PAGE1, MIN_DROP, type Item } from '@/lib/leadRank';
import Client from './Client';
import KwList, { type Kw } from './KwList';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const G = '#12B76A', R = '#F04438', B = '#3B5BDB', M = '#667085';
const md = (d?: string | null) => d ? String(d).slice(5).replace('-', '/') : '';

/** 콜 리스트용 순위 수집 (1단계) — 총괄·대표만. 왼쪽 키워드, 오른쪽 그 키워드의 오늘 순위표(전날 대비). 아직 콜 리스트·배분에는 연결돼 있지 않다 */
export default async function Page({ searchParams }: { searchParams: { kw?: string } }) {
  const p = await getProfile(); if (!p) redirect('/login');
  if (!(p.role === 'admin' || p.role === 'head')) return <div style={{ display: 'grid', gap: 14 }}><PageHeader title="콜 리스트 순위 수집" /><div className="card"><Empty>총괄·대표만 볼 수 있습니다.</Empty></div></div>;
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { day } = kstNow(); const cfg = await leadRankCfg(sb);
  // 키워드 전부 (1,000줄씩) + 오늘 하락 건수
  const kwAll: any[] = []; for (let i = 0; i < 8; i++) { const { data } = await sb.from('lead_kw').select('keyword,active,prio,last_day,last_at,last_ms,try_day,fail,last_err').order('keyword').range(i * 1000, i * 1000 + 999); kwAll.push(...(data ?? [])); if ((data ?? []).length < 1000) break; }
  const { rows: dropAll, hasFn } = await dropsWithContacts(sb, day); const withPhone = dropAll.filter(d => d.phone).length;
  const dropBy: Record<string, number> = {}; dropAll.forEach(d => { dropBy[d.keyword] = (dropBy[d.keyword] ?? 0) + 1; });
  const act = kwAll.filter(k => k.active); const total = act.length; const doneK = act.filter(k => k.last_day === day); const done = doneK.length;
  const failK = act.filter(k => k.last_day !== day && k.try_day === day && k.fail > 0); const failed = failK.filter(k => k.fail >= MAX_FAIL).length; const left = Math.max(0, total - done - failed);
  const ms = doneK.map(k => k.last_ms).filter(Boolean) as number[]; const avg = ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length / 1000 : 0;
  const times = doneK.map(k => k.last_at).filter(Boolean).sort(); const hm = (s?: string) => s ? new Date(new Date(s).getTime() + 9 * 3600e3).toISOString().slice(11, 16) : '';
  const pct = total ? Math.round(done / total * 100) : 0;
  const list: Kw[] = kwAll.map(k => ({ keyword: k.keyword, active: k.active, state: !k.active ? 'off' : k.last_day === day ? 'done' : (k.try_day === day && k.fail > 0) ? 'fail' : 'wait', drops: dropBy[k.keyword] ?? 0, prio: k.prio ?? 0, last: md(k.last_day), err: k.last_err ?? '' }));
  // 고른 키워드의 순위표: 가장 최근 기록 + 그 전 기록
  const sel = (searchParams.kw ?? '').trim(); let cur: any = null, prev: any = null;
  if (sel) { const { data } = await sb.from('lead_kw_snap').select('day,items,n,fetched_at').eq('keyword', sel).order('day', { ascending: false }).limit(2); cur = data?.[0] ?? null; prev = data?.[1] ?? null; }
  const rows: (Item & { was: number | null })[] = []; const gone: Item[] = [];
  if (cur) {
    const pPid = new Map<string, number>(), pMall = new Map<string, number>(); ((prev?.items ?? []) as Item[]).forEach(x => { if (x.p && !pPid.has(x.p)) pPid.set(x.p, x.r); if (x.m && !pMall.has(x.m)) pMall.set(x.m, x.r); });
    const nPid = new Set<string>(), nMall = new Set<string>(); (cur.items as Item[]).forEach(x => { if (x.p) nPid.add(x.p); if (x.m) nMall.add(x.m); rows.push({ ...x, was: prev ? ((x.p && pPid.get(x.p)) || (x.m && pMall.get(x.m)) || null) : null }); });
    ((prev?.items ?? []) as Item[]).forEach(x => { if (x.r <= PAGE1 && !(x.p && nPid.has(x.p)) && !(x.m && nMall.has(x.m))) gone.push(x); });
  }
  const selDrops = dropAll.filter(d => d.keyword === sel);
  const card = (k: string, v: React.ReactNode, s: React.ReactNode, color = '#101828') => <div key={k} className="card" style={{ padding: '14px 16px' }}><div style={{ fontSize: 12.5, color: M, fontWeight: 600 }}>{k}</div><div className="num" style={{ fontSize: 26, fontWeight: 800, color, lineHeight: 1.25 }}>{v}</div><div style={{ fontSize: 12, color: M }}>{s}</div></div>;
  return <div style={{ display: 'grid', gap: 18 }}>
    <PageHeader title="콜 리스트 순위 수집" badge={<span className="pill">1단계 · 시험</span>}
      desc={`키워드별 상위 100위를 하루 한 번 조회해 전날과 비교합니다 · ${START_HM}~${END_HM} 사이 5분마다 이어서 조회 · 아직 콜 리스트·배분에는 반영되지 않습니다`}
      help={<>조회 1건마다 비용이 발생합니다. 하락 기준: {PAGE1}위 안에 있던 몰이 {MIN_DROP}위 이상 밀렸거나 100위 밖으로 나간 경우. 몰 이름이 없는 가격비교 상품은 기록만 하고 하락 대상에는 넣지 않습니다. 「너무 빠른 조회」가 나오면 잠깐 쉬었다가 그 키워드를 뒤에서 다시 조회합니다.</>} />
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
      {card('오늘 조회', <>{done.toLocaleString()}<span style={{ fontSize: 14, color: M, fontWeight: 600 }}> / {total.toLocaleString()}</span></>, times.length ? `${hm(times[0])} ~ ${hm(times[times.length - 1])}` : '아직 없음', B)}
      {card('남음', left.toLocaleString(), avg && left ? `지금 속도로 약 ${Math.max(1, Math.round(left * avg / cfg.conc / 60 / 0.75))}분` : cfg.on ? '자동 수집 켜짐' : '자동 수집 꺼짐')}
      {card('하락 업체', dropAll.length.toLocaleString(), `키워드 ${Object.keys(dropBy).length.toLocaleString()}개에서`, dropAll.length ? R : '#101828')}
      {card('연락처 있음', dropAll.length ? `${withPhone.toLocaleString()}곳` : '-', !hasFn ? 'SQL 0111 실행 전' : dropAll.length ? `전화 없는 곳 ${(dropAll.length - withPhone).toLocaleString()}곳` : '이미 갖고 있는 연락처 기준', G)}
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
        {!sel ? <Section title="오늘 하락 업체" sub={`${dropAll.length.toLocaleString()}곳 · 순위 높던 순 · 왼쪽에서 키워드를 고르면 그 키워드의 순위표가 나옵니다`} flush right={dropAll.length ? <span style={{ display: 'inline-flex', gap: 6 }}><a className="btn ghost xs" href={`/lead-rank/export?day=${day}`}>엑셀 받기 (전체)</a><a className="btn ghost xs" href={`/lead-rank/export?day=${day}&only=nophone`}>전화 없는 곳만</a></span> : undefined}>
          {dropAll.length ? <div className="tbl-wrap" style={{ maxHeight: 720, overflow: 'auto' }}><table><thead><tr><th>키워드</th><th>몰</th><th>상품</th><th className="num">이전</th><th className="num">오늘</th><th className="num">변동</th><th>연락처</th></tr></thead><tbody>
            {[...dropAll].sort((a, b) => a.rank_prev - b.rank_prev).slice(0, 400).map((d: any) => <tr key={d.keyword + d.mall}><td><a href={`/lead-rank?kw=${encodeURIComponent(d.keyword)}`} style={{ fontWeight: 700 }}>{d.keyword}</a></td><td><b>{d.mall}</b></td><td className="cell-sub" style={{ maxWidth: 320 }}>{d.url ? <a href={d.url} target="_blank" rel="noreferrer">{d.title || '상품 열기'}</a> : d.title}</td><td className="num">{d.rank_prev}위</td><td className="num" style={{ fontWeight: 700 }}>{d.rank_now > 100 ? '100위 밖' : `${d.rank_now}위`}</td><td className="num" style={{ color: R, fontWeight: 800 }}>{d.rank_now > 100 ? '이탈' : `▼${d.rank_now - d.rank_prev}`}</td><td style={{ whiteSpace: 'nowrap' }}>{d.phone ? <span className="num" style={{ fontWeight: 700 }}>{d.phone}</span> : <span style={{ color: M }}>없음</span>}{d.email && <div className="cell-sub">{d.email}</div>}{(d.src || d.lead_status) && <div className="cell-sub">{[d.src, LEAD_ST[d.lead_status]].filter(Boolean).join(' · ')}</div>}</td></tr>)}
          </tbody></table></div> : <div style={{ padding: 24 }}><Empty>아직 없습니다. 같은 키워드를 이틀 이상 조회해야 비교할 수 있습니다.</Empty></div>}
        </Section> : <>
          <Section title={<>‘{sel}’ <a href="/lead-rank" style={{ fontSize: 12.5, fontWeight: 500, marginLeft: 8 }}>← 전체 하락 업체</a></>} sub={cur ? `${md(cur.day)} ${hm(cur.fetched_at)} 조회 · ${cur.n}개${prev ? ` · ${md(prev.day)} 기록과 비교` : ' · 비교할 전날 기록 없음'}` : '아직 조회한 기록이 없습니다'}>
            {cur ? <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <span className="pill" style={{ background: '#FEE4E2', color: '#B42318' }}>하락 {selDrops.filter(d => d.rank_now <= 100).length}</span>
              <span className="pill" style={{ background: '#FEF0C7', color: '#B54708' }}>{PAGE1}위 안에서 이탈 {gone.length}</span>
              <span className="pill" style={{ background: '#D1FADF', color: '#027A48' }}>상승 {rows.filter(x => x.was != null && x.was - x.r >= MIN_DROP).length}</span>
              <span className="pill">새로 들어옴 {prev ? rows.filter(x => x.was == null).length : '-'}</span>
            </div> : <Empty>이 키워드는 아직 조회되지 않았습니다.</Empty>}
          </Section>
          {cur && <Section title="순위표" sub="상위 100위 · 변동은 전날 기록 대비" flush>
            <div className="tbl-wrap" style={{ maxHeight: 760, overflow: 'auto' }}><table><thead><tr><th className="num" style={{ width: 56 }}>순위</th><th className="num" style={{ width: 84 }}>변동</th><th>몰</th><th>상품</th><th className="num">리뷰</th></tr></thead><tbody>
              {rows.map(x => { const d = x.was == null ? null : x.was - x.r; const big = d != null && d <= -MIN_DROP && x.was! <= PAGE1 && !!x.m;
                return <tr key={x.r + x.p} style={big ? { background: '#FFF5F4' } : x.r === PAGE1 ? { borderBottom: '2px solid #D0D5DD' } : undefined}>
                  <td className="num" style={{ fontWeight: 800 }}>{x.r}</td>
                  <td className="num" style={{ fontWeight: 700, color: d == null ? B : d > 0 ? G : d < 0 ? R : M }}>{!prev ? '-' : d == null ? 'NEW' : d > 0 ? `▲${d}` : d < 0 ? `▼${-d}` : '–'}{d != null && d !== 0 && <span style={{ color: M, fontWeight: 400, fontSize: 11.5, marginLeft: 4 }}>{x.was}위</span>}</td>
                  <td>{x.m ? <b>{x.m}</b> : <span style={{ color: M }}>가격비교</span>}</td>
                  <td className="cell-sub" style={{ maxWidth: 380 }}>{x.u ? <a href={x.u} target="_blank" rel="noreferrer">{x.t || '상품 열기'}</a> : x.t}</td>
                  <td className="num">{x.v ? x.v.toLocaleString() : '-'}</td></tr>; })}
            </tbody></table></div>
          </Section>}
          {gone.length > 0 && <Section title={`${PAGE1}위 안에 있다가 100위 밖으로 나간 곳`} sub={`${md(prev?.day)} 기준 순위`} flush>
            <div className="tbl-wrap"><table><thead><tr><th className="num" style={{ width: 80 }}>이전 순위</th><th>몰</th><th>상품</th></tr></thead><tbody>
              {gone.map(x => <tr key={x.r + x.p}><td className="num" style={{ fontWeight: 700 }}>{x.r}위</td><td>{x.m ? <b>{x.m}</b> : <span style={{ color: M }}>가격비교</span>}</td><td className="cell-sub">{x.u ? <a href={x.u} target="_blank" rel="noreferrer">{x.t || '상품 열기'}</a> : x.t}</td></tr>)}
            </tbody></table></div>
          </Section>}
        </>}
      </div>
    </div>
    <Client on={cfg.on} conc={cfg.conc} note={cfg.note} />
  </div>;
}
