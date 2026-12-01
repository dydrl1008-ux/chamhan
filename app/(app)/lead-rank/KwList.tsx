'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
export type Kw = { keyword: string; active: boolean; state: 'done' | 'wait' | 'fail' | 'off'; drops: number; prio: number; last: string; err: string; malls: number; phone: number; open: number };
const DOT: Record<Kw['state'], string> = { done: '#12B76A', wait: '#D0D5DD', fail: '#F04438', off: '#98A2B3' };
const LABEL: Record<Kw['state'], string> = { done: '오늘 조회됨', wait: '대기', fail: '실패', off: '꺼짐' };

/** 왼쪽 키워드 목록 — 검색·거르기·정렬, 누르면 오른쪽에 그 키워드 순위표 */
export default function KwList({ rows, sel }: { rows: Kw[]; sel: string }) {
  const [q, setQ] = useState(''); const [f, setF] = useState<'all' | 'drop' | 'open' | 'low' | 'done' | 'wait' | 'fail'>('all'); const [show, setShow] = useState(200);
  const low = (r: Kw) => r.malls >= 10 && r.phone / r.malls < 0.3;
  const cnt = useMemo(() => ({ all: rows.length, drop: rows.filter(r => r.drops > 0).length, open: rows.filter(r => r.open > 0).length, low: rows.filter(low).length, done: rows.filter(r => r.state === 'done').length, wait: rows.filter(r => r.state === 'wait').length, fail: rows.filter(r => r.state === 'fail').length }), [rows]);
  const view = useMemo(() => { const s = q.trim().toLowerCase();
    return rows.filter(r => (!s || r.keyword.toLowerCase().includes(s)) && (f === 'all' || (f === 'drop' ? r.drops > 0 : f === 'open' ? r.open > 0 : f === 'low' ? low(r) : r.state === f)))
      .sort((a, b) => f === 'low' ? (b.malls - b.phone) - (a.malls - a.phone) : f === 'open' ? b.open - a.open || b.drops - a.drops : b.drops - a.drops || b.prio - a.prio || a.keyword.localeCompare(b.keyword, 'ko')); }, [rows, q, f]);
  const tab = (k: typeof f, label: string) => <button key={k} type="button" onClick={() => { setF(k); setShow(200); }} className={`btn xs ${f === k ? '' : 'ghost'}`}>{label} <b style={{ marginLeft: 3 }}>{cnt[k].toLocaleString()}</b></button>;
  return <div className="card" style={{ padding: 0, position: 'sticky', top: 12 }}>
    <div style={{ padding: 12, display: 'grid', gap: 8, borderBottom: '1px solid var(--line)' }}>
      <input value={q} onChange={e => { setQ(e.target.value); setShow(200); }} placeholder="키워드 검색" style={{ width: '100%' }} />
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{tab('all', '전체')}{tab('drop', '하락')}{tab('open', '미연락 남음')}{tab('low', '전화 부족')}{tab('done', '완료')}{tab('wait', '대기')}{tab('fail', '실패')}</div>
    </div>
    <div style={{ maxHeight: 'calc(100vh - 220px)', overflow: 'auto' }}>
      {view.slice(0, show).map(r => <Link key={r.keyword} href={`/lead-rank?kw=${encodeURIComponent(r.keyword)}`} scroll={false} title={r.state === 'fail' ? r.err : LABEL[r.state]}
        style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderBottom: '1px solid var(--line)', textDecoration: 'none', color: 'inherit', background: r.keyword === sel ? '#EEF4FF' : undefined, borderLeft: r.keyword === sel ? '3px solid #3B5BDB' : '3px solid transparent' }}>
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: DOT[r.state], flex: 'none' }} />
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: r.keyword === sel ? 800 : 500, fontSize: 13.5 }}>{r.keyword}</span>
        {r.malls > 0 && <span className="num" title="전화 있는 몰 / 몰 (가격비교 제외)" style={{ fontSize: 11.5, fontWeight: 700, color: low(r) ? '#B42318' : '#667085' }}>☎{r.phone}/{r.malls}</span>}
        {r.drops > 0 && <span className="num" style={{ fontSize: 12, fontWeight: 800, color: '#B42318', background: '#FEE4E2', borderRadius: 999, padding: '1px 8px' }}>▼{r.drops}</span>}
        {r.drops > 0 && <span className="num" title="오늘 하락 업체 중 전화가 있고 아직 아무도 결과를 남기거나 가져가지 않은 곳" style={{ fontSize: 11.5, fontWeight: r.open > 0 ? 800 : 500, color: r.open > 0 ? '#B54708' : '#98A2B3', flex: 'none' }}>미연락 {r.open}</span>}
      </Link>)}
      {view.length > show && <button type="button" className="btn ghost" style={{ width: '100%', borderRadius: 0 }} onClick={() => setShow(s => s + 300)}>더 보기 ({(view.length - show).toLocaleString()}개 남음)</button>}
      {!view.length && <div style={{ padding: 20, color: 'var(--muted)', textAlign: 'center', fontSize: 13 }}>해당하는 키워드가 없습니다</div>}
    </div>
  </div>;
}
