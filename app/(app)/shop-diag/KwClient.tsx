'use client';
import { useEffect, useState } from 'react';
import { notify } from '@/components/Toast';
import type { KwTalk } from '@/lib/shopDiag';
import { sdKw } from './actions';
import KwCtxCard from '@/components/KwCtxCard';
import type { KwCtx } from '@/lib/kwContext';
const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); notify('복사했습니다', 'ok'); } catch { notify('복사 실패 — 문구를 펼쳐 직접 선택해서 복사해 주세요', 'bad'); } };

/** 키워드로 보기 — 상품 주소를 못 받은 업체용. 키워드 하나로 100위 안 업체별 문구를 만든다 */
export default function KwClient({ kw0, mall0 }: { kw0: string; mall0: string }) {
  const [kw, setKw] = useState(kw0); const [honor, setHonor] = useState('대표님'); const [q, setQ] = useState(mall0); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [res, setRes] = useState<{ keyword: string; fetched_at: string; total: number; common: string; rows: KwTalk[] } | null>(null); const [open, setOpen] = useState<string>(mall0); const [ctx, setCtx] = useState<KwCtx | null>(null);
  const run = async (k = kw) => { if (busy || !k.trim()) return; setBusy(true); setErr(''); try { const r = await sdKw({ keyword: k, honor }); if (!r.ok) { setErr(r.msg); return; } setRes(r.res); setCtx(r.ctx); notify(r.msg, 'ok'); } catch (e: any) { setErr('오류: ' + String(e?.message ?? e).slice(0, 100)); } finally { setBusy(false); } };
  useEffect(() => { if (kw0) run(kw0); /* 순위표에서 넘어온 경우 바로 조회 */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const nq = q.replace(/\s+/g, '').toLowerCase(); const rows = (res?.rows ?? []).filter(x => !nq || x.mall.replace(/\s+/g, '').toLowerCase().includes(nq));
  return <div className="card" style={{ display: 'grid', gap: 12 }}>
    <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}><b>키워드로 보기</b><span className="help">상품 주소를 못 받은 업체용 — 키워드 하나로 100위 안 업체마다 문구가 나옵니다 (가격비교 제외 · 업체별 가장 높은 순위 상품 기준)</span></div>
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
      <label style={{ flex: '1 1 220px' }}>키워드<input value={kw} onChange={e => setKw(e.target.value)} placeholder="복숭아" onKeyDown={e => { if (e.key === 'Enter') run(); }} /></label>
      <label style={{ flex: '0 1 140px' }}>호칭<input value={honor} onChange={e => setHonor(e.target.value)} /></label>
      <label style={{ flex: '1 1 180px' }}>스토어명으로 찾기<input value={q} onChange={e => setQ(e.target.value)} placeholder="스토어명 일부" /></label>
      <button type="button" className="btn" disabled={busy || !kw.trim()} onClick={() => run()}>{busy ? '조회 중…' : '보기'}</button>
    </div>
    <span className="help">24시간 안에 조회된 키워드는 저장된 결과를 씁니다 (새 조회 없음). 호칭을 바꾸면 「보기」를 다시 눌러 주세요</span>
    {err && <div style={{ color: '#B42318' }}>{err}</div>}
    {res?.common && <div style={{ display: 'grid', gap: 8, padding: 12, border: '1px solid var(--line, #EAECF0)', borderRadius: 10 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><b>키워드 공통 멘트</b><span className="help">‘{res.keyword}’ 어느 업체에나 그대로 보낼 수 있는 문구 (업체 숫자 없음)</span><button type="button" className="btn xs" style={{ marginLeft: 'auto' }} onClick={() => copy(res.common)}>멘트 복사</button></div>
      <pre style={{ whiteSpace: 'pre-wrap', margin: 0, fontFamily: 'inherit', fontSize: 13 }}>{res.common}</pre>
    </div>}
    {res && ctx && <KwCtxCard ctx={ctx} />}
    {res && <div style={{ display: 'grid', gap: 0 }}>
      <div className="cell-sub" style={{ paddingBottom: 6 }}>‘{res.keyword}’ · {new Date(res.fetched_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 조회 · 업체 {rows.length}곳{nq ? ` (전체 ${res.rows.length}곳 중)` : ''}</div>
      {rows.map(x => <div key={x.mall} style={{ borderTop: '1px solid var(--line, #EAECF0)', padding: '10px 0', display: 'grid', gap: 6 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <b className="num" style={{ minWidth: 44 }}>{x.rank}위</b><b>{x.mall}</b>
          {x.gaps.length ? <span style={{ color: '#B54708', fontWeight: 600 }}>부족: {x.gaps.join('·')}</span> : <span style={{ color: '#067647' }}>10위권 수준</span>}
          {x.count > 1 && <span className="cell-sub">같은 키워드에 {x.count}개</span>}
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
            <button type="button" className="btn ghost xs" onClick={() => setOpen(open === x.mall ? '' : x.mall)}>{open === x.mall ? '접기' : '문구 보기'}</button>
            <button type="button" className="btn xs" onClick={() => copy(x.talk)}>멘트 복사</button></span>
        </div>
        <a href={x.link} target="_blank" rel="noreferrer" className="cell-sub" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.title}</a>
        {open === x.mall && <pre style={{ whiteSpace: 'pre-wrap', margin: 0, padding: 12, background: 'var(--bg-soft, #F9FAFB)', borderRadius: 8, fontFamily: 'inherit', fontSize: 13 }}>{x.talk}</pre>}
      </div>)}
      {!rows.length && <div className="help">맞는 업체가 없습니다</div>}
    </div>}
  </div>;
}
