'use client';
import { useState } from 'react';
import { notify } from '@/components/Toast';
import { Section, Status, Empty } from '@/components/ui';
import { plTest, plContacts, plDbMatch, plFtc, plBlockList, plBlockSet } from './actions';
import type { SiteContact } from '@/lib/siteContact';
type R = Extract<Awaited<ReturnType<typeof plTest>>, { ok: true }>;
const KINDS = ['홈페이지', '블로그', '플레이스', '스토어'] as const;
const periodTone = (m: number | null) => m == null ? 'var(--mute, #98A2B3)' : m === 0 ? 'var(--ok-ink)' : m >= 37 ? 'var(--bad-ink)' : m >= 13 ? 'var(--wait-ink)' : 'var(--ink)';

export default function Client() {
  const [q, setQ] = useState(''); const [pages, setPages] = useState(7); const [busy, setBusy] = useState(false); const [r, setR] = useState<R | null>(null);
  const [kind, setKind] = useState(''); const [onlyNew, setOnlyNew] = useState(false); const [hideBig, setHideBig] = useState(true);
  const [ct, setCt] = useState<Record<string, SiteContact>>({}); const [ctBusy, setCtBusy] = useState(''); 
  const [blk, setBlk] = useState<Record<string, { reason: string; at: string }>>({});
  const toggleBlock = async (a: R['ads'][number], on: boolean) => {
    const c = ct[a.adId];
    if (on && !confirm(`${a.site} — 메일 수신 거부로 표시할까요?\n(이 업체는 메일 발송 대상에서 빠집니다${c?.email ? ' · ' + c.email + ' 는 공용 수신거부 목록에도 들어갑니다' : ''})`)) return;
    const x = await plBlockSet({ url: a.url, site: a.site, email: c?.email, phone: c?.phones?.[0] }, on); if (!x.ok) return notify(x.msg, 'bad', 7000);
    setBlk(prev => { const n = { ...prev }; if (on) n[a.url] = { reason: '전화로 메일 수신 거부', at: new Date().toISOString() }; else delete n[a.url]; return n; });
    notify(on ? `${a.site} 메일 수신 거부 표시` : `${a.site} 수신 거부 해제`, 'ok', 4000);
  };
  const findContacts = async () => {   // 1) 홈페이지 하단 사업자정보 (대형몰 제외, 8곳씩) → 2) 아직 없는 곳은 우리 DB에서 업체명으로
    if (ctBusy || !r) return;
    const acc: Record<string, SiteContact> = { ...ct };
    const todo = r.ads.filter(a => a.kind === '홈페이지' && !a.big && !acc[a.adId]);
    let found = 0;
    for (let i = 0; i < todo.length; i += 8) {
      const part = todo.slice(i, i + 8); setCtBusy(`홈페이지 ${Math.min(i + 8, todo.length)} / ${todo.length}`);
      const x = await plContacts(part.map(a => a.url)); if (!x.ok) { notify(x.msg, 'bad', 7000); break; }
      x.list.forEach((c, k) => { acc[part[k].adId] = c; if (c.ok) found++; }); setCt({ ...acc });
    }
    // 2단계: 공정위 파일 — 못 읽은 홈페이지·스토어는 도메인으로, 사업자번호만 있고 전화 없는 곳은 사업자번호로
    setCtBusy('공정위 데이터'); let ftcFound = 0;
    {
      const needUrl = r.ads.filter(a => !a.big && !acc[a.adId]?.ok);
      const needBiz = r.ads.filter(a => !a.big && acc[a.adId]?.ok && acc[a.adId].biz && !acc[a.adId].phones.length);
      const z = await plFtc(needUrl.map(a => a.url), needBiz.map(a => acc[a.adId].biz));
      if (!z.ok) notify(z.msg, 'bad', 7000);
      else {
        needUrl.forEach(a => { const v = z.byUrl[a.url]; if (!v || !(v.phone || v.email || v.brno)) return; ftcFound++;
          acc[a.adId] = { url: a.url, ok: true, phones: v.phone ? [v.phone] : [], mobile: '', email: v.email, biz: v.brno.replace(/^(\d{3})(\d{2})(\d{5})$/, '$1-$2-$3'), company: v.company, ceo: v.ceo, tongsin: v.mll_no, from: '공정위 데이터 (도메인)' + (v.phone ? '' : ' · 전화는 가려져 있음'), tried: 0 }; });
        needBiz.forEach(a => { const c = acc[a.adId]; const v = z.byBrno[c.biz.replace(/\D/g, '')]; if (!v?.phone && !v?.email) return; ftcFound++;
          acc[a.adId] = { ...c, phones: v.phone ? [v.phone] : c.phones, email: c.email || v.email, from: c.from + ' + 공정위 데이터 (사업자번호)' }; });
      }
      setCt({ ...acc });
    }
    setCtBusy('우리 DB 매칭');
    const rest = r.ads.filter(a => !a.big && !(acc[a.adId]?.ok && acc[a.adId].phones.length)); let dbFound = 0;
    if (rest.length) {
      const y = await plDbMatch([...new Set(rest.map(a => a.site))]);
      if (!y.ok) notify(y.msg, 'bad', 7000);
      else rest.forEach(a => { const v = y.found[a.site]; if (!v) return; dbFound++;
        const c = acc[a.adId]; acc[a.adId] = c?.ok ? { ...c, phones: v.phone ? [v.phone, ...c.phones] : c.phones, email: c.email || v.email, from: `${c.from} + 우리 DB · ${v.src}` }
          : { url: a.url, ok: true, phones: v.phone ? [v.phone] : [], mobile: v.phone?.startsWith('010') ? v.phone : '', email: v.email, biz: v.biz, company: '', ceo: '', tongsin: '', from: `우리 DB · ${v.src}`, tried: 0 }; });
      setCt({ ...acc });
    }
    setCtBusy(''); notify(`홈페이지 ${todo.length}곳 중 ${found}곳 · 공정위 데이터 ${ftcFound}곳 · 우리 DB ${dbFound}곳 더 찾음`, 'ok', 8000);
  };
  const run = async () => {
    if (!q.trim() || busy) return; setBusy(true); const x = await plTest(q, pages); setBusy(false);
    if (!x.ok) return notify(x.msg, 'bad', 7000);
    setR(x); setCt({}); setBlk({}); plBlockList(x.ads.map(a => a.url)).then(b => { if (b.ok) setBlk(b.map); else notify(b.msg, 'bad', 7000); }); const bad = x.pages.find(p => p.blocked);
    notify(bad ? `${bad.page}페이지에서 막힘: ${bad.blocked}` : `광고주 ${x.ads.length}개 · ${x.pages.length}페이지`, bad && !x.ads.length ? 'bad' : 'ok', 6000);
  };
  const ads = (r?.ads ?? []).filter(a => (!kind || a.kind === kind) && (!onlyNew || a.months === 0) && (!hideBig || !a.big));
  const cnt = (k: string) => (r?.ads ?? []).filter(a => a.kind === k).length;
  const blocked = r?.pages.find(p => p.blocked);
  return <>
    <div className="card" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', padding: '12px 14px' }}>
      <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') run(); }} placeholder="키워드 (예: 재가센터)" style={{ flex: '1 1 260px' }} />
      <select value={pages} onChange={e => setPages(Number(e.target.value))}>{[1, 2, 3, 5, 7, 10].map(n => <option key={n} value={n}>최대 {n}페이지</option>)}</select>
      <button className="btn" onClick={run} disabled={busy || !q.trim()}>{busy ? '읽는 중…' : '광고주 가져오기'}</button>
      <a className="btn ghost sm" href="/cpc-test/ftc">공정위 파일 올리기</a>
    </div>

    {r && <Section title="서버 접속 결과" sub={`${new Date(r.at).toLocaleTimeString('ko-KR')} · 총 ${(r.ms / 1000).toFixed(1)}초`}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        {blocked && !r.ads.length ? <Status kind="bad">서버에서 막힘</Status> : blocked ? <Status kind="wait">일부 페이지 막힘</Status> : <Status kind="ok">서버 접속 성공</Status>}
        <span className="muted">{blocked ? blocked.blocked : '네이버가 정상 화면을 돌려줌'}</span>
      </div>
      <div className="tbl-wrap"><table><thead><tr><th>페이지</th><th>응답</th><th>크기</th><th>광고주</th><th>시간</th><th>상태</th></tr></thead>
        <tbody>{r.pages.map(p => <tr key={p.page}><td>{p.page}</td><td className="num">{p.status || '-'}</td><td className="num">{(p.bytes / 1024).toFixed(0)}KB</td><td className="num">{p.n}</td><td className="num">{(p.ms / 1000).toFixed(1)}초</td>
          <td>{p.blocked ? <span style={{ color: 'var(--bad-ink)' }}>{p.blocked}</span> : p.n ? '정상' : p.raw ? <>
            <div>광고주를 못 읽음 — 받은 화면 속 흔적: {Object.entries(p.probe ?? {}).map(([k, v]) => `${k} ${v}`).join(' · ')}</div>
            <button className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => { const b = new Blob([p.raw!], { type: 'text/html' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `powerlink_${q.trim()}_p${p.page}.html`; a.click(); }}>서버가 받은 원본 HTML 내려받기</button>
          </> : '광고 없음(마지막 페이지)'}</td></tr>)}</tbody></table></div>
    </Section>}

    {r && r.ads.length > 0 && <Section title={`'${q.trim()}' 파워링크 광고주 ${r.ads.length}개`} sub="광고집행기간은 네이버 표시 그대로 · 0~3개월 = 최근 광고 시작"
      right={<div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className={'btn sm' + (kind ? ' ghost' : '')} onClick={() => setKind('')}>전체</button>
        {KINDS.filter(k => cnt(k)).map(k => <button key={k} className={'btn sm' + (kind === k ? '' : ' ghost')} onClick={() => setKind(k)}>{k} {cnt(k)}</button>)}
        {Object.keys(ct).length > 0 && !ctBusy && <button className="btn ghost sm" onClick={() => {   // 연락처 못 찾은 곳 → N스토어 DB추출기·수동 확인용
          const miss = (r?.ads ?? []).filter(a => !a.big && !ct[a.adId]?.ok);
          const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
          const csv = '\uFEFF' + ['키워드,순위,업체명,랜딩,주소,광고집행기간', ...miss.map(a => [q.trim(), a.rank, a.site, a.kind, a.url, a.period].map(v => esc(String(v))).join(','))].join('\n');
          const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); el.download = `연락처없음_${q.trim()}.csv`; el.click();
        }}>연락처 없는 곳 CSV ({(r?.ads ?? []).filter(a => !a.big && !ct[a.adId]?.ok).length})</button>}
        <button className="btn sm" onClick={findContacts} disabled={!!ctBusy}>{ctBusy ? `연락처 찾는 중 ${ctBusy}` : '연락처 찾기'}</button>
        <label style={{ fontSize: 13, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={onlyNew} onChange={e => setOnlyNew(e.target.checked)} />최근 시작만 (0~3개월)</label>
        <label style={{ fontSize: 13, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={hideBig} onChange={e => setHideBig(e.target.checked)} />대형몰 빼기 ({(r?.ads ?? []).filter(a => a.big).length})</label>
      </div>}>
      {ads.length ? <div className="tbl-wrap"><table style={{ minWidth: 1300 }}><thead><tr><th>순위</th><th>업체명</th><th>랜딩</th><th>광고 제목 · 문구</th><th>광고집행기간</th><th>연락처</th><th>메일</th><th>광고 ID</th></tr></thead>
        <tbody>{ads.map(a => <tr key={a.adId} style={blk[a.url] ? { opacity: .55 } : undefined}>
          <td className="num" style={{ fontWeight: 700 }}>{a.rank}</td>
          <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{a.site}</td>
          <td style={{ whiteSpace: 'nowrap' }}><span className="chip">{a.kind}</span> <a href={a.url} target="_blank" rel="noreferrer" style={{ fontSize: 12.5 }}>{a.host}</a></td>
          <td style={{ minWidth: 260 }}><div style={{ fontWeight: 600 }}>{a.title}</div><div className="muted" style={{ fontSize: 12.5 }}>{a.desc}</div></td>
          <td style={{ whiteSpace: 'nowrap', fontWeight: 600, color: periodTone(a.months) }}>{a.period || '표시 없음'}</td>
          <td style={{ minWidth: 220, fontSize: 12.5 }}>{(() => { const c = ct[a.adId]; if (!c) return <span className="muted">-</span>;
            if (!c.ok) return <span style={{ color: 'var(--bad-ink)' }}>{c.err} · 우리 DB에도 없음</span>;
            return <div style={{ lineHeight: 1.55 }}>
              {c.phones.length > 0 && <div style={{ fontWeight: 700 }}>{c.phones.join(' · ')}</div>}
              {c.email && <div>{c.email}</div>}
              <div className="muted">{[c.company, c.ceo && `대표 ${c.ceo}`, c.biz && `사업자 ${c.biz}`].filter(Boolean).join(' · ')}</div>
              <div className="muted" style={{ fontSize: 11 }}>{c.from}</div></div>; })()}</td>
          <td style={{ whiteSpace: 'nowrap', fontSize: 12.5 }}><label style={{ display: 'flex', gap: 4, alignItems: 'center', color: blk[a.url] ? 'var(--bad-ink)' : undefined, fontWeight: blk[a.url] ? 700 : 400 }}>
            <input type="checkbox" checked={!!blk[a.url]} onChange={e => toggleBlock(a, e.target.checked)} />수신 거부</label>
            {blk[a.url] && <div className="muted" style={{ fontSize: 11 }}>{new Date(blk[a.url].at).toLocaleDateString('ko-KR')}</div>}</td>
          <td className="muted" style={{ fontSize: 11.5 }}>{a.adId.replace(/^nad-/, '')}</td>
        </tr>)}</tbody></table></div> : <Empty>조건에 맞는 광고주가 없습니다</Empty>}
    </Section>}
  </>;
}
