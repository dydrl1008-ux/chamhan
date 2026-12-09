'use server';
import { getProfile } from '@/lib/auth/session';
import { fetchPowerlink } from '@/lib/powerlink';
export async function plTest(keyword: string, maxPages: number) {
  const p = await getProfile(); if (!p || p.role !== 'admin' || !p.is_active) return { ok: false as const, msg: '어드민 전용' };
  try { const t0 = Date.now(); const r = await fetchPowerlink(keyword, maxPages); return { ok: true as const, msg: '', ...r, ms: Date.now() - t0, at: new Date().toISOString() }; }
  catch (e: any) { return { ok: false as const, msg: String(e?.message ?? e) }; }
}
