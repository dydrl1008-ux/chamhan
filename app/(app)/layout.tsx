import SideNav from '@/components/SideNav';
import { menuGroups, pickPins } from '@/lib/menu';
import { getUserNav, menuCtxOf } from '@/lib/userNav';
import { getProfile } from '@/lib/auth/session';
import { supabaseServer } from '@/lib/supabase/server';
const g = globalThis as any; async function cachedPendingCount(): Promise<number> { const c = g.__pendingCnt as { at: number; v: number } | undefined; if (c && Date.now() - c.at < 30_000) return c.v; const { count } = await supabaseServer().from('settlement_pending').select('item_key', { count: 'exact', head: true }).is('resolved_at', null).is('dismissed_at', null); const v = count ?? 0; g.__pendingCnt = { at: Date.now(), v }; return v; }
import { redirect } from 'next/navigation';
import LogoutButton from '@/components/LogoutButton';
import Toast from '@/components/Toast';
import { headers } from 'next/headers';
import { META_BLOCK } from '@/lib/meta';
import MetaGuard from '@/components/MetaGuard';
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const p = await getProfile();
  if (!p) redirect('/login');
  if (!p.is_active) redirect('/login?inactive=1');
  const roleName = { admin: '어드민', head: '총책임자', manager: '팀장', staff: p.is_mgmt ? '관리팀' : '직원' }[p.role];
  const lead = p.role === 'admin' || p.role === 'head'; const mgmt = lead || p.is_mgmt;
  // 메타팀(팀 이름 '메타팀') — 인바운드 DB 전담. 영업사원용 화면은 메뉴에서 빼고 주소로 들어와도 돌려보낸다
  const ctx = await menuCtxOf(p); const meta = ctx.meta;   // 어떤 메뉴가 보이는지 (메타팀 · 교육 중 · 관리팀 …)
  if (meta) { const path = headers().get('x-wh-path') ?? ''; if (META_BLOCK.some(b => path === b || path.startsWith(b + '/'))) redirect('/meta-db'); }
  let pendingCount = 0; if (mgmt) { pendingCount = await cachedPendingCount(); }
  // 금일 이슈 미확인 건수 (활성 이슈 중 내가 안 읽은 것)
  const sb = supabaseServer(); const [{ data: issues }, { data: reads }] = await Promise.all([sb.from('issues').select('id').eq('is_active', true).order('issue_date', { ascending: false }).limit(50), sb.from('issue_reads').select('issue_id').eq('user_id', p.id)]);
  const [{ count: unreadNoti }, nav] = await Promise.all([sb.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', p.id).is('read_at', null), getUserNav(p.id)]);   // nav = 내 메뉴 저장값 (0127 SQL 전이면 ready=false → 예전 메뉴 그대로)
  const readSet = new Set((reads ?? []).map(x => x.issue_id)); const unreadIssues = (issues ?? []).filter(x => !readSet.has(x.id)).length;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '232px 1fr', minHeight: '100vh' }}>
      <aside className="side">
        <div className="brand">워크허브<small>참한기획</small></div>
        {meta && <MetaGuard block={META_BLOCK} />}
        {/* 홈 · 내 메뉴 · 묶음들 — 목록과 역할별 노출은 lib/menu.ts 한곳에서 정한다 */}
        <SideNav groups={menuGroups(ctx)} counts={{ noti: unreadNoti ?? 0, issues: unreadIssues, pending: pendingCount }} pins={nav.ready ? pickPins(nav.menu, ctx).map(i => i.href) : []} ready={nav.ready} home={!meta} />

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
