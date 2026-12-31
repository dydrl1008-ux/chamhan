// 메타 DB → 대행사 — 대행사용 인스턴트 양식(쇼핑 · 플레이스) 문의. 총괄·대표만 본다. 메타팀 DB · 배분 · 효율 집계와는 따로 간다
import { redirect } from 'next/navigation';
import { getProfile } from '@/lib/auth/session';
import { PageHeader } from '@/components/ui';
import { agencyList } from './actions';
import AgencyClient from './AgencyClient';
export const dynamic = 'force-dynamic';
export default async function MetaAgencyPage() {
  const me = await getProfile(); if (!me || !me.is_active) redirect('/login');
  if (me.role !== 'admin' && me.role !== 'head') redirect('/');
  const r = await agencyList();
  return <>
    <PageHeader title="메타 DB · 대행사" actions={<a className="btn ghost" href="/meta-db">← 메타 DB</a>} desc="대행사용 광고(인스턴트 양식)로 들어온 문의입니다. 총괄·대표에게만 보이고, 메타팀 DB · 배분 · 메타 효율 집계에는 들어가지 않습니다" />
    {!r.ok ? <div className="card" style={{ color: '#B42318' }}>{r.msg}</div> : <AgencyClient rows={r.rows} />}
  </>;
}
