'use client';
// 홈 「내 위젯」 판 — 카드 배치와 「위젯 편집」(숨기기 · 다시 보이기 · 순서 바꾸기). 카드 내용(body)은 서버에서 그려서 내려온다
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { notify } from '@/components/Toast';
import { saveMyWidgets } from '@/app/(app)/nav-actions';

type CardIn = { href: string; title: string; body: React.ReactNode };
type St = { order: string[]; off: string[] };   // order 보이는 카드(순서대로) · off 숨긴 카드

export default function WidgetBoard({ cards, hidden }: { cards: CardIn[]; hidden: { href: string; title: string }[] }) {
  const router = useRouter(); const [edit, setEdit] = useState(false);
  const s0: St = { order: cards.map(c => c.href), off: hidden.map(h => h.href) };
  const [st, setSt] = useState<St>(s0);
  // cur = 화면의 최신 상태 · saved = 서버가 마지막으로 확인해 준 상태 · inflight = 저장 중인 요청 수
  const cur = useRef<St>(s0); const saved = useRef<St>(s0); const inflight = useRef(0);
  const key = s0.order.join('\n') + '\n#\n' + s0.off.join('\n');
  useEffect(() => { if (inflight.current === 0) { cur.current = s0; saved.current = s0; setSt(s0); } /* 내 메뉴가 바뀌어 카드가 새로 내려오면 맞춘다 (저장 중에는 건드리지 않음) */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const by = new Map(cards.map(c => [c.href, c]));
  const titles = new Map<string, string>(); cards.forEach(c => titles.set(c.href, c.title)); hidden.forEach(h => titles.set(h.href, h.title));
  const shown = st.order.filter(h => !st.off.includes(h));

  const save = (next: St, refresh: boolean) => {
    cur.current = next; setSt(next); inflight.current++;
    void (async () => {
      let r: Awaited<ReturnType<typeof saveMyWidgets>>;
      try { r = await saveMyWidgets(next.order, next.off); } catch (e: any) { r = { ok: false, msg: `저장하지 못했습니다. 다시 눌러 주세요. (${String(e?.message ?? e).slice(0, 80)})` }; }
      inflight.current--;
      if (!r.ok) { if (inflight.current === 0) { cur.current = saved.current; setSt(saved.current); } notify(r.msg, 'bad', 7000); return; }
      saved.current = { order: r.order, off: r.off };
      if (refresh) router.refresh();   // 다시 보이게 한 카드는 숫자를 새로 받아 와야 한다
    })();
  };
  const move = (h: string, d: -1 | 1) => { const a = [...cur.current.order]; const k = a.indexOf(h), j = k + d; if (k < 0 || j < 0 || j >= a.length) return; [a[k], a[j]] = [a[j], a[k]]; save({ order: a, off: cur.current.off }, false); };
  const hide = (h: string) => save({ order: cur.current.order.filter(x => x !== h), off: [...cur.current.off.filter(x => x !== h), h] }, false);
  const show = (h: string) => save({ order: [...cur.current.order.filter(x => x !== h), h], off: cur.current.off.filter(x => x !== h) }, true);

  return <section className="wboard">
    <div className="wboard-head"><h2>내 위젯</h2><span className="cell-sub">왼쪽 「내 메뉴」에 담은 기능이 카드로 나옵니다</span>
      <button type="button" className={'btn xs' + (edit ? '' : ' ghost')} style={{ marginLeft: 'auto' }} onClick={() => setEdit(v => !v)}>{edit ? '편집 완료' : '위젯 편집'}</button></div>
    {shown.length > 0
      ? <div className="wgrid">{shown.map((h, k) => { const c = by.get(h);
          return <div key={h} className={'card w' + (edit ? ' editing' : '')}>
            <div className="w-t"><span>{titles.get(h) ?? h}</span>{edit
              ? <span className="w-tools"><button type="button" disabled={k === 0} title="앞으로" aria-label={`${titles.get(h) ?? h} — 앞으로`} onClick={() => move(h, -1)}>◀</button><button type="button" disabled={k === shown.length - 1} title="뒤로" aria-label={`${titles.get(h) ?? h} — 뒤로`} onClick={() => move(h, 1)}>▶</button><button type="button" className="w-hide" onClick={() => hide(h)}>숨기기</button></span>
              : <Link href={h} className="help">열기 →</Link>}</div>
            <div className="w-body">{c ? c.body : <div className="w-d">불러오는 중…</div>}</div>
          </div>; })}</div>
      : <div className="card w-none">{st.off.length ? '위젯을 모두 숨겨 두었습니다. 「위젯 편집」에서 다시 보이게 할 수 있습니다.' : '보여 줄 위젯이 없습니다.'}</div>}
    {edit && <div className="w-hidden"><span className="cell-sub">{st.off.length ? '숨긴 위젯 — 누르면 다시 보입니다' : '◀ ▶ 로 순서를 바꾸고, 「숨기기」로 홈에서만 뺄 수 있습니다 (내 메뉴에는 그대로 남습니다)'}</span>
      {st.off.map(h => <button key={h} type="button" className="w-chip" onClick={() => show(h)}>+ {titles.get(h) ?? h}</button>)}</div>}
  </section>;
}
