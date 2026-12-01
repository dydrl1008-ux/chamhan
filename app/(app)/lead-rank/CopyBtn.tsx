'use client';
import { notify } from '@/components/Toast';
export default function CopyBtn({ text, label = '복사' }: { text: string; label?: string }) {
  return <button type="button" className="btn ghost xs" onClick={async () => { try { await navigator.clipboard.writeText(text); notify('복사했습니다', 'ok'); } catch { notify('복사 실패 — 직접 선택해서 복사해 주세요', 'bad'); } }}>{label}</button>;
}
