// 홈 「내 위젯」 — 내 메뉴(★)에 담은 기능이 홈 맨 위 카드로 나온다 (서버에서 그림)
// 숫자·내용은 lib/homeWidgets 에서 읽고, 편집(숨기기 · 순서)은 WidgetBoard 가 한다. 내 메뉴가 비었거나 0127 SQL 전이면 아무것도 그리지 않는다
import Link from 'next/link';
import type { HomeWidgetsData, WidgetCard } from '@/lib/homeWidgets';
import WidgetBoard from '@/components/WidgetBoard';
import { DiagRun, IndexRun } from '@/components/WidgetRun';

function Body({ c }: { c: WidgetCard }) {
  if (c.kind === 'num') {
    const color = c.num.n > 0 ? (c.num.tone === 'bad' ? 'var(--bad-ink)' : c.num.tone === 'wait' ? 'var(--wait-ink)' : undefined) : undefined;
    return <><div className="w-v" style={{ color }}>{c.num.n.toLocaleString('ko-KR')}<small style={{ color }}>{c.num.unit}</small></div>{c.num.lines.map((t, i) => <div key={i} className="w-d" title={t}>{t}</div>)}</>;
  }
  if (c.kind === 'diag') return <DiagRun />;
  if (c.kind === 'index') return <IndexRun />;
  if (c.kind === 'quote') return <><div><Link href="/quotes" className="btn ghost sm" style={{ textDecoration: 'none' }}>+ 새 견적서</Link></div>{c.last && <div className="w-d" title={c.last}>{c.last}</div>}</>;
  return <><div className="w-d">{c.group} · 바로 가기</div>{c.note && <div className="w-d">{c.note}</div>}</>;
}
export default async function HomeWidgets({ data }: { data: Promise<HomeWidgetsData> }) {
  const d = await data; if (!d) return null;
  return <WidgetBoard cards={d.cards.map(c => ({ href: c.href, title: c.title, body: <Body c={c} /> }))} hidden={d.hidden} />;
}
