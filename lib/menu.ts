// 왼쪽 메뉴 목록 — 묶음 · 항목 · 역할별 노출을 한곳에 둔다.
// 사이드바(components/SideNav) · 「내 메뉴」 · 홈 위젯이 같은 목록을 쓴다 (서버 · 화면 양쪽에서 불러도 되는 순수 코드 — DB 조회 없음)
// 메뉴를 추가·변경할 때는 여기만 고친다. 권한 '차단'은 각 화면과 RLS 가 따로 한다 — 여기는 보이고 안 보이고만 정한다
export type MenuRole = 'admin' | 'head' | 'manager' | 'staff';
/** meta 메타팀원 · metaEduOnly 교육 중인 메타팀 사원(투입 승인 전) · brief 영업 브리핑을 볼 수 있나 */
export type MenuCtx = { role: MenuRole; isMgmt: boolean; meta: boolean; metaEduOnly: boolean; brief: boolean };
export type BadgeKey = 'noti' | 'issues' | 'pending';   // 알림 안 읽음 · 금일 이슈 미확인 · 정산 승인 대기
export type MenuItem = { href: string; label: string; badge?: BadgeKey };
/** hrefs = 이 묶음에 속한 주소(현재 화면이 여기 들면 묶음이 펼쳐진다). alert = 건수가 있을 때만 묶음 위에 따로 나오는 바로 가기 */
export type MenuGroup = { title: string; hrefs: string[]; items: MenuItem[]; alert?: MenuItem & { badge: BadgeKey } };
export type PinItem = MenuItem & { group: string };
/** 내 메뉴에 담을 수 있는 개수 */
export const MAX_PINS = 12;

type F = MenuCtx & { lead: boolean; mgmt: boolean; mgr: boolean };   // lead 총괄·어드민 · mgmt 총괄·어드민·관리팀 · mgr 팀장
type ItemDef = { href: string; label: string | ((f: F) => string); show?: (f: F) => boolean; badge?: BadgeKey };
type GroupDef = { title: string; hrefs: string[]; show?: (f: F) => boolean; items: ItemDef[]; alert?: { href: string; label: string; badge: BadgeKey; show?: (f: F) => boolean } };

const GROUPS: GroupDef[] = [
  { title: '근태 · 계획', hrefs: ['/attendance', '/leave', '/plans'], items: [
    { href: '/attendance', label: '출퇴근' },
    { href: '/leave', label: '근태 신청 · 승인' },
    { href: '/plans', label: '계획 캘린더' },
  ] },
  { title: '메타팀', hrefs: ['/meta-db', '/meta-stats', '/meta-edu', '/meta-report'], show: f => f.meta || f.lead, items: [
    { href: '/meta-db', label: '메타 DB', show: f => !f.metaEduOnly },
    { href: '/meta-report', label: '메타 보고', show: f => !f.metaEduOnly },
    { href: '/meta-edu', label: f => f.meta && !f.mgr ? '교육' : '교육 관리' },
    { href: '/meta-stats', label: '메타 효율', show: f => f.lead || f.mgr },
  ] },
  { title: '영업 · 리드', hrefs: ['/calls', '/my-db', '/leads', '/proposals', '/quotes', '/mail', '/mail/export', '/mail/optouts', '/mail/discover', '/brief', '/kw-calls', '/threads', '/missions', '/sales-stats', '/renewals', '/notifications'], items: [
    { href: '/calls', label: '오늘의 콜 리스트', show: f => !f.meta && !f.isMgmt },
    { href: '/leads', label: '콜 리스트 관리', show: f => f.lead },
    { href: '/proposals', label: '키워드 제안서', show: f => !f.meta },
    { href: '/quotes', label: '견적서' },
    { href: '/mail', label: '메일 발송', show: f => !f.meta },
    { href: '/mail/export', label: '수동 발송 엑셀', show: f => f.role === 'head' },
    { href: '/mail/optouts', label: '수신거부 목록', show: f => f.role === 'head' || f.role === 'admin' },
    { href: '/mail/discover', label: '키워드 발굴', show: f => f.role === 'head' },
    { href: '/threads', label: '쓰레드 자동 발행', show: f => f.role === 'head' },
    { href: '/brief', label: '영업 브리핑', show: f => !f.meta && f.brief },
    { href: '/kw-calls', label: '키워드 콜 리스트', show: f => !f.meta },
    { href: '/my-db', label: '내 DB', show: f => !f.meta && !f.isMgmt },
    { href: '/missions', label: '경쟁사 미션', show: f => f.lead },
    { href: '/sales-stats', label: '콜 성과', show: f => !f.meta && (f.mgr || f.mgmt) },
    { href: '/renewals', label: '이탈 고객', show: f => !f.meta },
    { href: '/notifications', label: '알림', badge: 'noti' },
  ] },
  { title: '정산', hrefs: ['/pending', '/settle-request', '/settle-refund', '/settle-customers', '/settle-data', '/settlement'],
    alert: { href: '/pending', label: '정산 승인 대기', badge: 'pending', show: f => f.mgmt }, items: [
    { href: '/pending', label: '정산 승인 대기', badge: 'pending', show: f => f.mgmt },
    { href: '/settle-request', label: '정산요청' },
    { href: '/settle-refund', label: '환불요청' },
    { href: '/settle-customers', label: '고객 등록 · 배정', show: f => f.mgmt },
    { href: '/settle-data', label: '정산 데이터', show: f => f.mgmt },
    { href: '/settlement', label: '정산 연동', show: f => f.mgmt },
  ] },
  { title: '직원 · 마진', hrefs: ['/overview', '/employees', '/margin', '/kpi', '/users', '/criteria'], show: f => !f.meta, items: [
    { href: '/overview', label: '직원 현황', show: f => f.role !== 'staff' },
    { href: '/margin', label: '영업 마진' },
    { href: '/kpi', label: f => f.role === 'head' ? '일간 KPI 현황' : '일간 KPI 보고' },
    { href: '/users', label: '사용자 · 팀', show: f => f.lead },
    { href: '/criteria', label: f => f.lead ? '진급 · 인센티브 기준' : '진급 기준' },
  ] },
  { title: '도구', hrefs: ['/secret-index', '/shop-diag', '/rank-watch', '/product-name', '/pv3', '/slots-open', '/lead-rank', '/cpc-test'], items: [
    { href: '/rank-watch', label: '순위 체크' },
    { href: '/secret-index', label: '시크릿 지수' },
    { href: '/shop-diag', label: '쇼핑 진단' },
    { href: '/product-name', label: '상품명 만들기' },
    { href: '/pv3', label: '맞춤 제안서 · 광고 설계', show: f => f.lead },
    { href: '/slots-open', label: '슬롯 오픈' },
    { href: '/lead-rank', label: '콜 리스트 순위 수집' },
    { href: '/cpc-test', label: 'CPC 광고주 수집 테스트', show: f => f.role === 'admin' },
  ] },
  { title: '보고 · 이슈', hrefs: ['/monthly', '/call-status', '/weekly', '/reports', '/issues', '/products'],
    alert: { href: '/issues', label: '금일 이슈 미확인', badge: 'issues' }, items: [
    { href: '/monthly', label: '월간 보고', show: f => (f.mgr || f.lead) && !f.meta },
    { href: '/call-status', label: '콜 리스트 현황', show: f => (f.mgr || f.lead) && !f.meta },
    { href: '/weekly', label: '지난 주간보고 (보관)', show: f => (f.mgr || f.lead) && !f.meta },
    { href: '/reports', label: '보고서', show: f => !f.meta },
    { href: '/issues', label: '금일 이슈', badge: 'issues' },
    { href: '/products', label: '상품 안내 · 접수' },
  ] },
  { title: 'AI팀', hrefs: ['/ai'], show: f => (f.mgr || f.lead) && !f.meta, items: [
    { href: '/ai/orders', label: '지시 · 작업 현황' },
    { href: '/ai/agents', label: '에이전트 · 일정', show: f => f.lead },
    { href: '/ai/checks', label: '점검 결과', show: f => f.lead },
    { href: '/ai/agencies', label: '대행사 컨택', show: f => f.lead },
  ] },
  { title: '설정', hrefs: ['/admin'], show: f => f.role === 'admin', items: [
    { href: '/admin/targets', label: '월 목표 마진' },
    { href: '/admin/criteria', label: '기준 관리' },
    { href: '/admin/promotion', label: '진급 도달 현황' },
    { href: '/admin/pnl', label: '영업이익 월별' },
    { href: '/admin/products', label: '상품 관리' },
    { href: '/admin/promotions', label: '프로모션' },
    { href: '/admin/forms', label: '보고서 양식' },
    { href: '/admin/duties', label: '관리팀 담당업무' },
    { href: '/admin/assets', label: '자산 · 계정' },
    { href: '/admin/ips', label: '허용 IP' },
  ] },
];

const flags = (c: MenuCtx): F => { const lead = c.role === 'admin' || c.role === 'head'; return { ...c, lead, mgmt: lead || c.isMgmt, mgr: c.role === 'manager' }; };

/** 이 사람에게 보이는 왼쪽 메뉴 (묶음 순서 · 항목 순서 그대로) */
export function menuGroups(c: MenuCtx): MenuGroup[] {
  const f = flags(c);
  return GROUPS.filter(g => !g.show || g.show(f)).map(g => {
    const items: MenuItem[] = g.items.filter(i => !i.show || i.show(f)).map(i => ({ href: i.href, label: typeof i.label === 'function' ? i.label(f) : i.label, ...(i.badge ? { badge: i.badge } : {}) }));
    const a = g.alert && (!g.alert.show || g.alert.show(f)) ? { href: g.alert.href, label: g.alert.label, badge: g.alert.badge } : undefined;
    return { title: g.title, hrefs: g.hrefs, items, ...(a ? { alert: a } : {}) };
  });
}
/** 사이드바에 그릴 순서 — 묶음 앞에, 건수가 있을 때만 바로 가기(정산 승인 대기 · 금일 이슈 미확인)를 낸다 */
export type NavBlock = { kind: 'alert'; item: MenuItem & { badge: BadgeKey } } | { kind: 'group'; group: MenuGroup };
export function navBlocks(groups: MenuGroup[], counts: Record<BadgeKey, number>): NavBlock[] {
  const out: NavBlock[] = [];
  for (const g of groups) { if (g.alert && counts[g.alert.badge] > 0) out.push({ kind: 'alert', item: g.alert }); out.push({ kind: 'group', group: g }); }
  return out;
}
/** 내 메뉴에 담을 수 있는 항목 = 이 사람에게 보이는 메뉴 전부 (홈 제외) */
export function menuItems(c: MenuCtx): PinItem[] {
  const out: PinItem[] = []; const seen = new Set<string>();
  for (const g of menuGroups(c)) for (const i of g.items) { if (seen.has(i.href)) continue; seen.add(i.href); out.push({ ...i, group: g.title }); }
  return out;
}
/** 저장할 목록 다듬기 — 이 사람에게 보이는 메뉴만, 겹친 것 빼고, 순서 그대로, MAX_PINS 개까지 */
export function cleanPins(input: unknown, c: MenuCtx): string[] {
  const ok = new Set(menuItems(c).map(i => i.href)); const out: string[] = [];
  for (const h of Array.isArray(input) ? input : []) { if (typeof h !== 'string' || !ok.has(h) || out.includes(h)) continue; out.push(h); if (out.length >= MAX_PINS) break; }
  return out;
}
/** 저장된 내 메뉴 → 화면에 낼 항목 (저장 순서 그대로. 권한이 바뀌어 안 보이게 된 메뉴는 빠진다) */
export function pickPins(saved: readonly string[], c: MenuCtx): PinItem[] {
  const by = new Map(menuItems(c).map(i => [i.href, i])); const out: PinItem[] = [];
  for (const h of saved) { const i = by.get(h); if (i && !out.includes(i)) out.push(i); if (out.length >= MAX_PINS) break; }
  return out;
}

// ── 홈 위젯 ─────────────────────────────────────────────────────────────────────
/** 메뉴 주소 → 홈 위젯 모양. 여기 없는 메뉴는 '바로 가기' 카드 */
export type WidgetKind = 'calls' | 'mydb' | 'rank' | 'pending' | 'noti' | 'issues' | 'diag' | 'index' | 'quote' | 'link';
const WIDGETS: Record<string, WidgetKind> = { '/calls': 'calls', '/my-db': 'mydb', '/rank-watch': 'rank', '/pending': 'pending', '/notifications': 'noti', '/issues': 'issues', '/shop-diag': 'diag', '/secret-index': 'index', '/quotes': 'quote' };
export const widgetKind = (href: string): WidgetKind => WIDGETS[href] ?? 'link';
/** 홈에 낼 위젯 순서 — 내 메뉴 중 꺼 둔 것(off)은 빼고, 정해 둔 순서(order)가 먼저, 나머지는 내 메뉴 순서대로 뒤에 */
export function widgetOrder<T extends { href: string }>(pins: T[], order: readonly string[], off: readonly string[]): { shown: T[]; hidden: T[] } {
  const offSet = new Set(off); const on = pins.filter(p => !offSet.has(p.href)); const by = new Map(on.map(p => [p.href, p]));
  const shown: T[] = []; for (const h of order) { const p = by.get(h); if (p && !shown.includes(p)) shown.push(p); }
  for (const p of on) if (!shown.includes(p)) shown.push(p);
  return { shown, hidden: pins.filter(p => offSet.has(p.href)) };
}
