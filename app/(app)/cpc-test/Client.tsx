'use client';
import { useState } from 'react';
import { notify } from '@/components/Toast';
import { Section, Status, Empty } from '@/components/ui';
import { plTest } from './actions';
type R = Extract<Awaited<ReturnType<typeof plTest>>, { ok: true }>;
const KINDS = ['홈페이지', '블로그', '플레이스', '스토어'] as const;
const periodTone = (m: number | null) => m == null ? 'var(--mute, #98A2B3)' : m === 0 ? 'var(--ok-ink)' : m >= 37 ? 'var(--bad-ink)' : m >= 13 ? 'var(--wait-ink)' : 'var(--ink)';

export default function Client() {
  const [q, setQ] = useState(''); const [pages, setPages] = useState(7); const [busy, setBusy] = useState(false); const [r, setR] = useState<R | null>(null);
  const [kind, setKind] = useState(''); const [onlyNew, setOnlyNew] = useState(false); const [hideBig, setHideBig] = useState(true);
  const run = async () => {
    if (!q.trim() || busy) return; setBusy(true); const x = await plTest(q, pages); setBusy(false);
    if (!x.ok) return notify(x.msg, 'bad', 7000);
    setR(x); const bad = x.pages.find(p => p.blocked);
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
        <label style={{ fontSize: 13, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={onlyNew} onChange={e => setOnlyNew(e.target.checked)} />최근 시작만 (0~3개월)</label>
        <label style={{ fontSize: 13, display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={hideBig} onChange={e => setHideBig(e.target.checked)} />대형몰 빼기 ({(r?.ads ?? []).filter(a => a.big).length})</label>
      </div>}>
      {ads.length ? <div className="tbl-wrap"><table style={{ minWidth: 1000 }}><thead><tr><th>순위</th><th>업체명</th><th>랜딩</th><th>광고 제목 · 문구</th><th>광고집행기간</th><th>광고 ID</th></tr></thead>
        <tbody>{ads.map(a => <tr key={a.adId}>
          <td className="num" style={{ fontWeight: 700 }}>{a.rank}</td>
          <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{a.site}</td>
          <td style={{ whiteSpace: 'nowrap' }}><span className="chip">{a.kind}</span> <a href={a.url} target="_blank" rel="noreferrer" style={{ fontSize: 12.5 }}>{a.host}</a></td>
          <td style={{ minWidth: 260 }}><div style={{ fontWeight: 600 }}>{a.title}</div><div className="muted" style={{ fontSize: 12.5 }}>{a.desc}</div></td>
          <td style={{ whiteSpace: 'nowrap', fontWeight: 600, color: periodTone(a.months) }}>{a.period || '표시 없음'}</td>
          <td className="muted" style={{ fontSize: 11.5 }}>{a.adId.replace(/^nad-/, '')}</td>
        </tr>)}</tbody></table></div> : <Empty>조건에 맞는 광고주가 없습니다</Empty>}
    </Section>}
  </>;
}
