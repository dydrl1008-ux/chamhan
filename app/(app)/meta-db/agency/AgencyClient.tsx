'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { notify } from '@/components/Toast';
import { agencyUpdate, type AgencyLead } from './actions';

const STATUSES = ['미연락', '부재', '상담중', '보류', '계약', '종료', '허수', '중복'];
const SC: Record<string, string> = { 미연락: '#175CD3', 부재: '#B54708', 상담중: '#067647', 보류: '#6941C6', 계약: '#B42318', 허수: '#667085', 중복: '#98A2B3', 종료: '#667085' };
const KC: Record<string, [string, string]> = { 쇼핑: ['#DBEAFE', '#1D4ED8'], 플레이스: ['#DCFCE7', '#15803D'] };
const CH: Record<string, string> = { ig: '인스타그램', fb: '페이스북', an: '오디언스 네트워크', th: '스레드', msg: '메신저' };
const hm = (t: string) => new Date(new Date(t).getTime() + 9 * 3600e3).toISOString().slice(5, 16).replace('-', '/').replace('T', ' ');

export default function AgencyClient({ rows }: { rows: AgencyLead[] }) {
  const r = useRouter(); const [kind, setKind] = useState('전체'); const [st, setSt] = useState('전체'); const [q, setQ] = useState(''); const [busy, setBusy] = useState(false);
  const list = useMemo(() => { const k = q.trim().toLowerCase(); return rows.filter(x => (kind === '전체' || x.kind === kind) && (st === '전체' || x.status === st) && (!k || `${x.company} ${x.name} ${x.phone} ${x.campaign} ${x.memo}`.toLowerCase().includes(k))); }, [rows, kind, st, q]);
  const cnt = (f: (x: AgencyLead) => boolean) => rows.filter(f).length;
  const save = async (id: number, p: { status?: string; memo?: string }) => {
    setBusy(true);
    try { const x = await agencyUpdate(id, p); if (!x.ok) notify(x.msg, 'bad', 6000); r.refresh(); }
    catch (e: any) { notify(`저장하지 못했습니다 — 다시 해 주세요 (${String(e?.message ?? e).slice(0, 80)})`, 'bad', 8000); }
    finally { setBusy(false); }
  };
  const pill = (on: boolean): React.CSSProperties => ({ padding: '6px 12px', borderRadius: 999, border: '1px solid ' + (on ? '#1D2939' : '#D0D5DD'), background: on ? '#1D2939' : '#fff', color: on ? '#fff' : '#344054', fontSize: 13, fontWeight: 700, cursor: 'pointer' });
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {['전체', '쇼핑', '플레이스'].map(k => <button key={k} style={pill(kind === k)} onClick={() => setKind(k)}>{k} {k === '전체' ? rows.length : cnt(x => x.kind === k)}</button>)}
        <span style={{ width: 12 }} />
        {['전체', ...STATUSES].map(s => <button key={s} style={pill(st === s)} onClick={() => setSt(s)}>{s}{s === '전체' ? '' : ` ${cnt(x => x.status === s)}`}</button>)}
        <span style={{ flex: 1 }} />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="업체명 · 이름 · 전화 · 캠페인 검색" style={{ width: 240, minHeight: 34 }} />
      </div>
      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table>
          <thead><tr><th>접수</th><th>구분</th><th>캠페인</th><th>업체명</th><th>이름</th><th>전화</th><th>상태</th><th style={{ minWidth: 260 }}>메모</th></tr></thead>
          <tbody>
            {list.map(x => <tr key={x.id}>
              <td style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{hm(x.received_at)}</td>
              <td><span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 12, fontWeight: 700, background: (KC[x.kind] ?? ['#F2F4F7', '#344054'])[0], color: (KC[x.kind] ?? ['#F2F4F7', '#344054'])[1] }}>{x.kind || '-'}</span></td>
              <td style={{ fontSize: 13 }}>{x.campaign || '-'}<div style={{ fontSize: 11, color: 'var(--muted)' }}>{CH[x.platform] ?? x.platform}{x.ad_name && x.ad_name !== x.campaign ? ` · ${x.ad_name}` : ''}</div></td>
              <td><b>{x.company || '-'}</b></td>
              <td>{x.name || '-'}</td>
              <td style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{x.phone || '-'}</td>
              <td><select value={x.status} disabled={busy} onChange={e => save(x.id, { status: e.target.value })} style={{ minHeight: 32, color: SC[x.status] ?? 'inherit', fontWeight: 700 }}>{STATUSES.map(s => <option key={s} value={s}>{s}</option>)}</select></td>
              <td><textarea defaultValue={x.memo} key={x.id + ':' + x.updated_at} rows={1} placeholder="통화 내용 · 진행 상황" onBlur={e => { if (e.target.value !== x.memo) save(x.id, { memo: e.target.value }); }} style={{ width: '100%', minHeight: 34, resize: 'vertical' }} /></td>
            </tr>)}
            {!list.length && <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)', padding: 24 }}>{rows.length ? '조건에 맞는 문의가 없습니다' : '아직 들어온 대행사 문의가 없습니다'}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
