'use client';
import { notify } from '@/components/Toast';
/** 사업자등록번호 — 누르면 숫자만 복사하고, 공정위 통신판매사업자 등록현황을 그 번호로 검색한 상태로 새 탭에 연다 */
export default function BizBtn({ biz }: { biz: string }) {
  const digits = String(biz ?? '').replace(/\D/g, ''); if (!digits) return null;
  const url = `https://www.ftc.go.kr/www/selectBizCommList.do?key=253&searchCnd=BRNO&searchKrwd=${digits}`;
  return <button type="button" className="btn ghost xs" title="누르면 번호를 복사하고 공정위 통신판매사업자 등록현황을 엽니다" onClick={async () => { try { await navigator.clipboard.writeText(digits); notify('사업자번호 복사 · 공정위 조회를 엽니다', 'ok'); } catch { /* 복사가 막혀도 조회는 연다 */ } window.open(url, '_blank', 'noopener'); }}>사업자 {biz} ↗</button>;
}
