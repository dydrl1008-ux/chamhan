// 순위 체크 대량 등록 — 엑셀·시트에서 복사해 붙여 넣은 줄을 읽는다 (화면·서버 공용. 서버 전용 코드를 넣지 말 것)
//   한 줄 = 상품 하나:  업체 | 상품 URL | 키워드(쉼표로 여러 개) | 메모
//   · 칸은 탭으로 나뉜다(엑셀·시트 복사). 탭 없이 적은 줄은 URL 앞을 업체, 뒤를 키워드로 본다
//   · 첫 줄이 머리글(업체·URL·키워드·메모)이면 그 순서대로 읽는다 — 칸 순서가 달라도 된다
//   · 같은 상품이 여러 줄이면 키워드를 합친다
export const BULK_MAX = 2000;   // 한 번에 등록하는 (상품 × 키워드) 수
export const KW_MAX = 40;       // 이보다 긴 키워드는 순위 조회 대상에서 빠지므로 받지 않는다
export type BulkRow = { line: number; group: string; url: string; keywords: string[]; memo: string };
export type BulkBad = { line: number; text: string; why: string };
const URL_RE = /https?:\/\/[^\s"'<>|]+/i, TARGET_RE = /\/(products|catalog)\/(\d+)/i;
const nextSep = (s: string, i: number) => { let e = i; while (e < s.length && s[e] !== '\t' && s[e] !== '\n') e++; return e; };

/** 붙여 넣은 글 → 줄(칸 배열). 따옴표로 감싼 칸 안의 줄바꿈·탭은 그 칸의 내용으로 둔다 (엑셀이 여러 줄짜리 칸을 그렇게 복사한다) */
function records(text: string): { line: number; cells: string[] }[] {
  const out: { line: number; cells: string[] }[] = []; const s = text.replace(/\r\n?/g, '\n'); let i = 0, line = 1;
  while (i < s.length) {
    const start = line; const cells: string[] = [];
    for (;;) {
      let cell = '';
      if (s[i] === '"') {   // 따옴표 칸 — 닫는 따옴표 바로 뒤가 탭·줄 끝일 때만 인정하고, 아니면 글자 그대로 읽는다
        let j = i + 1, buf = '', closed = false, nl = 0;
        while (j < s.length) { if (s[j] === '"') { if (s[j + 1] === '"') { buf += '"'; j += 2; continue; } closed = j + 1 >= s.length || s[j + 1] === '\t' || s[j + 1] === '\n'; break; } if (s[j] === '\n') nl++; buf += s[j++]; }
        if (closed && nl <= 30) { cell = buf; line += nl; i = j + 1; } else { const e = nextSep(s, i); cell = s.slice(i, e); i = e; }
      } else { const e = nextSep(s, i); cell = s.slice(i, e); i = e; }
      cells.push(cell.trim());
      if (s[i] === '\t') { i++; continue; }
      if (s[i] === '\n') { i++; line++; }
      break;
    }
    if (cells.some(Boolean)) out.push({ line: start, cells });
  }
  return out;
}

export function parseBulk(text: string): { rows: BulkRow[]; bad: BulkBad[]; items: number } {
  const byKey = new Map<string, BulkRow>(); const bad: BulkBad[] = []; let first = true; let head: { g: number; u: number; k: number; m: number } | null = null;
  for (const { line, cells } of records(text)) {
    const shown = cells.filter(Boolean).join(' | ').slice(0, 80);
    if (first) { first = false;
      if (!cells.some(c => URL_RE.test(c))) {   // URL 이 없는 첫 줄은 머리글로 본다
        const ix = (re: RegExp) => cells.findIndex(c => re.test(c.replace(/\s/g, '')));
        const h = { g: ix(/^(업체|그룹|상호|스토어|몰)/), u: ix(/url|링크|주소/i), k: ix(/키워드/), m: ix(/메모|비고/) };
        if (h.u >= 0 || h.k >= 0 || h.g >= 0) { if (h.u >= 0 && h.k >= 0) head = h; continue; }
      }
    }
    const ui = head ? (URL_RE.test(cells[head.u] ?? '') ? head.u : -1) : cells.findIndex(c => URL_RE.test(c));
    if (ui < 0) { bad.push({ line, text: shown, why: '상품 URL이 없습니다' }); continue; }
    const cell = cells[ui]; const m = cell.match(URL_RE)!; const url = m[0].replace(/[),.;]+$/, '');
    const t = url.match(TARGET_RE); if (!t) { bad.push({ line, text: shown, why: '상품 링크(…/products/숫자)나 원부 링크(…/catalog/숫자)가 아닙니다' }); continue; }
    let group = '', kwCell = '', memo = '';
    if (head) { group = cells[head.g] ?? ''; kwCell = cells[head.k] ?? ''; memo = head.m >= 0 ? cells[head.m] ?? '' : ''; }
    else {   // 머리글 없음 — URL 바로 앞 칸이 업체, 뒤 첫 칸이 키워드, 그다음이 메모. 한 칸에 다 적은 줄은 URL 앞뒤로 나눈다
      const pre = cell.slice(0, m.index).trim(), post = cell.slice(m.index! + m[0].length).trim();
      group = pre || (ui > 0 ? cells[ui - 1] : ''); const rest = [post, ...cells.slice(ui + 1)].filter(Boolean); kwCell = rest[0] ?? ''; memo = rest[1] ?? '';
    }
    group = group.replace(/[|,\s]+$/, '').replace(/\s+/g, ' ').trim().slice(0, 60); memo = memo.replace(/\s+/g, ' ').trim().slice(0, 200);
    const kws: string[] = []; let long = '';
    for (const k0 of kwCell.split(/[\n,，]/)) { const k = k0.trim().replace(/\s+/g, ' '); if (!k) continue; if (k.length > KW_MAX) { long ||= k; continue; } if (!kws.includes(k)) kws.push(k); }
    if (long) bad.push({ line, text: long.slice(0, 40) + '…', why: `${KW_MAX}자를 넘는 키워드는 뺐습니다` });
    if (!kws.length) { bad.push({ line, text: shown, why: '키워드가 없습니다' }); continue; }
    const key = t[1].toLowerCase() + t[2]; const had = byKey.get(key);
    if (had) { for (const k of kws) if (!had.keywords.includes(k)) had.keywords.push(k); if (!had.group && group) had.group = group; if (!had.memo && memo) had.memo = memo; }
    else byKey.set(key, { line, group, url, keywords: kws, memo });
  }
  const rows = [...byKey.values()]; return { rows, bad, items: rows.reduce((a, r) => a + r.keywords.length, 0) };
}
