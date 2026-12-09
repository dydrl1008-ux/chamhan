import { redirect } from 'next/navigation';
import { getProfile } from '@/lib/auth/session';
import { PageHeader } from '@/components/ui';
import Client from './Client';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
/** 공정위 통신판매사업자 파일 올리기 — 어드민 전용. 지역별 CSV를 브라우저에서 읽어 '정상영업 + 인터넷도메인 있는 줄'만 ftc_mail_biz 에 저장 */
export default async function Page() {
  const p = await getProfile(); if (!p) redirect('/login');
  if (!p.is_active || p.role !== 'admin') redirect('/');
  return <div className="page">
    <PageHeader title="공정위 통신판매사업자 파일 올리기" desc="공정위 누리집 「자료 다운로드」의 지역별 CSV를 올리면 정상영업 · 인터넷도메인 있는 줄만 저장합니다 (가려진 휴대폰·이메일은 저장 안 함) · CPC 광고주 연락처 찾기에 쓰임 · 어드민 전용" />
    <Client />
  </div>;
}
