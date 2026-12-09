// 파워링크 광고주 수집 (테스트 단계) — 「파워링크 더보기」(ad.search.naver.com) 화면을 서버에서 직접 읽어 광고주를 순위대로 뽑는다.
//   · 한 페이지 25개, 키워드에 따라 7페이지 안팎. 저장은 아직 하지 않음 (어드민 테스트 화면 /cpc-test 에서 서버 접속 가능 여부 확인용)
//   · 광고 ID(nad-…)는 광고마다 고유 → 나중에 날짜별 비교(신규·이탈·순위 변동) 기준
//   · 「광고집행기간」은 네이버가 직접 보여 주는 구간(0~3개월 · 4~12개월 … 61개월 이상). 0~3개월 = 최근 시작
import { isBigMall } from '@/lib/bigMalls';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export type PlAd = { rank: number; page: number; adId: string; site: string; url: string; host: string; kind: '플레이스' | '블로그' | '스토어' | '홈페이지'; title: string; desc: string; period: string; months: number | null; big: boolean };
export type PlPage = { page: number; status: number; bytes: number; n: number; blocked: string | null; ms: number; probe?: Record<string, number>; raw?: string };

const ENT: Record<string, string> = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'", nbsp: ' ', '#39': "'" };
const unesc = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] ?? m);
const text = (s: string) => unesc(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u.replace(/^https?:\/\//, '').split('/')[0]; } };
function kindOf(u: string): PlAd['kind'] {
  const h = hostOf(u);
  if (/(^|\.)place\.naver\.com$/.test(h) || (h === 'map.naver.com' && /place/.test(u))) return '플레이스';
  if (/(^|\.)blog\.naver\.com$/.test(h)) return '블로그';
  if (/^(smartstore|brand|m\.smartstore)\.naver\.com$/.test(h)) return '스토어';
  return '홈페이지';
}
/** "광고집행기간 4~12개월" → 4 (구간 시작 개월), "61개월 이상" → 61, 없으면 null */
const monthsOf = (p: string) => { const m = p.match(/(\d+)\s*(?:~|개월)/); return m ? Number(m[1]) : null; };

export function parsePowerlink(html: string, page: number): PlAd[] {
  const h = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '');
  const out: PlAd[] = [];
  for (const raw of h.split(/<li data-index=["']/).slice(1)) {
    const li = raw.split(/class=["']paginate|id=["']footer/)[0];   // 광고 하나 = 다음 <li data-index 전까지 (안쪽 서브링크 </ul> 에서 자르면 광고집행기간이 빠짐)
    const pm = li.match(/data-nlog-params=(?:"([^"]+)"|'([^']+)')/); if (!pm) continue;   // 서버가 받는 원본은 작은따옴표, 브라우저 저장본은 큰따옴표
    let p: any; try { p = JSON.parse(unesc(pm[1] ?? pm[2])); } catch { continue; }
    if (!p?.ad_id) continue;
    const url = String(p.display_url ?? '');
    const site = text(li.match(/class=["']site["'][^>]*>([\s\S]*?)<\/a>/)?.[1] ?? '');
    const title = text(li.match(/class=["']tit_wrap["'][\s\S]*?class=["'](?:lnk_tit|tit)["'][^>]*>([\s\S]*?)<\/(?:a|span)>/)?.[1] ?? '');
    const desc = text(li.match(/class=["']link_desc["'][^>]*>([\s\S]*?)<\//)?.[1] ?? '');
    const period = (text(li).match(/광고집행기간\s*(\d+\s*~\s*\d+\s*개월|\d+\s*개월\s*이상)/)?.[1] ?? '').replace(/\s+/g, '');   // 0~3개월 · 4~12개월 · 13~24 · 25~36 · 37~60 · 61개월이상
    out.push({ rank: Number(p.cr_rank_legacy) || 0, page, adId: String(p.ad_id), site: site || title || hostOf(url), url, host: hostOf(url), kind: kindOf(url), title, desc, period, months: period ? monthsOf(period) : null, big: isBigMall(site) || /(^|\.)(gmarket|auction|11st|coupang|ssg|lotteon|kurly|cjonstyle|gsshop|homeplus|thehyundai|epost|enuri|danawa)\./.test(hostOf(url) + '.') });
  }
  return out;
}

async function getPage(kw: string, page: number): Promise<{ html: string; info: PlPage }> {
  const t0 = Date.now();
  const u = `https://ad.search.naver.com/search.naver?where=ad&query=${encodeURIComponent(kw)}&pagingIndex=${page}`;
  try {
    const res = await fetch(u, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'ko-KR,ko;q=0.9', Referer: `https://search.naver.com/search.naver?query=${encodeURIComponent(kw)}` } });
    const html = res.status === 200 ? await res.text() : '';
    const blocked = res.status !== 200 ? `HTTP ${res.status}${res.headers.get('location') ? ' → ' + res.headers.get('location')!.slice(0, 60) : ''}`
      : /비정상적인 검색이 감지|\/sorry\/unauth/.test(html) ? '차단 페이지(비정상 검색 감지)' : html.length < 20000 && page === 1 ? `응답이 너무 짧음 (${html.length}B)` : null;   // 2페이지부터 짧은 응답 = 광고가 끝난 빈 페이지 (막힘 아님)
    return { html: blocked ? '' : html, info: { page, status: res.status, bytes: html.length, n: 0, blocked, ms: Date.now() - t0 } };
  } catch (e: any) { return { html: '', info: { page, status: 0, bytes: 0, n: 0, blocked: '접속 실패: ' + String(e?.message ?? e).slice(0, 80), ms: Date.now() - t0 } }; }
}

/** 키워드 하나의 파워링크 광고주 전체. 광고가 없는 페이지가 나오거나 maxPages 에서 멈춘다 */
export async function fetchPowerlink(keyword: string, maxPages = 7): Promise<{ ads: PlAd[]; pages: PlPage[] }> {
  const kw = keyword.trim().replace(/\s+/g, ' '); if (!kw) throw new Error('키워드를 입력하세요');
  const ads: PlAd[] = []; const pages: PlPage[] = []; const seen = new Set<string>();
  for (let pg = 1; pg <= Math.min(10, Math.max(1, maxPages)); pg++) {
    const { html, info } = await getPage(kw, pg);
    const got = html ? parsePowerlink(html, pg).filter(a => !seen.has(a.adId)) : [];
    got.forEach(a => seen.add(a.adId)); info.n = got.length; pages.push(info); ads.push(...got);
    if (html && !got.length) {   // 받긴 받았는데 못 읽음 → 원인 확인용 흔적 개수 + 원본 (테스트 화면 내려받기)
      const c = (re: RegExp) => (html.match(re) ?? []).length;
      info.probe = { '광고ID(nad-)': c(/nad-[am]\d{3}-\d{2}-\d+/g), 'data-nlog-params': c(/data-nlog-params=/g), '<li data-index': c(/<li data-index="/g), '광고집행기간': c(/광고집행기간/g), 'lnk_tit': c(/lnk_tit/g), '검색결과 없음': c(/검색결과가 없|광고가 없/g) };
      info.raw = html;
    }
    if (info.blocked || !got.length) break;
    await new Promise(r => setTimeout(r, 400 + Math.random() * 400));
  }
  return { ads, pages };
}
