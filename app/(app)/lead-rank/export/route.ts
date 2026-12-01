import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import * as XLSX from 'xlsx';
import { getProfile } from '@/lib/auth/session';
import { dropsWithContacts, kstNow, LEAD_ST } from '@/lib/leadRank';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
/** 하락표 엑셀 — ?only=nophone 이면 전화번호 없는 곳만, ?day=YYYY-MM-DD (기본 오늘). 총괄·대표만 */
export async function GET(req: NextRequest) {
  const me = await getProfile(); if (!me || !['admin', 'head'].includes(me.role)) return new NextResponse('forbidden', { status: 403 });
  const q = req.nextUrl.searchParams; const day = /^\d{4}-\d{2}-\d{2}$/.test(q.get('day') ?? '') ? q.get('day')! : kstNow().day; const only = q.get('only');
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  let { rows } = await dropsWithContacts(sb, day); if (only === 'nophone') rows = rows.filter(r => !r.phone);
  if (only === 'collector') {   // 수집기에 올리는 용도 — 전화 없는 곳만, 스토어(몰)별 한 줄. 수집기 결과 파일과 같은 앞쪽 열 이름
    const seen = new Set<string>(); const list = rows.filter(r => !r.phone && r.mall && !seen.has(r.mall) && seen.add(r.mall));
    const esc = (v: unknown) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const csv = '\uFEFF' + [['원본 키워드', 'No', '스토어명', '스토어 링크'], ...list.map((r, i) => [r.keyword, i + 1, r.mall, r.store_url || r.url])].map(a => a.map(esc).join(',')).join('\r\n');
    return new NextResponse(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="sellers_todo_${day}.csv"` } });
  }
  const aoa = [['키워드', '몰', '상품명', '상품 주소', '이전 순위', '오늘 순위', '변동', '비교한 날', '전화', '이메일', '상호', '대표자', '사업자등록번호', '연락처 출처', '콜 리스트 상태'],
    ...rows.map(r => [r.keyword, r.mall, r.title, r.url, r.rank_prev, r.rank_now > 100 ? '100위 밖' : r.rank_now, r.rank_now > 100 ? '이탈' : r.rank_now - r.rank_prev, r.prev_day, r.phone, r.email, r.company, r.rep, r.biz_no, r.src, LEAD_ST[r.lead_status] ?? ''])];
  const ws = XLSX.utils.aoa_to_sheet(aoa); ws['!cols'] = [14, 18, 40, 46, 9, 9, 7, 11, 15, 26, 20, 10, 16, 14].map(wch => ({ wch }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, '하락표');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return new NextResponse(new Uint8Array(buf), { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="rank-drop-${day}${only === 'nophone' ? '-nophone' : ''}.xlsx"` } });
}
