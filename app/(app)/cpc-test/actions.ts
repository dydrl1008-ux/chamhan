'use server';
import { getProfile } from '@/lib/auth/session';
import { fetchPowerlink } from '@/lib/powerlink';
import { siteContacts } from '@/lib/siteContact';
export async function plTest(keyword: string, maxPages: number) {
  const p = await getProfile(); if (!p || p.role !== 'admin' || !p.is_active) return { ok: false as const, msg: '어드민 전용' };
  try { const t0 = Date.now(); const r = await fetchPowerlink(keyword, maxPages); return { ok: true as const, msg: '', ...r, ms: Date.now() - t0, at: new Date().toISOString() }; }
  catch (e: any) { return { ok: false as const, msg: String(e?.message ?? e) }; }
}
/** 홈페이지 하단 사업자정보 읽기 — 한 번에 8곳까지 (서버 시간 제한 60초 안) */
export async function plContacts(urls: string[]) {
  const p = await getProfile(); if (!p || p.role !== 'admin' || !p.is_active) return { ok: false as const, msg: '어드민 전용' };
  try { return { ok: true as const, msg: '', list: await siteContacts(urls.slice(0, 8), 8) }; } catch (e: any) { return { ok: false as const, msg: String(e?.message ?? e) }; }
}
