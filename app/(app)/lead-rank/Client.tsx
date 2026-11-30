'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { notify } from '@/components/Toast';
import { Section } from '@/components/ui';
import * as XLSX from 'xlsx';
import { setLeadRankOn, setLeadRankConc, testLeadRank, addLeadKw, uploadLeadContacts } from './actions';

/** 켜기·끄기 · 동시 조회 수 · 시험 조회 · 키워드 추가 */
export default function Client({ on, conc, note }: { on: boolean; conc: number; note: string }) {
  const r = useRouter(); const [busy, start] = useTransition();
  const [c, setC] = useState(conc); const [n, setN] = useState(10); const [kw, setKw] = useState(''); const [res, setRes] = useState('');
  const run = (f: () => Promise<{ ok: boolean; msg: string }>, keep = false) => start(async () => { const x = await f(); notify(x.msg, x.ok ? 'ok' : 'bad', 8000); if (keep) setRes(x.msg); r.refresh(); });
  // 엑셀 첫 시트를 읽어 몰·전화·이메일 열을 이름으로 찾는다 (열 순서는 상관없음)
  const onFile = async (f?: File | null) => { if (!f) return;
    try { const wb = XLSX.read(await f.arrayBuffer()); const aoa = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }); if (aoa.length < 2) { notify('내용이 없는 파일입니다', 'bad'); return; }
      const head = (aoa[0] as any[]).map(x => String(x).replace(/\s/g, '')); const find = (re: RegExp) => head.findIndex(h => re.test(h));
      const im = find(/^(몰|몰명|스토어|스토어명|상호|상호명|업체|업체명|mall|store)/i), ip = find(/(전화|연락처|휴대폰|핸드폰|phone|tel)/i), ie = find(/(이메일|메일|email|e-mail)/i);
      if (im < 0 || (ip < 0 && ie < 0)) { notify(`열을 못 찾았습니다 — 첫 줄에 「몰」과 「전화」(또는 「이메일」) 열 이름이 있어야 합니다. 지금 첫 줄: ${head.slice(0, 8).join(', ')}`, 'bad', 10000); return; }
      const rows = (aoa.slice(1) as any[][]).map(r => ({ mall: String(r[im] ?? ''), phone: ip >= 0 ? String(r[ip] ?? '') : '', email: ie >= 0 ? String(r[ie] ?? '') : '' }));
      run(() => uploadLeadContacts(rows), true);
    } catch (e: any) { notify('파일을 읽지 못했습니다: ' + String(e?.message ?? e).slice(0, 80), 'bad'); } };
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
        <label style={{ fontWeight: 700 }}>연락처 올리기 <span className="help" style={{ fontWeight: 400 }}>엑셀·CSV · 첫 줄에 「몰」 「전화」 「이메일」 열 이름 (하락표 엑셀에 전화·이메일을 채워서 그대로 올려도 됩니다) · 몰 이름이 같으면 덮어씀</span></label>
        <div><input type="file" accept=".xlsx,.xls,.csv" disabled={busy} onChange={e => { onFile(e.target.files?.[0]); e.target.value = ''; }} /></div>
      </div>
      <div style={{ display: 'grid', gap: 6 }}>
        <label style={{ fontWeight: 700 }}>키워드 추가 <span className="help" style={{ fontWeight: 400 }}>줄바꿈이나 콤마로 구분 · 이미 있는 키워드는 건너뜀</span></label>
        <textarea rows={4} value={kw} onChange={e => setKw(e.target.value)} placeholder={'가습기\n전기장판'} />
        <div><button type="button" className="btn ghost" disabled={busy || !kw.trim()} onClick={() => run(async () => { const x = await addLeadKw(kw); if (x.ok) setKw(''); return x; })}>추가</button></div>
      </div>
    </div>
  </Section>;
}
