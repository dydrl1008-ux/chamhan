'use client';
import { useSafeTransition } from '@/lib/useSafeTransition';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { notify } from '@/components/Toast';
import { Section } from '@/components/ui';
import * as XLSX from 'xlsx';
import { setLeadRankOn, setLeadRankConc, testLeadRank, addLeadKw, uploadLeadContacts, recalcCoverage, leadKwPool, addLeadKwFromPool } from './actions';

/** 켜기·끄기 · 동시 조회 수 · 시험 조회 · 키워드 추가 */
export default function Client({ on, conc, note }: { on: boolean; conc: number; note: string }) {
  const r = useRouter(); const [busy, start] = useSafeTransition();
  const [c, setC] = useState(conc); const [n, setN] = useState(10); const [kw, setKw] = useState(''); const [res, setRes] = useState('');
  const [pool, setPool] = useState<{ total: number; top: { keyword: string; vol: number }[]; active: number } | null>(null); const [pn, setPn] = useState(100); const [pv, setPv] = useState(1000);
  const loadPool = () => start(async () => { const x = await leadKwPool(); if (!x.ok) { notify(x.msg, 'bad', 8000); return; } setPool(x); });
  const pickN = pool ? pool.top.filter(x => x.vol >= pv).slice(0, pn).length : 0;
  const run = (f: () => Promise<{ ok: boolean; msg: string }>, keep = false) => start(async () => { const x = await f(); notify(x.msg, x.ok ? 'ok' : 'bad', 8000); if (keep) setRes(x.msg); r.refresh(); });
  // 엑셀 첫 시트를 읽어 몰·전화·이메일 열을 이름으로 찾는다 (열 순서는 상관없음)
  const onFile = async (f?: File | null) => { if (!f) return;
    try { const wb = XLSX.read(await f.arrayBuffer(), { raw: true }); const aoa = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }); if (aoa.length < 2) { notify('내용이 없는 파일입니다', 'bad'); return; }
      const head = (aoa[0] as any[]).map(x => String(x).replace(/\s/g, '')); const find = (re: RegExp) => head.findIndex(h => re.test(h));
      const im = find(/^(스토어명|몰명|몰$|스토어$|업체명|업체$|mall|store$)/i) >= 0 ? find(/^(스토어명|몰명|몰$|스토어$|업체명|업체$|mall|store$)/i) : find(/^(상호|판매자명)/), ip = find(/(전화|연락처|휴대폰|핸드폰|phone|tel)/i), ie = find(/(이메일|메일|email|e-mail)/i);
      if (im < 0 || (ip < 0 && ie < 0)) { notify(`열을 못 찾았습니다 — 첫 줄에 「스토어명」(또는 「몰」)과 「전화번호」(또는 「이메일」) 열 이름이 있어야 합니다. 지금 첫 줄: ${head.slice(0, 8).join(', ')}`, 'bad', 10000); return; }
      const ic = find(/^(판매자명|상호)/), ir = find(/대표/), ia = find(/(소재지|주소)/), ib = find(/사업자(등록)?번호/), in_ = find(/통판|통신판매/), iu = find(/(스토어링크|스토어주소|storeurl|링크$|url$)/i);
      const g = (r: any[], i: number) => i >= 0 ? String(r[i] ?? '') : '';
      const all = (aoa.slice(1) as any[][]).map(r => ({ mall: g(r, im), phone: g(r, ip), email: g(r, ie), company: g(r, ic), rep: g(r, ir), addr: g(r, ia), biz_no: g(r, ib), mail_no: g(r, in_), store_url: g(r, iu) })).filter(r => r.mall.trim());
      // 큰 파일은 1,000줄씩 나눠 올린다 (한 번에 보내면 요청이 너무 커짐)
      start(async () => { let saved = 0, bad = ''; for (let i = 0; i < all.length; i += 1000) { const x = await uploadLeadContacts(all.slice(i, i + 1000)); if (!x.ok) { bad = x.msg; break; } saved += Number((x.msg.match(/중 (\d+)곳/) ?? [])[1] ?? 0); setRes(`올리는 중… ${Math.min(i + 1000, all.length).toLocaleString()} / ${all.length.toLocaleString()}줄`); }
        const m = bad ? `올리다 멈춤: ${bad} (${saved.toLocaleString()}곳까지 저장됨)` : `${all.length.toLocaleString()}줄 올림 · ${saved.toLocaleString()}곳 저장 (스토어명 기준, 같은 곳은 한 건으로 · 전화·이메일 둘 다 없는 줄은 제외)`; setRes(m); notify(m, bad ? 'bad' : 'ok', 8000); r.refresh(); });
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
        <label style={{ fontWeight: 700 }}>연락처 올리기 <span className="help" style={{ fontWeight: 400 }}>수집기에서 받은 CSV·엑셀을 그대로 올리면 됩니다 (스토어명 · 전화번호 · 이메일 · 상호 · 대표자명 · 소재지 · 사업자번호 · 통판신고번호 · 스토어 링크) · 스토어명이 같으면 새 값으로 덮어씀</span></label>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><input type="file" accept=".xlsx,.xls,.csv" disabled={busy} onChange={e => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className="btn ghost xs" disabled={busy} onClick={() => run(() => recalcCoverage(), true)}>연락처 현황 다시 계산</button>
          <span className="help">키워드별 「전화 있는 몰 / 몰」을 오늘 조회분으로 다시 셉니다 (수집이 끝나면 하루 한 번 자동 · 전화 있는 곳이 30% 미만인 키워드는 총괄·대표에게 알림)</span></div>
      </div>
      <div style={{ display: 'grid', gap: 6 }}>
        <label style={{ fontWeight: 700 }}>키워드 추가 <span className="help" style={{ fontWeight: 400 }}>줄바꿈이나 콤마로 구분 · 이미 있는 키워드는 건너뜀</span></label>
        <textarea rows={4} value={kw} onChange={e => setKw(e.target.value)} placeholder={'가습기\n전기장판'} />
        <div><button type="button" className="btn ghost" disabled={busy || !kw.trim()} onClick={() => run(async () => { const x = await addLeadKw(kw); if (x.ok) setKw(''); return x; })}>추가</button></div>
      </div>
      <div style={{ display: 'grid', gap: 8 }}>
        <label style={{ fontWeight: 700 }}>발굴 후보에서 가져오기 <span className="help" style={{ fontWeight: 400 }}>「키워드 발굴」이 쌓아 둔 후보 중 아직 수집 키워드에 없는 것 · 검색량 큰 순</span></label>
        <div><button type="button" className="btn ghost" disabled={busy} onClick={loadPool}>{pool ? '후보 다시 불러오기' : '후보 불러오기'}</button></div>
        {pool && <>
          <div>수집에 없는 후보 <b>{pool.total.toLocaleString()}</b>개 · 지금 수집 키워드 <b>{pool.active.toLocaleString()}</b>개</div>
          {pool.total > 0 && <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>월 검색량 <input type="number" min={0} value={pv} onChange={e => setPv(Number(e.target.value))} style={{ width: 100 }} /> 이상</label>
            <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>상위 <input type="number" min={1} max={3000} value={pn} onChange={e => setPn(Number(e.target.value))} style={{ width: 80 }} />개</label>
            <button type="button" className="btn" disabled={busy} onClick={() => { if (!window.confirm(`발굴 후보를 검색량 큰 순으로 최대 ${pn}개 수집 키워드에 넣습니다. 넣은 만큼 매일 조회가 늘어납니다 (지금 ${pool.active.toLocaleString()}개). 넣을까요?`)) return; start(async () => { const x = await addLeadKwFromPool(pn, pv); notify(x.msg, x.ok ? 'ok' : 'bad', 8000); setRes(x.msg); const y = await leadKwPool(); if (y.ok) setPool(y); r.refresh(); }); }}>수집 키워드에 넣기</button>
          </div>}
          {pool.top.length > 0 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', maxHeight: 180, overflow: 'auto' }}>{pool.top.filter(x => x.vol >= pv).slice(0, Math.min(pn, 200)).map(x => <span key={x.keyword} className="chip">{x.keyword} <span className="cell-sub num">{x.vol.toLocaleString()}</span></span>)}</div>}
          {pool.top.length > 0 && <span className="help">위는 넣게 될 키워드 미리보기입니다 (최대 200개까지 표시{pickN < pn && pn <= 200 ? ` · 기준에 맞는 후보 ${pickN}개` : ''})</span>}
        </>}
      </div>
    </div>
  </Section>;
}
