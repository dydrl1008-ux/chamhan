import { redirect } from 'next/navigation';
import { getProfile } from '@/lib/auth/session';
import { PageHeader } from '@/components/ui';
import Client from './Client';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
/** CPC 광고주 수집 테스트 — 어드민 전용. 워크허브 서버(Vercel)에서 파워링크 더보기 화면이 열리는지, 광고주가 제대로 뽑히는지 확인만 한다 (저장 없음) */
export default async function Page() {
  const p = await getProfile(); if (!p) redirect('/login');
  if (!p.is_active || p.role !== 'admin') redirect('/');
  return <div className="page">
    <PageHeader title="CPC 광고주 수집 테스트" desc="키워드의 파워링크 광고주를 워크허브 서버가 직접 읽어 옵니다 · 서버 접속 확인용, 아무것도 저장하지 않음 · 어드민 전용" />
    <Client />
  </div>;
}
