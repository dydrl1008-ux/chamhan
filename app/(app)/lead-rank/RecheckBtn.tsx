'use client';
import { useSafeTransition } from '@/lib/useSafeTransition';

import { useRouter } from 'next/navigation';
import { notify } from '@/components/Toast';
import { recheckLeadKw } from './actions';
/** 지금 순위 다시 조회 — 그 키워드를 새로 조회해 「지금」 칸을 채운다 (30분 안에는 저장된 결과) */
export default function RecheckBtn({ keyword, label = '지금 다시 조회', small }: { keyword: string; label?: string; small?: boolean }) {
  const r = useRouter(); const [busy, start] = useSafeTransition();
  return <button type="button" className={small ? 'btn ghost xs' : 'btn ghost'} disabled={busy} onClick={() => start(async () => { const x = await recheckLeadKw(keyword); notify(x.msg, x.ok ? 'ok' : 'bad', 6000); r.refresh(); })}>{busy ? '조회 중…' : label}</button>;
}
