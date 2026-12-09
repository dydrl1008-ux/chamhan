// 홈페이지 광고주 연락처 — 자사몰·홈페이지 하단 사업자정보(상호·대표자·전화·이메일·사업자번호·통신판매업 번호)를 서버에서 직접 읽는다.
//   · 첫 화면에 없으면 회사소개·이용약관·개인정보처리방침 같은 안쪽 페이지를 2개까지 더 본다
//   · 한국 쇼핑몰은 EUC-KR 인 곳이 있어 응답 헤더·meta 의 charset 으로 디코딩
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export type SiteContact = { url: string; ok: boolean; err?: string; phones: string[]; mobile: string; email: string; biz: string; company: string; ceo: string; tongsin: string; from: string; tried: number };

async function getHtml(u: string): Promise<{ html: string; final: string; err?: string }> {
  try {
    const res = await fetch(u, { cache: 'no-store', redirect: 'follow', signal: AbortSignal.timeout(9000), headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'ko-KR,ko;q=0.9' } });
    if (!res.ok) return { html: '', final: res.url || u, err: `HTTP ${res.status}` };
    const buf = new Uint8Array(await res.arrayBuffer()).slice(0, 3_000_000);
    const head = new TextDecoder('latin1').decode(buf.slice(0, 4000));
    let cs = ((res.headers.get('content-type') ?? '').match(/charset=([\w-]+)/i)?.[1] ?? head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? 'utf-8').toLowerCase();
    if (/ks_c_5601|euckr|cp949|x-windows-949/.test(cs)) cs = 'euc-kr';
    let html: string; try { html = new TextDecoder(cs).decode(buf); } catch { html = new TextDecoder('utf-8').decode(buf); }
    return { html, final: res.url || u };
  } catch (e: any) { return { html: '', final: u, err: /timeout|abort/i.test(String(e?.name ?? e)) ? '응답 없음(9초)' : '접속 실패' }; }
}

const ENT: Record<string, string> = { amp: '&', quot: '"', lt: '<', gt: '>', nbsp: ' ', '#39': "'", middot: '·' };
const toText = (h: string) => h.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|dd|dt|tr|span)>/gi, ' | ').replace(/<[^>]+>/g, ' ')
  .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] ?? m).replace(/[ \t ]+/g, ' ');

const PHONE = /(?<![\d-])(0(?:2|[3-6][1-5]|70|10|50\d)|1[5-9]\d{2})[\s.)-]{0,2}(\d{3,4})[\s.-]{1,2}(\d{4})(?![\d-])/g;
const PHONE4 = /(?<![\d-])(1[5-9]\d{2})[\s.-](\d{4})(?![\d-])/g;   // 1588-0000 같은 대표번호 (가운데 자리 없음)
const fmt = (a: string, b: string, c?: string) => c ? `${a}-${b}-${c}` : `${a}-${b}`;

export function extract(text: string) {
  const t = text; const footer = t.slice(Math.max(0, t.length - 6000));   // 사업자정보는 대개 맨 아래
  const biz = (t.match(/(?<!\d)(\d{3})[-\s](\d{2})[-\s](\d{5})(?!\d)/) ?? []).slice(1, 4).join('-');
  const tongsin = (t.match(/제?\s?(\d{4})\s?-\s?([가-힣A-Za-z]+)\s?-\s?(\d{2,6})\s?호?/) ?? [])[0]?.replace(/\s/g, '') ?? '';
  const emails = [...new Set((t.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? []).filter(e => !/\.(png|jpe?g|gif|svg|webp|css|js)$|example|sentry|wixpress|domain\.com|email\.com|yourmail/i.test(e)))];
  // 전화: '전화·TEL·고객센터·대표번호·CS·상담' 근처 번호를 먼저, 팩스 번호는 뺀다
  const scored: { n: string; s: number }[] = [];
  const scan = (src: string, bonus: number) => {
    for (const re of [PHONE, PHONE4]) { re.lastIndex = 0; let m: RegExpExecArray | null;
      while ((m = re.exec(src))) {
        const before = src.slice(Math.max(0, m.index - 25), m.index);
        if (/(fax|팩스)[^|\d]{0,6}$|(^|\s)F\s*[.:]\s*$/i.test(before)) continue;   // 바로 앞 이름표가 팩스인 번호만 뺀다
        const n = re === PHONE ? fmt(m[1], m[2], m[3]) : fmt(m[1], m[2]);
        scored.push({ n, s: bonus + (/(전화|tel|고객센터|대표번호|c\/?s|상담|문의|연락처|phone|call)/i.test(before) ? 5 : 0) + (/^010/.test(n) ? 1 : 0) });
      } }
  };
  scan(footer, 2); scan(t, 0);
  const best = new Map<string, number>(); scored.forEach(x => best.set(x.n, Math.max(best.get(x.n) ?? 0, x.s)));
  const phones = [...best.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 4);
  const pick = (re: RegExp) => (t.match(re)?.[1] ?? '').trim().replace(/[|:：,].*$/, '').trim().slice(0, 30);
  const company = pick(/(?:상호명?|회사명|법인명|업체명|쇼핑몰명|COMPANY)\s*[:：]?\s*([^\n|/]{2,40})/i);
  const ceo = pick(/(?:대표자?명?|대표이사|CEO|OWNER)\s*[:：]?\s*([가-힣]{2,5}(?:\s*,\s*[가-힣]{2,5})?|[A-Za-z]{2,20})/i);
  return { biz, tongsin, email: emails[0] ?? '', phones, mobile: phones.find(p => p.startsWith('010')) ?? '', company, ceo };
}
const score = (x: ReturnType<typeof extract>) => (x.biz ? 2 : 0) + (x.phones.length ? 2 : 0) + (x.email ? 1 : 0);

/** 안쪽 후보 페이지: 회사소개·이용약관·개인정보처리방침 (카페24 /member/agreement.html 등) */
function innerLinks(html: string, base: string): string[] {
  const out: string[] = []; const re = /<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]{0,80}?)<\/a>/gi; let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && out.length < 30) {
    const label = m[2].replace(/<[^>]+>/g, '').trim(); const href = m[1];
    if (/javascript:|mailto:|tel:/i.test(href)) continue;
    if (/회사\s?소개|about|company|이용\s?약관|agreement|terms|개인정보|privacy|사업자\s?정보/i.test(label + ' ' + href)) { try { const u = new URL(href, base); if (u.hostname === new URL(base).hostname) out.push(u.href); } catch { /* 잘못된 주소 */ } }
  }
  return [...new Set(out)].sort((a, b) => (/company|about|회사/i.test(b) ? 1 : 0) - (/company|about|회사/i.test(a) ? 1 : 0)).slice(0, 2);
}

export async function siteContact(url: string): Promise<SiteContact> {
  const empty = { phones: [], mobile: '', email: '', biz: '', company: '', ceo: '', tongsin: '' };
  const u = /^https?:\/\//.test(url) ? url : 'https://' + url;
  const home = await getHtml(u);
  if (!home.html) return { url, ok: false, err: home.err ?? '빈 응답', ...empty, from: '', tried: 1 };
  let best = extract(toText(home.html)); let from = '첫 화면'; let tried = 1;
  if (!(best.phones.length && best.biz)) {
    for (const link of innerLinks(home.html, home.final)) {
      const r = await getHtml(link); tried++; if (!r.html) continue;
      const x = extract(toText(r.html));
      const merged = { ...best, biz: best.biz || x.biz, tongsin: best.tongsin || x.tongsin, email: best.email || x.email, company: best.company || x.company, ceo: best.ceo || x.ceo, phones: [...new Set([...best.phones, ...x.phones])].slice(0, 4) };
      if (score(merged) > score(best)) { const had = score(best) > 0; best = { ...merged, mobile: merged.phones.find(p => p.startsWith('010')) ?? '' }; const path = decodeURI(new URL(link).pathname); from = had ? `${from} + ${path}` : path; }
      if (best.phones.length && best.biz) break;
    }
  }
  const ok = !!(best.phones.length || best.email || best.biz);
  return { url, ok, err: ok ? undefined : home.html.length < 3000 ? '내용이 거의 없는 화면(스크립트로 그리는 사이트)' : '사업자정보를 못 찾음', ...best, from: ok ? from : '', tried };
}

/** 여러 홈페이지를 conc 개씩 동시에 */
export async function siteContacts(urls: string[], conc = 6): Promise<SiteContact[]> {
  const out: SiteContact[] = new Array(urls.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(conc, urls.length) }, async () => { while (i < urls.length) { const k = i++; out[k] = await siteContact(urls[k]); } }));
  return out;
}
