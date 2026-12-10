"use client";

import { useEffect, useRef } from "react";

/**
 * ============================================================================
 * **하는 중** — 끝날 때까지 떠 있는 알림 (2026-12-10)
 * ============================================================================
 * 긴 일이 도는 동안 **또렷하게** 보여 준다. 쓰는 분이 13 장을 한 번에 저장해 보고 말했다 —
 * 「여러건을 한번에 저장할 경우 **이렇게 어정쩡한 화면이 지속**되는데, 이러지 말고
 * **[저장 중] 팝업**을 띄우면 좋을 것 같아.」 그때 화면은 고르던 창이 흐려진 채 맨 아래에
 * 작은 글씨로 「줄이는 중… 13장 중 6장째」가 떠 있었고, **누를 수 없는 단추 둘이 그대로
 * 남아** 있었다.
 *
 * ── 🔴 **SavePopup 과 바꿔 끼우지 마라** ────────────────────────────────
 * `showSavePopup` 은 **성공 알림 전용**이고 `SAVE_POPUP_VISIBLE_MS`(0.5 초) 뒤에 **저절로
 * 닫힌다.** 진행 알림을 그것으로 띄우면 **일이 끝나기도 전에 사라진다.** 이 부품에는
 * **타이머가 한 개도 없다.**
 *
 * ── 🔴 **스스로 닫히지 않는다 · 사람도 못 닫는다** ──────────────────────
 * 닫는 길은 **띄운 쪽이 그리기를 멈추는 것** 하나뿐이다(열림 여부의 주인은 React 상태다).
 *  · [닫기] 단추가 **없다** — 일은 계속 도는데 알림만 사라지면 화면이 다시 「어정쩡」해진다.
 *  · `Esc` 도 막는다(`onCancel` 에서 `preventDefault`). 네이티브 `<dialog>` 는 기본으로
 *    `Esc` 에 닫히므로 **안 막으면 한 번 눌러 사라진다.**
 * 🔴 **그래서 띄운 쪽이 `finally` 에서 반드시 꺼야 한다** — 성공이든 실패든. 안 끄면 화면이
 * 통째로 잠긴다(이웃 NoticePopup 과 달리 사람이 빠져나갈 길이 없다).
 *
 * ── 🔴 멈추는 단추를 두지 않는다 ────────────────────────────────────────
 * 멈출 수 있어야 단추를 둔다. 지금 이 부품을 쓰는 일(여러 장을 한 건씩 차례로 공유폴더에
 * 꽂기)은 **멈출 길이 없고**, 멈춰도 **이미 들어간 몇 장은 그대로 남는다**(이 저장소는
 * 공유폴더의 파일을 지우지 않는다). 눌러도 안 되는 단추를 남겨 두면 사람이 누르고 기다린다 —
 * 그것이 쓰는 분이 겪은 바로 그 일이다. 🔵 멈출 수 있는 일이 생기면 그때 단추를 더한다.
 *
 * ── 왜 네이티브 `<dialog>` 인가 ────────────────────────────────────────
 * 이 앱의 다른 대화상자들과 같은 방식이라 **그 위에** 뜬다(최상위 층). 고르던 창 위에
 * 떠야 하는데 `fixed` 로 띄우면 같은 z 에서 차례를 따져야 한다 — 그 다툼이 아예 없다.
 * ============================================================================
 */

export default function BusyPopup({
  title,
  line,
}: {
  /** 바깥 제목 — 무슨 일을 하는 중인가(「저장 중」). */
  title: string;
  /** 안쪽 한 줄 — **지금** 하는 일과 몇 번째인가(「줄이는 중… 13장 중 6장째」). */
  line: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      // 🔴 `Esc` 로 닫히지 않게 — 일은 도는데 알림만 사라지면 안 된다.
      onCancel={(event) => event.preventDefault()}
      aria-busy="true"
      data-busy-popup=""
      className="print:hidden m-auto w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-zinc-200 bg-white p-5 text-zinc-900 shadow-xl backdrop:bg-black/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
    >
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{title}</h2>
        {/* 🔴 낭독기가 바뀌는 줄을 읽게 한다 — 눈으로 못 보는 사람도 몇 장째인지 안다. */}
        <p aria-live="polite" className="min-w-0 break-keep text-sm text-zinc-600 dark:text-zinc-300">
          {line}
        </p>
      </div>
    </dialog>
  );
}
