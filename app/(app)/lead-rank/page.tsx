import { redirect } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';
import { getProfile } from '@/lib/auth/session';
import { PageHeader, Section, Empty } from '@/components/ui';
import { leadRankCfg, kstNow, START_HM, END_HM, MAX_FAIL } from '@/lib/leadRank';
import Client from './Client';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** 콜 리스트용 순위 수집 현황 (1단계) — 총괄·대표만. 아직 콜 리스트·배분에는 연결돼 있지 않다 */
export default async function Page() {
  const p = await getProfile(); if (!p) redirect('/login');
  if (!(p.role === 'admin' || p.role === 'head')) return <div style={{ display: 'grid', gap: 14 }}><PageHeader title="콜 리스트 순위 수집" /><div className="card"><Empty>총괄·대표만 볼 수 있습니다.</Empty></div></div>;
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { day } = kstNow(); const cfg = await leadRankCfg(sb);
  const c = (q: any) => q.then((r: any) => r.count ?? 0);
  const [total, done, failed, off, dropCnt, { data: first }, { data: last }, { data: speed }, { data: drops }, { data: fails }, { data: days }] = await Promise.all([
    c(sb.from('lead_kw').select('keyword', { count: 'exact', head: true }).eq('active', true)),
    c(sb.from('lead_kw').select('keyword', { count: 'exact', head: true }).eq('active', true).eq('last_day', day)),
    c(sb.from('lead_kw').select('keyword', { count: 'exact', head: true }).eq('active', true).eq('try_day', day).gte('fail', MAX_FAIL).or(`last_day.is.null,last_day.lt.${day}`)),
    c(sb.from('lead_kw').select('keyword', { count: 'exact', head: true }).eq('active', false)),
    c(sb.from('lead_kw_drop').select('keyword', { count: 'exact', head: true }).eq('day', day)),
    sb.from('lead_kw').select('last_at').eq('last_day', day).order('last_at', { ascending: true }).limit(1),
    sb.from('lead_kw').select('last_at').eq('last_day', day).order('last_at', { ascending: false }).limit(1),
    sb.from('lead_kw').select('last_ms').eq('last_day', day).order('last_at', { ascending: false }).limit(200),
    sb.from('lead_kw_drop').select('keyword,mall,url,title,rank_prev,rank_now,prev_day').eq('day', day).order('rank_prev', { ascending: true }).limit(300),
    sb.from('lead_kw').select('keyword,fail,last_err').eq('try_day', day).gt('fail', 0).or(`last_day.is.null,last_day.lt.${day}`).order('fail', { ascending: false }).limit(30),
    sb.from('lead_kw_snap').select('day').order('day', { ascending: false }).limit(1),
  ]);
  const ms = (speed ?? []).map((x: any) => x.last_ms).filter(Boolean) as number[]; const avg = ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length / 1000 : 0;
  const t = (s?: string) => s ? new Date(new Date(s).getTime() + 9 * 3600e3).toISOString().slice(11, 16) : '';
  const left = Math.max(0, total - done - failed);
  return <div style={{ display: 'grid', gap: 20 }}>
    <PageHeader title="콜 리스트 순위 수집" badge={<span className="pill">1단계 · 시험</span>}
      desc={`키워드별 상위 100위를 하루 한 번 조회해 기록하고 전날과 비교합니다 · ${START_HM}~${END_HM} 사이 5분마다 이어서 조회 · 아직 콜 리스트·배분에는 반영되지 않습니다`}
      help={<>조회 1건마다 비용이 발생합니다. 「시험 조회」로 속도와 비용을 먼저 확인한 뒤 켜세요. 하락 기준은 기존 방식과 같습니다 — 40위 안에 있던 몰이 10위 이상 밀렸거나 100위 밖으로 나간 경우. 몰 이름이 없는 가격비교 상품은 기록만 하고 하락 대상에는 넣지 않습니다.</>} />
    <Section title="오늘" sub={day}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        {[['키워드', `${total.toLocaleString()}개`, off ? `꺼 둔 키워드 ${off}개` : ''], ['조회 완료', `${done.toLocaleString()}개`, first?.[0]?.last_at ? `${t(first[0].last_at)} ~ ${t(last?.[0]?.last_at)}` : '아직 없음'], ['남음', `${left.toLocaleString()}개`, avg && left ? `지금 속도로 약 ${Math.round(left * avg / cfg.conc / 60 / 0.77)}분` : ''], ['실패', `${failed}개`, `${MAX_FAIL}번 실패하면 오늘은 건너뜀`], ['조회 1건 평균', avg ? `${avg.toFixed(1)}초` : '-', `동시 ${cfg.conc}개`], ['하락 업체', `${dropCnt.toLocaleString()}곳`, days?.[0]?.day && days[0].day !== day ? '' : '전날 기록이 있어야 나옵니다']].map(([k, v, s]) =>
          <div key={k} className="card" style={{ padding: 14 }}><div className="cell-sub">{k}</div><div className="num" style={{ fontSize: 22, fontWeight: 800 }}>{v}</div><div className="cell-sub">{s}</div></div>)}
      </div>
    </Section>
    <Client on={cfg.on} conc={cfg.conc} note={cfg.note} />
    <Section title="하락 업체 미리보기" sub={`${dropCnt.toLocaleString()}곳 중 ${Math.min(300, dropCnt)}곳 · 콜 리스트에는 아직 들어가지 않습니다`} flush>
      {drops?.length ? <div className="tbl-wrap"><table><thead><tr><th>키워드</th><th>몰</th><th>상품</th><th className="num">이전</th><th className="num">오늘</th><th>비교한 날</th></tr></thead><tbody>
        {drops.map((d: any) => <tr key={d.keyword + d.mall}><td>{d.keyword}</td><td><b>{d.mall}</b></td><td className="cell-sub">{d.url ? <a href={d.url} target="_blank" rel="noreferrer">{d.title || '상품 열기'}</a> : d.title}</td><td className="num">{d.rank_prev}위</td><td className="num" style={{ color: 'var(--bad-ink)', fontWeight: 700 }}>{d.rank_now > 100 ? '100위 밖' : `${d.rank_now}위`}</td><td className="cell-sub">{String(d.prev_day).slice(5).replace('-', '/')}</td></tr>)}
      </tbody></table></div> : <div style={{ padding: 20 }}><Empty>아직 없습니다. 같은 키워드를 이틀 이상 조회해야 비교할 수 있습니다.</Empty></div>}
    </Section>
    {!!fails?.length && <Section title="오늘 실패한 키워드" sub="최대 30개" flush>
      <div className="tbl-wrap"><table><thead><tr><th>키워드</th><th className="num">실패</th><th>사유</th></tr></thead><tbody>
        {fails.map((f: any) => <tr key={f.keyword}><td>{f.keyword}</td><td className="num">{f.fail}</td><td className="cell-sub">{f.last_err}</td></tr>)}
      </tbody></table></div>
    </Section>}
  </div>;
}
