'use client';
import { useCallback, useTransition } from 'react';
import { notify } from '@/components/Toast';

/** useTransition 과 같은 모양. 다만 안에서 부른 서버 요청이 실패(연결 끊김 · 시간 초과 · 서버 오류)해도
 *  화면 전체가 죽지 않고("Application error: a client-side exception…") 빨간 알림만 띄운다 */
export function useSafeTransition(): [boolean, (fn: () => void | Promise<void>) => void] {
  const [busy, start] = useTransition();
  const safe = useCallback((fn: () => void | Promise<void>) => start(async () => {
    try { await fn(); }
    catch (e: any) {
      if (typeof e?.digest === 'string' && e.digest.startsWith('NEXT_')) throw e;   // 화면 이동(redirect) · 없는 화면(notFound)은 원래대로
      notify(`요청이 실패했습니다. 다시 눌러 주세요. (${String(e?.message ?? e).slice(0, 100)})`, 'bad', 7000);
    }
  }), [start]);
  return [busy, safe];
}
