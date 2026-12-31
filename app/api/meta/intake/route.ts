// 메타 인바운드 자동 접수 — 접수 시트의 스크립트가 5분마다 새 줄을 보낸다. Authorization: Bearer META_INTAKE_SECRET
//   body: { rows: [{ tab: '유노애드 상담신청' | '유노애드 바이럴 접수', cells: [...] }] }  ← 칸은 시트 그대로. 뜻풀이는 lib/metaIntake.ts
//   같은 접수 ID 는 한 번만 들어가고, 이미 있는 전화번호는 「중복」. 새로 들어온 건은 미배정 — 메타팀 팀장에게 알림
//   넣기에 실패하면 총괄·대표에게 알림(1시간에 한 번). 부를 때마다 시각을 적어 두어, 시트 스크립트가 멈추면 cron 이 알린다 (lib/metaLink.ts metaIntakeWatch)
import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { metaTeamId, metaIntakeOpen } from '@/lib/meta';
import { mapIntake, mapAgency, AGENCY_TABS, type IntakeRow, type AgencyRow } from '@/lib/metaIntake';
export const dynamic = 'force-dynamic'; export const maxDuration = 30;
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
type Sb = ReturnType<typeof supabaseAdmin>;
const mark = (sb: Sb, key: string) => { const now = new Date().toISOString(); return sb.from('app_settings').upsert({ key, value: now, updated_at: now }, { onConflict: 'key' }); };
/** 새 문의를 넣지 못했을 때 — 조용히 실패하지 않게 총괄·대표에게 알린다 (1시간에 한 번) */
async function alertFail(sb: Sb, msg: string, n: number) {
  try {
    const { data: last } = await sb.from('app_settings').select('value').eq('key', 'meta_intake_alert_at').maybeSingle(); const t = last?.value ? new Date(String(last.value).replace(/"/g, '')).getTime() : 0;
    if (t && Date.now() - t < 3600e3) return; await mark(sb, 'meta_intake_alert_at');
    const { data: us } = await sb.from('profiles').select('id').in('role', ['admin', 'head']).eq('is_active', true);
    if (us?.length) await sb.from('notifications').insert(us.map((u: any) => ({ user_id: u.id, kind: 'alert', title: '⚠️ 메타 자동 접수 실패', body: `시트에서 보낸 새 문의 ${n}건을 넣지 못했습니다 — ${msg.slice(0, 140)}`, link: '/meta-db' })));
  } catch { /* 알림 실패는 무시 */ }
}
/** 대행사 문의 넣기 — 같은 리드 ID 는 한 번만 */
async function agencyIn(sb: Sb, rows: any[]) {
  const list: AgencyRow[] = []; const seen = new Set<string>(); for (const r of rows) { const m = mapAgency(String(r?.tab ?? ''), Array.isArray(r?.cells) ? r.cells : []); if (m && !seen.has(m.ext_id)) { seen.add(m.ext_id); list.push(m); } }
  if (!list.length) return { ok: true, agency: true, added: 0 };
  const { data: have, error } = await sb.from('meta_agency_leads').select('ext_id').in('ext_id', list.map(r => r.ext_id)); if (error) return { ok: false, msg: /meta_agency_leads/.test(error.message) ? '0130 SQL 을 먼저 실행해 주세요' : error.message };
  const old = new Set((have ?? []).map((r: any) => r.ext_id));
  // 이미 메타팀 DB 에 들어가 있는 대행사 건(상담신청으로 옮겨 적혔던 줄, 접수 ID sub_metaform_…)은 그대로 두고 여기로 다시 받지 않는다 — 같은 문의가 두 곳에 생기지 않게
  const { data: inTeam } = await sb.from('meta_leads').select('ext_id').in('ext_id', list.map(r => 'sub_metaform_' + r.ext_id)); for (const r of inTeam ?? []) old.add(String((r as any).ext_id).replace(/^sub_metaform_/, ''));
  const fresh = list.filter(r => !old.has(r.ext_id)).sort((a, b) => a.received_at.localeCompare(b.received_at)); if (!fresh.length) return { ok: true, agency: true, added: 0 };
  const { error: e2 } = await sb.from('meta_agency_leads').insert(fresh); if (e2 && (e2 as any).code === '23505') return { ok: true, agency: true, added: 0, again: true }; if (e2) return { ok: false, msg: e2.message };
  try { const { data: us } = await sb.from('profiles').select('id').in('role', ['admin', 'head']).eq('is_active', true);
    if (us?.length) await sb.from('notifications').insert(us.map((u: any) => ({ user_id: u.id, kind: 'info', title: `새 대행사 문의 ${fresh.length}건`, body: fresh.slice(0, 10).map(r => `${r.kind} · ${r.campaign || '-'} · ${r.company || r.name}`).join('\n'), link: '/meta-db/agency' }))); } catch { /* 알림 실패는 무시 */ }
  return { ok: true, agency: true, added: fresh.length };
}
export async function POST(req: Request) {
  const secret = process.env.META_INTAKE_SECRET ?? ''; const got = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (secret.length < 16 || !same(got, secret)) return NextResponse.json({ ok: false }, { status: 401 });
  const sb = supabaseAdmin(); try { await mark(sb, 'meta_intake_seen_at'); } catch { /* 감시용 기록 — 실패해도 접수는 계속 */ }
  // 대행사 문의 탭에서 온 줄은 따로 받는다 (시간 제한 없음 · 메타팀 DB 와 섞지 않음 · 총괄·대표에게만 알림). 대행사 줄이 하나라도 있으면 이 요청은 대행사 전용으로 본다
  let body0: any = null; try { body0 = await req.clone().json(); } catch { /* 아래에서 다시 읽으며 오류 처리 */ }
  const rows0: any[] = Array.isArray(body0?.rows) ? body0.rows.slice(0, 1000) : [];
  if (rows0.some(r => AGENCY_TABS[String(r?.tab ?? '').trim()])) return NextResponse.json(await agencyIn(sb, rows0));
  if (!metaIntakeOpen()) return NextResponse.json({ ok: true, held: true, msg: '평일은 09:00~17:30 에만 받습니다(주말은 제한 없음) — 시간이 되면 들어갑니다' });   // 시간 밖: 넣지 않는다. 시트가 5분마다 다시 보내므로 9시에 한꺼번에 들어온다
  let body: any; try { body = await req.json(); } catch { return NextResponse.json({ ok: false, msg: 'bad json' }, { status: 400 }); }
  const list: IntakeRow[] = []; const seenId = new Set<string>(); for (const r of (Array.isArray(body?.rows) ? body.rows : []).slice(0, 500)) { const m = mapIntake(String(r?.tab ?? ''), Array.isArray(r?.cells) ? r.cells : []); if (m && !seenId.has(m.ext_id)) { seenId.add(m.ext_id); list.push(m); } }
  if (!list.length) return NextResponse.json({ ok: true, added: 0, dup: 0, skipped: 0 });
  const { data: have, error } = await sb.from('meta_leads').select('ext_id').in('ext_id', list.map(r => r.ext_id)); if (error) return NextResponse.json({ ok: false, msg: /ext_id/.test(error.message) ? '0103 SQL 을 먼저 실행해 주세요' : error.message }, { status: 500 });
  const old = new Set((have ?? []).map(r => r.ext_id)); const fresh = list.filter(r => !old.has(r.ext_id)).sort((a, b) => String(a.received_at ?? a.received_on).localeCompare(String(b.received_at ?? b.received_on)));
  if (!fresh.length) return NextResponse.json({ ok: true, added: 0, dup: 0, skipped: list.length });
  const keys = [...new Set(fresh.map(r => r.phone_key).filter(k => k.length >= 8))]; const { data: ph } = keys.length ? await sb.from('meta_leads').select('phone_key').in('phone_key', keys) : { data: [] as any[] }; const seen = new Set((ph ?? []).map((r: any) => r.phone_key)); let dup = 0;
  const ins = fresh.map(r => { const k = r.phone_key.length >= 8 ? r.phone_key : ''; const isDup = !!k && seen.has(k); if (k) seen.add(k); if (isDup) dup++; return { ...r, status: isDup ? '중복' : '미연락', owner_id: null }; });
  const { error: e2 } = await sb.from('meta_leads').insert(ins);   // upsert(on_conflict) 는 조건부 색인에서 실패한다(2026-11-27 사고) — 이미 있는 ID 는 위에서 걸렀으므로 그냥 넣는다
  if (e2 && (e2 as any).code === '23505') return NextResponse.json({ ok: true, added: 0, dup: 0, skipped: list.length, again: true });   // 같은 줄이 동시에 두 번 온 경우 — 다음 회차에 건너뛴다
  if (e2) { await alertFail(sb, e2.message, ins.length); return NextResponse.json({ ok: false, msg: e2.message }, { status: 500 }); }
  const added = ins.length - dup;
  if (added > 0) { const tid = await metaTeamId(); const { data: ls } = tid == null ? { data: [] as any[] } : await sb.from('profiles').select('id').eq('team_id', tid).eq('role', 'manager').eq('is_active', true);
    if (ls?.length) await sb.from('notifications').insert(ls.map((l: any) => ({ user_id: l.id, kind: 'info', title: `새 인바운드 DB ${added}건 — 배분해 주세요`, body: ins.filter(r => r.status !== '중복').slice(0, 10).map(r => `${r.source} · ${r.product || '-'} · ${r.name}`).join('\n'), link: '/meta-db?u=none' }))); }
  return NextResponse.json({ ok: true, added, dup, skipped: list.length - fresh.length });
}
