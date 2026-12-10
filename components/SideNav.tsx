'use client';
// 왼쪽 메뉴 — 홈 · 「내 메뉴」 · 묶음들. 항목 오른쪽 ☆을 누르면 내 메뉴에 담기고(사람마다 따로 저장), 다시 누르면 빠진다
// ready=false (0127 SQL 실행 전 · 저장값을 못 읽음) 이면 ☆ · 내 메뉴 없이 예전 메뉴 그대로 그린다
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import NavLink from '@/components/NavLink';
import NavGroup from '@/components/NavGroup';
import { notify } from '@/components/Toast';
import { MAX_PINS, navBlocks, type BadgeKey, type MenuGroup, type MenuItem } from '@/lib/menu';
import { saveMyMenu } from '@/app/(app)/nav-actions';

export default function SideNav({ groups, counts, pins: pins0, ready, home }: { groups: MenuGroup[]; counts: Record<BadgeKey, number>; pins: string[]; ready: boolean; home: boolean }) {
  const path = usePathname(); const router = useRouter();
  const [pins, setPins] = useState(pins0); const [edit, setEdit] = useState(false);
  // cur = 화면에 보이는 최신 목록 · saved = 서버가 마지막으로 확인해 준 목록 · inflight = 저장 중인 요청 수
  const cur = useRef(pins0); const saved = useRef(pins0); const inflight = useRef(0);
  const here = useRef(path); here.current = path;   // 저장이 끝난 시점의 현재 화면 주소
  const key = pins0.join('\n');
  useEffect(() => { if (inflight.current === 0) { cur.current = pins0; saved.current = pins0; setPins(pins0); } /* 다른 탭 · PC 에서 바꾼 값이 내려오면 맞춘다 (저장 중에는 건드리지 않음) */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const byHref = new Map<string, MenuItem>(); for (const g of groups) for (const i of g.items) if (!byHref.has(i.href)) byHref.set(i.href, i);
  const mine = pins.map(h => byHref.get(h)).filter((i): i is MenuItem => !!i);
  const isOn = (href: string) => path === href || path.startsWith(href + '/');
  const badge = (k?: BadgeKey) => k && counts[k] ? <span className="badge" title={k === 'issues' ? '미확인 이슈' : undefined}>{counts[k]}</span> : null;

  const commit = (next: string[], msg: string) => {
    cur.current = next; setPins(next); inflight.current++; if (next.length < 2) setEdit(false);   // 하나만 남으면 순서 바꾸기는 끝낸다
    void (async () => {
      let r: Awaited<ReturnType<typeof saveMyMenu>>;
      try { r = await saveMyMenu(next); } catch (e: any) { r = { ok: false, msg: `저장하지 못했습니다. 다시 눌러 주세요. (${String(e?.message ?? e).slice(0, 80)})` }; }
      inflight.current--;
      if (!r.ok) { if (inflight.current === 0) { cur.current = saved.current; setPins(saved.current); } notify(r.msg, 'bad', 7000); return; }
      saved.current = r.menu; if (inflight.current === 0) { cur.current = r.menu; setPins(r.menu); }
      if (msg) notify(msg, 'ok', 2200);
      if (here.current === '/') router.refresh();   // 홈이면 위젯도 바로 바뀌게
    })();
  };
  const toggle = (i: MenuItem) => {
    const has = cur.current.includes(i.href);
    if (!has && cur.current.length >= MAX_PINS) { notify(`내 메뉴는 ${MAX_PINS}개까지 담을 수 있습니다. 하나를 뺀 뒤 담아 주세요`, 'bad', 5000); return; }
    commit(has ? cur.current.filter(h => h !== i.href) : [...cur.current, i.href], has ? `내 메뉴에서 뺐습니다 — ${i.label}` : `내 메뉴에 담았습니다 — ${i.label}`);
  };
  const move = (href: string, d: -1 | 1) => { const a = [...cur.current]; const k = a.indexOf(href), j = k + d; if (k < 0 || j < 0 || j >= a.length) return; [a[k], a[j]] = [a[j], a[k]]; commit(a, ''); };

  const row = (i: MenuItem) => {
    const cls = isOn(i.href) ? 'active' : undefined;
    if (!ready) return <Link key={i.href} href={i.href} className={cls}>{i.label}{badge(i.badge)}</Link>;   // 예전과 똑같은 모양
    const pinned = pins.includes(i.href); const tip = pinned ? '내 메뉴에서 빼기' : '내 메뉴에 담기';
    return <div key={i.href} className="navrow"><Link href={i.href} className={cls}>{i.label}{badge(i.badge)}</Link><button type="button" className={'navstar' + (pinned ? ' on' : '')} aria-pressed={pinned} title={tip} aria-label={`${i.label} — ${tip}`} onClick={() => toggle(i)}>{pinned ? '★' : '☆'}</button></div>;
  };
  const sorting = edit && mine.length > 1;
  return <>
    <NavLink href="/">홈</NavLink>
    {ready && <div className="mine">
      <div className="mine-head"><span>★ 내 메뉴</span>{mine.length > 1 && <button type="button" className="mine-edit" onClick={() => setEdit(v => !v)}>{sorting ? '완료' : '순서 바꾸기'}</button>}</div>
      {mine.length === 0 && <div className="mine-empty">메뉴 이름 오른쪽의 ☆을 누르면 여기에 모입니다.{home ? ' 홈에는 위젯으로도 나옵니다.' : ''}</div>}
      {mine.map((i, k) => sorting
        ? <div key={i.href} className="navrow mine-move"><span className="mine-name">{i.label}</span><span className="mine-btns">
            <button type="button" disabled={k === 0} title="위로" aria-label={`${i.label} — 위로`} onClick={() => move(i.href, -1)}>▲</button>
            <button type="button" disabled={k === mine.length - 1} title="아래로" aria-label={`${i.label} — 아래로`} onClick={() => move(i.href, 1)}>▼</button></span></div>
        : row(i))}
    </div>}
    {navBlocks(groups, counts).map(b => b.kind === 'alert'
      ? <NavLink key={'a:' + b.item.href} href={b.item.href}>{b.item.label}{badge(b.item.badge)}</NavLink>
      : <NavGroup key={'g:' + b.group.title} title={b.group.title} hrefs={b.group.hrefs}>{b.group.items.map(row)}</NavGroup>)}
  </>;
}
