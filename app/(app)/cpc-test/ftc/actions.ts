'use server';
import { getProfile } from '@/lib/auth/session';
import { createClient } from '@supabase/supabase-js';
import type { FtcRow } from '@/lib/ftc';
const admin = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const isAdmin = async () => { const p = await getProfile(); return !!p && p.role === 'admin' && p.is_active; };
/** 공정위 파일에서 추린 줄 저장 (한 번에 3,000줄까지) */
export async function ftcUpsert(rows: FtcRow[]) {
  if (!(await isAdmin())) return { ok: false as const, msg: '어드민 전용' };
  const now = new Date().toISOString();
  const { error } = await admin().from('ftc_mail_biz').upsert(rows.slice(0, 3000).map(r => ({ ...r, updated_at: now })), { onConflict: 'domain,brno' });
  return error ? { ok: false as const, msg: error.message.includes('ftc_mail_biz') && /exist/.test(error.message) ? 'ftc_mail_biz 테이블이 없습니다 — SQL 먼저 실행' : error.message } : { ok: true as const, msg: '' };
}
export async function ftcCount() {
  if (!(await isAdmin())) return { ok: false as const, n: 0, phone: 0 };
  const sb = admin();
  const [{ count: n }, { count: phone }] = await Promise.all([sb.from('ftc_mail_biz').select('domain', { count: 'estimated', head: true }), sb.from('ftc_mail_biz').select('domain', { count: 'estimated', head: true }).neq('phone', '')]);
  return { ok: true as const, n: n ?? 0, phone: phone ?? 0 };
}
