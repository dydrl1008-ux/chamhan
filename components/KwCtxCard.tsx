import type { KwCtx } from '@/lib/kwContext';
/** 키워드 참고 (월 검색량 · 시즌) + 내부 참고 사례 — 한 장 요약 · 쇼핑 진단 공용 */
export default function KwCtxCard({ ctx }: { ctx: KwCtx }) {
  const sub = { fontSize: 12.5, color: '#667085' } as const; const notes = [ctx.volNote, ctx.seasonNote].filter(Boolean);
  const col = (d: string) => d === 'up' ? '#067647' : d === 'down' ? '#B42318' : '#475467';
  return <div className="card" style={{ display: 'grid', gap: 12 }}>
    <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}><b>키워드 참고 — ‘{ctx.keyword}’</b><span style={sub}>월 검색량 · 시즌 흐름 (고객에게 말해도 되는 내용)</span></div>
    {ctx.lines.length ? <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>{ctx.lines.map((t, i) => <li key={i}>{t}</li>)}</ul> : <span style={sub}>가져온 정보가 없습니다</span>}
    {ctx.season && !ctx.season.flat && <div style={{ display: 'flex', gap: 3, alignItems: 'flex-end', height: 46 }}>{ctx.season.months.map((v, i) => <div key={i} title={`${i + 1}월 ${v}`} style={{ flex: 1, display: 'grid', gap: 2, justifyItems: 'center' }}><div style={{ width: '100%', height: Math.max(2, v * 0.3), borderRadius: 2, background: ctx.season!.peak.includes(i + 1) ? '#3B5BDB' : '#D0D5DD' }} /><span style={{ fontSize: 10.5, color: '#667085' }}>{i + 1}</span></div>)}</div>}
    {notes.map((t, i) => <span key={i} style={{ ...sub, color: '#B54708' }}>{t}</span>)}
    <div style={{ borderTop: '1px solid #EAECF0', paddingTop: 10, display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}><b>내부 참고 — 순위 체크 등록 상품의 최근 30일</b><span style={{ ...sub, color: '#B42318', fontWeight: 600 }}>고객에게 업체·키워드를 그대로 말하지 마세요</span></div>
      {ctx.cases.length ? <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{ctx.cases.map((c, i) => <span key={i} className="chip">{c.same ? '같은 키워드' : c.keyword} <b style={{ color: col(c.dir) }}>{c.from} → {c.to}</b></span>)}</div> : <span style={sub}>{ctx.caseNote || '해당 사례가 없습니다'}</span>}
      {ctx.cases.length > 0 && <span style={sub}>같은 키워드 또는 같은 카테고리(앞 두 단계)로 등록된 상품 · 순위는 구간으로만 표시 · 30일 전 첫 기록 → 가장 최근 기록</span>}
    </div>
  </div>;
}
