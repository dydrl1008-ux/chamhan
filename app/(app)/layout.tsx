import NavLink from '@/components/NavLink';
import { canBrief } from '@/lib/brief';
import NavGroup from '@/components/NavGroup';
import { getProfile } from '@/lib/auth/session';
import { supabaseServer } from '@/lib/supabase/server';
const g = globalThis as any; async function cachedPendingCount(): Promise<number> { const c = g.__pendingCnt as { at: number; v: number } | undefined; if (c && Date.now() - c.at < 30_000) return c.v; const { count } = await supabaseServer().from('settlement_pending').select('item_key', { count: 'exact', head: true }).is('resolved_at', null).is('dismissed_at', null); const v = count ?? 0; g.__pendingCnt = { at: Date.now(), v }; return v; }
import { redirect } from 'next/navigation';
import LogoutButton from '@/components/LogoutButton';
import Toast from '@/components/Toast';
import { headers } from 'next/headers';
import { isMeta, META_BLOCK } from '@/lib/meta';
import { metaDeployed } from '@/lib/metaEdu';
import MetaGuard from '@/components/MetaGuard';
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const p = await getProfile();
  if (!p) redirect('/login');
  if (!p.is_active) redirect('/login?inactive=1');
  const roleName = { admin: '어드민', head: '총책임자', manager: '팀장', staff: p.is_mgmt ? '관리팀' : '직원' }[p.role];
  const lead = p.role === 'admin' || p.role === 'head'; const mgmt = lead || p.is_mgmt; const mgr = p.role === 'manager';
  // 메타팀(팀 이름 '메타팀') — 인바운드 DB 전담. 영업사원용 화면은 메뉴에서 빼고 주소로 들어와도 돌려보낸다
  const meta = await isMeta(p);
  const metaEduOnly = meta && p.role === 'staff' && !(await metaDeployed(p));   // 교육 중인 메타팀 사원 — 인바운드 DB 메뉴는 투입 승인 후에 열린다
  if (meta) { const path = headers().get('x-wh-path') ?? ''; if (META_BLOCK.some(b => path === b || path.startsWith(b + '/'))) redirect('/meta-db'); }
  let pendingCount = 0; if (mgmt) { pendingCount = await cachedPendingCount(); }
  // 금일 이슈 미확인 건수 (활성 이슈 중 내가 안 읽은 것)
  const sb = supabaseServer(); const [{ data: issues }, { data: reads }] = await Promise.all([sb.from('issues').select('id').eq('is_active', true).order('issue_date', { ascending: false }).limit(50), sb.from('issue_reads').select('issue_id').eq('user_id', p.id)]);
  const { count: unreadNoti } = await sb.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', p.id).is('read_at', null);
  const notiBadge = unreadNoti ? <span className="badge">{unreadNoti}</span> : null;
  const readSet = new Set((reads ?? []).map(x => x.issue_id)); const unreadIssues = (issues ?? []).filter(x => !readSet.has(x.id)).length;
  const issueBadge = unreadIssues ? <span className="badge" title="미확인 이슈">{unreadIssues}</span> : null;
  const badge = pendingCount ? <span className="badge">{pendingCount}</span> : null;
  // 메뉴 6묶음: 홈 · 정산 · 직원/마진 · 근태/계획 · 보고/이슈 · 설정. 역할별로 보이는 항목만
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '232px 1fr', minHeight: '100vh' }}>
      <aside className="side">
        <div className="brand">워크허브<small>참한기획</small></div>
        <NavLink href="/">홈</NavLink>
        {meta && <MetaGuard block={META_BLOCK} />}

        <NavGroup title="근태 · 계획" hrefs={['/attendance', '/leave', '/plans']}>
          <NavLink href="/attendance">출퇴근</NavLink>
          <NavLink href="/leave">근태 신청 · 승인</NavLink>
          <NavLink href="/plans">계획 캘린더</NavLink>
        </NavGroup>

        {(meta || lead) && <NavGroup title="메타팀" hrefs={['/meta-db', '/meta-stats', '/meta-edu', '/meta-report']}>
          {!metaEduOnly && <NavLink href="/meta-db">메타 DB</NavLink>}
          {!metaEduOnly && <NavLink href="/meta-report">메타 보고</NavLink>}
          <NavLink href="/meta-edu">{meta && !mgr ? '교육' : '교육 관리'}</NavLink>
          {(lead || mgr) && <NavLink href="/meta-stats">메타 효율</NavLink>}
        </NavGroup>}

        <NavGroup title="영업 · 리드" hrefs={['/calls', '/my-db', '/leads', '/proposals', '/quotes', '/mail', '/mail/export', '/mail/optouts', '/mail/discover', '/brief', '/kw-calls', '/threads', '/missions', '/sales-stats', '/renewals', '/notifications']}>
          {!meta && !p.is_mgmt && <NavLink href="/calls">오늘의 콜 리스트</NavLink>}
          {lead && <NavLink href="/leads">콜 리스트 관리</NavLink>}
          {!meta && <NavLink href="/proposals">키워드 제안서</NavLink>}
          <NavLink href="/quotes">견적서</NavLink>
          {!meta && <NavLink href="/mail">메일 발송</NavLink>}
          {p.role === 'head' && <NavLink href="/mail/export">수동 발송 엑셀</NavLink>}
          {(p.role === 'head' || p.role === 'admin') && <NavLink href="/mail/optouts">수신거부 목록</NavLink>}
          {p.role === 'head' && <NavLink href="/mail/discover">키워드 발굴</NavLink>}
          {p.role === 'head' && <NavLink href="/threads">쓰레드 자동 발행</NavLink>}
          {!meta && canBrief(p) && <NavLink href="/brief">영업 브리핑</NavLink>}
          {!meta && <NavLink href="/kw-calls">키워드 콜 리스트</NavLink>}
          {!meta && !p.is_mgmt && <NavLink href="/my-db">내 DB</NavLink>}
          {lead && <NavLink href="/missions">경쟁사 미션</NavLink>}
          {!meta && (mgr || mgmt) && <NavLink href="/sales-stats">콜 성과</NavLink>}
          {!meta && <NavLink href="/renewals">이탈 고객</NavLink>}
          <NavLink href="/notifications">알림{notiBadge}</NavLink>
        </NavGroup>

        {mgmt && pendingCount > 0 && <NavLink href="/pending">정산 승인 대기{badge}</NavLink>}
        <NavGroup title="정산" hrefs={['/pending', '/settle-request', '/settle-refund', '/settle-customers', '/settle-data', '/settlement']}>
          {mgmt && <NavLink href="/pending">정산 승인 대기{badge}</NavLink>}
          <NavLink href="/settle-request">정산요청</NavLink>
          <NavLink href="/settle-refund">환불요청</NavLink>
          {mgmt && <NavLink href="/settle-customers">고객 등록 · 배정</NavLink>}
          {mgmt && <NavLink href="/settle-data">정산 데이터</NavLink>}
          {mgmt && <NavLink href="/settlement">정산 연동</NavLink>}
        </NavGroup>

        {!meta && <NavGroup title="직원 · 마진" hrefs={['/overview', '/employees', '/margin', '/kpi', '/users', '/criteria']}>
          {p.role !== 'staff' && <NavLink href="/overview">직원 현황</NavLink>}
          <NavLink href="/margin">영업 마진</NavLink>
          <NavLink href="/kpi">{p.role === 'head' ? '일간 KPI 현황' : '일간 KPI 보고'}</NavLink>
          {lead && <NavLink href="/users">사용자 · 팀</NavLink>}
          <NavLink href="/criteria">{lead ? '진급 · 인센티브 기준' : '진급 기준'}</NavLink>
        </NavGroup>}
        <NavGroup title="도구" hrefs={['/secret-index', '/shop-diag', '/rank-watch', '/product-name', '/pv3', '/slots-open', '/lead-rank', '/cpc-test']}>
          <NavLink href="/rank-watch">순위 체크</NavLink>
          <NavLink href="/secret-index">시크릿 지수</NavLink>
          <NavLink href="/shop-diag">쇼핑 진단</NavLink>
          <NavLink href="/product-name">상품명 만들기</NavLink>
          {lead && <NavLink href="/pv3">맞춤 제안서 · 광고 설계</NavLink>}
          <NavLink href="/slots-open">슬롯 오픈</NavLink>
          <NavLink href="/lead-rank">콜 리스트 순위 수집</NavLink>
          {p.role === 'admin' && <NavLink href="/cpc-test">CPC 광고주 수집 테스트</NavLink>}
        </NavGroup>

        {unreadIssues > 0 && <NavLink href="/issues">금일 이슈 미확인{issueBadge}</NavLink>}
        <NavGroup title="보고 · 이슈" hrefs={['/monthly', '/call-status', '/weekly', '/reports', '/issues', '/products']}>
          {(mgr || lead) && !meta && <NavLink href="/monthly">월간 보고</NavLink>}
          {(mgr || lead) && !meta && <NavLink href="/call-status">콜 리스트 현황</NavLink>}
          {(mgr || lead) && !meta && <NavLink href="/weekly">지난 주간보고 (보관)</NavLink>}
          {!meta && <NavLink href="/reports">보고서</NavLink>}
          <NavLink href="/issues">금일 이슈{issueBadge}</NavLink>
          <NavLink href="/products">상품 안내 · 접수</NavLink>
        </NavGroup>

        {(mgr || lead) && !meta && (
          <NavGroup title="AI팀" hrefs={['/ai']}>
            <NavLink href="/ai/orders">지시 · 작업 현황</NavLink>
            {lead && <NavLink href="/ai/agents">에이전트 · 일정</NavLink>}
            {lead && <NavLink href="/ai/checks">점검 결과</NavLink>}
            {lead && <NavLink href="/ai/agencies">대행사 컨택</NavLink>}
          </NavGroup>
        )}

        {p.role === 'admin' && (
          <NavGroup title="설정" hrefs={['/admin']}>
            <NavLink href="/admin/targets">월 목표 마진</NavLink>
            <NavLink href="/admin/criteria">기준 관리</NavLink>
            <NavLink href="/admin/promotion">진급 도달 현황</NavLink>
            <NavLink href="/admin/pnl">영업이익 월별</NavLink>
            <NavLink href="/admin/products">상품 관리</NavLink>
            <NavLink href="/admin/promotions">프로모션</NavLink>
            <NavLink href="/admin/forms">보고서 양식</NavLink>
            <NavLink href="/admin/duties">관리팀 담당업무</NavLink>
            <NavLink href="/admin/assets">자산 · 계정</NavLink>
            <NavLink href="/admin/ips">허용 IP</NavLink>
          </NavGroup>
        )}

        <div className="foot">
          <div style={{ color: '#fff', fontWeight: 600, fontSize: 14 }}>{p.name}</div>
          <div>{roleName}{p.position ? ` · ${p.position}` : ''}</div>
          <a href="/me" style={{ display: 'block', fontSize: 12.5, color: '#8A95BC', marginTop: 6 }}>내 정보 · 정산 계정 · 비밀번호</a>
          <LogoutButton />
        </div>
      </aside>
      <main style={{ padding: '28px 32px', minWidth: 0 }}>{children}</main>
      <Toast />
    </div>
  );
}
