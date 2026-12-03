'use client';
import { useSafeTransition } from '@/lib/useSafeTransition';

import { useRouter } from 'next/navigation';
import { notify } from '@/components/Toast';
import { claimLead } from './actions';
/** 내 DB로 가져가기 — 누르면 내 DB에 한 건으로 담기고 다른 직원 화면에서는 빠진다 */
export default function ClaimBtn(p: { keyword: string; mall: string; phone: string; url: string; note: string }) {
  const r = useRouter(); const [busy, start] = useSafeTransition();
  return <button type="button" className="btn ghost xs" disabled={busy} style={{ marginLeft: 10 }} onClick={() => start(async () => { const x = await claimLead(p); notify(x.msg, x.ok ? 'ok' : 'bad', 6000); r.refresh(); })}>{busy ? '담는 중…' : '내 DB로 가져가기'}</button>;
}
