'use client';
import { useSafeTransition } from '@/lib/useSafeTransition';
import { useEffect } from 'react';
import { dbFrom } from '../my-db/actions';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { notify } from '@/components/Toast';
import { setResult, makeTrackLink, undoResult, setNext, registerWatchFromLead } from './actions';
import { quickLeadLink } from '../proposals/actions';
import { nscSearch } from '../secret-index/actions';
import { nameQuery, type LeadIndex } from '@/lib/leadIndex';

export type Lead = { id: number; store_name: string; store_url: string; product_url?: string; keyword: string; category: string; phone: string; score: number; score_why: string; status: string; note: string; contact_round?: number; rank_now?: number | null; rank_prev?: number | null; next_contact_on?: string | null; email?: string; email_via?: string };
export type Hist = { round: number; status: string; note: string; at: string; who: string };
/** 01012345678 → 010-1234-5678, 0212345678 → 02-1234-5678 */
const fmtPhone = (p: string) => { const d = (p ?? '').replace(/\D/g, ''); if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`; if (d.length === 10) return d.startsWith('02') ? `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6)}` : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`; if (d.length === 9 && d.startsWith('02')) return `${d.slice(0, 2)}-${d.slice(2, 5)}-${d.slice(5)}`; return p; };
const ST: Record<string, string> = { called: '부재·연결 안 됨', interested: '관심', rejected: '거절', won: '계약', excluded: '제외' };
export type Prop = { code: string; lead_id: number | null; title: string; views: number; last_view_at: string | null };

const BTN: [string, string][] = [['called', '부재·연결 안 됨'], ['interested', '관심'], ['won', '계약'], ['rejected', '거절'], ['excluded', '대상 아님']];
const kst = (s: string | null) => s ? new Date(s).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '';

export type Patch = Partial<Pick<Lead, 'status' | 'note' | 'next_contact_on' | 'contact_round'>>;
type SaveState = { st: 'saving' | 'ok' | 'fail'; msg?: string; retry?: () => void };

export default function CallsClient({ rows, props, origin, history = {}, indexes = {}, onPatch }: { rows: Lead[]; props: Prop[]; origin: string; history?: Record<number, Hist[]>; indexes?: Record<number, LeadIndex>; onPatch?: (id: number, patch: Patch) => void }) {
  const [shown, setShown] = useState(100);   // 1,000곳 넘게 배분되면 한꺼번에 그리다 브라우저가 멈춤 → 100곳씩
  const r = useRouter(); const [busy, start] = useSafeTransition();
  // 결과 기록: 화면 먼저 바꾸고(낙관적) 저장은 뒤에서. 줄 단위 상태 · 실패 시 자동 재시도 3회 · 그래도 실패면 "재시도" 버튼
  const [sv, setSv] = useState<Record<number, SaveState>>({});
  const [local, setLocal] = useState<Record<number, Patch>>({});
  const [histL, setHistL] = useState<Record<number, Hist[]>>({});   // 방금 기록한 콜 이력 — 새로고침 없이 차수 칸에 바로
  const H = (id: number) => [...(histL[id] ?? []), ...(history[id] ?? [])];
  const L = (l: Lead): Lead => ({ ...l, ...(local[l.id] ?? {}) });
  // 콜백(지난 날 기록이 있는 업체를 다시 거는 경우) — 메모 칸을 비워 두고 새로 적게 한다. 지난 메모는 차수 칸 이력에 남아 있다
  const kd = (s?: string) => s ? new Date(new Date(s).getTime() + 9 * 3600e3).toISOString().slice(0, 10) : '';
  const isCb = (l: Lead) => { if ((histL[l.id] ?? []).length) return false; const h0 = (history[l.id] ?? [])[0]; return (l.contact_round ?? 0) > 0 && !!h0 && kd(h0.at) !== kd(new Date().toISOString()); };
  const apply = (id: number, patch: Patch) => { setLocal(s => ({ ...s, [id]: { ...(s[id] ?? {}), ...patch } })); onPatch?.(id, patch); };
  const persist = (id: number, run: () => Promise<{ ok: boolean; msg: string }>, okMsg?: string) => {
    const attempt = async (n: number): Promise<void> => {
      setSv(s => ({ ...s, [id]: { st: 'saving' } }));
      let res: { ok: boolean; msg: string };
      try { res = await run(); } catch (e: any) { res = { ok: false, msg: e?.message ?? '네트워크 오류' }; }
      if (res.ok) { setSv(s => ({ ...s, [id]: { st: 'ok', msg: okMsg ?? res.msg } })); setTimeout(() => setSv(s => (s[id]?.st === 'ok' ? { ...s, [id]: undefined as any } : s)), 2500); return; }
      if (n < 3 && !/잘못된|권한|로그인/.test(res.msg)) { await new Promise(x => setTimeout(x, [800, 2500, 6000][n])); return attempt(n + 1); }
      setSv(s => ({ ...s, [id]: { st: 'fail', msg: res.msg, retry: () => attempt(0) } }));
      notify(`저장 실패: ${res.msg} — 줄 옆 「재시도」 누르세요`, 'bad', 6000);
    };
    attempt(0);
  };
  const record = (l: Lead, k: string, next?: string | null) => {
    const prev = L(l); const nx = k === 'interested' ? (next === null ? null : next ?? nextD[l.id] ?? prev.next_contact_on ?? plusDays(3)) : null; const nt = note[l.id] ?? (isCb(l) ? '' : prev.note);
    const round = prev.status === 'assigned' || isCb(l) ? (prev.contact_round ?? 0) + 1 : (prev.contact_round ?? 1);
    apply(l.id, { status: k, next_contact_on: nx, contact_round: round, note: nt });
    setHistL(h => { const rest = (h[l.id] ?? []).filter(x => x.round !== round); return { ...h, [l.id]: [{ round, status: k, note: nt ?? '', at: new Date().toISOString(), who: '나' }, ...rest] }; });
    persist(l.id, () => setResult(l.id, k, nt, nx), k === 'interested' && nx ? `관심 · ${nx.slice(5).replace('-', '/')} 아침 리스트에 다시 뜸` : k === 'interested' ? '관심 저장 (다음 연락일 없음)' : '기록됨');
  };
  // 버튼 눌러도 화면이 위아래로 튀지 않게: 누른 시점 스크롤 위치를 기억했다가 재렌더 뒤 복원
  // 버튼을 누른 '행'이 화면의 같은 자리에 있도록 재렌더 뒤 보정한다 (스크롤 숫자가 아니라 행 기준 → 위쪽 높이가 바뀌어도 안 튐)
  const anchorRef = { id: 0, top: 0 };
  const keepRow = (id: number) => { const el = document.getElementById('lead-' + id); anchorRef.id = id; anchorRef.top = el ? el.getBoundingClientRect().top : -1; const fix = () => { if (anchorRef.top < 0) return; const e2 = document.getElementById('lead-' + anchorRef.id); if (!e2) return; const d = e2.getBoundingClientRect().top - anchorRef.top; if (Math.abs(d) > 1) window.scrollBy({ top: d }); }; requestAnimationFrame(fix); [60, 250, 600, 1200].forEach(t => setTimeout(fix, t)); };
  const keepY = keepRow;   // 하위 호환
  useEffect(() => { try { window.history.scrollRestoration = 'manual'; } catch {} }, []);
  const [note, setNote] = useState<Record<number, string>>({}); const [nextD, setNextD] = useState<Record<number, string>>({}); const [askNext, setAskNext] = useState<number | null>(null);
  const [won, setWon] = useState<{ id: number; group: string; url: string; keywords: string; start: string; end: string } | null>(null);   // 계약 후 순위 체크 등록 폼
  const todayS = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); const plusDays = (d: number) => new Date(Date.now() + 9 * 3600e3 + d * 864e5).toISOString().slice(0, 10); const [url, setUrl] = useState<Record<number, string>>({}); const [linkFor, setLinkFor] = useState<number | null>(null);
  const byLead: Record<number, Prop[]> = {}; props.forEach(p => { if (p.lead_id) (byLead[p.lead_id] ??= []).push(p); });
  const copyLink = async (code: string) => { await navigator.clipboard.writeText(`${origin}/p/${code}`); notify('추적 링크 복사됨 — 고객에게 이 링크로 보내세요'); };

  return (
    <div className="tbl-wrap"><table>
      <thead><tr><th style={{ width: 36 }}>#</th><th>업체</th><th>연락처</th><th>왜 이 업체?</th><th>상품 지수</th><th>차수 · 지난 콜</th><th>결과 기록</th></tr></thead>
      <tbody>{rows.slice(0, shown).map((l0, idx) => { const l = L(l0);
        const ps = byLead[l.id] ?? []; const seen = ps.reduce((a, p) => a + p.views, 0);
        const due = !!l.next_contact_on && l.next_contact_on <= todayS;
        return <tr key={l.id} id={'lead-' + l.id} style={{ verticalAlign: 'top', background: due ? 'var(--accent-soft)' : seen ? 'var(--wait-soft)' : undefined }}>
          <td className="num" style={{ color: 'var(--muted)' }}>{idx + 1}</td>
          <td style={{ minWidth: 190 }}>
            {due && <div style={{ fontWeight: 800, color: 'var(--accent)', fontSize: 12, marginBottom: 2 }}>📅 오늘 약속 팔로업</div>}
            <div className="cell-main">{(l.product_url || l.store_url) ? <a href={(l.product_url || l.store_url).startsWith('http') ? (l.product_url || l.store_url) : `https://${l.product_url || l.store_url}`} target="_blank" rel="noreferrer">{l.store_name}</a> : l.store_name}</div>
            <div className="cell-sub">{[l.keyword, l.category].filter(Boolean).join(' · ')}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 4, fontSize: 12 }}>{l.product_url && <a href={l.product_url} target="_blank" rel="noreferrer">상품 열기 →</a>}{l.keyword && <a href={`https://search.shopping.naver.com/search/all?query=${encodeURIComponent(l.keyword)}`} target="_blank" rel="noreferrer">‘{l.keyword}’ 검색 결과 →</a>}</div>
            {seen > 0 && <div style={{ fontWeight: 700, color: 'var(--wait-ink)', fontSize: 13, marginTop: 4 }}>🔥 제안서 {seen}회 열람 {kst(ps[0].last_view_at)}</div>}
          </td>
          <td style={{ minWidth: 130, whiteSpace: 'nowrap' }}>{l.phone ? <a href={`tel:${l.phone.replace(/\D/g, '')}`} className="num" style={{ fontSize: 15 }}>{fmtPhone(l.phone)}</a> : <span className="muted">-</span>}{l.email && <div><button type="button" onClick={async () => { try { await navigator.clipboard.writeText(l.email!); notify('메일 주소 복사됨', 'ok'); } catch { notify('복사 실패', 'bad'); } }} title="누르면 복사" className="cell-sub" style={{ border: 0, background: 'none', cursor: 'pointer', padding: 0, marginTop: 3, fontSize: 12.5, whiteSpace: 'normal', wordBreak: 'break-all', textAlign: 'left' }}>{l.email}</button>{l.email_via === '전화' && <span className="cell-sub" title="상품이 아니라 전화번호가 같은 업체의 메일입니다 — 보내기 전에 업체가 맞는지 확인하세요" style={{ display: 'block', fontSize: 11, color: 'var(--wait-ink)' }}>전화번호 일치 · 확인 필요</span>}</div>}</td>
          <td style={{ minWidth: 200 }}>{l.rank_now != null && l.rank_prev != null && <div className="num" style={{ fontWeight: 800, fontSize: 15, color: l.rank_now > l.rank_prev ? 'var(--bad-ink)' : 'var(--ok-ink)' }}>{l.rank_prev}위 → {l.rank_now >= 120 ? `${l.rank_now - 1}위 밖` : l.rank_now === 101 ? '100위 밖' : `${l.rank_now}위`}</div>}<div className="cell-sub">{l.score_why || '-'}</div><div className="cell-sub" title="광고 집행 30 · 순위 하락 25 · 리뷰 많은데 40위 밖 20 · 개설 6개월 이내 15 · 전화 있음 10 — 높을수록 먼저 배분">우선순위 {l.score}</div></td>
          <td style={{ minWidth: 170 }}>{(() => { const x = indexes[l.id]; if (!x) { const qn = nameQuery(l.category || '') || l.keyword; return <button type="button" className="btn ghost xs" disabled={busy || !qn} title={`‘${qn}’ 로 시크릿 지수 조회 (상품명 검색이라 100위 밖도 잡힘 · 하루 한도 차감 · 24시간 캐시)`} onClick={() => start(async () => { const r2 = await nscSearch(qn); notify(r2.ok ? `‘${qn}’ 지수 ${r2.msg}` : r2.msg, r2.ok ? 'ok' : 'bad'); if (r2.ok) { keepRow(l.id); r.refresh(); } })}>지수 조회</button>; }
            const S = ({ k, v }: { k: string; v: number }) => <span style={{ display: 'inline-block', marginRight: 6 }}><span className="cell-sub" style={{ display: 'inline' }}>{k}</span> <b className="num">{v}</b></span>;
            const byKw = x.by === 'keyword';
            return <div style={{ fontSize: 13 }}>{x.total != null && <div><span className="cell-sub" style={{ display: 'inline' }}>종합</span> <b className="num" style={{ fontSize: 15 }}>{x.total}</b>{byKw && x.rank ? <span className="cell-sub" style={{ display: 'inline', marginLeft: 6 }}>‘{l.keyword}’ 지수 {x.rank}위</span> : null}</div>}<div><S k="클릭" v={x.hit} /><S k="판매" v={x.sale} /></div><div><S k="적합" v={x.quality} /><S k="리뷰" v={x.review} /><span className="cell-sub" style={{ display: 'inline' }}>({x.reviewCount.toLocaleString()}개)</span></div>{byKw && x.diag && !/^\d+위$/.test(x.diag) && <div className="cell-sub">{x.diag}</div>}<div className="cell-sub" style={{ fontSize: 11 }}>별점 5점 만점 · {byKw ? '키워드 검색' : '상품명 검색'}{x.matched === 'mall' ? ' · 몰명 매칭' : ''} · {kst(x.fetched_at)}</div></div>; })()}</td>
          <td style={{ minWidth: 180 }}>{(l.contact_round ?? 0) > 0 ? <><div style={{ fontWeight: 800, color: 'var(--accent)' }}>{(l.contact_round ?? 0) + 1}차 콜</div>{H(l.id).slice(0, 3).map((h, i) => <div key={i} className="cell-sub" style={{ marginTop: 2 }}>{h.round}차 {ST[h.status] ?? h.status} · {h.who} · {kst(h.at)}{h.note ? <div style={{ color: 'var(--ink)' }}>“{h.note.slice(0, 60)}”</div> : null}</div>)}</> : <span style={{ fontWeight: 700 }}>1차 (첫 콜)</span>}</td>
          <td style={{ minWidth: 330 }}>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {BTN.map(([k, label]) => <button key={k} className={'btn xs ' + (l.status === k ? '' : 'ghost')} disabled={sv[l.id]?.st === 'saving'}
                onClick={() => { keepRow(l.id); if (k === 'interested') { const d = nextD[l.id] ?? l.next_contact_on ?? plusDays(3); setNextD(s2 => ({ ...s2, [l.id]: d })); setAskNext(l.id); record(l, 'interested', d); return; } setAskNext(null); record(l, k); if (k === 'won') setWon({ id: l.id, group: l.store_name, url: l.product_url || '', keywords: l.keyword, start: plusDays(1), end: plusDays(10) }); }}>{label}</button>)}
              {sv[l.id]?.st === 'saving' && <span className="cell-sub" style={{ alignSelf: 'center' }}>저장 중…</span>}
              {sv[l.id]?.st === 'ok' && <span className="cell-sub" style={{ alignSelf: 'center', color: 'var(--ok)' }}>✓ {sv[l.id]?.msg}</span>}
              {sv[l.id]?.st === 'fail' && <button type="button" className="btn xs" style={{ background: 'var(--bad)', borderColor: 'var(--bad)' }} onClick={() => sv[l.id]?.retry?.()}>저장 실패 · 재시도</button>}
            </div>
            {won?.id === l.id && <div style={{ marginTop: 6, padding: '8px 10px', background: 'var(--ok-soft)', borderRadius: 8, display: 'grid', gap: 6 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>계약 — 순위 체크에 등록 <span className="cell-sub" style={{ display: 'inline' }}>(맡긴 상품이 다르면 URL·키워드 고쳐서)</span></div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <input value={won.group} onChange={e => setWon({ ...won, group: e.target.value })} placeholder="업체명" />
                <input value={won.url} onChange={e => setWon({ ...won, url: e.target.value })} placeholder="상품 URL (비우면 업체·기간만 등록)" />
                <textarea value={won.keywords} onChange={e => setWon({ ...won, keywords: e.target.value })} placeholder="키워드 (여러 개면 줄바꿈)" rows={2} style={{ gridColumn: '1 / -1' }} />
                <span style={{ display: 'flex', gap: 6, alignItems: 'center', gridColumn: '1 / -1' }}><span className="cell-sub">계약 기간</span><input type="date" value={won.start} onChange={e => setWon({ ...won, start: e.target.value })} style={{ padding: '3px 6px' }} /> ~ <input type="date" value={won.end} onChange={e => setWon({ ...won, end: e.target.value })} style={{ padding: '3px 6px' }} />
                  <button type="button" className="btn xs" disabled={busy} onClick={() => start(async () => { const x = await registerWatchFromLead({ leadId: l.id, group: won.group, url: won.url, keywords: won.keywords, start: won.start, end: won.end }); notify(x.msg, x.ok ? 'ok' : 'bad', 6000); if (x.ok) { keepRow(l.id); setWon(null); r.refresh(); } })}>순위 체크에 등록</button>
                  <button type="button" className="btn ghost xs" onClick={() => setWon(null)}>나중에</button></span>
              </div>
            </div>}
            {askNext === l.id && <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, padding: '6px 8px', background: 'var(--wait-soft)', borderRadius: 8 }}><span className="cell-sub">관심 기록됨 · 다음 연락일 (기본 +3일, 바꾸려면)</span><input type="date" min={todayS} value={nextD[l.id] ?? ''} onChange={e => setNextD(s => ({ ...s, [l.id]: e.target.value }))} style={{ padding: '3px 6px' }} />{[1, 3, 7].map(d => <button key={d} type="button" className="btn ghost xs" onClick={() => { keepRow(l.id); setNextD(s => ({ ...s, [l.id]: plusDays(d) })); }}>+{d}일</button>)}<button type="button" className="btn xs" disabled={sv[l.id]?.st === 'saving' || !nextD[l.id]} onClick={() => { const d = nextD[l.id]!; keepRow(l.id); setAskNext(null); apply(l.id, { next_contact_on: d }); persist(l.id, () => setNext(l.id, d), `다음 연락일 ${d.slice(5).replace('-', '/')}`); }}>날짜 저장</button><button type="button" className="btn ghost xs" title="다음 연락일을 잡지 않고 관심으로만 남깁니다 — 아침 리스트에 다시 뜨지 않고 관심 탭에만 있습니다" disabled={sv[l.id]?.st === 'saving'} onClick={() => { keepRow(l.id); setAskNext(null); setNextD(s2 => { const c = { ...s2 }; delete c[l.id]; return c; }); record({ ...l, next_contact_on: null } as Lead, 'interested', null); }}>날짜 없이 관심만</button><button type="button" className="btn ghost xs" onClick={() => setAskNext(null)}>닫기</button></div>}
            {l.next_contact_on && askNext !== l.id && <div className="cell-sub" style={{ marginTop: 4 }}>📅 다음 연락 <b style={{ color: l.next_contact_on <= todayS ? 'var(--bad-ink)' : undefined }}>{l.next_contact_on.slice(5).replace('-', '/')}</b>{l.next_contact_on <= todayS ? ' (오늘)' : ''} · <button type="button" className="help" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }} onClick={() => { setAskNext(l.id); setNextD(s => ({ ...s, [l.id]: l.next_contact_on! })); }}>날짜 변경</button></div>}
            {l.status !== 'assigned' && <div className="cell-sub" style={{ marginTop: 4 }}>오늘 다른 버튼을 누르면 차수 안 올라가고 결과만 바뀜 · <button type="button" className="help" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }} disabled={busy} onClick={() => { if (confirm('오늘 남긴 결과를 지우고 미기록 상태로 되돌릴까요?')) { keepRow(l.id); const prev = L(l); apply(l.id, { status: 'assigned', next_contact_on: null, contact_round: Math.max(0, (prev.contact_round ?? 1) - 1) }); setHistL(h => ({ ...h, [l.id]: [] })); persist(l.id, () => undoResult(l.id), '되돌림'); } }}>↩ 되돌리기</button></div>}
            <input style={{ marginTop: 6, width: '100%' }} placeholder={isCb(l) ? '이번 통화 내용 — 지난 메모는 왼쪽 이력에 남아 있습니다 (적고 결과 버튼)' : '메모 (통화 내용·다음 연락일)'} defaultValue={isCb(l) ? '' : l.note} onChange={e => setNote(s => ({ ...s, [l.id]: e.target.value }))}
              onBlur={e => { const v = e.target.value; if (isCb(l) || l.status === 'assigned' || v === (l.note ?? '')) return; apply(l.id, { note: v }); persist(l.id, () => setResult(l.id, l.status, v, l.next_contact_on ?? null), '메모 저장'); }} />
            <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <button className="btn xs" style={{ background: 'var(--ok)', borderColor: 'var(--ok)' }} disabled={busy} title="키워드·업체명·순위로 제안서 링크 바로 생성 + 복사" onClick={() => start(async () => { const x = await quickLeadLink(l.id); if (x.ok && x.url) { try { await navigator.clipboard.writeText(x.url); } catch {} } notify(x.msg, x.ok ? 'ok' : 'bad', 6000); if (x.ok) { keepRow(l.id); r.refresh(); } })}>제안서 링크</button><a className="help" style={{ fontSize: 12 }} href={`/proposals?kw=${encodeURIComponent(l.keyword)}&lead=${l.id}&store=${encodeURIComponent(l.store_name)}&rank=${l.rank_now ?? ''}`} title="미리보기·PDF·가격 넣기">편집</a>
              <button type="button" className="btn ghost xs" title="이 업체를 「내 DB」에 담아 등급·다음 연락일로 관리" onClick={async () => { const x = await dbFrom('lead', l.id); notify(x.msg, x.ok ? 'ok' : 'bad', 4000); }}>내 DB 담기</button>
              {ps.map(p => <button key={p.code} className="btn ghost xs" onClick={() => copyLink(p.code)}>링크 복사 · {p.views}회</button>)}
              {linkFor === l.id ? <>
                <input style={{ flex: 1, minWidth: 180 }} placeholder="제안서 주소 https://…" value={url[l.id] ?? ''} onChange={e => setUrl(s => ({ ...s, [l.id]: e.target.value }))} />
                <button className="btn xs" disabled={busy} onClick={() => start(async () => { const x = await makeTrackLink(l.id, l.store_name, url[l.id] ?? ''); notify(x.msg, x.ok ? 'ok' : 'bad'); if (x.ok && x.code) { await copyLink(x.code); setLinkFor(null); { keepRow(l.id); r.refresh(); } } })}>만들고 복사</button>
              </> : <button className="help" style={{ background: 'none', border: 0, padding: 0 }} onClick={() => setLinkFor(l.id)}>+ 외부 제안서 링크</button>}
            </div>
          </td>
        </tr>;
      })}{rows.length > shown && <tr><td colSpan={20} style={{ textAlign: 'center', padding: 14 }}><button type="button" className="btn" onClick={() => setShown(n => n + 100)}>100곳 더 보기 ({shown} / {rows.length})</button> <button type="button" className="btn ghost" onClick={() => setShown(rows.length)}>전부 보기</button></td></tr>}</tbody>
    </table></div>
  );
}
