import Link from "next/link";

import {
  shipmentDateText,
  summarizeIntakeProductHistory,
  type IntakeProductHistoryRow,
} from "@/lib/domain/intake-product-history";

/**
 * 접수 화면의 **「이 장비의 과거 이력」** 작은 상자 (2026-12-04 사용자 요청 —
 * 「그 제품의 과거 이력(인수번호, 접수일, 출하일)을 **간략하게** 확인할 수
 * 있도록」).
 *
 * S/N 칸 바로 아래에 선다. 접수를 끝내기 전에 눈에 들어와야 하는 값이라
 * 접지 않는다 — 접으면 「확인할 수 있도록」이 한 번 더 누르는 일이 된다.
 *
 * ──────────────────────────────────────────────────────────────────────
 * 🔴🔴 **「없다」와 「못 물었다」를 다르게 그린다**
 * ──────────────────────────────────────────────────────────────────────
 * 조회가 실패하거나 권한이 없으면 액션이 **null** 을 준다. 그것을 「전에 온 적
 * 없음」과 같은 모양으로 그리면, 화면이 **사실이 아닌 것을 사실처럼** 말한다 —
 * 이 저장소가 견적서의 참고 구역에서 이미 한 번 겪은 자리다(2026-10-16 ·
 * 「못 받아 온 것을 「없다」로 그리지 않는다」).
 *
 * 🔵 그래서 상태가 넷이다: 아직 안 물음(null 질문) · 묻는 중 · 못 물음 · 답.
 * 앞의 둘은 **아무것도 안 그린다** — 칸을 채우는 중에 상자가 깜빡이면 거슬린다.
 */
export default function ProductRepairHistoryPanel({
  rows,
  loading,
}: {
  /** 답. 🔴 **null 은 「못 물었다」**이고 빈 배열이 「전에 온 적 없다」다. */
  rows: IntakeProductHistoryRow[] | null;
  /** 지금 묻는 중인가. 답이 올 때까지 옛 답을 그대로 두지 않으려고 받는다. */
  loading: boolean;
}) {
  if (loading) return null;

  if (rows === null) {
    return (
      <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
        과거 이력을 확인하지 못했습니다 — <b>전에 온 적이 없는 것이 아니라 확인하지 못한 것</b>입니다.
        접수는 그대로 진행하셔도 됩니다.
      </p>
    );
  }

  if (rows.length === 0) {
    return (
      <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
        이 품명 · S/N · L/N 으로 접수된 적이 없습니다 — 처음 들어오는 장비입니다.
      </p>
    );
  }

  const summary = summarizeIntakeProductHistory(rows);

  return (
    <section className="mt-2 rounded-lg border border-sky-200 bg-sky-50 p-3 dark:border-sky-900 dark:bg-sky-950/40">
      <h3 className="flex flex-wrap items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-50">
        {summary.title}
        {/* 🔴 아직 안 나간 건이 있으면 그것부터 눈에 띄어야 한다 — 보통은
            중복 접수이거나 재입고라, 접수 담당자가 그 자리에서 볼 일이다. */}
        {summary.openNote && (
          <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
            {summary.openNote}
          </span>
        )}
      </h3>
      <ul className="mt-2 flex flex-col gap-1">
        {summary.visible.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
            {/* 🔵 새 창으로 연다 — 접수 중인 초안을 떠나게 하지 않는다. */}
            <Link
              href={`/repair-cases/${row.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-sky-800 underline dark:text-sky-300"
            >
              {row.intakeNumber}
            </Link>
            <span className="text-zinc-600 dark:text-zinc-300">접수 {row.receivedAt}</span>
            <span
              className={
                row.actualShipmentDate === null
                  ? "text-amber-700 dark:text-amber-400"
                  : "text-zinc-600 dark:text-zinc-300"
              }
            >
              출하 {shipmentDateText(row.actualShipmentDate)}
            </span>
          </li>
        ))}
      </ul>
      {summary.moreNote && (
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{summary.moreNote}</p>
      )}
      {/* 🔴 무엇으로 찾았는지 적는다 — 셋 다 맞춰 찾았다는 사실을 적어 두어야,
          「왜 그때 그 건이 안 뜨지」를 담당자가 제 손으로 가려낼 수 있다
          (칸 하나가 다르면 안 뜬다 — lib/domain/intake-product-history.ts). */}
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        <b>품명 · S/N · L/N</b> 이 모두 같은 건입니다.
      </p>
    </section>
  );
}
