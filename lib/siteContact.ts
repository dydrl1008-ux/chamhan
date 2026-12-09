// 홈페이지 광고주 연락처 — 자사몰·홈페이지 하단 사업자정보(상호·대표자·전화·이메일·사업자번호·통신판매업 번호)를 서버에서 직접 읽는다.
//   · 첫 화면에 없으면 회사소개·이용약관·개인정보처리방침 같은 안쪽 페이지를 2개까지 더 본다
//   · 한국 쇼핑몰은 EUC-KR 인 곳이 있어 응답 헤더·meta 의 charset 으로 디코딩
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_M = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
export type SiteContact = { url: string; ok: boolean; err?: string; phones: string[]; mobile: string; email: string; biz: string; company: string; ceo: string; tongsin: string; from: string; tried: number };

async function getHtml(u: string, ua = UA): Promise<{ html: string; final: string; err?: string }> {
  try {
    const res = await fetch(u, { cache: 'no-store', redirect: 'follow', signal: AbortSignal.timeout(9000), headers: { 'User-Agent': ua, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'ko-KR,ko;q=0.9' } });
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
  // 상호: 이름표 뒤 값에서 다음 이름표(대표·사업자·주소·전화…) 앞까지만, 기호로 시작하거나 너무 짧으면 버리고 다음 후보
  let company = '';
  for (const m of t.matchAll(/(?:상호\s*명?|회사\s*명|법인\s*명|업체\s*명|쇼핑몰\s*명|company)\s*[:：]?\s*([^\n|/]{2,60})/gi)) {
    const v = m[1].split(/대표|사업자|주소|전화|tel|팩스|fax|이메일|e-?mail|통신판매|개인정보|ceo|owner|address/i)[0].replace(/^[^\w가-힣(]+|[^\w가-힣)]+$/g, '').trim();
    if (v.length >= 2 && !/=|사이트|소개|정보/.test(v)) { company = v.slice(0, 30); break; }
  }
  // 대표자: '대표 이사 홍길동'·'대표자명 : 홍길동' — 이름 자리에 이사·자명 같은 말이 잡히면 버림
  let ceo = '';
  for (const m of t.matchAll(/(?:대표\s*이사|대표\s*자?\s*(?:명|성명)?|ceo|owner|representative)\s*[:：]?\s*([가-힣]{2,4}|[A-Za-z][A-Za-z ]{1,20})/gi)) {
    const v = m[1].trim(); if (/^(이사|자명|번호|전화|메일|이메일|상호|주소|문의|자|명|성명|님)$/.test(v) || /^(이사|자명)/.test(v)) continue; ceo = v; break;
  }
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
  let home = await getHtml(u); let tried0 = 1;
  if (!home.html && /403|429|5\d\d|접속 실패|응답 없음/.test(home.err ?? '')) {   // 막힘·일시 오류 → 잠깐 쉬고 모바일 브라우저로, 그래도 안 되면 www 붙여서 한 번 더
    await new Promise(r => setTimeout(r, 1500));
    const alt = await getHtml(u, UA_M); tried0++; if (alt.html) home = alt;
    else { const h = new URL(u); if (!h.hostname.startsWith('www.')) { h.hostname = 'www.' + h.hostname; const w = await getHtml(h.href, UA_M); tried0++; if (w.html) home = w; } }
  }
  if (!home.html) return { url, ok: false, err: (home.err ?? '빈 응답') + ' (재시도 후)', ...empty, from: '', tried: tried0 };
  let best = extract(toText(home.html)); let from = tried0 > 1 ? '첫 화면(재접속)' : '첫 화면'; let tried = tried0;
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
