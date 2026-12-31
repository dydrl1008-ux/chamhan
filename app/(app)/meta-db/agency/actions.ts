'use server';
// 메타 DB → 대행사 — 대행사용 인스턴트 양식으로 들어온 문의. 총괄·대표만 읽고 쓴다 (표는 RLS 로 막혀 있다)
import { revalidatePath } from 'next/cache';
import { getProfile } from '@/lib/auth/session';
import { supabaseAdmin } from '@/lib/supabase/admin';

export type AgencyLead = { id: number; received_at: string; kind: string; campaign: string; ad_name: string; platform: string; company: string; name: string; phone: string; status: string; memo: string; updated_at: string };
const AG_STATUSES = ['미연락', '부재', '상담중', '보류', '계약', '종료', '허수', '중복'];
async function boss() { const me = await getProfile(); return me && me.is_active && (me.role === 'admin' || me.role === 'head') ? me : null; }
export async function agencyList(): Promise<{ ok: true; rows: AgencyLead[] } | { ok: false; msg: string }> {
  if (!(await boss())) return { ok: false, msg: '총괄·대표만 볼 수 있습니다' };
  const { data, error } = await supabaseAdmin().from('meta_agency_leads').select('id,received_at,kind,campaign,ad_name,platform,company,name,phone,status,memo,updated_at').order('received_at', { ascending: false }).limit(2000);
  if (error) return { ok: false, msg: /meta_agency_leads/.test(error.message) ? '0130 SQL(대행사 문의 표)을 먼저 실행해 주세요' : error.message };
  return { ok: true, rows: (data ?? []) as AgencyLead[] };
}
export async function agencyUpdate(id: number, p: { status?: string; memo?: string }): Promise<{ ok: boolean; msg: string }> {
  const me = await boss(); if (!me) return { ok: false, msg: '총괄·대표만 고칠 수 있습니다' };
  const patch: Record<string, unknown> = { updated_by: me.id, updated_at: new Date().toISOString() };
  if (p.status !== undefined) { if (!AG_STATUSES.includes(p.status)) return { ok: false, msg: '상태 값이 올바르지 않습니다' }; patch.status = p.status; }
  if (p.memo !== undefined) patch.memo = String(p.memo).slice(0, 2000);
  const { error } = await supabaseAdmin().from('meta_agency_leads').update(patch).eq('id', Number(id)); if (error) return { ok: false, msg: error.message };
  revalidatePath('/meta-db/agency'); return { ok: true, msg: '저장' };
}
