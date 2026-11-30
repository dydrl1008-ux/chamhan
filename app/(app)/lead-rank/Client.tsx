'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { notify } from '@/components/Toast';
import { Section } from '@/components/ui';
import { setLeadRankOn, setLeadRankConc, testLeadRank, addLeadKw } from './actions';

/** 켜기·끄기 · 동시 조회 수 · 시험 조회 · 키워드 추가 */
export default function Client({ on, conc, note }: { on: boolean; conc: number; note: string }) {
  const r = useRouter(); const [busy, start] = useTransition();
  const [c, setC] = useState(conc); const [n, setN] = useState(10); const [kw, setKw] = useState(''); const [res, setRes] = useState('');
  const run = (f: () => Promise<{ ok: boolean; msg: string }>, keep = false) => start(async () => { const x = await f(); notify(x.msg, x.ok ? 'ok' : 'bad', 8000); if (keep) setRes(x.msg); r.refresh(); });
  return <Section title="설정" sub={on ? '자동 수집 켜짐' : '자동 수집 꺼짐 — 켜기 전에는 아무것도 조회하지 않습니다'}>
    <div style={{ display: 'grid', gap: 14 }}>
      {note && <div className="card" style={{ padding: 12, color: 'var(--bad-ink)', fontWeight: 600 }}>{note}</div>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className={`btn ${on ? 'ghost' : ''}`} disabled={busy} onClick={() => { if (!on && !window.confirm('자동 수집을 켭니다. 키워드 수만큼 매일 조회 비용이 발생합니다. 켤까요?')) return; run(() => setLeadRankOn(!on)); }}>{on ? '자동 수집 끄기' : '자동 수집 켜기'}</button>
        <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>동시 조회 <input type="number" min={1} max={10} value={c} onChange={e => setC(Number(e.target.value))} style={{ width: 64 }} />개</label>
        <button type="button" className="btn ghost" disabled={busy || c === conc} onClick={() => run(() => setLeadRankConc(c))}>저장</button>
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>시험 조회 <input type="number" min={1} max={30} value={n} onChange={e => setN(Number(e.target.value))} style={{ width: 64 }} />개</label>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => { if (!window.confirm(`키워드 ${n}개를 지금 조회합니다 (조회한 만큼 비용 발생). 할까요?`)) return; run(() => testLeadRank(n), true); }}>{busy ? '조회 중…' : '시험 조회'}</button>
        <span className="help">저장된 동시 조회 수로 돌려서 실제 속도를 잽니다 (최대 30개 · 50초 안에 끝난 것까지)</span>
      </div>
      {res && <div className="card" style={{ padding: 12 }}>{res}</div>}
      <div style={{ display: 'grid', gap: 6 }}>
        <label style={{ fontWeight: 700 }}>키워드 추가 <span className="help" style={{ fontWeight: 400 }}>줄바꿈이나 콤마로 구분 · 이미 있는 키워드는 건너뜀</span></label>
        <textarea rows={4} value={kw} onChange={e => setKw(e.target.value)} placeholder={'가습기\n전기장판'} />
        <div><button type="button" className="btn ghost" disabled={busy || !kw.trim()} onClick={() => run(async () => { const x = await addLeadKw(kw); if (x.ok) setKw(''); return x; })}>추가</button></div>
      </div>
    </div>
  </Section>;
}
