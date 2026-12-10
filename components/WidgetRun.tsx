'use client';
// 홈 위젯의 '바로 실행' 칸 — 값을 넣고 누르면 그 화면으로 넘어가 바로 조회된다 (조회 자체는 각 화면이 한다)
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { notify } from '@/components/Toast';
const inp: React.CSSProperties = { minHeight: 36, fontSize: 13, padding: '0 10px', borderRadius: 8 };
const btn: React.CSSProperties = { minHeight: 36, flex: 'none' };

/** 쇼핑 진단 — 상품 주소 + 키워드 → 상품 진단. 주소 없이 키워드만 넣으면 「키워드로 보기」 */
export function DiagRun() {
  const r = useRouter(); const [url, setUrl] = useState(''); const [kw, setKw] = useState('');
  const go = () => { const u = url.trim(), k = kw.trim(); if (!k) { notify('키워드를 넣어 주세요', 'bad'); return; }
    r.push(u ? `/shop-diag?url=${encodeURIComponent(u)}&kws=${encodeURIComponent(k)}` : `/shop-diag?kw=${encodeURIComponent(k.split(',')[0].trim())}`); };
  return <form className="w-run" onSubmit={e => { e.preventDefault(); go(); }}>
    <input style={inp} value={url} onChange={e => setUrl(e.target.value)} placeholder="상품 주소 (없으면 키워드로 보기)" aria-label="상품 주소" />
    <div className="w-row"><input style={inp} value={kw} onChange={e => setKw(e.target.value)} placeholder="키워드" aria-label="키워드" /><button className="btn xs" style={btn}>진단</button></div>
  </form>;
}
/** 시크릿 지수 — 키워드 → 상위 100개 지수 조회 */
export function IndexRun() {
  const r = useRouter(); const [kw, setKw] = useState('');
  const go = () => { const k = kw.trim(); if (!k) { notify('키워드를 넣어 주세요', 'bad'); return; } r.push(`/secret-index?q=${encodeURIComponent(k)}`); };
  return <form className="w-run" onSubmit={e => { e.preventDefault(); go(); }}>
    <div className="w-row"><input style={inp} value={kw} onChange={e => setKw(e.target.value)} placeholder="키워드" aria-label="키워드" /><button className="btn xs" style={btn}>조회</button></div>
    <div className="w-d">상위 100개 클릭·판매·품질 지수</div>
  </form>;
}
