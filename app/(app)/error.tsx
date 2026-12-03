'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/** 화면 오류 — 영어 한 줄("Application error: a client-side exception…") 대신 원인과 「새로고침」을 보여 준다.
 *  배포 뒤에 열려 있던 탭에서 나는 오류(이전 버전 파일·동작을 못 찾음)는 1분에 한 번만 자동으로 새로고침한다 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const path = usePathname();
  const msg = String(error?.message ?? '');
  const stale = error?.name === 'ChunkLoadError' || /Loading chunk|Loading CSS chunk|Failed to find Server Action|dynamically imported module|module script failed/i.test(msg);
  useEffect(() => {
    if (!stale) return;
    try { const k = 'wh-stale-reload'; const last = Number(sessionStorage.getItem(k) || 0); if (Date.now() - last > 60_000) { sessionStorage.setItem(k, String(Date.now())); window.location.reload(); } } catch { /* 저장소를 못 쓰면 버튼으로 */ }
  }, [stale]);
  const detail = [msg || '(내용 없음)', error?.digest ? `코드 ${error.digest}` : '', `화면 ${path ?? ''}`, ...String(error?.stack ?? '').split('\n').slice(1, 4).map(s => s.trim())].filter(Boolean).join('\n');
  return (
    <div className="card" style={{ maxWidth: 760, margin: '48px auto', display: 'grid', gap: 14 }}>
      <b style={{ fontSize: 18 }}>{stale ? '새 버전이 올라와 화면을 다시 불러와야 합니다' : '화면을 여는 중 오류가 났습니다'}</b>
      <div className="muted">{stale ? '「새로고침」을 누르면 됩니다. 저장하지 않은 입력은 다시 적어야 할 수 있습니다.' : '「새로고침」으로 대부분 풀립니다. 계속 나오면 아래 내용을 캡처해서 총괄에게 보내 주세요.'}</div>
      {!stale && <pre style={{ margin: 0, padding: 12, background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 8, fontSize: 12.5, whiteSpace: 'pre-wrap', wordBreak: 'break-all', userSelect: 'text' }}>{detail}</pre>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="btn" onClick={() => window.location.reload()}>새로고침</button>
        <button type="button" className="btn ghost" onClick={() => reset()}>이 화면만 다시 시도</button>
      </div>
    </div>
  );
}
