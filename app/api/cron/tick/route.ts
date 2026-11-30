// 워크허브 자체 예약 실행 (Vercel Cron, vercel.json) — 회사 PC 와 무관하게 5분마다 돈다. Authorization: Bearer CRON_SECRET (Vercel 이 자동으로 붙임)
//   · 내 DB 알람: 시각 알람은 그 시각이 지나면 바로, 아침 묶음 알림은 평일 08:30 이후 한 번
//   · 콜 리스트용 순위 수집: 07:00 부터 키워드별 하루 한 번 (켜져 있을 때만)
//   · 순위 체크: 매일(주말 포함) 10시·14시 회차 — 키워드당 한 번 조회, 한 번에 못 끝내면 다음 5분에 이어서
import { NextResponse } from 'next/server';
import { myDbTick } from '@/lib/myDb';
import { rankWatchTick } from '@/lib/rankWatch';
import { metaNagTick, metaAlarmTick, metaIntakeWatch } from '@/lib/metaLink';
import { leadRankTick } from '@/lib/leadRank';
export const dynamic = 'force-dynamic'; export const maxDuration = 300;
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ ok: false }, { status: 401 });
  let md = 'skip'; try { md = await myDbTick(); } catch (e: any) { md = 'err ' + String(e?.message ?? e).slice(0, 80); }
  let mn = 'skip'; try { mn = await metaNagTick(); } catch (e: any) { mn = 'err ' + String(e?.message ?? e).slice(0, 80); }   // 메타 인바운드 첫 연락 지연 알림
  let ma = 'skip'; try { ma = await metaAlarmTick(); } catch (e: any) { ma = 'err ' + String(e?.message ?? e).slice(0, 80); }   // 메타 DB 다음 연락 알람
  let mi = 'skip'; try { mi = await metaIntakeWatch(); } catch (e: any) { mi = 'err ' + String(e?.message ?? e).slice(0, 80); }   // 접수 시트 스크립트가 멈췄는지
  const t0 = Date.now();
  let rw = 'skip'; try { rw = await rankWatchTick(230000); } catch (e: any) { rw = 'err ' + String(e?.message ?? e).slice(0, 80); }
  // 콜 리스트용 순위 수집 — 순위 체크(10시·14시 회차)가 쓰고 남은 시간만 쓴다 (둘이 같은 지수 프로그램을 쓰므로 순위 체크 먼저)
  let lr = 'skip'; try { lr = await leadRankTick(240000 - (Date.now() - t0)); } catch (e: any) { lr = 'err ' + String(e?.message ?? e).slice(0, 80); }
  return NextResponse.json({ ok: true, md, mn, ma, mi, rw, lr });
}
