'use client';
import { useEffect, useRef, useState } from 'react';
import { notify } from '@/components/Toast';
import { Section } from '@/components/ui';
import { ftcUpsert, ftcCount } from './actions';
import type { FtcRow } from '@/lib/ftc';

// 서버 쪽 normHost 와 같은 규칙 (한글 도메인은 파일에 적힌 그대로)
function normHost(raw: string): string {
  let s = String(raw ?? '').trim().toLowerCase().replace(/\(.*?\)/g, '').replace(/^[^a-z0-9가-힣]+/, '');
  if (!s || s === 'null') return '';
  s = s.replace(/^https?:\/\//, '').replace(/^www\d?\./, '').replace(/^m\./, '');
  const [host, ...path] = s.split(/[/?#]/); if (!host || !host.includes('.')) return '';
  const h = host.replace(/:\d+$/, '');
  if (/^(smartstore|brand)\.naver\.com$/.test(h)) return path[0] ? `${h}/${path[0]}` : '';
  return h;
}
const PLATFORM = /^(naver\.com|coupang\.com|11st\.co\.kr|gmarket\.co\.kr|auction\.co\.kr|play\.google\.com|apps\.apple\.com|kmong\.com|instagram\.com|facebook\.com|youtube\.com|blog\.naver\.com|cafe\.naver\.com|band\.us|kakao\.com|pf\.kakao\.com|ssg\.com|lotteon\.com|wemakeprice\.com|tmon\.co\.kr|interpark\.com|idus\.com|29cm\.co\.kr|musinsa\.com|zigzag\.kr|ably\.co\.kr|ohou\.se|kurly\.com|toss\.im|buy\.tosspayments\.com)$/;

/** 큰 CSV를 조금씩 읽으며 한 줄씩 넘겨 줌 (따옴표 안 줄바꿈·쉼표 처리) */
async function* csvRows(file: File): AsyncGenerator<string[]> {
  const reader = file.stream().pipeThrough(new TextDecoderStream('utf-8')).getReader();
  let row: string[] = [], field = '', q = false, first = true;
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    let s = value; if (first) { s = s.replace(/^﻿/, ''); first = false; }
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += c; continue; }
      if (c === '"' && field === '') q = true; else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field.replace(/\r$/, '')); yield row; row = []; field = ''; } else field += c;
    }
  }
  if (field || row.length) { row.push(field); yield row; }
}

export default function Client() {
  const [busy, setBusy] = useState(false); const [log, setLog] = useState<string[]>([]); const [prog, setProg] = useState(''); const stop = useRef(false);
  const [cnt, setCnt] = useState<{ n: number; phone: number } | null>(null);
  const loadCount = () => ftcCount().then(x => x.ok && setCnt({ n: x.n, phone: x.phone }));
  useEffect(() => { loadCount(); }, []);
  const run = async (files: FileList | null) => {
    if (!files?.length || busy) return; setBusy(true); stop.current = false;
    for (const file of Array.from(files)) {
      let H: string[] | null = null; let read = 0, kept = 0, saved = 0; const t0 = Date.now();
      let batch = new Map<string, FtcRow>();
      const flush = async () => { if (!batch.size) return true; const rows = [...batch.values()]; batch = new Map(); const x = await ftcUpsert(rows); if (!x.ok) { notify(x.msg, 'bad', 9000); return false; } saved += rows.length; return true; };
      let ok = true;
      for await (const r of csvRows(file)) {
        if (stop.current) { ok = false; break; }
        if (!H) { H = r.map(h => h.trim()); if (!H.includes('인터넷도메인') || !H.includes('사업자등록번호')) { notify(`${file.name}: 공정위 통신판매사업자 파일이 아닙니다 (인터넷도메인 칸 없음)`, 'bad', 9000); ok = false; break; } continue; }
        read++; if (r.length !== H.length) continue;
        const g = (k: string) => { const v = (r[H!.indexOf(k)] ?? '').trim(); return v === 'null' ? '' : v; };
        if (g('업소상태') !== '정상영업') continue;
        const brno = g('사업자등록번호').replace(/\D/g, ''); const ph = g('전화번호'); const em = g('전자우편');
        const base = { brno, company: g('상호').slice(0, 100), ceo: g('대표자명').slice(0, 40), phone: /개인정보|\*/.test(ph) ? '' : ph.slice(0, 30), email: em.includes('*') || !em.includes('@') ? '' : em.slice(0, 100), status: '정상영업', mll_no: g('통신판매번호').slice(0, 40) };
        for (const part of g('인터넷도메인').split(/[,;\s]+/)) {
          const d = normHost(part); if (!d || PLATFORM.test(d)) continue;
          batch.set(d + '|' + brno, { domain: d, ...base }); kept++;
        }
        if (batch.size >= 2500) { if (!(ok = await flush())) break; }
        if (read % 20000 === 0) setProg(`${file.name} · ${read.toLocaleString()}줄 읽음 · ${kept.toLocaleString()}건 추림 · ${saved.toLocaleString()}건 저장`);
      }
      if (ok) ok = await flush();
      const msg = `${file.name}: ${read.toLocaleString()}줄 중 정상영업·도메인 ${kept.toLocaleString()}건 → ${saved.toLocaleString()}건 저장 (${Math.round((Date.now() - t0) / 1000)}초)${ok ? '' : ' · 중단됨'}`;
      setLog(l => [msg, ...l]); setProg('');
      if (!ok) break;
    }
    setBusy(false); loadCount(); notify('공정위 파일 저장 끝', 'ok', 5000);
  };
  return <>
    <Section title="지금 저장된 공정위 데이터" sub="도메인 기준 줄 수 (대략)">
      {cnt ? <div style={{ fontSize: 15 }}><b>{cnt.n.toLocaleString()}</b>건 · 그중 전화번호(사무실·대표번호) 있는 곳 <b>{cnt.phone.toLocaleString()}</b>건</div> : <span className="muted">불러오는 중…</span>}
    </Section>
    <Section title="지역별 CSV 올리기" sub="여러 파일을 한 번에 골라도 됩니다 · 같은 파일을 다시 올리면 덮어씀(중복 없음) · 서울 파일 기준 몇 분 걸림, 끝날 때까지 이 화면을 닫지 마세요">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input type="file" accept=".csv" multiple disabled={busy} onChange={e => run(e.target.files)} />
        {busy && <button className="btn ghost sm" onClick={() => { stop.current = true; }}>중단</button>}
      </div>
      {prog && <div style={{ marginTop: 10, fontWeight: 600 }}>{prog}</div>}
      {log.length > 0 && <ul style={{ marginTop: 10, paddingLeft: 18 }}>{log.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </Section>
  </>;
}
