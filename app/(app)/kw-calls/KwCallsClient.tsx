'use client';
import { useEffect, useMemo, useState } from 'react';
import { notify } from '@/components/Toast';
import { dbFrom } from '../my-db/actions';
import { kwContacts, kwSetResult, kwRequest, kwRequests, kwCloseRequest, kwDeleteRequest, type KwCount, type Contact, type KwReq } from './actions';
const RESULTS = ['부재', '관심', '재연락', '거절', '계약'];
const COLOR: Record<string, string> = { 관심: '#067647', 계약: '#175CD3', 재연락: '#B54708', 거절: '#B42318', 부재: '#667085' };
export default function KwCallsClient({ me, keywords, err, reqs0, reqErr, initialKw }: { me: { id: string; boss: boolean }; keywords: KwCount[]; err: string; reqs0: { mine: KwReq[]; open: KwReq[] }; reqErr: string; initialKw?: string }) {
  const [reqs, setReqs] = useState(reqs0); const [rq, setRq] = useState(''); const [rbusy, setRbusy] = useState(false); const [sel, setSel] = useState<Set<number>>(new Set());
  const md = (t: string) => new Date(new Date(t).getTime() + 9 * 3600e3).toISOString().slice(5, 16).replace('T', ' ');
  const reloadReq = async () => { const r = await kwRequests(); if (r.ok) { setReqs({ mine: r.mine, open: r.open }); setSel(new Set()); } };
  const ask = async () => { if (!rq.trim() || rbusy) return; setRbusy(true); const r = await kwRequest(rq); setRbusy(false); notify(r.msg, r.ok && r.added.length ? 'ok' : 'bad'); if (r.ok) { if (r.added.length) setRq(''); reloadReq(); } };
  const closeSel = async (status: 'done' | 'rejected') => { const ids = [...sel]; if (!ids.length) return notify('먼저 요청을 체크해 주세요', 'bad'); setRbusy(true); const r = await kwCloseRequest(ids, status); setRbusy(false); notify(r.msg, r.ok ? 'ok' : 'bad'); if (r.ok) reloadReq(); };
  const del = async (ids: number[]) => { if (!ids.length) return notify('먼저 요청을 체크해 주세요', 'bad'); setRbusy(true); const r = await kwDeleteRequest(ids); setRbusy(false); notify(r.msg, r.ok ? 'ok' : 'bad'); if (r.ok) reloadReq(); };
  const openKws = Array.from(new Set(reqs.open.map(r => r.keyword)));
  const [q, setQ] = useState(''); const [kw, setKw] = useState(''); const [rows, setRows] = useState<Contact[]>([]); const [busy, setBusy] = useState(false);
  const [only010, setOnly010] = useState(true); const [onlyOpen, setOnlyOpen] = useState(false); const [memo, setMemo] = useState<Record<number, string>>({});
  const nk = (x: string) => x.replace(/\s+/g, '').toLowerCase();
  const myKw = useMemo(() => new Set(reqs.mine.filter(r => r.status === 'done').map(r => nk(r.keyword))), [reqs.mine]);
  const kws = useMemo(() => { const k = q.trim().replace(/\s/g, ''); const l = k ? keywords.filter(x => x.keyword.replace(/\s/g, '').includes(k)) : keywords; return [...l.filter(x => myKw.has(nk(x.keyword))), ...l.filter(x => !myKw.has(nk(x.keyword)))].slice(0, 300); }, [keywords, q, myKw]);   // 내가 요청한 키워드 먼저
  useEffect(() => { if (initialKw) load(initialKw); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const load = async (k: string) => { setKw(k); setBusy(true); const r = await kwContacts(k); setBusy(false); if (!r.ok) return notify(r.msg, 'bad'); setRows(r.rows); setMemo({}); };
  const is010 = (p: string) => /^01[016789]/.test(p.replace(/\D/g, ''));
  // 같은 전화번호는 한 줄로 묶는다 (한 업체가 스토어를 여러 개 가진 경우) — 대표 줄 = 내가 담당 > 결과 있는 것 > 내 요청 > 첫 줄
  type Row = Contact & { dups: Contact[] };
  const grouped: Row[] = (() => { const by = new Map<string, Contact[]>(); const order: string[] = []; const solo: { i: number; r: Row }[] = []; const first = new Map<string, number>();
    rows.forEach((r, i) => { const d = (r.phone || '').replace(/\D/g, ''); if (d.length < 8) { solo.push({ i, r: { ...r, dups: [] } }); return; } const g = by.get(d); if (g) g.push(r); else { by.set(d, [r]); order.push(d); first.set(d, i); } });
    const out = [...solo]; for (const d of order) { const g = by.get(d)!; const pri = g.find(x => x.claimed_by === me.id) ?? g.find(x => x.result) ?? g.find(x => x.reserved_by === me.id) ?? g[0]; out.push({ i: first.get(d)!, r: { ...pri, dups: g.filter(x => x !== pri) } }); }
    return out.sort((a, b) => a.i - b.i).map(x => x.r); })();
  const view = grouped.filter(r => (!only010 || is010(r.phone)) && (!onlyOpen || !r.result));
  const save = async (r: Contact & { dups?: Contact[] }, result: string) => {
    const take = !!r.claimed_by && r.claimed_by !== me.id && !me.boss;   // 다른 직원이 부재·거절로 남긴 업체를 이어받는 경우 — 메모는 새로 적는 것만
    const m = memo[r.id] ?? (take ? '' : r.memo); const x = await kwSetResult(r.id, result, m); notify(x.msg, x.ok ? 'ok' : 'bad'); if (!x.ok) return;
    const sibOk = new Set<number>(); for (const d of r.dups ?? []) { const y = await kwSetResult(d.id, result, m); if (y.ok) sibOk.add(d.id); }   // 같은 번호로 묶인 스토어에도 같은 결과를 남긴다 (남이 관리 중인 건은 건너뜀)
    setRows(rs => rs.map(y => sibOk.has(y.id) ? { ...y, result, memo: m, claimed_by: !result && !m ? null : me.id, claimed_name: !result && !m ? '' : '나' } : y.id !== r.id ? y : take ? { ...y, result, memo: m, claimed_by: me.id, claimed_name: '나', prev: [{ who: y.claimed_name, result: y.result, memo: y.memo, at: y.result_at ?? new Date().toISOString() }, ...(y.prev ?? [])] }
      : { ...y, result, memo: m, claimed_by: !result && !m ? null : y.claimed_by ?? me.id, claimed_name: !result && !m ? '' : y.claimed_name || '나' }));
  };
  const bz = (b: string) => { const d = (b ?? '').replace(/\D/g, ''); return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : b; };   // 사업자등록번호 000-00-00000
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); notify('복사됨', 'ok'); } catch { notify('복사 실패', 'bad'); } };
  return <div style={{ display: 'grid', gap: 16 }}>
    {me.boss && reqs.open.length > 0 && <div className="card" style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <b>직원 키워드 요청 <span style={{ color: '#B54708' }}>{openKws.length}개 대기</span></b>
        <button type="button" className="btn" onClick={() => copy(openKws.join(','))}>전체 복사 (콤마)</button>
        <button type="button" className="btn ghost" disabled={rbusy || !sel.size} onClick={() => closeSel('done')}>체크한 것 완료</button>
        <button type="button" className="btn ghost" disabled={rbusy || !sel.size} onClick={() => closeSel('rejected')} title="추출해도 업체가 안 나온 키워드">체크한 것 반려</button>
        <button type="button" className="btn ghost" disabled={rbusy || !sel.size} onClick={() => del([...sel])} title="잘못 넣은 요청 — 요청자에게 알림 없이 지웁니다" style={{ color: '#B42318' }}>체크한 것 삭제</button>
        <span className="help">복사해서 추출기에 붙여 넣고, 끝나면 CSV 를 「수동 발송 엑셀」에 올리면 자동으로 완료 처리됩니다</span>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{reqs.open.map(r => <label key={r.id} className="chip" style={{ display: 'inline-flex', gap: 5, alignItems: 'center', cursor: 'pointer' }} title={md(r.created_at)}>
        <input type="checkbox" checked={sel.has(r.id)} onChange={e => setSel(s => { const n = new Set(s); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} style={{ width: 'auto' }} />{r.keyword} <span style={{ color: 'var(--muted)' }}>{r.by}</span></label>)}</div>
    </div>}
  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(250px, 320px) minmax(0, 1fr)', gap: 16, alignItems: 'start' }}>
    <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
    <div className="card" style={{ display: 'grid', gap: 8 }}>
      <b>키워드 요청</b>
      <div className="help">리스트에 없는 키워드를 요청하면 추출해서 올려 드립니다. 올라오면 알림이 갑니다. 콤마로 여러 개 가능.</div>
      <div style={{ display: 'flex', gap: 6 }}><input value={rq} onChange={e => setRq(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') ask(); }} placeholder="예: 캠핑의자, 전기장판" style={{ flex: 1, minWidth: 0 }} /><button type="button" className="btn" disabled={rbusy || !rq.trim()} onClick={ask}>요청</button></div>
      {reqErr && <div style={{ color: '#B42318', fontSize: 13 }}>{reqErr}</div>}
      {reqs.mine.length > 0 && <div style={{ display: 'grid', gap: 3, maxHeight: 170, overflow: 'auto' }}>{reqs.mine.map(r => <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
        {r.status === 'done' ? <button type="button" onClick={() => load(r.keyword)} style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer', fontWeight: 700, color: 'inherit', fontSize: 13, textAlign: 'left' }}>{r.keyword}</button> : <span>{r.keyword}</span>}
        <span style={{ whiteSpace: 'nowrap', fontWeight: 700, color: r.status === 'done' ? '#067647' : r.status === 'rejected' ? '#B42318' : '#B54708' }}>{r.status === 'done' ? '올라옴' : r.status === 'rejected' ? '업체 없음' : '대기'}{r.status === 'open' && <button type="button" disabled={rbusy} onClick={() => del([r.id])} title="잘못 넣은 요청 지우기" style={{ border: 0, background: 'none', cursor: 'pointer', color: '#B42318', fontWeight: 800, marginLeft: 6, padding: 0 }}>✕</button>}</span></div>)}</div>}
    </div>
    <div className="card" style={{ display: 'grid', gap: 8 }}>
      <b>키워드 <span className="cell-sub" style={{ fontWeight: 400 }}>{keywords.length.toLocaleString()}개</span></b>
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="키워드 검색" />
      {err && <div style={{ color: '#B42318', fontSize: 13 }}>{err}</div>}
      <div style={{ display: 'grid', gap: 2, maxHeight: 640, overflowY: 'auto', overflowX: 'hidden', gridTemplateColumns: 'minmax(0, 1fr)' }}>
        {kws.map(k => <button key={k.keyword} type="button" onClick={() => load(k.keyword)} title={k.keyword} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '7px 9px', border: 0, borderRadius: 8, cursor: 'pointer', textAlign: 'left', width: '100%', minWidth: 0, background: k.keyword === kw ? 'var(--bg)' : 'transparent', fontWeight: k.keyword === kw ? 800 : 500, fontSize: 13.5 }}>
          <span style={{ flex: '1 1 0', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{myKw.has(nk(k.keyword)) && <span style={{ fontSize: 11, fontWeight: 800, color: '#fff', background: '#7A5AF8', borderRadius: 999, padding: '1px 7px', marginRight: 6 }}>내 요청</span>}{k.keyword}</span><span className="cell-sub" style={{ whiteSpace: 'nowrap', flex: '0 0 auto', color: k.open ? '#B54708' : undefined, fontWeight: k.open ? 700 : undefined }}>미연락 {k.open} / {k.n}</span></button>)}
        {!kws.length && !err && <div className="cell-sub" style={{ padding: 8 }}>{keywords.length ? '검색 결과 없음' : '아직 업체가 없습니다 — 총괄이 「수동 발송 엑셀」에서 추출기 CSV 를 올리면 쌓입니다'}</div>}
      </div>
    </div>
    </div>
    <div className="card" style={{ minWidth: 0 }}>
      {!kw ? <div className="cell-sub" style={{ padding: 24, textAlign: 'center' }}>왼쪽에서 키워드를 골라 주세요</div> : <>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
          <b style={{ fontSize: 16 }}>{kw}</b><span className="cell-sub">{busy ? '불러오는 중…' : `${view.length} / ${grouped.length}곳`}</span>
          <label style={{ display: 'flex', gap: 5, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={only010} onChange={e => setOnly010(e.target.checked)} style={{ width: 'auto' }} /> 010 번호만</label>
          <label style={{ display: 'flex', gap: 5, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} style={{ width: 'auto' }} /> 미연락만</label>
        </div>
        <div style={{ overflow: 'auto' }}><table><thead><tr><th>업체 · 사업자번호</th><th>대표자</th><th>전화</th><th>이메일</th><th style={{ minWidth: 250 }}>결과 · 메모</th><th>담당</th></tr></thead>
          <tbody>{view.map(r => { const rsvMine = r.reserved_by === me.id, rsvOther = !!r.reserved_by && !rsvMine; const take = !!r.claimed_by && r.claimed_by !== me.id && !me.boss && (['부재', '거절'].includes(r.result) || (['관심', '재연락'].includes(r.result) && (!r.result_at || Date.now() - new Date(r.result_at).getTime() > 7 * 86400e3))); const mine = me.boss || r.claimed_by === me.id || (!r.claimed_by && !rsvOther) || take; const prevLine = (p: { who: string; result: string; memo: string; at: string }, i: number) => <div key={i} className="cell-sub" style={{ fontSize: 12 }}>이전 · <b style={{ color: COLOR[p.result] ?? 'inherit' }}>{p.result || '-'}</b> · {p.who || '-'} {p.at ? ` · ${md(p.at).slice(0, 5)}` : ''}{p.memo ? ` · “${p.memo}”` : ''}</div>; return <tr key={r.id} style={{ opacity: r.result === '거절' ? .55 : 1, background: rsvMine ? 'rgba(122,90,248,.07)' : undefined }}>
            <td><div style={{ fontWeight: 700 }}>{rsvMine && <span style={{ fontSize: 11, fontWeight: 800, color: '#fff', background: '#7A5AF8', borderRadius: 999, padding: '1px 7px', marginRight: 6 }}>내 요청</span>}{rsvOther && <span title="요청한 직원에게 7일간 우선권이 있습니다" style={{ fontSize: 11, fontWeight: 700, color: '#667085', border: '1px solid #D0D5DD', borderRadius: 999, padding: '1px 7px', marginRight: 6 }}>{r.reserved_name || '다른 직원'} 요청</span>}{r.store_url ? <a href={r.store_url} target="_blank" rel="noreferrer">{r.store_name}</a> : r.store_name}</div><div className="cell-sub">{[r.company, r.address.split(' ').slice(0, 2).join(' ')].filter(Boolean).join(' · ')}</div>{r.dups.length > 0 && <div className="cell-sub" title={r.dups.map(d => d.store_name).join(', ')} style={{ color: '#7A5AF8' }}>같은 번호 {r.dups.length}곳 더: {r.dups.slice(0, 3).map(d => d.store_name).join(', ')}{r.dups.length > 3 ? ' …' : ''}</div>}{r.biz_no && <div className="cell-sub">사업자 <button type="button" onClick={() => copy(r.biz_no.replace(/\D/g, ''))} title="누르면 복사 (숫자만)" style={{ border: 0, background: 'none', cursor: 'pointer', padding: 0, fontSize: 12.5, color: 'inherit', fontWeight: 700 }}>{bz(r.biz_no)}</button></div>}</td>
            <td style={{ whiteSpace: 'nowrap' }}>{r.rep || '-'}</td>
            <td style={{ whiteSpace: 'nowrap' }}>{r.phone ? <button type="button" onClick={() => copy(r.phone)} title="누르면 복사" style={{ border: 0, background: 'none', cursor: 'pointer', padding: 0, fontWeight: 700, fontSize: 13.5 }}>{r.phone}</button> : '-'}</td>
            <td className="cell-sub">{r.email ? <button type="button" onClick={() => copy(r.email)} title="누르면 복사" style={{ border: 0, background: 'none', cursor: 'pointer', padding: 0, fontSize: 12.5, color: 'inherit' }}>{r.email}</button> : '-'}</td>
            <td>{mine ? <div style={{ display: 'grid', gap: 5 }}>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{RESULTS.map(x => <button key={x} type="button" onClick={() => save(r, !take && r.result === x ? '' : x)} style={{ padding: '3px 9px', fontSize: 12, borderRadius: 999, cursor: 'pointer', border: `1px solid ${!take && r.result === x ? COLOR[x] : 'var(--line, #D0D5DD)'}`, background: !take && r.result === x ? COLOR[x] : 'transparent', color: !take && r.result === x ? '#fff' : 'inherit', fontWeight: 700 }}>{x}</button>)}</div>
              {take ? <input value={memo[r.id] ?? ''} onChange={e => setMemo(m => ({ ...m, [r.id]: e.target.value }))} placeholder="메모 — 결과 버튼을 누르면 내 담당으로 저장" style={{ fontSize: 12.5 }} />
                : <input value={memo[r.id] ?? r.memo} onChange={e => setMemo(m => ({ ...m, [r.id]: e.target.value }))} onBlur={() => { if ((memo[r.id] ?? r.memo) !== r.memo) save(r, r.result); }} placeholder="메모 (칸을 벗어나면 저장)" style={{ fontSize: 12.5 }} />}
              {take && prevLine({ who: r.claimed_name, result: r.result, memo: r.memo, at: r.result_at ?? '' }, -1)}
              {(r.prev ?? []).map(prevLine)}
            </div> : <div>{(r.prev ?? []).length > 0 && <div style={{ marginBottom: 3 }}>{(r.prev ?? []).map(prevLine)}</div>}<b style={{ color: COLOR[r.result] ?? 'inherit' }}>{r.result || (rsvOther ? '요청자 우선' : '-')}</b><div className="cell-sub">{r.memo || (rsvOther && r.reserved_until ? `${md(r.reserved_until).slice(0, 5)} 이후 누구나 가능` : '')}</div></div>}</td>
            <td className="cell-sub" style={{ whiteSpace: 'nowrap' }}>{r.claimed_name || (r.reserved_by ? `${rsvMine ? '나' : r.reserved_name} (요청)` : '-')}{mine && <div style={{ marginTop: 4 }}><button type="button" className="btn ghost" title="이 업체를 「내 DB」에 담아 등급·다음 연락일로 관리" onClick={async () => { const x = await dbFrom('kw', r.id, kw); notify(x.msg, x.ok ? 'ok' : 'bad', 4000); }}>내 DB 담기</button></div>}</td></tr>; })}
            {!view.length && !busy && <tr><td colSpan={6} style={{ color: 'var(--muted)', textAlign: 'center', padding: 24 }}>조건에 맞는 업체가 없습니다 — 위 체크를 풀어 보세요</td></tr>}</tbody></table></div>
      </>}
    </div>
  </div>
  </div>;
}
