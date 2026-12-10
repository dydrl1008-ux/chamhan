// 홈 「내 위젯」 — 내 메뉴(★)에 담은 기능을 홈 맨 위 카드로 보여 준다. 서버 전용
// 숫자는 각 화면이 쓰는 것과 같은 조건으로 센다 (아래 함수마다 어느 화면의 어떤 숫자인지 적어 둠). 숫자를 못 읽으면 그 카드는 '바로 가기'로만 나온다
import { supabaseServer } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { todayKST, fmtKST } from '@/lib/date/kst';
import type { Profile } from '@/lib/auth/session';
import { pickPins, widgetKind, widgetOrder, type PinItem } from '@/lib/menu';
import { getUserNav, menuCtxOf } from '@/lib/userNav';

/** n 큰 숫자 · unit 숫자 뒤 글자 · tone 숫자 색(0 이면 색 없음) · lines 아래 작은 글 (2줄까지) */
export type WidgetNum = { n: number; unit: string; tone?: 'bad' | 'wait'; lines: string[] };
export type WidgetCard = { href: string; title: string; group: string } & (
  | { kind: 'num'; num: WidgetNum }
  | { kind: 'diag' }                    // 쇼핑 진단: 상품 주소 + 키워드 → 바로 진단
  | { kind: 'index' }                   // 시크릿 지수: 키워드 → 바로 조회
  | { kind: 'quote'; last: string }     // 견적서: 새로 쓰기 + 최근 저장
  | { kind: 'link'; note?: string });   // 그 밖의 메뉴: 바로 가기
export type HomeWidgetsData = { cards: WidgetCard[]; hidden: { href: string; title: string }[] } | null;

const cnt = (r: { count: number | null; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.count ?? 0; };
const cut = (t: unknown, n: number) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

/** 오늘의 콜 리스트 — 「오늘의 콜 리스트」 화면 제목 아래 숫자와 같다.
 *  총괄·어드민: 전체 현황(전체 N곳 · 남음 N곳) / 그 밖: 본인 배정분(오늘 N곳 중 N곳 남음 · 관심 N) */
async function callsNum(p: Profile, today: string): Promise<WidgetNum> {
  const sb = supabaseServer();
  if (p.role === 'admin' || p.role === 'head') {
    const { data, error } = await sb.rpc('leads_today_summary', { p_date: today }); if (error) throw new Error(error.message);
    const rows = (data ?? []) as { status: string; cnt: number }[]; const tot = rows.reduce((a, r) => a + Number(r.cnt), 0); const left = rows.filter(r => r.status === 'assigned').reduce((a, r) => a + Number(r.cnt), 0);
    return { n: left, unit: '곳 남음', lines: [tot ? `오늘 전체 ${tot.toLocaleString('ko-KR')}곳 배분 (전 직원)` : '오늘 배분된 리스트가 없습니다'] };
  }
  const q = () => sb.from('leads').select('id', { count: 'exact', head: true }).eq('assigned_to', p.id);
  const [t, l, i] = await Promise.all([q().eq('assigned_date', today), q().eq('assigned_date', today).eq('status', 'assigned'), q().eq('status', 'interested')]);
  const tot = cnt(t), left = cnt(l), int = cnt(i);
  return { n: left, unit: '곳 남음', lines: [tot ? `오늘 ${tot.toLocaleString('ko-KR')}곳 배분 · 관심 ${int.toLocaleString('ko-KR')}` : `오늘 배분된 업체가 없습니다${int ? ` · 관심 ${int.toLocaleString('ko-KR')}` : ''}`] };
}
/** 내 DB — 「내 DB」 화면의 「오늘·지난 약속」 탭과 같은 조건: 지우지 않은 내 DB 중 상태가 진행·부재이고 알람 날짜가 오늘이거나 지난 것 */
async function myDbNum(p: Profile, today: string): Promise<WidgetNum> {
  const sb = supabaseAdmin(); const q = () => sb.from('my_db').select('id', { count: 'exact', head: true }).eq('owner_id', p.id).is('deleted_at', null);
  const [a, d, t] = await Promise.all([q(), q().in('status', ['진행', '부재']).lte('next_on', today), q().in('status', ['진행', '부재']).eq('next_on', today)]);
  const all = cnt(a), due = cnt(d), td = cnt(t);
  return { n: due, unit: '건 오늘·지난 약속', tone: 'wait', lines: [all ? `오늘 ${td.toLocaleString('ko-KR')}건 · 지난 약속 ${(due - td).toLocaleString('ko-KR')}건 · 전체 ${all.toLocaleString('ko-KR')}건` : '아직 담은 DB 가 없습니다'] };
}
/** 순위 체크 — 「순위 체크」 화면 맨 위 숫자(변동 하락 상품 · 상승 · 100위 밖 · 모니터링 상품 수)와 같다. 본인이 등록한 상품 기준 (0127 rank_watch_summary) */
async function rankNum(p: Profile): Promise<WidgetNum> {
  const { data, error } = await supabaseAdmin().rpc('rank_watch_summary', { p_user: p.id }); if (error) throw new Error(error.message);
  const r = (Array.isArray(data) ? data[0] : data) as { total: number; down: number; up: number; out100: number; last_at: string | null } | null;
  if (!r || !r.total) return { n: 0, unit: '건 하락', lines: ['등록한 상품이 없습니다'] };
  return { n: Number(r.down), unit: '건 하락', tone: 'bad', lines: [`모니터링 상품 ${Number(r.total).toLocaleString('ko-KR')}개 · 상승 ${Number(r.up).toLocaleString('ko-KR')} · 100위 밖 ${Number(r.out100).toLocaleString('ko-KR')}`, r.last_at ? `마지막 조회 ${fmtKST(r.last_at)} · 직전 조회 대비` : '아직 조회 전'] };
}
/** 정산 승인 대기 — 왼쪽 메뉴 배지 · 「정산 승인 대기」 화면과 같은 건수 (처리 안 됐고 숨기지 않은 건) */
async function pendingNum(): Promise<WidgetNum> {
  const r = await supabaseServer().from('settlement_pending').select('first_seen', { count: 'exact' }).is('resolved_at', null).is('dismissed_at', null).order('first_seen', { ascending: true }).limit(1);
  const n = cnt(r); const old = (r.data ?? [])[0]?.first_seen as string | undefined;
  return { n, unit: '건 승인 대기', tone: 'bad', lines: [n ? `가장 오래된 건 ${fmtKST(old)}` : '대기 중인 건이 없습니다'] };
}
/** 알림 — 왼쪽 메뉴 배지와 같은 건수 (안 읽은 알림 전체) */
async function notiNum(p: Profile): Promise<WidgetNum> {
  const r = await supabaseServer().from('notifications').select('title,created_at', { count: 'exact' }).eq('user_id', p.id).is('read_at', null).order('created_at', { ascending: false }).limit(1);
  const n = cnt(r); const last = (r.data ?? [])[0] as { title: string; created_at: string } | undefined;
  return { n, unit: '건 안 읽음', tone: 'wait', lines: n && last ? [cut(last.title, 60), `${fmtKST(last.created_at)} 받음`] : ['안 읽은 알림이 없습니다'] };
}
/** 금일 이슈 — 왼쪽 메뉴 배지와 같은 건수 (게시 중인 최근 이슈 50건 중 내가 확인 안 한 것) */
async function issuesNum(p: Profile): Promise<WidgetNum> {
  const sb = supabaseServer();
  const [i, rd] = await Promise.all([sb.from('issues').select('id,title,issue_date').eq('is_active', true).order('issue_date', { ascending: false }).limit(50), sb.from('issue_reads').select('issue_id').eq('user_id', p.id)]);
  if (i.error) throw new Error(i.error.message); if (rd.error) throw new Error(rd.error.message);
  const read = new Set((rd.data ?? []).map(x => x.issue_id)); const un = (i.data ?? []).filter(x => !read.has(x.id));
  return { n: un.length, unit: '건 미확인', tone: 'wait', lines: un.length ? [cut(un[0].title, 60)] : [(i.data ?? []).length ? '모두 확인했습니다' : '게시 중인 이슈가 없습니다'] };
}
/** 견적서 — 내가 마지막으로 저장한 견적서 한 줄 */
async function quoteLast(p: Profile): Promise<string> {
  const { data, error } = await supabaseAdmin().from('quotes').select('title,updated_at').eq('owner_id', p.id).order('updated_at', { ascending: false }).limit(1); if (error) throw new Error(error.message);
  const q = (data ?? [])[0] as { title: string; updated_at: string } | undefined;
  return q ? `최근 저장: ${cut(q.title || '견적서', 24)} · ${fmtKST(q.updated_at)}` : '저장한 견적서가 아직 없습니다';
}

async function card(p: Profile, i: PinItem, today: string): Promise<WidgetCard> {
  const base = { href: i.href, title: i.label, group: i.group }; const k = widgetKind(i.href);
  try {
    if (k === 'calls') return { ...base, kind: 'num', num: await callsNum(p, today) };
    if (k === 'mydb') return { ...base, kind: 'num', num: await myDbNum(p, today) };
    if (k === 'rank') return { ...base, kind: 'num', num: await rankNum(p) };
    if (k === 'pending') return { ...base, kind: 'num', num: await pendingNum() };
    if (k === 'noti') return { ...base, kind: 'num', num: await notiNum(p) };
    if (k === 'issues') return { ...base, kind: 'num', num: await issuesNum(p) };
    if (k === 'diag') return { ...base, kind: 'diag' };
    if (k === 'index') return { ...base, kind: 'index' };
    if (k === 'quote') return { ...base, kind: 'quote', last: await quoteLast(p).catch(() => '') };
    return { ...base, kind: 'link' };
  } catch { return { ...base, kind: 'link', note: '숫자를 불러오지 못했습니다' }; }
}

/** 홈에 낼 위젯. 내 메뉴가 비었거나 저장 칸이 아직 없으면(0127 SQL 전) null → 홈은 예전 그대로. 절대 실패하지 않는다(실패하면 null) */
export async function loadHomeWidgets(p: Profile): Promise<HomeWidgetsData> {
  try {
    const nav = await getUserNav(p.id); if (!nav.ready) return null;
    const pins = pickPins(nav.menu, await menuCtxOf(p)); if (!pins.length) return null;
    const { shown, hidden } = widgetOrder(pins, nav.order, nav.off); const today = todayKST();
    return { cards: await Promise.all(shown.map(i => card(p, i, today))), hidden: hidden.map(i => ({ href: i.href, title: i.label })) };
  } catch { return null; }
}
