// 공정위 통신판매사업자 파일(ftc_mail_biz) — 광고 랜딩 도메인·사업자번호로 사업자 정보 찾기
//   · 파일의 전화는 휴대폰이면 '010-개인정보', 이메일은 일부 '*' 로 가려져 있음 → 가려진 값은 저장하지 않는다
import { domainToUnicode } from 'url';
type Sb = { from: (t: string) => any };
export type FtcRow = { domain: string; brno: string; company: string; ceo: string; phone: string; email: string; status: string; mll_no: string };

/** 'https://www.Foo.co.kr/shop' → 'foo.co.kr' · 스마트스토어·브랜드스토어는 'smartstore.naver.com/슬러그' 까지 */
export function normHost(raw: string): string {
  let s = String(raw ?? '').trim().toLowerCase().replace(/\(.*?\)/g, '').replace(/^[^a-z0-9가-힣]+/, '');
  if (!s || s === 'null') return '';
  s = s.replace(/^https?:\/\//, '').replace(/^www\d?\./, '').replace(/^m\./, '');
  const [host, ...path] = s.split(/[/?#]/); if (!host || !host.includes('.')) return '';
  let h = host.replace(/:\d+$/, ''); if (h.startsWith('xn--') || h.includes('.xn--')) { try { h = domainToUnicode(h) || h; } catch { /* 그대로 */ } }
  if (/^(smartstore|brand)\.naver\.com$/.test(h)) return path[0] ? `${h}/${path[0]}` : '';
  return h;
}

/** 도메인(들)·사업자번호(들)로 찾기 — 정상영업 우선, 전화 있는 줄 우선 */
export async function ftcLookup(sb: Sb, hosts: string[], brnos: string[] = []): Promise<{ byHost: Record<string, FtcRow>; byBrno: Record<string, FtcRow>; err?: string }> {
  const pick = (rows: FtcRow[]) => rows.sort((a, b) => (+(b.status === '정상영업') - +(a.status === '정상영업')) || (+!!b.phone - +!!a.phone) || (+!!b.email - +!!a.email))[0];
  const byHost: Record<string, FtcRow> = {}; const byBrno: Record<string, FtcRow> = {};
  const H = [...new Set(hosts.filter(Boolean))], B = [...new Set(brnos.map(b => b.replace(/\D/g, '')).filter(b => b.length === 10))];
  if (H.length) { const { data, error } = await sb.from('ftc_mail_biz').select('*').in('domain', H); if (error) return { byHost, byBrno, err: error.message };
    const g: Record<string, FtcRow[]> = {}; (data ?? []).forEach((r: FtcRow) => (g[r.domain] ??= []).push(r)); Object.entries(g).forEach(([k, v]) => byHost[k] = pick(v)); }
  if (B.length) { const { data, error } = await sb.from('ftc_mail_biz').select('*').in('brno', B); if (error) return { byHost, byBrno, err: error.message };
    const g: Record<string, FtcRow[]> = {}; (data ?? []).forEach((r: FtcRow) => (g[r.brno] ??= []).push(r)); Object.entries(g).forEach(([k, v]) => byBrno[k] = pick(v)); }
  return { byHost, byBrno };
}
