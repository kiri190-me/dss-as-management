"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { showSavePopup } from "@/components/common/SavePopup";
import { DATE_INPUT_MAX } from "@/components/common/date-input-limits";
import {
  inlineEditCellButtonClass,
  inlineEditCellButtonTitle,
  type InlineEditCellNumeric,
  type InlineEditCellWrapping,
} from "@/components/common/inline-edit-cell-button";
import EditSectionActions, {
  editErrorClass,
  editInputClass,
} from "@/components/repair-cases/detail/edit/EditSectionActions";
import type { SectionEditConflictError } from "@/components/repair-cases/detail/edit/useSectionEditSubmit";
import { generateClientUuid } from "@/lib/client-uuid";
import type { DomesticOrderListItem } from "@/lib/db/queries/domestic-orders";
import { buildDomesticOrderQuoteLinesUpdateFields } from "@/lib/domain/domestic-order-cell-edit";
import { buildDraftText } from "@/lib/domain/edit-draft-text";
import { updateDomesticOrderAction } from "@/lib/server/actions/domestic-orders";

/**
 * ============================================================================
 * 내자 정리 표 — **견적서 줄들을 그 자리에서 고친다** (2026-12-03)
 * ============================================================================
 * 쓰는 분의 지정: 「각각을 표에서 바로 수정할 수 있도록도 해주고」.
 *
 * 기타건은 견적서를 여러 장 단다. 표의 두 칸(견적발행일 · 견적서번호)이 그 줄들을
 * 줄마다 한 줄로 그리는데, 고치는 길은 「줄 수정」 폼뿐이었다.
 *
 * 🔵 **바로 옆 납기요청일 칸과 같은 꼴**이다(DomesticOrderDueDatesCell) — 그 파일이
 * 먼저 간 길이고, 여기서 다시 궁리하지 않는다:
 *   ① 줄 전체를 싣고 **견적서 목록만 갈아 끼운다** — 무엇을 싣는지는 도메인이
 *      정한다(buildDomesticOrderQuoteLinesUpdateFields). 한 칸만 보내면 그 줄의
 *      나머지 칸이 전부 지워진다(그 파일 머리말).
 *   ② `expectedVersion` 이 유일한 안전장치다 — 줄 전체를 덮어쓰는 저장이라서다.
 *   ③ 편집 중의 조작이 전부 `<form>` 안에 있어 거기서 한 번만 막으면 된다.
 *
 * ── 🔴 첫 줄은 **부모 칸**이다 ──────────────────────────────────────────
 * 저장 쪽이 첫 줄을 domestic_orders 의 칸 셋에, 둘째 줄부터를 딸린 표에 나눠 쓴다
 * (mutations 의 replaceQuoteLinks). 그 나눔은 도메인 함수가 하고, 이 화면은
 * **줄들을 한 목록으로** 다룬다 — 사람에게는 둘 다 「이 줄의 견적서」라서 첫 줄만
 * 다르게 다루면 그 까닭을 화면에 설명할 길이 없다.
 *
 * ── 🔴 연결된 줄은 **값을 못 고친다** ───────────────────────────────────
 * 견적서가 연결된 줄은 번호·발행일이 **그 견적서를 따른다**(조회의 display*).
 * 여기서 고치게 두면 적은 값이 화면에 안 나타나고(연결이 이긴다) 사람은 저장이
 * 안 됐다고 읽는다. 그래서 그 줄의 입력칸은 잠그고 **까닭을 글로 적는다** —
 * 까닭 없이 안 눌리는 칸은 고장으로 읽힌다.
 * 🔵 연결 자체를 바꾸는 자리는 「줄 수정」 폼이다(표에는 그 드롭다운이 없다).
 *
 * ── 🔴 연결은 **고치지 않아도 되실어 보낸다** ───────────────────────────
 * 표에서 연결을 안 바꾼다고 안 실으면, 저장이 그 줄을 「번호만 적은 줄」로 다시
 * 만들어 **연결이 조용히 끊긴다**. 납기요청일 칸이 납품 두 칸을 되실어 보내는
 * 것과 같은 까닭이다.
 * ============================================================================
 */

const LABEL = "견적서";

/** 편집칸 아래 회색 안내 — 이웃 칸들과 같은 모양. */
const cellHintClass = "text-xs text-zinc-500 dark:text-zinc-400";

/** `삭제` · `추가` 버튼의 모양. `줄 수정` 폼의 같은 두 버튼과 같다. */
const smallButtonClass =
  "rounded border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-700";

const DRAFT_LABELS: Readonly<Record<string, string>> = { quoteLinesText: LABEL };

/**
 * 편집 중인 한 줄. `key` 는 React key 일 뿐 저장에 실리지 않는다 — 배열 index 를
 * key 로 쓰면 가운데 줄을 지웠을 때 남은 입력칸에 엉뚱한 값이 남는다.
 */
type Line = {
  key: string;
  /** 🔴 **안 고치지만 되실어 보낸다**(머리말). null 이면 사람이 번호로만 적은 줄이다. */
  quoteId: string | null;
  quoteNumber: string;
  quoteIssuedDate: string;
};

/** 연결이 있는 줄은 번호·발행일을 못 고친다 — 그 값은 연결된 견적서를 따른다. */
const LINKED_LINE_HINT = "견적서가 연결된 줄입니다 — 번호와 발행일은 그 견적서를 따릅니다. 연결을 바꾸려면 [수정]을 쓰세요.";

/**
 * 지금 줄의 견적서들을 편집칸의 초안으로 만든다.
 *
 * 🔴 **원본 손 값**을 담는다(display* 가 아니다). display* 를 담으면 연결된
 * 견적서의 번호가 손 값 자리로 옮겨 적혀, 연결을 풀어도 안 돌아온다 — 부모 칸이
 * 지키는 규칙과 같다(queries 의 mapDomesticOrderRow 머리말).
 */
function toLines(row: DomesticOrderListItem): Line[] {
  return [
    {
      key: generateClientUuid(),
      quoteId: row.quoteId,
      quoteNumber: row.quoteNumber ?? "",
      quoteIssuedDate: row.quoteIssuedDate ?? "",
    },
    ...row.quoteLinks.map((link) => ({
      key: link.id,
      quoteId: link.quoteId,
      quoteNumber: link.quoteNumber ?? "",
      quoteIssuedDate: link.quoteIssuedDate ?? "",
    })),
  ];
}

/** 충돌로 얼어붙기 전에 붙잡아 두는 글 — 사람이 방금 적은 것을 잃지 않게. */
function draftTextOf(lines: readonly Line[]): string {
  return lines
    .map((line, index) => `${index + 1}. ${line.quoteNumber || "-"} (${line.quoteIssuedDate || "-"})`)
    .join("\n");
}

export default function DomesticOrderQuoteLinesCell({
  row,
  displayText,
  wrapping,
  numeric,
}: {
  /** 고칠 줄 **통째로**. 줄 전체를 실어 보내야 하고 version 도 여기서 나온다. */
  row: DomesticOrderListItem;
  /** 안 고칠 때 보여 줄 것 — 부르는 쪽이 지금까지 그 자리에 그리던 것 그대로다. */
  displayText: ReactNode;
  wrapping: InlineEditCellWrapping;
  /** 표에서만 넘긴다 — 그 `<td>` 의 tabular-nums 가 버튼 안까지 안 내려온다. */
  numeric?: InlineEditCellNumeric;
}) {
  const router = useRouter();
  // 입력칸 id 의 앞머리. 카드 보기에서는 같은 줄의 이 칸이 둘이 되므로 인스턴스마다
  // 달라야 한다(이웃 칸들과 같은 처방).
  const idPrefix = useId();

  const [isEditing, setIsEditing] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | SectionEditConflictError | null>(null);
  const [isConflict, setIsConflict] = useState(false);
  /** 검증이 돌려준 오류 — `quoteLinks`(목록 전체)와 `quoteLinks.N`(N 번째 줄). */
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});

  const disabled = isSubmitting || isConflict;

  /** 방금 추가한 줄로 포커스를 옮길 자리 — 키보드만으로 쓸 수 있어야 해서다. */
  const pendingFocusRef = useRef<string | null>(null);
  const addButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const key = pendingFocusRef.current;
    if (key === null) return;
    pendingFocusRef.current = null;
    document.getElementById(`${idPrefix}-number-${key}`)?.focus();
  }, [idPrefix, lines]);

  function openEditor() {
    setLines(toLines(row));
    setLineErrors({});
    setErrorMessage(null);
    setIsConflict(false);
    setIsEditing(true);
  }

  function addLine() {
    const key = generateClientUuid();
    pendingFocusRef.current = key;
    setLines((previous) => [...previous, { key, quoteId: null, quoteNumber: "", quoteIssuedDate: "" }]);
  }

  function updateLine(key: string, patch: Partial<Omit<Line, "key" | "quoteId">>) {
    setLines((previous) =>
      previous.map((line) => (line.key === key ? { ...line, ...patch } : line))
    );
  }

  function removeLine(key: string) {
    setLines((previous) => previous.filter((line) => line.key !== key));
    // 지운 줄과 함께 포커스가 사라지면 키보드 사용자는 갈 곳을 잃는다 — 이 묶음에
    // 늘 있는 자리인 [추가] 로 돌려보낸다(이웃 칸들과 같은 처방).
    addButtonRef.current?.focus();
  }

  function reloadAfterConflict() {
    router.refresh();
    setIsConflict(false);
    setIsEditing(false);
    setErrorMessage(null);
    setLineErrors({});
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    setLineErrors({});

    /*
     * 🔴 **새 배열·새 객체로 만든다** — 편집 중인 상태를 그대로 넘기면 저장이 도는
     * 동안 사람이 고친 글자가 보낸 값에 섞일 수 있다(이웃 칸과 같은 처방).
     * 🔵 **빈 줄은 여기서 턴다.** 연결도 번호도 없는 줄은 표의 check 가 막아 저장
     *    전체가 거절당한다 — 사람이 [추가]만 누르고 아무것도 안 적는 일은 흔하다.
     */
    const drafts = lines
      .map((line) => ({
        quoteId: line.quoteId,
        quoteNumber: line.quoteNumber.trim() === "" ? null : line.quoteNumber.trim(),
        quoteIssuedDate: line.quoteIssuedDate.trim() === "" ? null : line.quoteIssuedDate.trim(),
      }))
      .filter((line, index) => index === 0 || line.quoteId !== null || line.quoteNumber !== null);

    try {
      const result = await updateDomesticOrderAction({
        id: row.id,
        // ② 줄 전체를 덮어쓰는 저장이라 이 값이 유일한 안전장치다.
        expectedVersion: row.version,
        // ① 무엇을 싣는지는 도메인 함수가 정한다.
        fields: buildDomesticOrderQuoteLinesUpdateFields(row, drafts),
      });

      if (!result.ok) {
        if (result.code === "CONFLICT") {
          // 얼리기 **전에** 방금 적은 목록을 붙잡는다 — `최신 정보 다시 불러오기` 를
          // 누르면 사라진다.
          setIsConflict(true);
          setErrorMessage({
            message: result.message,
            draftText: buildDraftText({ quoteLinesText: draftTextOf(lines) }, DRAFT_LABELS),
          });
          return;
        }
        // 줄마다의 오류는 그 줄 밑에 붙이고, 위에는 액션이 준 문장을 그대로 쓴다.
        const errors: Record<string, string> = {};
        for (const [key, message] of Object.entries(result.fieldErrors ?? {})) {
          if (key === "quoteLinks" || key.startsWith("quoteLinks.")) errors[key] = message;
          if (key === "quoteNumber" || key === "quoteIssuedDate") errors["quoteLinks.0"] = message;
        }
        setLineErrors(errors);
        setErrorMessage(result.message);
        return;
      }

      router.refresh();
      setIsEditing(false);
      showSavePopup({ message: `${LABEL}를 저장했습니다.`, redirectTo: null });
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!isEditing) {
    // 안 고칠 때 보이는 것은 지금까지와 같다 — 그것이 누를 수 있는 것이 되었을 뿐이다.
    return (
      <button
        type="button"
        onClick={openEditor}
        title={inlineEditCellButtonTitle(LABEL)}
        className={inlineEditCellButtonClass(wrapping, numeric)}
      >
        {displayText}
        <span className="sr-only">{` ${LABEL} 수정`}</span>
      </button>
    );
  }

  return (
    // ③ 편집 중의 조작이 전부 이 안에 있어 여기서 한 번 막으면 된다.
    <form
      onSubmit={handleSubmit}
      onClick={(event) => event.stopPropagation()}
      noValidate
      className="flex w-96 max-w-full flex-col gap-1.5 whitespace-normal"
    >
      {lines.length === 0 ? (
        <p className={cellHintClass}>견적서가 없습니다. 필요하면 아래에서 추가하세요.</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {lines.map((line, index) => {
            const errorKey = `quoteLinks.${index}`;
            // 🔴 연결된 줄은 값을 못 고친다(머리말). 까닭은 **글로 보인다** —
            //    까닭 없이 안 눌리는 칸은 고장으로 읽힌다.
            const isLinked = line.quoteId !== null;
            return (
              <li key={line.key} className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {/* 🔵 칸 차례가 표의 칸 차례와 같다 — 견적발행일이 먼저다. */}
                  <input
                    id={`${idPrefix}-date-${line.key}`}
                    type="date"
                    aria-label={`${index + 1}번 견적발행일`}
                    max={DATE_INPUT_MAX}
                    className={`${editInputClass} w-auto min-w-[9rem] flex-none`}
                    value={line.quoteIssuedDate}
                    disabled={disabled || isLinked}
                    onChange={(event) => updateLine(line.key, { quoteIssuedDate: event.target.value })}
                  />
                  <input
                    id={`${idPrefix}-number-${line.key}`}
                    type="text"
                    aria-label={`${index + 1}번 견적서번호`}
                    placeholder="견적서번호"
                    className={`${editInputClass} w-auto min-w-[8rem] flex-1`}
                    value={line.quoteNumber}
                    disabled={disabled || isLinked}
                    onChange={(event) => updateLine(line.key, { quoteNumber: event.target.value })}
                  />
                  <button
                    type="button"
                    className={smallButtonClass}
                    disabled={disabled}
                    onClick={() => removeLine(line.key)}
                  >
                    삭제
                  </button>
                </div>
                {isLinked && <p className={cellHintClass}>{LINKED_LINE_HINT}</p>}
                {lineErrors[errorKey] && <p className={editErrorClass}>{lineErrors[errorKey]}</p>}
              </li>
            );
          })}
        </ul>
      )}
      <button
        type="button"
        ref={addButtonRef}
        className={`self-start ${smallButtonClass}`}
        disabled={disabled}
        onClick={addLine}
      >
        {LABEL} 추가
      </button>
      {/* 목록 전체가 잘못된 경우(개수 상한 초과 등)의 자리. */}
      {lineErrors.quoteLinks && <p className={editErrorClass}>{lineErrors.quoteLinks}</p>}
      <EditSectionActions
        isSubmitting={isSubmitting}
        isConflict={isConflict}
        submitError={errorMessage}
        onCancel={() => setIsEditing(false)}
        onReloadAfterConflict={reloadAfterConflict}
      />
    </form>
  );
}
