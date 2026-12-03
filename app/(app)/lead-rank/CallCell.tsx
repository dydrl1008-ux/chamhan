'use client';
import { useSafeTransition } from '@/lib/useSafeTransition';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { notify } from '@/components/Toast';
import { setLeadCall } from './actions';
type Rec = { user_id: string | null; user_name: string; result: string; memo: string; result_at: string | null; prev: { who: string; result: string; memo: string; at: string }[] };
const RESULTS = ['부재', '관심', '재연락', '거절', '계약']; const COLOR: Record<string, string> = { 부재: '#667085', 관심: '#12B76A', 재연락: '#F79009', 거절: '#F04438', 계약: '#3B5BDB' };
const md = (s?: string | null) => s ? new Date(new Date(s).getTime() + 9 * 3600e3).toISOString().slice(5, 10).replace('-', '/') : '';
/** 결과·메모 칸 — 키워드 콜 리스트와 같은 모양. 스토어 단위로 저장되고, 다른 직원 담당이면 결과만 보인다 */
export default function CallCell({ keyword, mall, me, rec }: { keyword: string; mall: string; me: { id: string; boss: boolean }; rec?: Rec }) {
  const r = useRouter(); const [busy, start] = useSafeTransition(); const [memo, setMemo] = useState<string | null>(null);
  const other = !!rec?.user_id && rec.user_id !== me.id;
  // 다른 직원 기록을 넘겨받을 수 있는 경우: 부재·거절은 누구나, 관심·재연락은 7일 뒤, 계약은 안 됨
  const take = other && !me.boss && (['', '부재', '거절'].includes(rec!.result) || (['관심', '재연락'].includes(rec!.result) && (!rec!.result_at || Date.now() - new Date(rec!.result_at).getTime() > 7 * 86400e3)));
  const mine = me.boss || !other || take; const curResult = take ? '' : rec?.result ?? ''; const curMemo = take ? '' : rec?.memo ?? '';
  const save = (result: string, m: string) => start(async () => { const x = await setLeadCall({ keyword, mall, result, memo: m }); notify(x.msg, x.ok ? 'ok' : 'bad', 3500); if (x.ok) setMemo(null); r.refresh(); });
  const line = (p: { who: string; result: string; memo: string; at: string | null }, i: number) => <div key={i} className="cell-sub" style={{ fontSize: 12 }}>이전 · <b style={{ color: COLOR[p.result] ?? 'inherit' }}>{p.result || '-'}</b> · {p.who || '-'}{p.at ? ` · ${md(p.at)}` : ''}{p.memo ? ` · “${p.memo}”` : ''}</div>;
  if (!mine) return <div style={{ marginTop: 5 }}><b style={{ color: COLOR[rec!.result] ?? 'inherit' }}>{rec!.result || '-'}</b><span className="cell-sub" style={{ marginLeft: 6 }}>{rec!.user_name || '다른 직원'}{rec!.result_at ? ` · ${md(rec!.result_at)}` : ''}</span>{rec!.memo && <div className="cell-sub">“{rec!.memo}”</div>}{(rec!.prev ?? []).map(line)}</div>;
  return <div style={{ display: 'grid', gap: 5, marginTop: 5, minWidth: 230, opacity: busy ? .6 : 1 }}>
    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{RESULTS.map(x => <button key={x} type="button" disabled={busy} onClick={() => save(curResult === x ? '' : x, memo ?? curMemo)} style={{ padding: '3px 9px', fontSize: 12, borderRadius: 999, cursor: 'pointer', border: `1px solid ${curResult === x ? COLOR[x] : 'var(--line, #D0D5DD)'}`, background: curResult === x ? COLOR[x] : 'transparent', color: curResult === x ? '#fff' : 'inherit', fontWeight: 700 }}>{x}</button>)}</div>
    {take ? <input value={memo ?? ''} onChange={e => setMemo(e.target.value)} placeholder="메모 — 결과 버튼을 누르면 내 담당으로 저장" style={{ fontSize: 12.5 }} />
      : <input value={memo ?? curMemo} onChange={e => setMemo(e.target.value)} onBlur={() => { if (memo != null && memo !== curMemo) save(curResult, memo); }} placeholder="메모 (칸을 벗어나면 저장)" style={{ fontSize: 12.5 }} />}
    {take && line({ who: rec!.user_name, result: rec!.result, memo: rec!.memo, at: rec!.result_at }, -1)}
    {(rec?.prev ?? []).map(line)}
  </div>;
}
