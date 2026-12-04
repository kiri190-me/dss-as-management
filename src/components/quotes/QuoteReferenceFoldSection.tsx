import type { ReactNode } from "react";
import type { QuoteReferenceFold } from "@/lib/domain/quote-reference-fold";

/**
 * 견적서 수정 화면의 **참고 구역** 한 덩이를 담는 접히는 그릇. 세 번 쓴다 —
 * O/H 부품 템플릿 · 내자 견적서에 적은 부품 · 이 접수 건에 출고된 부품.
 *
 * ──────────────────────────────────────────────────────────────────────
 * 🔴 왜 <details> 인가 — **상태를 하나도 안 늘린다**
 * ──────────────────────────────────────────────────────────────────────
 * QuoteEditForm 은 칸 하나를 칠 때마다 다시 그려지는 큰 클라이언트 컴포넌트다.
 * 여닫기를 useState 로 들면 구역마다 상태가 하나씩 늘고, 「불러오기를 다시 누르면
 * 열어 둔 것을 닫을까」 같은 물음이 셋 생긴다. 네이티브 <details> 는 **DOM 이**
 * 들고 있어서 다시 그려도 사람이 펼쳐 둔 것이 그대로 있다 — 이 저장소의 기존
 * 접기(ExecutionFoldSection · KyosanImportRunParts 의 ResultGroup)가 이미 같은
 * 방식이고, 둘 다 클라이언트 컴포넌트 안에서 돈다.
 *
 * 🔵 `open` 은 **처음 그릴 때의 기본**으로만 듣는다. 값이 그대로면 React 가 그
 * 속성을 다시 쓰지 않으므로, 사람이 눌러 바꾼 것을 되돌리지 않는다.
 *
 * ──────────────────────────────────────────────────────────────────────
 * 접을지 말지를 **여기서 정하지 않는다**
 * ──────────────────────────────────────────────────────────────────────
 * open 도 머릿수도 덧말도 전부 buildQuoteReferenceFold(도메인)가 정해서 fold 에
 * 담아 준다. 이 컴포넌트가 다시 판정하면 「못 불러왔으면 펼친다」가 두 벌이 되고,
 * 한쪽만 고치는 날이 온다.
 *
 * ──────────────────────────────────────────────────────────────────────
 * 접힌 줄에 수와 덧말이 남는 까닭
 * ──────────────────────────────────────────────────────────────────────
 * 이 구역 셋은 **청구 누락을 막으려고** 있다. 접힌 줄이 제목만 적고 있으면 담을
 * 것이 다섯 종 있는 구역과 텅 빈 구역이 똑같이 생긴다 — 그러면 접기가 바로 그
 * 누락을 만든다. 머리글의 수와 덧말이 그것을 막는 **유일한 자리**다
 * (lib/domain/quote-reference-fold.ts 머리말 (가)).
 */
export default function QuoteReferenceFoldSection({
  fold,
  tone,
  titleNote,
  children,
}: {
  fold: QuoteReferenceFold;
  /**
   * 구역의 색. 전에 쓰던 색을 그대로 옮긴 것이다 — SKY 는 O/H 쪽 둘(담으면 돈을
   * 더 받는 자리), AMBER 는 출고된 부품(재고에서 실제로 나간 것).
   */
  tone: "SKY" | "AMBER";
  /** 제목 뒤에 흐리게 붙는 말 — (참고용) · 템플릿 이름 같은 것. */
  titleNote?: ReactNode;
  children: ReactNode;
}) {
  const shell =
    tone === "SKY"
      ? "border-sky-200 bg-sky-50 dark:border-sky-900 dark:bg-sky-950/40"
      : "border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40";

  return (
    <details open={fold.open} data-quote-reference-fold className={`group rounded-lg border ${shell}`}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 p-4 text-sm font-medium text-zinc-900 dark:text-zinc-50">
        <span className="flex flex-wrap items-center gap-2">
          {/* 네이티브 삼각형 마커는 list-none 으로 숨겼다(브라우저마다 모양이 다르고
              글자 크기를 안 따른다). 대신 이 글자가 돌아간다 — ExecutionFoldSection 과 같다. */}
          <span aria-hidden="true" className="text-zinc-400 transition-transform group-open:rotate-90 dark:text-zinc-500">
            ▶
          </span>
          <span data-fold-summary>{fold.summary}</span>
          {titleNote && (
            <span className="font-normal text-zinc-500 dark:text-zinc-400">{titleNote}</span>
          )}
          {fold.note && (
            <span
              data-fold-note
              className={
                fold.note.tone === "ATTENTION"
                  ? "rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300"
                  : "rounded-full bg-white/70 px-2 py-0.5 text-xs font-medium text-zinc-600 dark:bg-zinc-800/70 dark:text-zinc-300"
              }
            >
              {fold.note.text}
            </span>
          )}
        </span>
        <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">
          <span className="group-open:hidden">펼치기</span>
          <span className="hidden group-open:inline">접기</span>
        </span>
      </summary>

      {/* 🔴 안쪽은 받은 그대로 그린다. 펼쳤을 때 전과 똑같이 보여야 한다 —
          이번 조각은 **담는 그릇**만 바꾼다. */}
      <div className="px-4 pb-4">{children}</div>
    </details>
  );
}
