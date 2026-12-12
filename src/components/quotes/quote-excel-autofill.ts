import { formatAmountInput, parseAmountInput } from "@/lib/domain/amount-input";
import { quoteKindLabels, type QuoteKind } from "@/lib/validation/quote-input";
import type { QuoteExcelReadFields } from "./quote-excel-parse";
import type { QuoteIssueNoticeLine } from "./quote-issue-messages";

/**
 * ============================================================================
 * 수기 견적서 엑셀로 폼 칸 채우기 — 채울 계획과 알림 문장 (순수, 견적서 ①b)
 * ============================================================================
 * 엑셀 전용 견적서의 「수기 견적서 엑셀」 칸에 파일을 고르면 폼(QuoteEditForm)이 읽기 통로로 그
 * 엑셀을 읽고(quote-excel-parse.ts), **여기서 정한 대로** 칸을 채운다. DOM 도 fetch 도 모른다 —
 * 시험이 값으로 본다(quote-excel-autofill.test.ts).
 *
 * ── 🔴 채우는 방식 — 빈 칸만 채우고, 다른 칸은 제안한다 (2026-09-16 사용자 선택) ─────
 *  · 폼의 칸이 **비어 있으면**(앞뒤 공백뿐이면) 엑셀 값으로 곧바로 채운다 → `fills`.
 *  · 이미 적힌 칸이 엑셀과 **다르면 덮지 않는다** → `conflicts`. 폼이 「엑셀과 다른 칸」 목록과
 *    [엑셀 값으로 바꾸기]를 보인다. 목록은 폼이 그릴 때마다 지금 값으로 이 함수를 다시 불러
 *    얻는다 — 그래서 바꾼(또는 사람이 같게 고친) 칸은 저절로 목록에서 빠진다.
 *  · 같으면(앞뒤 공백 · 금액의 콤마 차이는 같은 것) 아무것도 하지 않는다 → `unchanged`.
 *  · 엑셀 값이 null(또는 공백뿐)인 칸은 건드리지 않고 어느 목록에도 넣지 않는다.
 *  · 🔴 **견적서 종류도 같다.** 종류는 폼에서 늘 값이 있다([새 견적서] 팝업에서 고른 값 · 기본
 *    내자) — 「이미 적힌 값」이라 **채우지 않고**, 엑셀과 다르면 제안만 한다. 읽은 종류가
 *    null(갈래를 못 가른 매쳐 — 읽개가 「OH작업」 이름표를 읽지 못했다)이면 어느 목록에도
 *    넣지 않는다.
 *  · 발행일자도 같은 규칙이되 하나가 다르다 — 🔴 새 견적서에서 **손대지 않은 기본값(오늘)** 은
 *    빈 칸으로 본다(2026-09-16 사용자 결정 — quoteExcelPlanFormValues). 사람이 한 번이라도
 *    고쳤거나 · 채운 뒤이거나 · 저장된 견적서면 「적힌 값」이라 제안만 한다.
 *
 * ── 🔴 예외는 하나뿐 — 엑셀 전용 장의 **공급가액은 덮는다** (2026-12-11 사용자 요청) ──
 * 엑셀 전용 견적서는 **붙인 엑셀이 곧 그 견적서**다. 품목도 작업 내역도 없어 **금액이 나올 곳이
 * 공급가액 칸 하나뿐**이고, 그 칸에 적히는 값은 사람이 따로 정한 값이 아니라 **엑셀 값을 옮겨
 * 적어 둔 것**이다 — 둘이 다르면 **엑셀 쪽이 맞다.**
 *
 * 🔴 **까닭을 「그 칸이 필수라서」로 읽지 마라** — 같은 날 그 필수가 **걷혔다.** 공급가액은
 * 비워 둔 채로도 저장된다(validation/quote-input.ts 의 「엑셀 전용 견적서의 규칙」 2번 — 수식만
 * 있고 계산값이 저장돼 있지 않아 앱이 읽어 내지 못하는 엑셀이 실제로 있다). 🔴 **그래도 덮는
 * 규칙은 그대로 맞다**: 「엑셀을 옮겨 적은 칸」인 것과 「필수인가」는 상관이 없고, 오히려 읽어
 * 낸 값이 있을 때 그 칸에 꽂아 주는 일이 더 중요해졌다. 2번이 없어졌다고 이 덮기를 걷지 마라.
 *
 * 그래서 그 한 칸만:
 *  · 폼에 이미 적혀 있어도 엑셀 값으로 **바꾼다** → `overwrites`(채우는 쪽과 같은 모양이라
 *    부르는 쪽이 `fills` 와 똑같이 applyExcelValue 에 태우면 된다).
 *  · 🔴 「엑셀과 다른 칸」 목록(`conflicts`)에는 **올리지 않는다.** 바꿔 놓고 「덮지 않았습니다」
 *    목록에 띄우면 화면이 거짓말한다 — 대신 **바꿨다는 줄**을 알림에 싣는다(아래 '알림 문장').
 *  · 🔴 **넓히지 마라.** 발행일자 · 공급처 따위는 사람이 화면에서 고칠 뜻이 있을 수 있어
 *    2026-09-16 규칙이 그대로 맞다. 예외는 **엑셀 전용 × 공급가액** 그 한 칸이다.
 *  · 엑셀 전용인지는 **부르는 쪽이 넘긴다**(`options.isExcelOnly`) — 이 모듈은 순수해서 DB 도
 *    전역도 보지 않는다. 지금 그 값이 거짓인 길은 없지만(폼이 엑셀 전용일 때만 읽는다)
 *    울타리를 값으로 남겨 둔다 — 보통 견적서의 엑셀 칸을 읽는 날이 와도 그 장은 덮이지 않는다.
 *  · 엑셀이 **0 이면 0 으로 덮는다** — 0 은 허용된 금액이다(무상 견적). 엑셀을 **못 읽었으면**
 *    (null · 공백뿐) 지금까지처럼 폼 값을 건드리지 않는다.
 *
 * ── 폼에 넣는 값의 모양 ─────────────────────────────────────────────────
 *  · 공급가액은 폼이 들고 있는 모양 그대로 — **콤마 없는** 숫자 글자다. 금액 칸
 *    (common/AmountInput.tsx)이 세 자리 콤마를 붙여 보여 준다. 사람이 칠 때 칸이 만드는 모양
 *    (domain/amount-input.ts 의 parseAmountInput)으로 한 번 더 고른다.
 *  · 발행일자는 `YYYY-MM-DD` 그대로(날짜 칸의 값 모양). 글자 칸은 앞뒤 공백을 걷은 값.
 *  · 종류는 `DOMESTIC` · `OVERHAUL` — 폼은 이것을 종류 select 와 **같은 함수**(changeKind)로 넣는다.
 *  · 🔴 신고증상은 채우지 않는다(어느 양식에도 칸이 없다 — 읽개 머리말).
 *
 * ── 알림 문장 ────────────────────────────────────────────────────────────
 * **어느 탭으로 채웠나**(2026-12-13) · 채운 칸 · **바꾼 칸** · 다른 칸 · 읽개의 경고(warnings) ·
 * 실패 사유를 사람이 읽는 줄로 만드는 곳은 quoteExcelAutofillNoticeLines **하나**다. 줄의 모양은 [견적서 받기] 알림과 같다
 * (quote-issue-messages.ts 의 QuoteIssueNoticeLine — 그리는 쪽이 같은 조각을 쓴다).
 * ============================================================================
 */

/** 엑셀에서 폼으로 옮기는 칸 — 이름은 읽개 · 저장 쪽 QuoteFields · 폼 상태의 이름 그대로. */
export type QuoteExcelAutofillField = keyof QuoteExcelReadFields;

/** 칸 이름표 — 폼의 칸 이름 그대로. `Record` 라 읽개가 칸을 하나 늘리면 컴파일러가 여기를 짚는다. */
export const quoteExcelAutofillFieldLabels: Record<QuoteExcelAutofillField, string> = {
  kind: "견적서 종류",
  quoteNumber: "발행번호",
  quoteDate: "발행일자",
  customerNameText: "공급처",
  subject: "품명(건명)",
  modelNameText: "모델명",
  lotNumberText: "L/N",
  serialNumberText: "S/N",
  validity: "유효기간",
  delivery: "납기",
  payment: "결재조건",
  manualSupplyAmount: "공급가액",
};

/** 칸의 차례 — 폼에 놓인 차례와 같다. 알림 · 목록이 이 차례로 나온다. */
export const QUOTE_EXCEL_AUTOFILL_FIELDS: readonly QuoteExcelAutofillField[] = [
  "kind",
  "quoteNumber",
  "quoteDate",
  "customerNameText",
  "subject",
  "modelNameText",
  "lotNumberText",
  "serialNumberText",
  "validity",
  "delivery",
  "payment",
  "manualSupplyAmount",
];

/** 폼이 지금 들고 있는 값 — 칸 이름은 폼 상태 이름 그대로, 공급가액은 콤마 없는 값. */
export type QuoteExcelFormValues = { kind: QuoteKind } & Record<Exclude<QuoteExcelAutofillField, "kind">, string>;

/**
 * 계획에 넘길 폼 값 — 🔴 **새 견적서에서 손대지 않은 기본 발행일자(오늘)는 빈 칸으로 본다**
 * (2026-09-16 사용자 결정). 그래서 엑셀 날짜로 곧바로 채운다(제안으로 띄우지 않는다).
 *
 *  · 「손댐」은 값이 아니라 표시로 가른다 — 사람이 고쳤다가 우연히 오늘로 되돌려도 고친 것이다.
 *    날짜 칸에 친 것 · [엑셀 값으로 바꾸기] · 자동 채우기로 채운 것 모두 손댐이다(폼의
 *    editQuoteDate). 그래서 한 번 채운 뒤 다시 고른 엑셀의 날짜가 달라도 제안만 한다.
 *  · 저장된 견적서의 발행일자는 늘 「적힌 값」이다(`isNewQuote` 거짓).
 *  · 빈 칸처럼 보는 것은 이 **처음 기본값 하나**뿐이다 — 다른 칸은 그대로 넘긴다.
 */
export function quoteExcelPlanFormValues(
  values: QuoteExcelFormValues,
  quoteDate: { isNewQuote: boolean; touched: boolean }
): QuoteExcelFormValues {
  return quoteDate.isNewQuote && !quoteDate.touched ? { ...values, quoteDate: "" } : values;
}

/** 칸 하나의 바꿀 거리 — 채울 것이든 제안할 것이든 같은 모양이다. */
export type QuoteExcelFieldChange = {
  field: QuoteExcelAutofillField;
  label: string;
  /** 폼에 넣을 값 — 폼 상태의 모양(종류는 DOMESTIC · OVERHAUL, 공급가액은 콤마 없는 숫자 글자). */
  excelValue: string;
  /** 사람이 읽는 모양 — 종류는 이름표, 공급가액은 세 자리 콤마. */
  formDisplay: string;
  excelDisplay: string;
};

export type QuoteExcelAutofillPlan = {
  /** 폼이 비어 있어 곧바로 채울 칸. */
  fills: QuoteExcelFieldChange[];
  /**
   * 폼에 이미 다른 값이 적혀 있지만 **엑셀 값으로 바꿀** 칸 — 엑셀 전용 장의 공급가액 하나다
   * (머리말 🔴 예외). `fills` 와 같은 모양이라 부르는 쪽이 같은 길(applyExcelValue)에 태운다.
   */
  overwrites: QuoteExcelFieldChange[];
  /** 폼에 이미 다른 값이 적혀 있어 덮지 않고 제안만 할 칸. */
  conflicts: QuoteExcelFieldChange[];
  /** 엑셀 값과 폼 값이 이미 같은 칸. */
  unchanged: QuoteExcelAutofillField[];
};

/**
 * 계획을 세울 때 알아야 하는, 폼 칸이 아닌 것. 🔴 이 모듈은 순수하다 — **부르는 쪽이 넘긴다.**
 */
export type QuoteExcelAutofillOptions = {
  /** 엑셀 전용 견적서인가(quotes.is_excel_only). 공급가액을 덮을지를 이 값 하나가 가른다. */
  isExcelOnly: boolean;
};

/** 폼의 칸이 비어 있는가 — 앞뒤 공백뿐이면 빈 칸이다(저장 검증도 그렇게 걷는다). */
export function isBlankFormValue(value: string): boolean {
  return value.trim() === "";
}

function cleanExcelText(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function amountDigits(value: string): string {
  return value.replace(/[\s,]/g, "");
}

/** 금액이 같은가 — 콤마 · 공백을 걷고 견준다. `3500000` 과 `3500000.00` 도 같다. */
function sameAmount(formValue: string, excelValue: string): boolean {
  const a = amountDigits(formValue);
  const b = amountDigits(excelValue);
  if (a === b) return true;
  if (a === "" || b === "") return false;
  const x = Number(a);
  const y = Number(b);
  return Number.isFinite(x) && Number.isFinite(y) && x === y;
}

type Candidate = { excelValue: string; formBlank: boolean; same: boolean; formDisplay: string; excelDisplay: string };

/** 칸 하나를 견준다. 엑셀에 값이 없으면 null(건드리지 않는다). */
function candidateFor(
  field: QuoteExcelAutofillField,
  form: QuoteExcelFormValues,
  fields: QuoteExcelReadFields
): Candidate | null {
  if (field === "kind") {
    const excelKind = fields.kind;
    if (excelKind === null) return null;
    // 폼의 종류는 늘 값이 있다 — 비어 있는 일이 없어 채우지 않는다(머리말 🔴).
    return {
      excelValue: excelKind,
      formBlank: false,
      same: excelKind === form.kind,
      formDisplay: quoteKindLabels[form.kind],
      excelDisplay: quoteKindLabels[excelKind],
    };
  }

  const excelText = cleanExcelText(fields[field]);
  if (excelText === null) return null;
  const formValue = form[field];

  if (field === "manualSupplyAmount") {
    const excelValue = parseAmountInput(excelText);
    if (excelValue === "") return null;
    return {
      excelValue,
      formBlank: isBlankFormValue(formValue),
      same: sameAmount(formValue, excelValue),
      formDisplay: formatAmountInput(parseAmountInput(formValue)),
      excelDisplay: formatAmountInput(excelValue),
    };
  }

  return {
    excelValue: excelText,
    formBlank: isBlankFormValue(formValue),
    same: formValue.trim() === excelText,
    formDisplay: formValue.trim(),
    excelDisplay: excelText,
  };
}

/**
 * 엑셀 값이 **폼에 적힌 값을 이기는** 칸인가 — 엑셀 전용 장의 공급가액 하나다(머리말 🔴 예외).
 * 🔴 여기에 칸을 더하는 것은 2026-09-16 결정을 넓히는 일이다. 더하기 전에 그 칸이 **엑셀에서만
 * 나오는 값인지**(사람이 화면에서 고칠 뜻이 없는지) 먼저 따져라.
 */
function excelWinsOverForm(field: QuoteExcelAutofillField, options: QuoteExcelAutofillOptions): boolean {
  return options.isExcelOnly && field === "manualSupplyAmount";
}

/**
 * (지금 폼 값, 읽은 값, 장의 갈래) → { 채울 칸, 바꿀 칸, 다른 칸, 같은 칸 }. 머리말 「채우는
 * 방식」과 그 아래 🔴 예외 그대로다. 폼은 결과가 온 순간 `fills` 와 `overwrites` 를 넣고,
 * 그릴 때마다 다시 불러 `conflicts` 를 목록으로 보인다.
 */
export function planQuoteExcelAutofill(
  form: QuoteExcelFormValues,
  fields: QuoteExcelReadFields,
  options: QuoteExcelAutofillOptions
): QuoteExcelAutofillPlan {
  const plan: QuoteExcelAutofillPlan = { fills: [], overwrites: [], conflicts: [], unchanged: [] };
  for (const field of QUOTE_EXCEL_AUTOFILL_FIELDS) {
    const candidate = candidateFor(field, form, fields);
    if (candidate === null) continue;
    if (candidate.same) {
      plan.unchanged.push(field);
      continue;
    }
    const change: QuoteExcelFieldChange = {
      field,
      label: quoteExcelAutofillFieldLabels[field],
      excelValue: candidate.excelValue,
      formDisplay: candidate.formDisplay,
      excelDisplay: candidate.excelDisplay,
    };
    if (candidate.formBlank) plan.fills.push(change);
    else if (excelWinsOverForm(field, options)) plan.overwrites.push(change);
    else plan.conflicts.push(change);
  }
  return plan;
}

// ────────────────────────────────────────────────── 알림 문장

/** 읽는 동안 「수기 견적서 엑셀」 칸 곁에 보이는 한 줄. */
export const QUOTE_EXCEL_READING_TEXT = "엑셀을 읽는 중…";

/** 「엑셀과 다른 칸」 목록의 머리. */
export const QUOTE_EXCEL_CONFLICTS_TITLE = "엑셀과 다른 칸 — 폼에 적힌 값을 덮지 않았습니다";

/**
 * ============================================================================
 * **어느 탭으로 채웠나** — 알림에 적는 재료 (2026-12-13)
 * ============================================================================
 * 수기 엑셀 한 장에 내자 · OH 두 견적서가 들어 있다. 폼은 **그 장의 종류에 맞는 탭**을 읽고
 * (QuoteEditForm 의 readQuoteKindSheet), 저장 뒤 PDF 도 **같은 종류의 탭**으로 나간다
 * (server/services/quote-issue.ts 의 withQuoteKindSheetActive). 그러니 보통은 둘이 같다.
 *
 * 🔴 **갈릴 수 있는 자리가 하나 남아 있다** — 엑셀을 읽은 **뒤에** 사람이 종류를 바꾸면,
 * 폼의 값은 먼저 읽은 탭의 것인데 PDF 는 새 종류의 탭으로 나간다. 금액이 어긋나는 자리라
 * **말없이 두지 않는다**(아래 readSheetLine 의 셋째 갈래). 🔵 말로 알리고 폼 값을 **덮지는
 * 않는다** — 2026-09-16 「빈 칸만 채우고 다른 칸은 제안한다」와 같은 태도다.
 *
 * 🔴 두 이름은 **부르는 쪽이 한 규칙으로 뽑아** 넘긴다(new-quote-excel-sheets.ts 의
 * quoteExcelSheetIndexForKind · quoteExcelSheetNameAt). 여기서 시트를 다시 고르지 않는다 —
 * 두 벌이 되면 「이 탭으로 채웠습니다」와 실제로 읽은 탭이 갈리는 날이 온다.
 * ============================================================================
 */
export type QuoteExcelReadSheet = {
  /** 폼을 **실제로 채운** 탭의 이름. */
  readName: string;
  /** **지금 고른 종류**의 탭 이름 — 그 종류의 시트가 이 엑셀에 없으면 null. */
  kindName: string | null;
  /** 지금 폼에 고른 종류 — 문장에 이름표로 적는다. */
  kind: QuoteKind;
};

export type QuoteExcelAutofillOutcome =
  /** 읽지 못했다 — 사유는 읽기 클라이언트(quote-excel-parse.ts)가 준 것. */
  | { kind: "failed"; reason: string; code: string | null }
  | {
      kind: "read";
      /**
       * 어느 탭으로 채웠나(위 QuoteExcelReadSheet). 🔴 **모르면 null** — 통로가 탭 차례를
       * 알려 주지 않았거나 그 자리의 시트를 목록에서 찾지 못한 때다. 그때는 탭 이야기를
       * 아예 하지 않는다(짐작해서 탭 이름을 적으면 화면이 거짓말한다).
       */
      sheet: QuoteExcelReadSheet | null;
      /** 결과가 온 순간 **빈 칸이라** 채운 칸. */
      filled: readonly QuoteExcelAutofillField[];
      /**
       * 결과가 온 순간 **적혀 있던 값을 엑셀 값으로 바꾼** 칸(머리말 🔴 예외 — 엑셀 전용의
       * 공급가액). 🔴 이 줄이 없으면 화면이 거짓말한다 — 사람이 적어 둔 금액이 소리 없이
       * 바뀐 것으로 보인다. 바꾼 칸은 「엑셀과 다른 칸」 목록에 없다.
       */
      overwritten: readonly QuoteExcelAutofillField[];
      /** 엑셀에서 값이 있던 칸의 수(채운 · 바꾼 · 다른 · 같은 칸을 모두 더한 것). 0 이면 읽은 값이 없다. */
      readCount: number;
      /** **지금** 엑셀과 다른 칸의 수 — 바꾸면 줄어든다. */
      conflictCount: number;
      /** 읽개의 경고 — 사람이 읽는 문장 그대로. */
      warnings: readonly string[];
    };

/** 사유를 괄호 · 줄표 뒤에 이을 때 — 끝의 마침표만 뗀다(quote-issue-messages.ts 와 같은 손질). */
function reasonText(reason: string): string {
  const trimmed = reason.trim().replace(/\.+$/, "").trim();
  return trimmed === "" ? "까닭을 알 수 없습니다" : trimmed;
}

/**
 * 「어느 탭으로 채웠나」 한 줄. 세 갈래다(위 QuoteExcelReadSheet 머리말):
 *  ① 그 종류의 탭으로 채웠다 — 보통이다. PDF 도 그 탭으로 나간다고 함께 적는다.
 *  ② 그 종류의 시트가 이 엑셀에 없다 — 읽개가 혼자 고른 탭으로 채웠고, 🔴 서버도 그때는
 *     활성 탭을 **세우지 않으므로**(짐작해서 첫 탭을 세우지 않는다) PDF 는 엑셀에 저장된
 *     탭 그대로 나간다. 그 둘이 같다는 보장이 없어 그대로 적는다.
 *  ③ 읽은 뒤에 종류를 바꿨다 — 🔴 폼의 값과 PDF 가 **다른 탭**이다. 금액이 어긋나는 자리라
 *     경고로 세우고, 되돌릴 길(엑셀을 다시 고르면 그 탭으로 채운다)을 함께 적는다.
 *
 * 🔵 탭 이름은 엑셀에서 서로 겹칠 수 없어 이름으로 견줘도 된다.
 */
function readSheetLine(sheet: QuoteExcelReadSheet): QuoteIssueNoticeLine {
  const kindLabel = quoteKindLabels[sheet.kind];
  if (sheet.kindName === null) {
    return {
      text: `${kindLabel}의 시트가 이 엑셀에 없어 「${sheet.readName}」 시트로 채웠습니다 — 저장 뒤 PDF 는 엑셀에 저장된 탭 그대로 나갑니다.`,
      tone: "warning",
    };
  }
  if (sheet.kindName === sheet.readName) {
    return { text: `엑셀의 「${sheet.readName}」 시트로 채웠습니다. 저장 뒤 PDF 도 그 탭으로 나갑니다.`, tone: "normal" };
  }
  return {
    text: `폼은 「${sheet.readName}」 시트로 채웠는데 지금 고른 ${kindLabel}의 시트는 「${sheet.kindName}」입니다 — 저장 뒤 PDF 는 「${sheet.kindName}」 탭으로 나갑니다. 엑셀을 다시 고르면 그 탭으로 채웁니다.`,
    tone: "warning",
  };
}

/** 채운 칸 · 바꾼 칸 · 다른 칸 · 경고 · 실패를 사람이 읽는 줄로. 알림 문장은 여기 하나다. */
export function quoteExcelAutofillNoticeLines(outcome: QuoteExcelAutofillOutcome): QuoteIssueNoticeLine[] {
  if (outcome.kind === "failed") {
    // 옛 .xls 는 사용자가 정한 문장 그대로(읽기 클라이언트가 이미 그 문장을 싣는다).
    if (outcome.code === "XLS_LEGACY") return [{ text: outcome.reason, tone: "warning" }];
    return [{ text: `엑셀을 읽지 못해 칸을 채우지 못했습니다 — ${reasonText(outcome.reason)}`, tone: "warning" }];
  }

  const lines: QuoteIssueNoticeLine[] = [];
  // 🔴 **맨 위**다 — 「무엇을 채웠나」보다 「어디서 읽었나」가 먼저 와야 아래 줄들을 읽을 수 있다.
  //    읽은 값이 하나도 없을 때(아래 readCount === 0)도 어느 탭을 읽었는지는 말해야 한다.
  if (outcome.sheet !== null) lines.push(readSheetLine(outcome.sheet));
  if (outcome.readCount === 0) {
    lines.push({ text: "엑셀에서 읽은 값이 없어 칸을 채우지 않았습니다", tone: "warning" });
  } else {
    if (outcome.filled.length > 0) {
      const labels = outcome.filled.map((field) => quoteExcelAutofillFieldLabels[field]).join(" · ");
      lines.push({ text: `엑셀에서 빈 칸 ${outcome.filled.length}개를 채웠습니다: ${labels}`, tone: "normal" });
    }
    // 🔴 바꾼 칸은 「덮지 않았습니다」 목록에 없다 — 바꿨다는 사실을 여기서 말해야 한다(머리말 예외).
    if (outcome.overwritten.length > 0) {
      const labels = outcome.overwritten.map((field) => quoteExcelAutofillFieldLabels[field]).join(" · ");
      lines.push({
        text: `엑셀 전용 견적서라 폼에 적혀 있던 값을 엑셀 값으로 바꿨습니다: ${labels}`,
        tone: "warning",
      });
    }
    if (outcome.conflictCount > 0) {
      lines.push({
        text: `폼에 이미 적힌 값과 다른 칸 ${outcome.conflictCount}개는 덮지 않았습니다 — 아래 목록에서 엑셀 값으로 바꿀 수 있습니다`,
        tone: "warning",
      });
    }
    // 🔴 바꾼 칸도 세야 한다 — 빼면 공급가액만 바뀐 장에서 「채울 칸이 없습니다」가 함께 나온다.
    if (outcome.filled.length === 0 && outcome.overwritten.length === 0 && outcome.conflictCount === 0) {
      lines.push({ text: "폼의 칸이 엑셀과 같습니다 — 채울 칸이 없습니다", tone: "normal" });
    }
  }
  for (const warning of outcome.warnings) lines.push({ text: warning, tone: "warning" });
  return lines;
}

/** 「엑셀과 다른 칸」 목록의 한 줄 — `공급처(폼: A / 엑셀: B)`. */
export function quoteExcelConflictText(change: QuoteExcelFieldChange): string {
  return `${change.label}(폼: ${change.formDisplay} / 엑셀: ${change.excelDisplay})`;
}
