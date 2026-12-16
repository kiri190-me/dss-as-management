"use client";

import { QUOTE_DEFAULT_DELIVERY_TERM } from "@/lib/domain/quote-default-terms";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  cancelSavePopupProgress,
  finishSavePopupProgress,
  showSavePopup,
  showSavePopupProgress,
} from "@/components/common/SavePopup";
import NoticePopup from "@/components/common/NoticePopup";
import UnsavedLeaveConfirmDialog from "@/components/common/UnsavedLeaveConfirmDialog";
import { useUnsavedLeaveGuard } from "@/components/common/useUnsavedLeaveGuard";
import AmountInput from "@/components/common/AmountInput";
import { DATE_INPUT_MAX } from "@/components/common/date-input-limits";
import {
  editErrorClass,
  editInputClass,
  editLabelClass,
} from "@/components/repair-cases/detail/edit/EditSectionActions";
import { generateClientUuid } from "@/lib/client-uuid";
import {
  QUOTE_DOCUMENT_UNSUPPORTED_MESSAGE,
  canRenderQuoteDocument,
} from "@/lib/domain/quote-document-support";
import { quoteSupplyAmountOf, type QuoteItemKind } from "@/lib/domain/quote-list";
import {
  quoteFormValuesChanged,
  type QuoteComparableFields,
} from "@/lib/domain/quote-form-changed";
import { sumQuoteLaborCost } from "@/lib/domain/quote-labor-cost";
import {
  MAX_REPAIR_TASK_QUANTITY,
  MIN_REPAIR_TASK_QUANTITY,
  applyOverhaulQuantities,
  expandRepairTaskLines,
  repairTaskQuantityOf,
  restoreRepairTaskQuantities,
  selectedRepairTaskNames,
  uncheckRepairTaskForRemovedLine,
  setRepairTaskChecked,
  setRepairTaskQuantity,
  type RepairTaskQuantities,
} from "@/lib/domain/quote-repair-task-selection";
import { workflowKindLabels, type WorkflowKind } from "@/lib/domain/workflow-kind";
import type { RepairLaborKindRow } from "@/lib/db/queries/repair-labor";
import { isPriceUnset, toPriceFieldValue } from "@dss/core/ui/inventory/part-price-field";
import { buildQuoteSubject } from "@/lib/domain/quote-subject";
import {
  isInvestigationScopeEmptied,
  isRepairSectionDropped,
  isWorkScopeSectionSuppressed,
} from "@/lib/domain/quote-work-scope-suppression";
import {
  MAX_QUOTE_ITEMS,
  QUOTE_WORK_SCOPE_SECTIONS,
  quoteWorkScopeSectionLabels,
  QUOTE_KINDS,
  quoteKindLabels,
  type QuoteKind,
  type QuoteWorkScopeSection,
} from "@/lib/validation/quote-input";
import OverhaulBadge from "@/components/common/OverhaulBadge";
import QuotePrintView, { type QuoteWorkSections } from "@/components/quotes/QuotePrintView";
/* 🔴 **적힐 이름을 정하고 · 담을 수 있는지 가르는 자는 고르개의 것 하나다**(2026-10-16) —
   견적서에 적히는 품명은 고객사 품명이고, 그 이름이 없는 줄은 고르개에서도 눌리지 않는다
   (`nameSource="customer"`). 불러온 줄(출고 부품 · O/H 템플릿)에 그 판정을 다시 적으면 자가
   두 벌이 되어, 한쪽은 담을 수 있다고 그리고 다른 쪽은 빈 이름을 넣는다. */
import {
  CUSTOMER_PART_NAME_REQUIRED_MESSAGE,
  PartSuggestionList,
  canPickPartOption,
  filterPartOptions,
  partOptionDetail,
  partPickName,
} from "@dss/core/ui/inventory/part-picker";
/* 🔴 고른 값을 줄에 붓는 일은 **견적서 쪽 규칙**을 한 번 거친다(2026-10-16 요청 ①·②) —
   부품이 바뀌면 단가가 따라가고, 고른 부품을 줄이 기억한다. 고르개(PO/내자와 한 벌)에는
   그 사정을 박지 않는다. 규칙과 까닭은 전부 quote-part-pick.ts 머리말에 있다. */
/* 🔴 공급처 칸의 규칙은 **전부 저기 하나**에 있다(2026-11-06) — 정확히 맞을 때만 잇고,
   없는 이름은 단추를 눌러야 만들고, 인수번호로 들어온 연결이 이긴다. 그 판단을 이 폼에
   흩어 적으면 「엑셀 값으로 바꾸기」·「불러오기」·칸 입력 셋이 서로 다른 규칙으로 굴러간다. */
import {
  quoteCustomerCreateNewPatch,
  quoteCustomerIntakePatch,
  quoteCustomerNameEditPatch,
  quoteCustomerPickState,
  quoteCustomerSaveFields,
  quoteCustomerSuggestions,
  type QuoteCustomerOption,
  type QuoteCustomerPick,
} from "@/components/quotes/quote-customer-pick";
import {
  QUOTE_PICKED_PART_PREFIX,
  quotePartNameEditPatch,
  quotePartPickPatch,
  quotePickedPartDetail,
  quotePickedPartNo,
  quotePickedPartOf,
  quoteRestoredPickedPart,
  type QuotePickedPart,
} from "@/components/quotes/quote-part-pick";
/* 줄의 생김새는 고르개 곁(서브모듈)에 있다 — 형 선언만 가져오므로 번들에는 아무것도
   실리지 않는다. 🔴 2026-10-16 부터 이 줄들은 A/S 의 부품 표가 아니라 **재고 관리**에서
   온다(서버 쪽 lib/domain/inventory-gateway.ts 의 toPartPickerRows). */
import type { PartPickerPriceRow, PartPickerRow } from "@dss/core/ui/inventory/part-picker-rows";
import { inventoryUnreachableMessage, type InventoryResult } from "@/lib/domain/inventory-gateway";
/* 🔴 불러온 두 목록도 2026-10-16 부터 **재고 관리**에서 온다(조각 10~12 에서 옮겨갔다) —
   받아 오는 길은 lib/server/quote-intake-lookup.ts, 읽는 규칙은 아래 순수 모듈에 있다. */
import {
  OH_TEMPLATE_PART_NOT_LINKED_MESSAGE,
  USED_PART_NOT_IN_INVENTORY_MESSAGE,
  type QuoteOhTemplate,
  type QuoteOhTemplatePart,
  type QuoteUsedPart,
} from "@/lib/domain/quote-intake-parts";
/* 🔵 2026-12-04 — O/H 견적서가 **같은 건의 내자 견적서**에서 물려받는 줄. 위 둘과
   달리 재고 관리가 아니라 **A/S 제 DB** 에서 온다(그 파일 머리말). */
import type {
  QuoteDomesticCarryover,
  QuoteDomesticCarryoverPart,
} from "@/lib/domain/quote-domestic-carryover";
import { buildQuoteReferenceFold } from "@/lib/domain/quote-reference-fold";
import QuoteReferenceFoldSection from "@/components/quotes/QuoteReferenceFoldSection";
import type {
  QuoteTemplateHeader,
  QuoteWorkScopeSectionView,
} from "@/lib/storage/quote-template";
import { quoteTemplateKey } from "@/lib/domain/quote-template-variant";
import type { QuoteEditData } from "@/lib/db/queries/quotes";
import {
  createQuoteAction,
  lookupIntakeForQuoteAction,
  updateQuoteAction,
} from "@/lib/server/actions/quotes";
import QuoteAttachmentsSection, { useQuoteAttachments } from "@/components/quotes/QuoteAttachmentsSection";
import {
  ExcelOnlyClearLinesDialog,
  ExcelOnlySwitch,
  QuoteExcelAutofillNotice,
} from "@/components/quotes/QuoteAttachmentParts";
/* 🔴 저장 결과 알림 둘의 **글자만** 가져온다 — 이 폼은 결재 화면의 말도, 결재 상태도
   물지 않는다(quote-save-texts.ts 머리말의 「왜 따로인가」). */
import {
  QUOTE_SAVE_NOTICE_LINES,
  QUOTE_SAVE_NOTICE_TITLES,
  type QuoteSaveNoticeKind,
} from "@/components/quotes/quote-save-texts";
/* 🔴 결재가 올라가 있을 때 **저장 전에** 묻는 창(2026-11-19). 🔵 이 폼이 결재에 대해
   아는 것은 아래 `hasLiveApproval` 불 하나뿐이다 — 상태도 이력도 읽지 않고, 칸을 잠그지도
   않는다(그 창의 머리말 · quote-approval-screen.test.tsx 의 울타리). */
import QuoteApprovalSaveConfirmDialog from "@/components/quotes/QuoteApprovalSaveConfirmDialog";
import { takeNewQuoteExcelHandoff } from "@/components/quotes/new-quote-excel-handoff";
/* 🔴 **읽을 탭을 고르는 규칙은 저 함수 하나다**(2026-12-13) — [새 견적서] 팝업도, 이 폼도,
   꽂는 사본의 활성 탭을 세우는 서버도 같은 차례를 본다. 여기 따로 적으면 한쪽만 고쳐지는
   날이 오고, 그때 **폼에 보이는 금액과 고객이 받는 PDF 의 금액이 갈린다.** */
import {
  quoteExcelSheetIndexForKind,
  quoteExcelSheetNameAt,
} from "@/components/quotes/new-quote-excel-sheets";
import {
  createLatestQuoteExcelReader,
  type QuoteExcelParseResult,
  type QuoteExcelReadFields,
  type QuoteExcelSheetInfo,
} from "@/components/quotes/quote-excel-parse";
import {
  planQuoteExcelAutofill,
  quoteExcelAutofillNoticeLines,
  quoteExcelPlanFormValues,
  type QuoteExcelAutofillField,
  type QuoteExcelFieldChange,
  type QuoteExcelFormValues,
} from "@/components/quotes/quote-excel-autofill";
import {
  applyQuoteNumberSuggestion,
  fetchSuggestedQuoteNumber,
  overhaulQuoteNumberFrom,
  quoteNumberSuggestionHintText,
  type QuoteNumberSuggestion,
} from "@/components/quotes/quote-next-number";
import { scopeLinesFilledFromTemplate, startNewQuoteLines } from "@/components/quotes/quote-new-start";
import {
  countQuoteLinesForExcelOnly,
  createdWithAttachmentFailuresText,
  planExcelOnlyToggle,
  quoteAttachmentUploadProgressText,
  type QuoteLineCounts,
} from "@/components/quotes/quote-attachment-files";
import type { QuoteAttachmentSlots } from "@/lib/db/queries/attachments";
import QuoteFolderOpenButton, { QuoteFolderOpenNotice } from "@/components/quotes/QuoteFolderOpenButton";
import type { QuoteFolderOpenOutcome } from "@/components/quotes/quote-folder-open";
import QuoteSavePdfNotice from "@/components/quotes/QuoteSavePdfNotice";
import {
  QUOTE_SAVE_PDF_DONE_POPUP_TEXT,
  QUOTE_SAVE_PDF_RUNNING_POPUP_TEXT,
  QUOTE_SAVE_PDF_SAVED_TEXT,
  runQuoteSavePdfConvert,
} from "@/components/quotes/quote-save-pdf-convert";
import type { QuoteIssueNoticeLine } from "@/components/quotes/quote-issue-messages";

/**
 * ============================================================================
 * 견적서 작성·수정 폼 (4단계)
 * ============================================================================
 * 만들기와 고치기가 **같은 컴포넌트**다. 칸도 규칙도 같으므로 두 벌로 나누면
 * 한쪽만 고쳐지는 날이 오고, 그때 증상은 "새로 만들면 들어가는데 고치면 안
 * 들어가는 칸"이다(mutations/quotes.ts 의 toColumnValues 와 같은 판단).
 *
 * ── 인수번호로 불러온다 ─────────────────────────────────────────────────
 * 접수 건 하나로 고객사·모델명·L/N·S/N·신고증상이 따라온다. **덮어쓰기는
 * 사람이 누른 뒤에만** 일어난다 — 타이핑하는 동안 자동으로 채우면, 손으로
 * 고쳐 둔 값이 글자를 하나 더 칠 때마다 되돌아간다.
 *
 * 불러온 값은 **그대로 저장된다**(스냅샷). 나중에 접수 건의 S/N 이 정정돼도 이미
 * 보낸 견적서는 바뀌지 않는다 — schema/quotes.ts 의 '스냅샷이다' 항목.
 *
 * ── 사용한 부품은 참고일 뿐이다 ─────────────────────────────────────────
 * 그 접수 건에 실제로 **출고된** 부품을 옆에 늘어놓기만 하고, 부품 줄에 자동으로
 * 넣지 않는다. 재고에서 나간 것과 고객사에 청구하는 것이 늘 같지는 않다(무상
 * 교체, 내부 소모, 반품). 담을지는 사람이 정한다.
 *
 * 담으면 **그 부품에 정해 둔 단가가 따라온다**(재고 관리 › 부품 상세의 단가).
 * 🔴 소유구분과 무관하다 — 부품 하나에 단가 하나다(2026-09-17 사용자 정정).
 * 목록이 (부품, 소유구분) 짝으로 나오는 것은 단가 때문이 아니라 **어느
 * 소유구분에서 나갔는지를 보여 주기 위해서**다(queries/quotes.ts 의 같은 판단).
 * 정해 두지 않은 부품은 **빈칸**으로 들어온다: 0 으로 채우면 정하지 않은 것을
 * 0원으로 청구하게 된다(schema/part-unit-prices.ts 의 그 구분).
 *
 * ── 부품 줄 수에 상한이 없다 ────────────────────────────────────────────
 * 예전에는 다섯 줄이 넘으면 파일에서 한 줄로 합산돼 나갔고, 화면이 그 사실을
 * 미리 알려 주었다. 이제 양식이 담을 만큼 줄을 늘리므로(xlsx/quote-sheet-layout.ts)
 * 합산도 경고도 없다.
 *
 * ── 합계는 미리 보여 주기만 한다 ────────────────────────────────────────
 * 여기서 셈한 값을 저장하지 않는다. 저장되는 것은 수량과 단가뿐이고, 합계는
 * 조회가 다시 셈하며 실제 문서에서는 양식의 수식이 계산한다. 세 곳이 각자
 * 저장하면 어긋날 자리가 생긴다(schema/quotes.ts 의 '합계 금액을 담지 않는다').
 *
 * ── 견적서 파일 · 엑셀 전용 (2026-09-15 Q3) ─────────────────────────────
 * 결재 PDF · 수기 엑셀 두 칸은 QuoteAttachmentsSection 이 그리고, 상태는 이 폼이 부르는
 * 훅(useQuoteAttachments)에 있다 — 미리보기를 열어도 골라 둔 파일이 살아남게. 새 견적서는
 * [저장]이 견적서를 만든 **직후** 파일을 올리고, 하나라도 못 올리면 목록으로 넘기지 않는다.
 * 엑셀 전용을 켜면 부품 · 작업 구역을 접고 공급가액을 손으로 받는다. 줄이 있으면 서버가
 * 저장을 거절하므로 켤 때 비울지 묻고, 비운 줄은 저장 전에 끄면 돌아온다.
 * 🔴 **그 구역은 2026-10-16 부터 엑셀 전용일 때만 그린다**(사용자 요청 — 보통 견적서에서는
 *    자리만 차지했다). 통째로 없애지 않은 까닭은 「수기 견적서 엑셀」 칸이 **엑셀 전용 견적서
 *    에서는 고객에게 나가는 견적서 그 자체**이기 때문이다(그 자리의 주석).
 *
 * ── 수기 견적서 엑셀로 칸 채우기 (견적서 ①b) ───────────────────────────
 * 엑셀 전용 장에서 「수기 견적서 엑셀」 칸에 파일을 고르는 순간(훅의 onExcelPicked) 읽기 통로로
 * 그 엑셀을 읽는다(quote-excel-parse.ts). 🔴 올리기와 따로 간다 — 읽기가 실패해도 파일은 그대로
 * 붙는다. 채우는 규칙은 quote-excel-autofill.ts 한 곳이다: **빈 칸만 채우고**, 이미 적힌 칸이
 * 엑셀과 다르면 덮지 않고 「엑셀과 다른 칸」 목록 · [엑셀 값으로 바꾸기]를 칸 곁에 보인다. 종류도
 * 제안만 하고, 바꿀 때는 종류 select 와 같은 함수(changeKind)를 탄다. 엑셀 전용이 아니면 읽지
 * 않는다. 두 번 고르면 마지막에 고른 파일의 결과만 쓴다(createLatestQuoteExcelReader).
 * 🔴 **예외 하나 — 공급가액은 적혀 있어도 엑셀 값으로 바꾼다**(2026-12-11 사용자 요청). 엑셀 전용
 * 장은 붙인 엑셀이 곧 견적서라 금액이 나올 곳이 그 칸뿐이다. 바꾼 칸은 「엑셀과 다른 칸」 목록에
 * 뜨지 않고, 대신 바꿨다는 줄이 알림에 실린다(그 모듈 머리말의 🔴 예외).
 *
 * ── [새 견적서] 팝업이 건네준 엑셀 (견적서 ⑤b) ──────────────────────────
 * 팝업에서 엑셀을 올리고 어떤 견적서인지 고른 뒤 [만들기]를 누르면, 파일이 작은 상자로 건너온다
 * (new-quote-excel-handoff.ts). 첫 그림에서 꺼내 **사람이 칸에 고른 것과 같은 길**(pickFile)에
 * 태우고, 팝업이 고른 시트 차례를 첫 읽기에 실어 준다. 🔴 상자가 비어 있으면(새로고침 · 주소
 * 직접 입력 · 뒤로가기) 지금까지와 똑같다 — 칸에 직접 붙이면 된다.
 * ============================================================================
 */

const VAT_RATE = 0.1;
const AMOUNT_FORMAT = new Intl.NumberFormat("ko-KR");

/**
 * 서버 액션 자체가 끊긴 경우. 액션이 돌려주는 오류(권한·검증·충돌)는 각자
 * 제 문장을 갖고 있고, 이 문구는 **대답이 아예 오지 않은** 자리에만 쓴다.
 */
const SAVE_FAILED_MESSAGE =
  "저장 요청이 끝나지 못했습니다. 잠시 후 다시 시도해 주세요. 계속 그러면 화면을 새로고침해 주세요.";

/**
 * 「작업 내역」에서 문서에 나가지 않는 칸 자리에 두는 안내. 「통전작업 제외」를 켰을
 * 때의 「3) 통전작업」, 제너레이터에서 수리 작업을 하나도 고르지 않았을 때의
 * 「2) 수리 작업」, 「조사작업 제외」를 켰을 때의 「1) 조사작업」 셋이다
 * (domain/quote-work-scope-suppression.ts). 줄은 감췄을 뿐이라 되돌리면 그대로 다시
 * 보인다 — 그 사실도 함께 말한다.
 */
const WORK_SCOPE_SUPPRESSED_NOTICE =
  "통전작업 제외 — 이 구역은 견적서에 나가지 않습니다. 체크를 풀면 적어 둔 줄이 다시 보입니다.";
const REPAIR_SCOPE_DROPPED_NOTICE =
  "수리 작업을 하나도 고르지 않아 이 구역은 견적서에 나가지 않습니다. 위 목록에서 작업을 고르면 다시 보입니다.";
/**
 * 「조사작업 제외」를 켰을 때 「1) 조사작업」 칸 자리의 안내. 🔴 **기본 작업비 중 인수 검사
 * 몫(인수 검사 공수시간 × 시간당 작업비)이 작업비 계산에서 빠진다**는 것을 함께 말한다
 * (2026-09-15 사용자 결정 — domain/quote-labor-cost.ts). 문서에서 구역만 빠지는 줄 알고
 * 켜면, 계산한 작업비가 그만큼 줄어든 것을 모른 채 적용한다.
 *
 * 🔴 2026-09-16 에 셈이 바뀌었다 — 그 몫은 「기본 작업비 − 통전작업 몫」이라는 **나머지가
 * 아니라** 제 공수시간으로 정해지는 몫이다. 옛 문구를 남기면 사람이 통전 시간을 고쳤을 때
 * 그 몫이 따라 움직이는 줄로 읽는다.
 *
 * 🔴 2026-12-10 에 「조사」가 **인수 검사 · 출하 검사** 둘로 갈라졌다. 체크 이름은 문서
 * 구역 이름(「1) 조사작업」)을 따라 그대로지만, **빠지는 금액은 인수 검사 몫 하나**다 —
 * 출하 검사는 옆의 「출하 검사 제외」가 따로 뺀다. 여기에 「조사작업 몫」이라고 적어 두면
 * 사람은 둘이 함께 빠진 줄 알고 금액을 다시 확인하지 않는다.
 *
 * 예전에는 되돌리는 체크 상자가 없어 조사 칸을 감추지 않고 칸 안에 「줄을 모두 지워 빠진다」
 * 안내를 두었다. 이제 체크를 풀면 되돌아오므로 통전작업처럼 감춘다.
 */
const INVESTIGATION_EXCLUDED_NOTICE =
  "조사작업 제외 — 이 구역은 견적서에 나가지 않고, 기본 작업비 중 인수 검사 몫(인수 검사 공수시간 × 시간당 작업비)이 빠집니다. 출하 검사 몫은 「출하 검사 제외」로 따로 뺍니다. 체크를 풀면 적어 둔 줄이 다시 보이고, 줄이 없었으면 양식 기본 목록으로 채워집니다.";
/** 감춘 칸마다의 안내. `Record` 라 묶음이 하나 더 생기면 컴파일러가 여기를 짚는다. */
const SUPPRESSED_SCOPE_NOTICES: Record<QuoteWorkScopeSection, string> = {
  INVESTIGATION: INVESTIGATION_EXCLUDED_NOTICE,
  REPAIR: REPAIR_SCOPE_DROPPED_NOTICE,
  POWER_TEST: WORK_SCOPE_SUPPRESSED_NOTICE,
};

type ItemRow = {
  key: string;
  partId: string | null;
  /** `2) OH 부품 비용` 칸으로 갈 줄인가. OH 견적서에만 그 칸이 있다. */
  isOverhaulPart: boolean;
  /**
   * 품목 줄인가 **설명 줄**인가 — 케이블 견적서의 품목 표에는 금액 없는 줄이 낀다
   * (`* 20kW RFG 부속케이블 Parts 3종`, schema/quotes.ts 의 quoteItemKindEnum).
   *
   * 🔴 설명 줄에는 수량 · 단가 칸을 **그리지 않는다.** 값이 남은 채로 저장되면 DB 가
   * 거절한다(CHECK quote_items_amounts_item_line_only) — 화면이 먼저 막는 방법은 칸을
   * 안 두는 것이다(잠가 두면 이미 적힌 값이 그대로 실려 간다).
   */
  lineKind: QuoteItemKind;
  partNameText: string;
  /**
   * 규격 — **케이블 견적서 양식의 셋째 칸**(quote_items.part_spec_text). 내자 · OH
   * 양식에는 이 칸이 없어 그 두 종류에서는 그리지도 보내지도 않는다.
   */
  partSpecText: string;
  quantity: string;
  unitPrice: string;
  /**
   * 위 「출고된 부품」 목록의 어느 줄에서 담아 온 것인가. 손으로 적은 줄과
   * 저장돼 있던 줄은 null 이다.
   *
   * 이것이 있어야 **같은 것을 두 번 담지 않는다** — 일괄 담기가 이미 담은 것을
   * 건너뛰고, 목록 쪽도 담긴 줄을 「담김」으로 보여 줄 수 있다. 저장되지 않는
   * 화면 전용 값이다.
   */
  sourceKey: string | null;
  /**
   * 🔴 이 줄이 **마지막으로 고른 재고 관리의 부품** (2026-10-16 요청 ①·②). 고르지 않았으면
   * null 이다. 규칙과 까닭은 전부 `quote-part-pick.ts` 머리말에 있다 — 여기서는 **이 값이
   * 어디까지 가는가**만 못 박는다:
   *
   * 🔴 **인쇄에도 엑셀에도 실리지 않는다.** 나가는 길은 칸을 하나씩 적어 옮기고(미리보기의
   *    `items`/`itemLines` → QuotePrintView → server/services/quote-workbook.ts), 그 둘이
   *    받는 줄의 형에는 이 값을 담을 칸이 **아예 없다**(queries/quotes.ts 의
   *    QuotePrintableItemLine). 🔴 **줄을 통째로 붓는 자리를 만들지 마라** — 그 한 줄이
   *    고객사에 나가는 서류에 우리 품번을 찍는다(quote-part-pick.test.tsx 가 그 자리를 지킨다).
   * 🔴 **저장에는 번호 하나만 간다**(2026-10-16 둘째 조각 — 아래 `collectFields`). 그래야
   *    다시 열었을 때 상세가 보이고, 품명을 손봐도 단가가 살아남는다. 집어 넣던 그때의
   *    이름은 저장하지 않는다 — 저장된 품명이 곧 그 값이다(`quoteRestoredPickedPart`).
   * 🔵 `partId` 와 다른 값이다 — 저쪽은 DB 의 FK(UUID)이고 이 칸은 재고 관리의 부품 번호다.
   *    고른 부품에는 A/S `parts.id` 가 없어서 `partId` 는 언제나 null 로 간다.
   */
  pickedPart: QuotePickedPart | null;
};

function emptyItem(): ItemRow {
  return {
    key: generateClientUuid(),
    partId: null,
    isOverhaulPart: false,
    lineKind: "ITEM",
    partNameText: "",
    partSpecText: "",
    quantity: "1",
    unitPrice: "",
    sourceKey: null,
    pickedPart: null,
  };
}

/**
 * 빈 설명 줄(케이블 견적서). **수량 · 단가를 비운 채 시작한다** — 이 줄은 그 두
 * 값을 갖지 못한다(CHECK quote_items_amounts_item_line_only). 품목 줄이 `quantity: "1"`
 * 로 시작하는 것과 일부러 다르다.
 */
function emptyNoteItem(): ItemRow {
  return {
    key: generateClientUuid(),
    partId: null,
    isOverhaulPart: false,
    lineKind: "NOTE",
    partNameText: "",
    partSpecText: "",
    quantity: "",
    unitPrice: "",
    sourceKey: null,
    pickedPart: null,
  };
}

/**
 * ============================================================================
 * 사람이 보는 번호는 **종류마다 따로 센다** (2026-09-17 사용자 요청)
 * ============================================================================
 * 품목 표는 품목 줄과 설명 줄이 **한 목록에 섞여** 있고 그 차례가 곧 문서의 차례다.
 * 그래서 목록의 index 를 그대로 자리표시 · 이름표에 쓰면, 설명 줄이 하나 끼는 순간
 * 그 밑의 품목이 죄 한 칸씩 밀려 보인다 — 손도 안 댄 「1번째 품목 품명」이 「2번째
 * 품목 품명」이 된다(사용자가 본 그 증상).
 *
 * 그래서 품목은 품목끼리, 설명은 설명끼리 센다. 줄마다 미리 한 번 세어 두고 쓴다 —
 * 그리면서 앞을 다시 세면(줄마다 `slice` + `filter`) 줄이 늘수록 느려진다.
 *
 * 🔴 **오류 자리는 목록 index 그대로다**(`fieldErrors["items.<index>.…"]`) — 서버가
 *    돌려주는 자리 번호가 그것이다. 여기서 바뀌는 것은 **사람이 보는 번호뿐**이다.
 * 🔴 내자 · OH 에는 설명 줄이 없다(케이블 전용) — 종류별로 세어도 보이는 번호는
 *    지금과 한 글자도 다르지 않다.
 * ============================================================================
 */
function lineOrdinalsOf(rows: readonly ItemRow[]): number[] {
  let itemSoFar = 0;
  let noteSoFar = 0;
  return rows.map((row) => {
    if (row.lineKind === "NOTE") {
      noteSoFar += 1;
      return noteSoFar;
    }
    itemSoFar += 1;
    return itemSoFar;
  });
}

/**
 * ============================================================================
 * 🔴 불러온 줄을 **담을 수 있는가** — 자는 고르개의 것 하나다 (2026-10-16)
 * ============================================================================
 * 견적서 줄에 적히는 이름은 **고객사 품명**이고, 그 이름이 없는 부품은 고르개에서도
 * 눌리지 않는다(`canPickPartOption(option, "customer")`). 불러온 줄도 **같은 잣대**로
 * 가른다 — 두 벌로 적으면 언젠가 갈려, 한쪽은 담을 수 있다고 그리고 다른 쪽은 빈 이름을
 * 넣는다. 🔵 **목록에서 감추지는 않는다** — 나간 부품이 목록에서 사라지면 사람은 청구를
 * 빠뜨린다(그 까닭은 lib/domain/quote-intake-parts.ts 머리말).
 *
 * `option` 이 `null` 인 줄은 애초에 잴 것이 없다 — 재고 마스터에서 못 찾았거나(출고 줄)
 * 재고에 안 이어진 줄(템플릿)이고, 적을 이름도 붙일 금액도 없다.
 * ============================================================================
 */
function canAddQuoteIntakeLine(option: PartPickerRow | null): option is PartPickerRow {
  return option !== null && canPickPartOption(option, "customer");
}

/** 그 줄이 어느 부품인지 알아보는 꼬리말 — 품명 · 품명2 · 교산 품번 · 도번(고르개 후보 줄과 같다). */
function quoteIntakePartDetail(option: PartPickerRow): string {
  const detail = partOptionDetail(option);
  return detail === "" ? option.partName : `${option.partName} · ${detail}`;
}

/**
 * 출고 부품 한 줄 → 견적서 부품 줄.
 *
 * 단가는 **재고 관리의 견적가**다. 실제로 나간 물건이라 O/H 견적가가 아니라 이 값으로
 * 청구한다(@dss/core/ui/inventory/part-price-field.ts 의 '출처가 정한다').
 *
 * `isOverhaulPart` 는 false — 양식의 `1) 부품 비용` 칸으로 간다.
 *
 * 🔴 **`partId` 는 null 이다.** 재고 관리의 부품 번호는 A/S `parts.id` 가 아니라서 그 FK 칸에
 *    넣으면 저장이 거절된다(validation/quote-input.ts 가 UUID 를 본다 — 고르개가 이미
 *    `partId: null` 로 두는 그 까닭).
 * 🔴 **대신 「고른 부품」으로 기억시킨다**(2026-10-16). 이제 이 줄이 **어느 부품에서 왔는지**를
 *    알기 때문이다 — 적어 두면 작성자에게 작은 글씨 상세가 보이고(요청 ①), 이름을 지우고 다른
 *    부품을 고르면 단가가 그 부품을 따라간다(요청 ②). 손으로 고른 줄과 **같은 규칙**으로 굴러야
 *    같은 화면에서 두 줄이 다르게 굴지 않는다.
 * 🔴 `pickedPart.nameText` 는 **줄에 실제로 적히는 글자와 같아야** 한다 — 다르면 담자마자
 *    상세가 사라지고 단가가 비워진다(quote-part-pick.ts 의 `isPickedPartNameKept`). 그래서
 *    같은 값을 한 번만 셈해 둘 다에 쓴다.
 */
function usedPartToItem(part: QuoteUsedPart, option: PartPickerRow): ItemRow {
  const partNameText = partPickName(option, "customer");
  return {
    key: generateClientUuid(),
    partId: null,
    isOverhaulPart: false,
    lineKind: "ITEM",
    partNameText,
    // 규격 칸은 케이블 견적서에만 있다. 여기(출고 부품)는 내자 · OH 의 길이다.
    partSpecText: "",
    quantity: String(part.quantity),
    unitPrice: toPriceFieldValue(part.unitPrice),
    sourceKey: part.sourceKey,
    pickedPart: { id: option.id, nameText: partNameText },
  };
}

/**
 * O/H 템플릿 한 줄 → 견적서 부품 줄.
 *
 * 단가는 그 부품의 **O/H 견적가**다. 아직 출고되지 않은 "쓸 예정인" 부품이라 일반 견적가와
 * 다른 값으로 청구한다. 🔴 **O/H 견적가가 없으면 빈칸이다** — 일반 견적가로 때우지 않는다.
 *
 * 🔴 `isOverhaulPart` 가 **true** 인 것이 핵심이다 — O/H 견적서 양식에는 부품
 * 칸이 둘이고(`1) 부품 비용` · `2) OH 부품 비용`), 템플릿에서 온 줄은 뒤쪽으로
 * 가야 한다. 🔵 **두 칸의 행 번호는 적지 않는다** — 채우개가 D열 머리글로 자리를
 * 찾고 담은 만큼 줄을 늘리고 줄인다(xlsx/oh-quote-template.ts, 2026-08-31 에
 * `27~31`·`34~46` 박기를 없앴다). 여기 행 번호를 적어 두면 양식이 바뀌는 날
 * 주석만 거짓이 된다.
 *
 * 작업비는 이 줄에 붙지 않는다. 작업비는 부품이 아니라 **수리 작업**에 붙고,
 * 아래 「수리 작업 목록」에서 고른 것들로 따로 셈한다(2026-08-31 사용자 정정).
 */
function ohTemplatePartToItem(part: QuoteOhTemplatePart, option: PartPickerRow): ItemRow {
  const partNameText = partPickName(option, "customer");
  return {
    key: generateClientUuid(),
    // 🔴 위 출고 줄과 같은 까닭으로 FK 는 비우고 「고른 부품」으로 기억시킨다.
    partId: null,
    isOverhaulPart: true,
    lineKind: "ITEM",
    partNameText,
    partSpecText: "",
    quantity: String(part.quantity),
    unitPrice: toPriceFieldValue(part.overhaulUnitPrice),
    sourceKey: part.sourceKey,
    pickedPart: { id: option.id, nameText: partNameText },
  };
}

/**
 * 내자 견적서에서 물려받은 한 줄 → 견적서 부품 줄 (2026-12-04 사용자 요청).
 *
 * 🔴 `isOverhaulPart` 는 **false** 다 — 사용자가 못 박은 그대로다(「이 부품들은
 * OH부품은 아닌거야」). 양식의 `1) 부품 비용` 칸으로 간다. O/H 템플릿에서 온
 * 줄(바로 위)만 `2) OH 부품 비용` 으로 간다.
 *
 * 🔴 **고르개를 거치지 않는다.** 위 두 함수는 재고 관리의 줄(`PartPickerRow`)을
 * 받아 거기서 이름과 단가를 꺼내지만, 이 줄은 **이미 사람이 써 놓은 견적서**에서
 * 온다 — 이름도 수량도 금액도 그 장에 적힌 그대로가 옳다. 재고 마스터를 다시
 * 물어 덮으면 **고객에게 이미 내민 값**이 조용히 바뀐다.
 *
 * 🔵 그래도 **부품 번호가 있으면 기억은 되살린다** — 되살리는 규칙은 저장된
 * 견적서를 다시 열 때 쓰는 그 함수 하나다(`quoteRestoredPickedPart`). 그래야
 * 담긴 줄이 저장된 줄과 **같은 규칙**으로 굴러간다(상세가 보이고, 품명을 지우고
 * 다른 부품을 고르면 단가가 그 부품을 따라간다).
 */
function domesticCarryoverPartToItem(part: QuoteDomesticCarryoverPart): ItemRow {
  return {
    key: generateClientUuid(),
    partId: null,
    isOverhaulPart: false,
    lineKind: "ITEM",
    partNameText: part.partNameText,
    // 규격 칸은 케이블 견적서에만 있다 — 이 길은 O/H 견적서다.
    partSpecText: "",
    quantity: String(part.quantity),
    unitPrice: toPriceFieldValue(part.unitPrice),
    sourceKey: part.sourceKey,
    pickedPart: quoteRestoredPickedPart({
      inventoryPartNo: part.inventoryPartNo,
      partNameText: part.partNameText,
    }),
  };
}

/**
 * 불러오기 결과 한 줄 — 🔴 **「못 받아 왔다」를 「없다」로 적지 않는다**.
 *
 * 재고 관리가 꺼져 있거나 통신이 끊긴 날 「이 건에 출고된 부품 기록은 없습니다」라고 적으면,
 * 사람은 그 말을 믿고 **청구를 빠뜨린다.** 상단 정보(고객사 · 모델명 · L/N · S/N · 신고증상)는
 * A/S DB 의 값이라 그때도 그대로 채워진다 — 그래서 첫 글자가 「불러왔습니다」인 것이 맞다.
 */
function lookupResultMessage(
  usedParts: InventoryResult<QuoteUsedPart[]>,
  ohTemplate: InventoryResult<QuoteOhTemplate | null>
): string {
  if (usedParts.status !== "ok") {
    return `불러왔습니다. 다만 이 건에 출고된 부품을 재고 관리에서 불러오지 못했습니다 — ${inventoryUnreachableMessage(usedParts.reason)} 나간 부품이 없는 것이 아니라 확인하지 못한 것입니다.`;
  }
  if (ohTemplate.status !== "ok") {
    return `불러왔습니다. 다만 O/H 부품 템플릿을 재고 관리에서 불러오지 못했습니다 — ${inventoryUnreachableMessage(ohTemplate.reason)}`;
  }
  return usedParts.value.length > 0
    ? `불러왔습니다. 이 건에 출고된 부품 ${usedParts.value.length}종이 아래 참고 목록에 있습니다.`
    : "불러왔습니다. 이 건에 출고된 부품 기록은 없습니다.";
}

/**
 * 아직 불러오지 않았을 때(그리고 불러오기가 값 없이 끝났을 때)의 두 사본.
 * 🔵 **「받아 왔는데 없다」로 둔다** — 「못 받아 왔다」가 아니다. 저쪽을 부른 적이 없는 것을
 *    통신 실패로 적으면 화면이 있지도 않은 사고를 알린다.
 */
const NO_USED_PARTS: InventoryResult<QuoteUsedPart[]> = { status: "ok", value: [] };
const NO_OH_TEMPLATE: InventoryResult<QuoteOhTemplate | null> = { status: "ok", value: null };

/** 작업 내역 한 줄. `key` 는 화면에서만 쓰는 값이고 저장되지 않는다. */
type ScopeRow = { key: string; text: string };

function toScopeRows(texts: readonly string[]): ScopeRow[] {
  return texts.map((text) => ({ key: generateClientUuid(), text }));
}

/**
 * 그 묶음에서 **문서에 적힐 줄**. 빈 줄과 앞뒤 공백을 버린다 — 저장할 때 그렇게 걸러지므로
 * (validation/quote-input.ts 의 normalizeWorkScopeLines). 하나도 없으면 문서에는 양식의 기본
 * 목록이 나간다(previewWorkSections). 「조사작업 제외」를 풀 때 다시 채울지도 이것으로 본다 —
 * 화면과 문서가 「비었다」를 같은 뜻으로 읽게.
 */
function writtenScopeTexts(rows: readonly ScopeRow[]): string[] {
  return rows.map((row) => row.text.trim()).filter((text) => text !== "");
}

/**
 * 미리보기에 그릴 작업 내역 세 묶음 — **지금 화면에 적혀 있는 값**으로 만든다.
 *
 * 🔴 저장된 견적서를 그릴 때와 **같은 답이 나와야 한다**
 * (storage/quote-template.ts 의 readQuoteWorkSections). 세 가지가 같아야 한다:
 *
 *   · **빈 묶음은 양식의 기본 목록**으로 그린다. 파일도 정확히 그 규칙으로
 *     나가기 때문이다(xlsx/quote-sheet-layout.ts 의 '빈 묶음은 양식 그대로
 *     둔다'). 여기서 빈 채로 그리면 화면에는 아무것도 없는데 파일에는 표준
 *     통전검사 7줄이 적힌, 서로 다른 문서가 된다.
 *   · **빈 줄과 앞뒤 공백은 버린다.** 저장할 때 그렇게 걸러지므로
 *     (validation/quote-input.ts 의 normalizeWorkScopeLines), 여기서 남겨 두면
 *     저장 전 미리보기와 저장 뒤 미리보기의 줄 수가 달라진다.
 *   · **머리글은 그 양식에 적힌 그대로**다 — 매쳐는 `조사작업`, 제너레이터 O/H
 *     의 ② 는 `OH 및 수리 작업` 이다. 그래서 사람이 장비 종류·견적서 종류를
 *     바꾸면 미리보기의 머리글도 따라 바뀐다.
 */
function previewWorkSections(
  templateDefaults: Record<QuoteWorkScopeSection, QuoteWorkScopeSectionView> | undefined,
  scopeLines: Record<QuoteWorkScopeSection, readonly ScopeRow[]>
): QuoteWorkSections {
  const sections = {} as Record<QuoteWorkScopeSection, { label: string; items: string[] }>;
  for (const section of QUOTE_WORK_SCOPE_SECTIONS) {
    const written = writtenScopeTexts(scopeLines[section]);
    const fromTemplate = templateDefaults?.[section];
    sections[section] = {
      // 양식을 아예 못 읽었을 때만 화면 표기로 물러선다 — 머리글 자리가 빈 채로
      // 그려지는 것보다는 낫다.
      label: fromTemplate?.label ?? quoteWorkScopeSectionLabels[section],
      items: written.length > 0 ? written : (fromTemplate?.items ?? []),
    };
  }
  return sections;
}

function formatAmount(value: number): string {
  return `₩${AMOUNT_FORMAT.format(Math.round(value))}`;
}

/** 금액을 알 수 없으면(엑셀 전용인데 공급가액이 비었다) 「—」 — 0 으로 접지 않는다. */
function formatMaybeAmount(value: number | null): string {
  return value === null ? "—" : formatAmount(value);
}

/**
 * 엑셀 전용을 켤 때 비우고, 끌 때 돌려놓는 줄 묶음 — 서버가 엑셀 전용 장에서 거절하는
 * 셋(부품 · 작업 내역 · 고른 수리 작업)과 작업 내역의 「손댔는가」 표시다
 * (quote-attachment-files.ts 의 planExcelOnlyToggle).
 */
type ExcelOnlyLines = {
  items: ItemRow[];
  scopeLines: Record<QuoteWorkScopeSection, ScopeRow[]>;
  scopeTouched: Record<QuoteWorkScopeSection, boolean>;
  taskQuantities: RepairTaskQuantities;
};

/**
 * 「수기 견적서 엑셀」로 칸 채우기의 지금 상태(견적서 ①b). 마지막에 고른 파일 하나의 것이다.
 *  · reading — 읽는 중(칸 곁에 「엑셀을 읽는 중…」).
 *  · failed — 읽지 못했다. 파일은 그대로 붙어 있다(읽기는 붙이기와 따로 간다).
 *  · read — 읽었다. `fields` 는 엑셀 값 그대로 들고 있다가, 그릴 때마다 지금 폼 값과 견줘
 *    「엑셀과 다른 칸」을 뽑는다 — 바꾼 칸은 저절로 목록에서 빠진다. `filled` 는 결과가 온 순간
 *    채운 칸, `readCount` 는 엑셀에 값이 있던 칸의 수(알림 문장이 쓴다).
 *
 * 🔵 `sheets` · `sheetIndex` 는 **어느 탭으로 채웠는지**를 알리려고 들고 있는다(2026-12-13).
 * 🔴 그릴 때마다 **지금 고른 종류**로 다시 견주기 때문에 목록이 필요하다 — 읽은 뒤에 종류를
 * 바꾸면 폼의 값과 PDF 가 다른 탭이 되고, 그 사실이 알림 줄에 그때 나타난다(「엑셀과 다른 칸」을
 * 지금 값으로 다시 뽑는 것과 같은 장치다).
 */
type ExcelAutofillState =
  | { status: "reading" }
  | { status: "failed"; reason: string; code: string | null }
  | {
      status: "read";
      fields: QuoteExcelReadFields;
      /** 그 엑셀에서 알아본 견적서 시트 전부(탭 차례 · 이름 · 양식) — 읽기 통로가 준 그대로. */
      sheets: QuoteExcelSheetInfo[];
      /** **실제로 읽은** 탭의 차례. 통로가 알려 주지 않았으면 null. */
      sheetIndex: number | null;
      filled: QuoteExcelAutofillField[];
      /** 적혀 있던 값을 엑셀 값으로 바꾼 칸 — 엑셀 전용의 공급가액 하나다(quote-excel-autofill.ts 의 🔴 예외). */
      overwritten: QuoteExcelAutofillField[];
      readCount: number;
      warnings: string[];
    };

/**
 * 비운 묶음. 작업 내역은 **손댄 것으로** 둔다 — 아니면 양식 기본값이 빈 칸을 몰래 다시
 * 채워, 접힌 구역에 줄이 생기고 저장이 거절된다.
 */
function clearedExcelOnlyLines(): ExcelOnlyLines {
  return {
    items: [emptyItem()],
    scopeLines: { INVESTIGATION: [], REPAIR: [], POWER_TEST: [] },
    scopeTouched: { INVESTIGATION: true, REPAIR: true, POWER_TEST: true },
    taskQuantities: restoreRepairTaskQuantities([]),
  };
}

/**
 * 두 값 없이 연 새 견적서의 줄 묶음 — 지금까지 새 견적서가 들고 시작한 그대로다(부품 빈 줄
 * 하나 · 작업 내역 없음 · 손대지 않음 · 고른 작업 없음). [새 견적서] 팝업의 처음 값은 이 위에서
 * 사람이 고른 것처럼 돈다(quote-new-start.ts 의 startNewQuoteLines).
 */
function blankNewQuoteLines(): ExcelOnlyLines {
  return {
    items: [emptyItem()],
    scopeLines: { INVESTIGATION: [], REPAIR: [], POWER_TEST: [] },
    scopeTouched: { INVESTIGATION: false, REPAIR: false, POWER_TEST: false },
    taskQuantities: restoreRepairTaskQuantities([]),
  };
}

/**
 * 셈한 금액을 numeric(15,2) 칸으로 보낼 글자로.
 *
 * 소수 둘째 자리에서 끊는 것은 **부동소수점의 꼬리를 그대로 보내면 검증에
 * 걸려 저장 자체가 막히기** 때문이다(validation/quote-input.ts 의 AMOUNT_PATTERN).
 */
function toAmountText(value: number): string {
  return (Math.round(value * 100) / 100).toFixed(2);
}

/** 오늘(한국 표준시). 새 견적서의 발행일자 기본값이다. */
function todayInSeoul(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
}

/**
 * 🔴 [저장] 뒤 엑셀 → PDF 변환이 끝난 **다음에 할 일** (2026-10-12).
 *
 *  · `"STAY"`  — 사람이 읽을 것이 남았다. 이 화면에 머문다(노란 칸 + [목록으로]).
 *  · `"POPUP"` — **진행 중 팝업**이 「완료되었습니다」로 바뀌어 그 팝업이 목록으로 넘긴다.
 *                🔴 저장 팝업을 또 띄우면 그 글자를 덮으므로 띄우지 않는다.
 *  · `"SAVED"` — 넘기는 일을 팝업에 맡기지 않았다. 변환이 시작된 적이 없거나(폴더에 바꿀
 *                원본이 아직 없는 장), **머무는 길**이라 진행 팝업을 끝맺지 않고 걷었다
 *                (아래 convertSavedQuoteToPdf 의 `stayHere`). 지금까지 그대로 저장 팝업이다.
 *                🔵 2026-12-11 — 「엑셀 전용 장」은 더 이상 이 보기가 아니다. 저장이 붙인 수기
 *                엑셀을 견적서 폴더에 꽂게 되어 그 장도 변환이 실제로 돈다.
 */
type QuoteSavePdfNext = "STAY" | "POPUP" | "SAVED";

export default function QuoteEditForm({
  quote,
  defaultQuoteDate,
  repairLabor,
  partOptions,
  partPrices,
  customerOptions,
  cableMaxLines,
  printHeaders,
  workScopeDefaults,
  initialIntakeNumber = null,
  initialKind = null,
  initialExcelOnly = false,
  returnHref = null,
  attachmentSlots = null,
  hasLiveApproval = false,
}: {
  /** 수정이면 기존 값, 새로 만들기면 null. */
  quote: QuoteEditData | null;
  /** 서버가 정한 오늘 날짜. 클라이언트에서 만들면 hydration 이 어긋난다. */
  defaultQuoteDate: string;
  /**
   * 장비 종류별 수리 작업 목록과 단가(`수리 작업 비용` 화면이 정하는 값).
   * 셋 다 온다 — 사람이 장비 종류를 골라 그 목록에서 체크한다.
   */
  repairLabor: RepairLaborKindRow[];
  /**
   * 품명 칸에서 찾아 고를 부품 — 🔴 **재고 관리에서 온다**(2026-10-16, 사용자 결정
   * 「부품 마스터는 재고 관리 하나로」). 서버가 한 번 받아 고르개의 줄로 옮겨 넘긴다
   * (lib/domain/inventory-gateway.ts 의 toPartPickerOptions).
   *
   * 🔴 **재고 · 소유 · 비고가 없는 줄이다.** 그 값들은 재고 담당의 정보라 견적서 화면으로
   * 내보내지 않는다 — 떼어 내는 자리는 그 옮기는 함수다(props 는 브라우저로 나간다).
   *
   * 🔴 **못 받아 온 것과 하나도 없는 것이 다른 값이다.** 그래서 목록이 아니라 갈래가 온다 —
   * 못 받아 왔으면 「없습니다」가 아니라 **「확인하지 못했습니다」**라고 말하고 고를 수 없게
   * 한다(수리 건 상세의 부품 요청 칸이 하는 그대로). 🔵 그때도 **손으로 적는 길은 열려
   * 있다** — 재고 관리가 꺼져 있다고 견적서를 못 쓰게 되면 안 된다.
   *
   * 통째로 한 번 받아 **브라우저에서 거른다** — 수백 줄 안쪽이라 글자마다 서버를 부를
   * 까닭이 없다(part-picker.tsx 의 filterPartOptions).
   */
  partOptions: InventoryResult<PartPickerRow[]>;
  /**
   * 단가가 적혀 있는 부품들 — 부품을 고르면 **단가 칸도 함께 채우는** 데 쓴다.
   * 🔴 값은 재고 관리가 부품 줄에 실어 준 **견적가 · O/H 견적가**다(저쪽 API.md 2절).
   *
   * 🔴 부품 목록과 **따로** 오는 까닭: 단가가 적힌 부품만 실으면 되고, 단가 칸이 **없는**
   * 화면(수리 건의 사용 부품)에는 아예 넘기지 않기 위해서다 — 금액은 거기로 나갈 값이
   * 아니다. 🔵 못 받아 왔으면 빈 목록이고, 그때 고르개는 단가 칸을 **비워 둔다**.
   *
   * 채우는 규칙(덮지 않는다 · null 은 빈칸 · O/H 는 O/H 단가로만)은 고르개에 있다
   * (part-picker.tsx 의 partPickUnitPrice).
   */
  partPrices: PartPickerPriceRow[];
  /**
   * 공급처 칸에서 고를 수 있는 **고객사 마스터**(2026-11-06).
   *
   * 🔴 조회는 `queries/domestic-orders.ts` 의 `listCustomerOptions` 를 쓴다 — 저장소에
   * 같은 이름의 함수가 두 벌이지만(`queries/customers.ts` 에도 있다), **세 벌로 늘리지
   * 않으려고 이미 지목돼 있던 쪽**을 그대로 부른다: `queries/quotes.ts` 가 「공급처
   * 드롭다운 목록도 새로 만들지 않는다 — queries/domestic-orders.ts 의
   * listCustomerOptions 가 이미 같은 일을 한다」고 적어 두고 있었다. 다른 쪽을 고르면
   * 그 주석이 거짓이 된다.
   *
   * 🔴 **휴지통에 든 고객사는 오지 않는다**(저 조회의 `is_deleted = false`). 그래서
   * **이 목록으로 연결을 되짚지 않는다** — 지워진 고객사에 이어져 있던 옛 견적서를
   * 열었을 때 그 연결이 조용히 풀리면 안 된다(quote-customer-pick.ts 의
   * `quoteCustomerIntakePatch`).
   *
   * 🔵 이름 · id 두 칸뿐이다. 이 값은 브라우저로 그대로 실려 가므로 연락처 같은 칸을
   * 내보내지 않는다.
   */
  customerOptions: QuoteCustomerOption[];
  /**
   * 케이블 견적서 한 장에 담을 수 있는 줄 수 — **품목 줄 + 설명 줄을 합쳐서**다
   * (xlsx/cable-quote-template.ts 의 `CABLE_QUOTE_MAX_LINES`). 넘치면 생성기가
   * 문서를 만들지 않고 던지므로, 화면이 **줄을 더하는 자리에서 미리 막는다** —
   * 열 줄을 넣고 저장한 뒤 엑셀을 만드는 자리에서야 실패하면 늦다.
   *
   * 🔴 **숫자를 여기에 다시 적지 않고 서버에서 받아 온다.** 그 상수는 채우개
   * 파일에 있고, 그 파일은 `node:fs`·`node:zlib` 를 끌고 와 클라이언트 번들에
   * 들어올 수 없다(components/repair-cases/report/ServiceReportTabs.tsx 의 같은
   * 항목). 그래서 **서버 컴포넌트인 페이지가 읽어 넘긴다** — 두 벌이 되면 양식이
   * 바뀌는 날 한쪽만 고쳐진다.
   */
  cableMaxLines: number;
  /**
   * 양식 **넷**의 회사 정보·기본 문구·계좌(장비 종류 × 견적서 종류).
   *
   * 넷을 다 들고 있다가 사람이 종류를 바꾸는 순간 그에 맞는 것으로 갈아 끼운다 —
   * 서버에 다시 묻지 않으니 기다리는 시간이 없다. 못 읽은 양식은 칸이 전부
   * null 이고, 그래도 미리보기는 뜬다.
   */
  printHeaders: Record<string, QuoteTemplateHeader>;
  /**
   * 양식 넷의 작업 내역 기본값(조사/수리/통전) — **머리글과 줄 목록**.
   *
   * 줄 목록은 새 견적서를 열 때 조사·통전 칸을 채우는 데 쓰고, 머리글은
   * 미리보기가 쓴다: 양식마다 머리글이 달라서(매쳐 `조사작업`, 제너레이터
   * `인수 조사`), 없으면 매쳐 견적서에 제너레이터 문구가 붙는다.
   *
   * 양식을 못 읽으면 줄 목록만 빈 배열이고 머리글은 그대로 온다.
   */
  workScopeDefaults: Record<string, Record<QuoteWorkScopeSection, QuoteWorkScopeSectionView>>;
  /**
   * 수리 건의 「견적서」 탭에서 들어왔을 때 그 건의 인수번호. 없으면 null 이고,
   * 그때 이 폼은 지금까지와 완전히 같다.
   *
   * 🔴 **이 값 하나만 받는다.** 고객사·모델명·L/N·S/N 을 미리 채워 받지 않는
   * 까닭은, 그러면 폼을 채우는 길이 둘이 되기 때문이다 — 아래 useEffect 가
   * 이 번호로 **기존 「인수번호로 불러오기」를 그대로 눌러 준다**. 채우는 규칙이
   * 한 곳(lookupIntakeForQuoteAction)에만 남는다.
   */
  initialIntakeNumber?: string | null;
  /**
   * 목록의 [새 견적서] 팝업에서 고른 견적서 종류(견적서 ⑤ — domain/quote-new-link.ts 의
   * parseNewQuoteStart). null 이면 지금까지처럼 내자로 연다. 새 견적서에만 쓴다.
   *
   * 🔴 처음 값만 바꾸지 않는다 — 빈 폼에서 사람이 종류 select 를 고른 것과 **같은 상태**로
   * 연다(아래 newQuoteStart · quote-new-start.ts). 폼에서는 여전히 바꿀 수 있다.
   */
  initialKind?: QuoteKind | null;
  /**
   * 팝업에서 엑셀 전용을 골랐는가(견적서 ⑤). 참이면 사람이 엑셀 전용 스위치를 켠 것과 같은
   * 상태로 연다 — 저장 전에 끄면 그 종류의 폼이 돌아온다. 새 견적서에만 쓴다.
   */
  initialExcelOnly?: boolean;
  /**
   * 저장·취소 뒤에 돌아갈 곳. 수리 건에서 들어왔으면 그 건의 「견적서」 탭이다.
   * null 이면 지금까지와 같이 `/quotes/{새 id}` 와 `/quotes` 로 간다.
   *
   * 주소는 **서버가 만들어** 넘긴다(domain/quote-new-link.ts) — 링크가 실어 온
   * 글자를 그대로 밀어 넣으면 남이 만든 링크가 사람을 바깥으로 보낼 수 있다.
   */
  returnHref?: string | null;
  /**
   * 결재 PDF · 수기 엑셀 두 칸에 지금 붙어 있는 파일(queries/attachments.ts 의
   * listQuoteAttachmentSlots). 수정 화면이 읽어 넘기고, 새 견적서는 null 이다.
   */
  attachmentSlots?: QuoteAttachmentSlots | null;
  /**
   * 🔴 **이 장에 결재가 올라가 있는가** — 고쳐 저장하면 그 결재가 자동으로 물리는
   * 상태인가(2026-11-19). 참이면 [저장]이 **저장하기 전에 한 번 묻는다**(아래
   * handleSubmit · QuoteApprovalSaveConfirmDialog).
   *
   * 🔴 **불 하나다.** 결재 줄도 다섯 가지 상태도 받지 않는다 — 판정은 수정 페이지가
   * 도메인 함수 하나로 끝내 넘긴다(app/(app)/quotes/[id]/page.tsx). 여기로 상태를
   * 들이면 이 폼이 결재를 보고 칸을 잠그는 코드가 언젠가 생기는데, 그것은 2026-09-18
   * 사용자 결정(「결재는 발행·수정을 막지 않는다」)을 뒤집는 일이다.
   *
   * 🔴 **묻기만 한다 — 아무것도 잠그지 않는다.** 이 값은 아래 `disabled`(저장 중 ·
   * 충돌)에 한 번도 섞이지 않는다. 섞이는 순간 결재가 수정을 막게 된다.
   *
   * 🔴 **새 견적서에는 기본값 `false` 가 선다**(`/quotes/new` 는 넘기지 않는다) —
   * 아직 저장되지도 않은 장이라 걸릴 결재가 없다. 그래서 새 장에서는 이 창이 뜨지
   * 않고, [저장]은 지금까지와 한 글자도 다르지 않다.
   */
  hasLiveApproval?: boolean;
}) {
  const router = useRouter();

  /**
   * [새 견적서] 팝업에서 고른 처음 값(initialKind · initialExcelOnly)으로 연 새 견적서의 처음
   * 상태 — 한 번만 셈한다(견적서 ⑤).
   *
   * 🔴 **처음 값만 바꾸지 않는다.** 빈 폼을 연 뒤 사람이 ① 견적서 종류 select 를 고르고 ② 엑셀
   * 전용 스위치를 켠 것과 **같은 상태**다 — 종류를 고르면 조사 · 통전 칸에 그 양식의 기본 목록이
   * 따라오고, 엑셀 전용을 켜면 줄을 넣어 두고 비운다. 그 따라오는 일을 아래 onChange 들이 쓰는
   * 그 함수들로 돌린다(quote-new-start.ts 머리말). 두 값이 없으면 지금까지의 빈 폼 그대로다.
   *
   * 고치기(quote 가 있다)에는 null 이다 — 저장된 값이 곧 처음 값이다.
   */
  const [newQuoteStart] = useState(() =>
    quote === null
      ? startNewQuoteLines({
          start: { kind: initialKind, excelOnly: initialExcelOnly },
          blank: blankNewQuoteLines(),
          cleared: clearedExcelOnlyLines(),
          workScopeDefaults,
          toRows: toScopeRows,
        })
      : null
  );

  const [quoteNumber, setQuoteNumber] = useState(quote?.quoteNumber ?? "");
  /**
   * 통로에서 받아 번호 칸에 미리 적어 둔 **제안**(2026-10-06 — quote-next-number.ts). 받지
   * 못했으면(설정 없음 · 느림 · 권한 없음 · 네트워크) null 이고 칸은 지금까지처럼 비어 있다.
   *
   * 🔴 값을 **강제하는 데 쓰지 않는다** — 쓰이는 곳은 아래 곁말 한 줄뿐이다. 칸의 값이 이
   * 제안과 같을 때만 「고치셔도 됩니다」를 보이고, 사람이 한 글자라도 고치면 저절로 사라진다.
   * 저장 쪽은 이 값을 보지 않는다(견주어 거절하면 승인된 결정이 코드로 뒤집힌다).
   */
  const [quoteNumberSuggestion, setQuoteNumberSuggestion] = useState<QuoteNumberSuggestion | null>(null);
  /**
   * 공유폴더에서 받아 둔 다음 번호. 🔵 2026-12-04 에 **제안과 따로** 들게 됐다 — 제안이
   * 둘 중 하나로 갈리면서(O/H 는 내자 번호에서 온다), 공유폴더 값은 **O/H 제안이 없을 때의
   * 바탕**으로 남아 있어야 하기 때문이다. 종류를 내자로 되돌리면 이 값으로 돌아간다.
   */
  const [sharedFolderQuoteNumber, setSharedFolderQuoteNumber] = useState<string | null>(null);
  const [kind, setKind] = useState<QuoteKind>(quote?.kind ?? newQuoteStart?.kind ?? "DOMESTIC");
  const [quoteDate, setQuoteDate] = useState(quote?.quoteDate ?? defaultQuoteDate ?? todayInSeoul());
  /**
   * 발행일자를 처음 값에서 한 번이라도 바꿨는가(견적서 ①b). 값이 아니라 표시로 가른다 — 고쳤다가
   * 오늘로 되돌려도 고친 것이다. 새 견적서에서 이것이 거짓이면 엑셀 자동 채우기가 날짜를 빈 칸처럼
   * 채운다(quoteExcelPlanFormValues). 바꾸는 길은 editQuoteDate 하나다.
   */
  const [quoteDateTouched, setQuoteDateTouched] = useState(false);
  const [intakeNumberText, setIntakeNumberText] = useState(
    quote?.intakeNumberText ?? initialIntakeNumber ?? ""
  );
  /**
   * 🔴 **못 받아 왔을 때 고를 줄이 없을 뿐, 「부품이 없다」가 아니다.** 빈 목록으로 접는
   * 자리는 여기 하나이고(후보 목록이 받는 값), 사람에게는 아래 안내가 **까닭을 그대로**
   * 말한다 — 두 가지를 한 변수로 뭉개면 화면이 「재고에 부품이 하나도 없다」고 거짓말한다.
   */
  const partOptionRows = partOptions.status === "ok" ? partOptions.value : [];
  const [repairCaseId, setRepairCaseId] = useState<string | null>(quote?.repairCaseId ?? null);
  const [customerId, setCustomerId] = useState<string | null>(quote?.customerId ?? null);
  const [customerNameText, setCustomerNameText] = useState(quote?.customerNameText ?? "");
  /**
   * 「새 고객사로 등록」을 **눌렀는가**(2026-11-06 — quote-customer-pick.ts).
   *
   * 🔴 저장된 값이 아니라 **이번 편집에서의 의사**다. 그래서 저장된 장을 열 때는 늘
   * 꺼진 채로 시작한다 — 그 장은 이미 저장됐고, 이어져 있으면 `customerId` 가 말한다.
   */
  const [customerCreateNew, setCustomerCreateNew] = useState(false);
  const [modelNameText, setModelNameText] = useState(quote?.modelNameText ?? "");
  const [lotNumberText, setLotNumberText] = useState(quote?.lotNumberText ?? "");
  const [serialNumberText, setSerialNumberText] = useState(quote?.serialNumberText ?? "");
  const [faultDescriptionText, setFaultDescriptionText] = useState(quote?.faultDescriptionText ?? "");
  const [subject, setSubject] = useState(quote?.subject ?? "");
  const [validity, setValidity] = useState(quote?.validity ?? "");
  const [delivery, setDelivery] = useState(quote?.delivery ?? "");
  const [payment, setPayment] = useState(quote?.payment ?? "");
  /**
   * 특이사항 — **케이블 견적서 양식 10번**(quotes.remarks). 여러 줄이 들어간다.
   * 다른 두 종류에서는 칸을 그리지 않고 보내지도 않는다 — 그 양식에는 이 항목이 없다.
   * 글자는 종류를 바꿔도 지우지 않는다(유효기간 · 납기와 같다) — 다시 케이블로
   * 돌리면 적어 둔 값이 그대로 있다.
   */
  const [remarks, setRemarks] = useState(quote?.remarks ?? "");
  const [workCost, setWorkCost] = useState(quote?.workCost ?? "0");
  /**
   * 품목 표. 🔴 **`itemLines` 로 편다 — `items` 가 아니다**(queries/quotes.ts 의 두
   * 항목). `items` 는 문서로 나가는 쪽이 읽는 품목 줄만이라, 그것으로 펴면 케이블
   * 견적서를 다시 열 때 **설명 줄이 사라지고** 저장하는 순간 영영 없어진다.
   */
  const [items, setItems] = useState<ItemRow[]>(
    quote?.itemLines.length
      ? quote.itemLines.map((item) => ({
          key: generateClientUuid(),
          partId: item.partId,
          // 저장된 줄에는 작업비를 싣지 않는다 — 그 값은 부품 마스터의 지금 값이고,
          // 이미 정해진 작업비를 다시 제안할 이유가 없다.
          isOverhaulPart: item.isOverhaulPart,
          lineKind: item.kind,
          partNameText: item.partNameText,
          partSpecText: item.partSpecText ?? "",
          // 설명 줄은 수량 · 단가가 NULL 이다 — 빈 칸으로 편다(0 으로 접지 않는다).
          quantity: item.quantity === null ? "" : String(item.quantity),
          unitPrice: item.unitPrice ?? "",
          // 저장돼 있던 줄이 어느 출고 기록에서 왔는지는 남지 않는다. 그래서
          // 이미 담긴 것으로 세지 않는다 — 사람이 지웠다가 다시 담을 수 있어야 한다.
          sourceKey: null,
          /**
           * 🔴 **저장된 줄의 기억을 되살린다**(2026-10-16 둘째 조각). 전에는 여기가 늘
           * null 이었다 — 그 값을 적어 둘 칸이 DB 에 없었기 때문이다. 그래서 사용자는 저장한
           * 견적서를 고치려고 열 때마다 두 가지를 겪었다: 작성자용 상세가 **안 보이고**,
           * 그 줄의 품명을 한 글자만 고쳐도 **단가가 비워졌다**(「고른 적 없는 줄」로 읽힌다).
           *
           * 되살리는 규칙은 `quote-part-pick.ts` 의 그 함수 한 곳에 있다 — 여기서 손으로
           * 짓지 않는다. 특히 **이름은 저장된 품명 그대로**여야 하는데, 그 까닭이 그 함수의
           * 머리말에 있다(다르면 펴자마자 상세가 사라지고 단가가 날아간다).
           */
          pickedPart: quoteRestoredPickedPart(item),
        }))
      : (newQuoteStart?.lines.items ?? [emptyItem()])
  );

  /**
   * 부품 후보 목록을 지금 펴 둔 줄(ItemRow.key). null 이면 아무 줄도 안 펴 둔 것이다.
   *
   * 🔴 **줄마다 두지 않고 한 값으로 둔다** — 여러 줄의 목록이 한꺼번에 떠 서로를
   * 가리면 어느 줄을 고르는지 알 수 없다. 칸에 들어가면 그 줄이 열리고, 나오면 닫힌다.
   */
  const [partPickerKey, setPartPickerKey] = useState<string | null>(null);

  /**
   * 이 건에 **출고된** 부품 — 🔴 **재고 관리에서 온다**(2026-10-16). 「반출이 확인된」 =
   * 그 건의 신청 줄 중 나간 수량이 있는 것이다.
   *
   * 🔴 **목록이 아니라 갈래가 온다.** 「하나도 없다」와 「못 받아 왔다」는 다른 값이라,
   * 뭉개면 저쪽이 꺼진 날 화면이 「이 건에 나간 부품이 없다」고 거짓말한다.
   */
  const [usedParts, setUsedParts] = useState<InventoryResult<QuoteUsedPart[]>>(NO_USED_PARTS);
  /**
   * 이 장비의 제품 모델에 이어 둔 **O/H 부품 템플릿**. 역시 재고 관리에서 온다.
   *
   * 🔵 `value: null` 은 **이어 둔 템플릿이 없다**는 뜻이고 오류가 아니다. `unreachable` 은
   * 「못 받아 왔다」다 — 사람이 고쳐야 할 자리가 서로 달라서 화면이 둘을 다르게 말한다.
   * **O/H 견적은 부품을 출고하기 전에 내므로** 위 usedParts 가 비어 있는 것이 정상이고,
   * 청구할 부품은 여기서 온다.
   */
  const [ohTemplate, setOhTemplate] = useState<InventoryResult<QuoteOhTemplate | null>>(NO_OH_TEMPLATE);
  /**
   * 이 건의 **가장 최근 내자 견적서**에서 물려받을 부품 줄(2026-12-04 사용자 요청).
   *
   * 🔵 위 둘과 달리 갈래로 감싸지 않는다 — A/S 제 DB 에서 오므로 「못 받아 왔다」가
   * 없다. `null` 은 **내자 견적서를 아직 안 썼다**는 사실이다.
   */
  const [domesticCarryover, setDomesticCarryover] = useState<QuoteDomesticCarryover | null>(null);

  /**
   * 어느 장비의 작업 목록으로 작업비를 셈하는가. 목록이 장비 종류마다 통째로
   * 다르다. 저장된 견적서는 **그때 고른 종류를 그대로 다시 편다** — 안 그러면
   * 열 때마다 다른 목록이 뜬다.
   */
  const [laborKind, setLaborKind] = useState<WorkflowKind | null>(
    quote?.laborEquipmentKind ?? null
  );
  /**
   * 체크한 작업의 카탈로그 id → 수량(≥ 1). 같은 작업을 여러 번 더해 작업비를
   * 늘릴 수 있다(2026-09-11). 규칙은 전부 domain/quote-repair-task-selection.ts 에
   * 있다 — 여기서는 부르기만 한다.
   *
   * 저장된 견적서는 `task_id` 별 줄 수를 세어 수량으로 되살린다. 카탈로그에서
   * 지워진 작업은 id 가 없거나 목록에 없어 체크가 살아나지 않는데, **그 줄의
   * 금액은 이미 work_cost 에 들어 있다** — 화면이 그 사실을 아래에서 알린다.
   */
  const [taskQuantities, setTaskQuantities] = useState<RepairTaskQuantities>(
    () => newQuoteStart?.lines.taskQuantities ?? restoreRepairTaskQuantities(quote?.repairTasks ?? [])
  );
  /**
   * 「통전작업 제외」. **사람의 결정**이고, 켜면 기본 작업비에서 통전작업 몫
   * (통전 공수시간 × 시간당 작업비)이 빠지고 문서에서 「③ 통전검사」 구역이
   * 사라진다.
   *
   * 저장된 견적서는 그때 결정을 그대로 편다. 옛 견적서는 전부 꺼짐이다 —
   * 그때는 제외할 방법 자체가 없었다.
   */
  const [powerTestExcluded, setPowerTestExcluded] = useState<boolean>(
    quote?.powerTestExcluded ?? false
  );
  /**
   * 「조사작업 제외」(2026-09-15 사용자 결정). **사람의 결정**이고, 켜면 문서에서
   * 「① 조사작업」 구역이 머리글까지 빠지고 🔴 **기본 작업비 중 인수 검사 몫(인수 검사 공수시간 ×
   * 시간당 작업비)이 작업비 계산에서 빠진다**(domain/quote-labor-cost.ts). 🔴 2026-12-10 부터
   * 출하 검사 몫은 옆의 「출하 검사 제외」가 따로 뺀다. 작업비 칸은 [계산한
   * 작업비 적용]을 누르기 전까지 그대로다.
   *
   * 저장된 견적서는 그때 결정(quotes.investigation_excluded)을 그대로 편다. 조사 칸의 마지막
   * 줄을 지우면 저절로 켜지고(removeScopeRow), 켜도 줄은 감출 뿐 지우지 않는다. 비어 있는 채
   * 풀면 양식 기본 목록으로 다시 채운다(toggleInvestigationExcluded).
   *
   * 예전에는 상태가 아니라 「조사 칸을 손대서 비웠는가」를 렌더마다 셈한 값이었다. 체크
   * 상자가 생겨 줄이 있어도 뺄 수 있고 비어 있어도 되돌릴 수 있게 되어 상태로 바꿨다.
   */
  const [investigationExcluded, setInvestigationExcluded] = useState<boolean>(
    quote?.investigationExcluded ?? false
  );
  /**
   * 「출하 검사 제외」(2026-12-10 사용자 결정). 켜면 기본 작업비 중 출하 검사 몫(출하 검사
   * 공수시간 × 시간당 작업비)이 빠진다 — 문서에는 출하 검사 구역이 없어 **금액만** 빠진다.
   *
   * 🔴 **성격이 아래 「서류작업 제외」와 똑같다.** 견적서의 구역은 조사 · 수리 · 통전
   * 셋뿐이라 출하 검사는 적히는 자리가 없다 — 위 「조사작업 제외」가 문서에서 「① 조사작업」을
   * 빼는 것과 다르다. 그래서 미리보기 · xlsx 로 넘기지 않는다(넘길 자리조차 만들지 않는다).
   *
   * 🔴 **`scopeTouched` 판정에도 들어가지 않는다** — 서류와 같은 까닭이다(감출 칸도
   * 저장될 줄도 없다). 🔴 **뺀 금액도 저장하지 않는다**(담을 칸이 없다).
   *
   * 저장된 견적서는 그때 결정(quotes.outgoing_inspection_excluded)을 그대로 편다. 옛
   * 견적서 중 **「조사작업 제외」를 켜 두었던 장은 이 칸도 켜진 채로 넘어왔다** — 갈라지기
   * 전의 체크가 「조사 전부를 뺀다」는 뜻이었기 때문이다(0136 마이그레이션의 ②).
   */
  const [outgoingInspectionExcluded, setOutgoingInspectionExcluded] = useState<boolean>(
    quote?.outgoingInspectionExcluded ?? false
  );
  /**
   * 「서류작업 제외」(2026-09-16). 켜면 기본 작업비 중 서류작업 몫(서류 공수시간 ×
   * 시간당 작업비)이 빠진다 — 문서에는 서류작업 구역이 없어 **금액만** 빠진다
   * (사용자 결정 2026-09-16).
   *
   * 🔴 **문서는 이 결정에 반응하지 않는다.** 견적서의 구역은 조사 · 수리 · 통전 셋뿐이라
   * 서류작업은 적히는 자리가 없다 — 「조사작업 제외」가 문서에서 「① 조사작업」을 빼는 것과
   * 다르다. 그래서 미리보기 · xlsx 로 넘기지 않는다(넘길 자리조차 만들지 않는다).
   *
   * 저장된 견적서는 그때 결정(quotes.document_excluded)을 그대로 편다. 옛 견적서는 전부
   * 꺼짐이다 — 그때는 제외할 방법 자체가 없었다.
   *
   * 🔴 **`scopeTouched` 판정에는 들어가지 않는다.** 조사 제외가 그 판정에 든 까닭은 종류를
   * 바꿀 때 **감춰 둔 조사 칸**에 양식 기본값이 사람 모르게 들어와 함께 저장되기 때문인데,
   * 서류에는 감출 칸도 저장될 줄도 없다(작업 내역 묶음은 조사 · 수리 · 통전 셋뿐이다).
   *
   * 🔴 **뺀 금액은 저장하지 않는다** — 통전의 laborPowerTestDeduction 같은 짝이 없다(조사도
   * 마찬가지다 — domain/quote-labor-cost.ts 머리말).
   */
  const [documentExcluded, setDocumentExcluded] = useState<boolean>(
    quote?.documentExcluded ?? false
  );
  const [lookupMessage, setLookupMessage] = useState<string | null>(null);
  /**
   * 직전 불러오기가 **값 없이 끝났는가**(2026-09-22). 인수번호를 못 찾았거나 조회가
   * 오류로 끝나 위 두 사본(usedParts · ohTemplate)을 비운 경우다. O/H 구역의 빈 상태
   * 문구가 이 값을 읽어 「인수번호를 못 불러왔다」와 「찾았는데 이 모델에 템플릿이
   * 없다」를 갈라 말한다 — 고쳐야 할 자리가 다르다.
   *
   * 🔴 **왜 상태를 하나 더 두는가.** `lookupMessage` 로는 가릴 수 없다. 그 값은
   * 찾았을 때도 채워지고(「불러왔습니다. …」) 오류일 때는 서버가 준 글자가 그대로
   * 들어온다 — 글자를 견줘 가리면 문구를 한 자 고치는 순간 조용히 틀린 안내가
   * 뜬다. 템플릿이 `null` 인 것으로도 가릴 수 없다: 「못 찾아 비운 것」과
   * 「찾았는데 모델에 템플릿이 안 이어져 있는 것」이 둘 다 null 이다.
   *
   * 🔴 **불러오기를 시작할 때는 내리지 않는다.** 시작할 때 내리면 기다리는 동안
   * (두 사본은 아직 앞 건의 것이다) 문구가 「모델에 템플릿이 없다」로 되돌아가
   * 깜빡인다. 결과가 온 세 갈래(오류 · 못 찾음 · 찾음)에서만 세우거나 내린다.
   */
  const [lookupMissed, setLookupMissed] = useState(false);
  const [isLookingUp, setIsLookingUp] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  /**
   * 미리보기를 펴 두었는가.
   *
   * 폼을 **떠나지 않는다** — 이 컴포넌트가 그대로 살아 있고 그리는 것만 바뀐다.
   * 그래서 돌아왔을 때 적어 둔 값이 하나도 사라지지 않는다. 새 창이나 새 주소로
   * 보내면 저장하지 않은 값을 들고 갈 방법이 없다.
   */
  const [showPreview, setShowPreview] = useState(false);

  /**
   * 견적서에 적히는 작업 내역. 묶음마다 줄 목록을 들고 있다.
   *
   * 저장된 견적서는 그때 적힌 글자를 그대로 편다. 새 견적서는 빈 채로 시작하고,
   * 장비 종류를 고르는 순간 양식의 기본 목록이 들어온다(아래 fillScopeFrom...).
   * [새 견적서] 팝업에서 OH 를 골랐으면 종류를 고른 순간처럼 그 양식의 목록으로 시작한다
   * (newQuoteStart).
   */
  const [scopeLines, setScopeLines] = useState<Record<QuoteWorkScopeSection, ScopeRow[]>>(() => {
    if (newQuoteStart) return newQuoteStart.lines.scopeLines;
    const initial: Record<QuoteWorkScopeSection, ScopeRow[]> = {
      INVESTIGATION: [],
      REPAIR: [],
      POWER_TEST: [],
    };
    for (const line of quote?.workScopeLines ?? []) {
      initial[line.section].push({ key: generateClientUuid(), text: line.text });
    }
    return initial;
  });

  /**
   * 사람이 그 묶음을 손댔는가.
   *
   * 🔴 **손댄 묶음은 자동으로 다시 채우지 않는다.** 종류를 바꿀 때마다 양식 기본값이
   * 덮어쓰면 적어 둔 문장이 소리 없이 사라지고, 사람은 자기가 지운 줄 안다.
   * 처음 열었을 때 이미 적혀 있던 견적서도 손댄 것으로 본다 — 그 글자가 곧
   * 사람이 정한 내용이다.
   */
  const [scopeTouched, setScopeTouched] = useState<Record<QuoteWorkScopeSection, boolean>>(
    () =>
      // 새 견적서는 처음 상태가 정한다(newQuoteStart) — 엑셀 전용으로 열었으면 비운 칸이 「손댄
      // 것」이다(스위치를 켤 때와 같다).
      newQuoteStart?.lines.scopeTouched ?? {
        // 「조사작업 제외」로 저장한 장(investigationExcluded)도 손댄 것으로 본다 — 아니면 종류를
        // 바꿀 때 감춰 둔 조사 칸에 양식 기본값이 사람 모르게 들어와 함께 저장된다. 비어 있는 채
        // 체크를 풀면 그때 다시 채운다(toggleInvestigationExcluded).
        INVESTIGATION:
          (quote?.workScopeLines ?? []).some((l) => l.section === "INVESTIGATION") ||
          quote?.investigationExcluded === true,
        REPAIR: (quote?.workScopeLines ?? []).some((l) => l.section === "REPAIR"),
        POWER_TEST: (quote?.workScopeLines ?? []).some((l) => l.section === "POWER_TEST"),
      }
  );
  const [isConflict, setIsConflict] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  /**
   * ==========================================================================
   * 🔴 **「고친 것이 있는가」의 기준선을 다시 뜨라는 신호** (2026-11-01)
   * ==========================================================================
   * 기준선은 «이 화면이 저장된 것으로 믿는 값»이다. 숫자가 오르면 **그다음 렌더의 값**이
   * 새 기준선이 된다(아래 `baseline`). 올리는 자리는 셋뿐이다:
   *
   *   1. 저장에 **성공**했을 때 — 안 올리면 방금 저장한 그대로인데도 탭을 닫을 때
   *      「저장되지 않은 내용이 있다」고 경고가 뜬다.
   *   2. 새 견적서의 **자동 불러오기**가 끝났을 때(수리 건에서 들어온 길).
   *   3. 새 견적서의 **발행번호 제안**이 칸에 들어갔을 때.
   *
   * 🔴 2·3 은 **사람이 친 글이 아니다.** 기계가 채운 값을 「고침」으로 세면, 수리 건에서
   * 견적서를 열자마자 아무것도 안 하고 나가려 해도 창이 뜬다 — 그러면 사람은 읽지 않고
   * 누르는 손을 배우고, 정작 글이 사라질 때도 그냥 넘긴다.
   *
   * 🔴 **[인수번호로 불러오기] 단추는 올리지 않는다** — 그것은 사람이 누른 것이고,
   * 누른 결과로 칸이 바뀌었으면 그것이 바로 「고침」이다.
   */
  const [baselineToken, setBaselineToken] = useState(0);

  /**
   * 엑셀 전용 견적서인가 · 손으로 적는 공급가액(2026-09-15 Q3). 저장된 장은 그때 값을 편다.
   * 공급가액 칸의 글자는 **꺼도 지우지 않는다** — 다시 켜면 그대로다. 보내는 것은 켜져 있을
   * 때뿐이다(collectFields).
   */
  const [isExcelOnly, setIsExcelOnly] = useState<boolean>(quote?.isExcelOnly ?? newQuoteStart?.isExcelOnly ?? false);
  const [manualSupplyAmount, setManualSupplyAmount] = useState(quote?.manualSupplyAmount ?? "");
  /**
   * 엑셀 전용을 켤 때 비운 줄 — 저장 전에 끄면 그대로 돌려놓는다. 팝업에서 엑셀 전용을 골라 연
   * 새 견적서는 스위치를 켤 때처럼 그 종류의 줄을 넣어 둔 채 시작한다(newQuoteStart).
   */
  const [excelOnlyStash, setExcelOnlyStash] = useState<ExcelOnlyLines | null>(newQuoteStart?.excelOnlyStash ?? null);
  /** 줄이 있는 채로 켜려 할 때 여는 확인 창의 줄 수. null 이면 닫혀 있다. */
  const [clearLinesAsk, setClearLinesAsk] = useState<QuoteLineCounts | null>(null);
  /**
   * 새 견적서를 만들었는데 파일을 다 올리지 못해 이 화면에 머문 경우의 그 견적서.
   * 🔴 있으면 다음 [저장]은 **고치기**다 — 다시 만들면 같은 견적서가 두 장 생긴다.
   */
  const [createdQuote, setCreatedQuote] = useState<{ id: string; version: number } | null>(null);
  /** 새 견적서 저장 뒤 파일 올리기의 진행 · 실패 안내. */
  const [attachmentNotice, setAttachmentNotice] = useState<string | null>(null);
  /**
   * 🔴 [저장] 뒤 **엑셀 → PDF** 변환의 결과 줄(2026-10-08 · quote-save-pdf-convert.ts).
   * 비어 있으면 아무것도 그리지 않는다.
   *
   * 🔴 2026-10-12 부터 **도는 중에는 비어 있다** — 「바꾸는 중입니다…」가 팝업으로 옮겨 갔다
   * (common/SavePopup.tsx 의 showSavePopupProgress). 그래서 여기 줄이 차는 때는 **끝난 뒤**뿐이고,
   * 남는 것은 사람이 읽어야 하는 **실패**뿐이다(성공이면 팝업이 0.5초 뒤 목록으로 넘긴다).
   * `pdfConverting` 은 그 사이를 가리키는 표시로 남아 있다 — 줄이 비어 있어 「도는 중」 꼴은
   * 그려지지 않는다(QuoteSavePdfNotice.tsx 머리말).
   */
  const [pdfNoticeLines, setPdfNoticeLines] = useState<QuoteIssueNoticeLine[]>([]);
  const [pdfConverting, setPdfConverting] = useState(false);
  /**
   * ==========================================================================
   * 🔴 [저장]이 **지금까지와 다르게 끝났을 때** 띄우는 알림 (2026-10-31)
   * ==========================================================================
   * 둘뿐이다 — 「아무것도 안 바뀌었다」와 「결재가 자동으로 반려됐다」. 무엇이
   * 일어났는지는 **서버가 정해서 보내 준다**(`result.outcome`): 이 화면은 그
   * 견적서의 결재가 올라가 있는지도, DB 에 지금 무엇이 들어 있는지도 모른다
   * (lib/domain/quote-save-outcome.ts 머리말).
   *
   * 🔴 저장 팝업(0.5초 뒤 저절로 닫힌다)이 아니라 **읽고 닫는** 알림이다 —
   * 둘 다 사람이 모르고 있던 사실이라, 읽기 전에 사라지면 모르는 채로 넘어간다.
   */
  const [saveNotice, setSaveNotice] = useState<QuoteSaveNoticeKind | null>(null);
  /**
   * ==========================================================================
   * 🔴 그 알림에 **이어 붙이는** PDF 변환 결과 줄 (2026-12-11)
   * ==========================================================================
   * 쓰는 분이 본 화면에는 이 둘이 **나란히** 서 있었다:
   *   · 팝업  — 「바뀐 내용이 없어 저장하지 않았습니다.」
   *   · 노란 칸 — 「엑셀을 PDF 로 바꿔 같은 폴더에 넣었습니다.」
   * 🔴 **둘 다 참인데 한 사람 눈에는 한 사건이라 모순으로 읽힌다**(「이 알림이 뜨는데
   * pdf는 만들어 지고 있어」). 그래서 **지우지 않고 한 벌로 잇는다** — 팝업이 저장
   * 결과에 이어 「이번에 PDF 는 어떻게 됐는지」까지 한 자리에서 말한다.
   *
   * 🔴 **글을 여기서 지어내지 않는다.** 변환 흐름이 낸 줄 그대로다
   * (quote-save-pdf-convert.ts) — 성공이면 「…넣었습니다」, 실패면 그 실패 문장이
   * 온다. 지어내면 「만들었습니다」가 실패한 장에도 붙는 날이 온다.
   *
   * 🔴 **머무는 길에서만 찬다**(`stayHere` — 지금은 「안 바뀜 × 엑셀 전용」 하나).
   * 그 밖의 길은 변환이 끝나면 팝업이 스스로 목록으로 넘기거나 노란 칸만 남으므로
   * 이 줄이 낄 자리가 없다 — 엑셀 전용이 아닌 장의 알림은 한 글자도 달라지지 않는다.
   */
  const [saveNoticeExtraLines, setSaveNoticeExtraLines] = useState<string[]>([]);
  /**
   * ==========================================================================
   * 🔴 [저장]을 눌렀는데 **결재가 올라가 있어 먼저 묻는 중**인가 (2026-11-19)
   * ==========================================================================
   * 바로 위 `saveNotice` 와 **짝이자 반대**다: 저쪽은 저장이 **끝난 뒤** 「됐다」를
   * 알리고, 이쪽은 저장이 **시작되기 전** 「될 수 있다」를 묻는다. 둘 다 남긴다 —
   * 안 바뀐 저장에는 반려가 일어나지 않으므로(서버가 `UNCHANGED` 로 끝낸다) 예고만
   * 으로는 무슨 일이 일어났는지 알 수 없다(2026-11-19 사용자 결정).
   *
   * 🔴 참인 동안 저장은 **한 글자도 돌지 않는다.** 창의 [저장]을 눌러야 비로소
   * `saveQuote()` 가 돈다 — [취소]면 창만 닫히고 고쳐 둔 값은 그대로 남는다.
   */
  const [askApprovalSave, setAskApprovalSave] = useState(false);
  /** [폴더 열기](견적서 ④b)의 결과 — 머리의 단추들 아래에 보인다. 누르는 동안은 비운다(null). */
  const [folderOpenOutcome, setFolderOpenOutcome] = useState<QuoteFolderOpenOutcome | null>(null);
  /**
   * 「수기 견적서 엑셀」로 칸 채우기의 상태(견적서 ①b — ExcelAutofillState). 없으면 null.
   * 읽개는 한 번 만들어 들고 있는다 — 마지막에 고른 파일의 결과만 돌려주는 차례표가 그 안에 있다.
   */
  const [excelAutofill, setExcelAutofill] = useState<ExcelAutofillState | null>(null);
  const [excelReader] = useState(() => createLatestQuoteExcelReader());
  /**
   * [새 견적서] 팝업이 건네준 **시트 차례**(견적서 ⑤b — new-quote-excel-handoff.ts). 팝업에서
   * 고른 종류에 짝지어지는 탭이고, 첫 읽기 한 번에만 쓰고 비운다 — 그다음에 사람이 다른 엑셀을
   * 고르면 그 파일은 지금까지처럼 통로가 혼자 고른 시트로 읽는다. 상자가 비어 있었으면 undefined
   * 라, 지금까지와 한 글자도 다르지 않은 요청이다.
   */
  const handoffSheetIndex = useRef<number | undefined>(undefined);

  /** 저장된 견적서 — 수정 화면의 그 장, 또는 이 화면에서 방금 만든 장. 없으면 새 견적서. */
  const savedQuote = quote ? { id: quote.id, version: quote.version } : createdQuote;

  /**
   * ============================================================================
   * 🔴 케이블 견적서인가 — 이 한 값이 화면의 절반을 가른다 (2026-09-16 케이블 ③)
   * ============================================================================
   * 케이블 견적서는 **수리품과 이어지지 않는 별도 견적서**다. 그래서 이 화면에서
   * 그 종류일 때 **없는 것들**이 있다:
   *
   *   · 인수번호로 불러오기 · 수리 건 연결 — 고칠 물건이 없다.
   *   · O/H 부품 템플릿 · 출고된 부품(참고) — 같은 이유다.
   *   · 수리 작업 목록 · 세 가지 제외 · 작업비 · 작업 내역(조사 · 수리 · 통전) —
   *     양식에 그 구역이 아예 없다(xlsx/cable-quote-template.ts 머리말).
   *
   * 🔴 **감추는 것만으로는 모자라다.** 감춘 칸의 값이 저장에 실리면 나중에 금액이
   * 어긋난다 — 그 장을 다시 열면 보이지 않는 작업비가 합계에 들어 있다. 그래서
   * collectFields 가 케이블일 때 그 값들을 **비워서 보낸다**(그 함수의 그 항목).
   *
   * 반대로 케이블에만 있는 것: 품목 표의 **규격** 칸 · **설명 줄** · **특이사항**.
   * ============================================================================
   */
  const isCable = kind === "CABLE";

  /**
   * 🔴 이 장의 문서를 앱이 만들 수 있는가 — [미리보기 · PDF]를 그릴지와 아래의 「아직 안
   * 되는 일」 안내를 가른다(2026-09-16 케이블 ③). 판정은 **받기 통로 둘 · 미리보기 화면 ·
   * 목록과 같은 함수 하나**다(domain/quote-document-support.ts) — 화면이 따로 셈하면 서버가
   * 거절하는 장에 단추가 남거나, 케이블 양식이 붙는 날 여기만 안 열린다.
   *
   * 🔴 **케이블이어도 엑셀 전용이면 된다** — 그 장의 문서는 손으로 만든 엑셀(과 결재
   * PDF)이라 앱 양식을 쓰지 않는다. 그래서 `isCable` 이 아니라 이 판정을 본다.
   */
  const canGetDocument = canRenderQuoteDocument({ kind, isExcelOnly });

  /**
   * 결재 PDF · 수기 엑셀 두 칸의 상태. 🔴 폼이 들고 있는다 — 미리보기는 폼을 통째로
   * 갈아 그리므로, 구역 안에 두면 미리보기를 여는 순간 골라 둔 파일이 사라진다
   * (QuoteAttachmentsSection.tsx 머리말).
   *
   * 「수기 견적서 엑셀」을 고른 순간 훅이 onExcelPicked 를 부른다 — 엑셀 전용 장이면 그 엑셀을 읽어
   * 칸을 채운다(견적서 ①b, handleExcelPicked). 붙이기는 훅이 먼저 시작해 두었다.
   */
  const attachments = useQuoteAttachments({
    quoteId: savedQuote?.id ?? null,
    serverSlots: attachmentSlots,
    onExcelPicked: (file) => handleExcelPicked(file),
  });

  /**
   * 엑셀로 채울 수 있는 칸의 **지금** 값(견적서 ①b). 이름은 폼 상태 이름 그대로다.
   * 읽기는 기다리는 동안 사람이 칸을 고칠 수 있어서, 결과가 온 순간에는 고른 때의 값이 아니라
   * 마지막으로 그린 값과 견준다(latestExcelFormValues) — 그 사이 적은 값을 빈 칸으로 읽고 덮지 않게.
   */
  const excelFormValues: QuoteExcelFormValues = quoteExcelPlanFormValues(
    {
      kind,
      quoteNumber,
      quoteDate,
      customerNameText,
      subject,
      modelNameText,
      lotNumberText,
      serialNumberText,
      validity,
      delivery,
      payment,
      manualSupplyAmount,
    },
    // 🔴 새 견적서(아직 저장 전)에서 손대지 않은 기본 발행일자(오늘)는 빈 칸으로 본다 — 엑셀 날짜로
    // 곧바로 채운다(2026-09-16 사용자 결정). 저장된 장 · 손댄 날짜는 그대로 「적힌 값」이다.
    { isNewQuote: savedQuote === null, touched: quoteDateTouched }
  );
  const latestExcelFormValues = useRef(excelFormValues);
  useEffect(() => {
    latestExcelFormValues.current = excelFormValues;
  });

  /**
   * 합계 미리보기 — 서버가 금액을 셈하는 그 함수 하나로(domain/quote-list.ts 의
   * quoteSupplyAmountOf). 엑셀 전용이면 손으로 적은 공급가액이고, 비어 있으면 null(「—」).
   *
   * 🔴 **설명 줄은 합계에 들어가지 않는다.** 여기서 거르지 않고 줄의 종류와 빈 값을
   * 그대로 넘겨 `isQuoteAmountItemLine` 이 가르게 한다(도메인 한 곳) — 설명 줄의 수량을
   * `Number("") || 0` 으로 접어 넘기면 「0원짜리 품목 줄」이 되어 셈에 **들어간 것과
   * 구별되지 않는다**(그 함수의 그 항목).
   */
  const supplyAmount = useMemo(
    () =>
      quoteSupplyAmountOf({
        isExcelOnly,
        manualSupplyAmount,
        items: items.map((item) => ({
          kind: item.lineKind,
          quantity: item.lineKind === "NOTE" ? null : Number(item.quantity) || 0,
          unitPrice: item.lineKind === "NOTE" ? null : item.unitPrice,
        })),
        workCost,
      }),
    [isExcelOnly, manualSupplyAmount, items, workCost]
  );
  const vat = supplyAmount === null ? null : supplyAmount * VAT_RATE;

  /**
   * 모델명·L/N·S/N·종류로 지은 품명. 지금 적힌 것과 같으면 아래 단추를
   * 그리지 않는다 — 눌러도 아무 일도 일어나지 않는 단추는 두지 않는다.
   *
   * 작업비와 같은 방식이다: **자동으로 덮지 않고 제안만 한다.** 글자를 칠
   * 때마다 덮으면 손으로 다듬어 둔 품명이 사라진다.
   *
   * 🔴 **케이블 견적서에는 제안하지 않는다**(2026-09-16). 지어 주는 말이
   * `… 수리 件`(OH 면 `+ OH`)인데, 케이블은 **고칠 물건이 없는 별도 견적서**라 그 말이
   * 맞지 않는다(domain/quote-subject.ts 의 `수리 件` 은 수리 건에서 온 표기다). 억지로
   * 다른 말을 지어내지 않고 **사람이 적게 둔다** — 빈 문자열이면 단추가 아예 안 그려진다.
   * 지어내는 규칙(quote-subject.ts)은 내자 · OH 의 것이라 한 글자도 건드리지 않았다.
   */
  const suggestedSubject = useMemo(
    () =>
      isCable
        ? ""
        : buildQuoteSubject({
            modelName: modelNameText,
            lotNumber: lotNumberText,
            serialNumber: serialNumberText,
            kind,
          }),
    [modelNameText, lotNumberText, serialNumberText, kind, isCable]
  );

  /**
   * 담긴 부품들의 작업비 합계. 규칙과 그 이유는 domain/quote-labor-cost.ts 에
   * 있다 — **수량을 곱하지 않는다.**
   *
   * 자동으로 채우지 않고 **제안만 한다.** 사람이 적어 둔 값을 글자를 칠
   * 때마다 덮으면 손으로 조정한 금액이 사라진다. 누르면 그때 들어간다.
   */
  /** 고른 장비의 작업 목록과 단가. 아직 안 골랐으면 null. */
  const activeLabor = useMemo(
    () => repairLabor.find((row) => row.equipmentKind === laborKind) ?? null,
    [repairLabor, laborKind]
  );

  /**
   * 체크한 작업들을 **그때 단가와 함께** 넘긴다. 저장할 때도 이 모양 그대로
   * 베껴 둔다 — 나중에 단가가 올라도 이미 보낸 견적서의 근거는 그대로여야 한다
   * (schema/repair-labor.ts 의 quote_repair_tasks).
   *
   * 수량 N 은 **같은 작업 N 줄**로 펴진다 — 합계·서버·DB 가 그대로 맞는다.
   */
  const selectedTasks = useMemo(() => {
    if (!activeLabor) return [];
    return expandRepairTaskLines(activeLabor.tasks, taskQuantities, activeLabor.hourlyRate);
  }, [activeLabor, taskQuantities]);

  /**
   * 🔴 **세 공수시간과 시간당 단가는 이미 화면에 들어와 있다**(activeLabor).
   * 새로 불러오지 않는다 — 그때 값을 그대로 셈에 쓰고, 그대로 저장한다.
   *
   * 기본 작업비는 **(조사h + 통전h + 서류h) × 시간당 단가**다(2026-09-16 —
   * domain/quote-labor-cost.ts). 정하지 않은 몫은 더하지 않는다.
   *
   * 장비 종류를 아직 안 골랐으면 차감을 아예 부탁하지 않는다 — 결과에 키조차
   * 생기지 않는다(그 파일의 그 항목).
   */
  const laborSuggestion = useMemo(
    () =>
      sumQuoteLaborCost(
        selectedTasks,
        activeLabor
          ? {
              hourlyRate: activeLabor.hourlyRate,
              investigationHours: activeLabor.investigationHours,
              outgoingInspectionHours: activeLabor.outgoingInspectionHours,
              powerTestHours: activeLabor.powerTestHours,
              documentHours: activeLabor.documentHours,
            }
          : null,
        // 사람이 켠 네 가지 제외. 각 몫은 **제 공수시간 × 단가**이고 서로를 보지 않는다.
        // 넷 다 체크 상자가 있고, 「출하 검사 제외」·「서류작업 제외」 둘만 문서에 닿지
        // 않는다(금액만 빠진다 — 견적서에 그 두 구역이 없다).
        activeLabor
          ? {
              investigation: investigationExcluded,
              outgoingInspection: outgoingInspectionExcluded,
              powerTest: powerTestExcluded,
              document: documentExcluded,
            }
          : undefined
      ),
    [
      selectedTasks,
      activeLabor,
      powerTestExcluded,
      investigationExcluded,
      outgoingInspectionExcluded,
      documentExcluded,
    ]
  );
  /** 실제로 뺀 금액(원). 켜지 않았거나 뺄 수 없었으면 null. */
  const powerTestDeduction = laborSuggestion.powerTestDeduction ?? null;
  /**
   * 「조사작업 제외」로 실제로 뺀 **인수 검사** 몫(원). 켜지 않았거나 셀 수 없었으면 null.
   * 🔴 저장하지 않는다 — 담을 칸이 없다(domain/quote-labor-cost.ts 머리말).
   */
  const investigationDeduction = laborSuggestion.investigationDeduction ?? null;
  /**
   * 「출하 검사 제외」로 실제로 뺀 출하 검사 몫(원)(2026-12-10). 켜지 않았거나 셀 수
   * 없었으면 null. 위 조사와 같이 저장하지 않는다 — 담을 칸이 없다.
   */
  const outgoingInspectionDeduction = laborSuggestion.outgoingInspectionDeduction ?? null;
  /**
   * 「서류작업 제외」로 실제로 뺀 서류 몫(원). 켜지 않았거나 셀 수 없었으면 null —
   * 🔴 **T/C 만** 서류 공수시간이 NULL 이라 그 장비에서 **켜도 못 빼는 길이 실제로 쓰인다**
   * (아래 documentNotice 안내 · 2026-12-10 개발 DB 실측: 제너레이터 8 · 매쳐 8 · T/C NULL).
   * 조사와 같이 저장하지 않는다 — 담을 칸이 없다.
   */
  const documentDeduction = laborSuggestion.documentDeduction ?? null;

  /**
   * 견적서 종류를 바꾸면 **오버홀 작업이 따라 체크·해제된다**(2026-08-31 요구).
   * 장비 종류를 고를 때도 같은 규칙을 한 번 적용한다.
   *
   * 🔴 **effect 로 하지 않는다.** effect 에 두면 화면이 그려진 뒤 상태를 또 바꾸는
   * 모양이 되고(react-hooks/set-state-in-effect 가 오류로 잡는다), 무엇보다
   * **처음 열 때 저장돼 있던 선택까지 덮어쓴다** — 사람이 고쳐 둔 것이 소리 없이
   * 사라지고 다음 저장에서 그 상태가 굳는다.
   *
   * 이 규칙이 도는 자리는 "사람이 종류를 고른 순간" 하나뿐이다. 그래서 두 select
   * 의 onChange 에서만 부른다.
   */
  /**
   * 조사작업·통전작업을 그 양식의 기본 목록으로 채운다. **손대지 않은 묶음만**
   * 건드린다(scopeTouched 주석).
   *
   * 종류를 고르는 순간에만 돈다 — effect 로 두면 화면이 그려진 뒤 상태를 또
   * 바꾸는 모양이 되고, 처음 열 때 저장돼 있던 글자를 덮는다.
   */
  function fillScopeFromTemplate(nextQuoteKind: QuoteKind, nextLaborKind: WorkflowKind | null) {
    const defaults = workScopeDefaults[quoteTemplateKey(nextLaborKind, nextQuoteKind)];
    if (!defaults) return;
    // 채우는 규칙은 quote-new-start.ts 한 곳이다 — [새 견적서] 팝업의 처음 값(newQuoteStart)도
    // 같은 함수로 채워, 팝업으로 연 폼과 손으로 고른 폼이 같은 목록을 든다.
    setScopeLines((prev) => scopeLinesFilledFromTemplate(prev, scopeTouched, defaults, toScopeRows));
  }

  /**
   * 수리작업을 **고른 수리 작업**으로 채운다. 손대지 않았을 때만.
   *
   * 청구하는 작업과 문서에 적는 문장이 늘 1:1은 아니라서(한 작업을 두 줄로
   * 설명하거나, 청구하지 않는 부수 작업을 적기도 한다) 한번 고친 뒤로는
   * 따로 산다 — 사람이 다시 맞추고 싶으면 그 자리의 단추를 누른다.
   */
  function fillRepairScopeFrom(taskNames: readonly string[], force = false) {
    if (!force && scopeTouched.REPAIR) return;
    setScopeLines((prev) => ({ ...prev, REPAIR: toScopeRows(taskNames) }));
    if (force) setScopeTouched((prev) => ({ ...prev, REPAIR: false }));
  }

  function editScope(section: QuoteWorkScopeSection, rows: ScopeRow[]) {
    setScopeLines((prev) => ({ ...prev, [section]: rows }));
    setScopeTouched((prev) => ({ ...prev, [section]: true }));
  }

  /**
   * 그 묶음을 **지금 양식의 기본 목록**으로 되돌린다 — [양식 기본값으로] 단추, 그리고 빈 채로
   * 「조사작업 제외」를 풀 때(toggleInvestigationExcluded). 되돌린 뒤로는 손대지 않은 것으로
   * 본다 — 종류를 바꾸면 새 양식의 목록을 따라간다(fillScopeFromTemplate).
   */
  function resetScopeToTemplate(section: QuoteWorkScopeSection) {
    const items = workScopeDefaults[quoteTemplateKey(laborKind, kind)]?.[section]?.items ?? [];
    setScopeLines((prev) => ({ ...prev, [section]: toScopeRows(items) }));
    setScopeTouched((prev) => ({ ...prev, [section]: false }));
  }

  /**
   * 「조사작업 제외」 체크 상자.
   *
   * 🔴 **켜면 값만 바꾼다** — 줄은 감출 뿐 지우지 않는다(「통전작업 제외」와 같다). 풀면 적어 둔
   * 줄이 그대로 돌아온다.
   *
   * 🔴 **비어 있는 채 풀면 양식 기본 목록으로 다시 채운다.** 빈 묶음은 문서에 양식의 기본 목록이
   * 그대로 나가므로(previewWorkSections · xlsx 의 「빈 묶음은 양식 그대로」), 화면만 빈 채로 두면
   * 화면에는 아무것도 없는데 문서에는 표준 조사 목록이 적힌 — 서로 다른 말을 하게 된다.
   * 「비었다」는 문서가 읽는 그 뜻(writtenScopeTexts — 공백뿐인 줄은 없는 줄)으로 본다.
   */
  function toggleInvestigationExcluded(excluded: boolean) {
    setInvestigationExcluded(excluded);
    if (excluded) return;
    if (writtenScopeTexts(scopeLines.INVESTIGATION).length > 0) return;
    resetScopeToTemplate("INVESTIGATION");
  }

  /**
   * 작업 내역 줄 하나를 지운다. 「2) 수리 작업」 줄이면 **그 줄을 만든 작업의 체크도
   * 푼다**(2026-09-15 사용자 — 무엇을 풀고 무엇을 두는지는 domain/quote-repair-task-
   * selection.ts 의 uncheckRepairTaskForRemovedLine 이 정한다). 줄은 여기서 이미
   * 지웠으므로 fillRepairScopeFrom 으로 다시 채우지 않는다. 체크가 풀리면 작업비
   * 합계도 그만큼 줄고, 제너레이터에서 마지막 작업이 풀리면 이 칸은 문서에서 빠진다
   * (domain/quote-work-scope-suppression.ts).
   */
  function removeScopeRow(section: QuoteWorkScopeSection, rows: ScopeRow[], removed: ScopeRow) {
    const remaining = rows.filter((r) => r.key !== removed.key);
    editScope(section, remaining);
    // 「3) 통전작업」의 마지막 줄을 지우면 「통전작업 제외」를 켠다(2026-09-15 사용자).
    // 손으로 켤 때와 같은 일이 따라온다 — 칸이 감춰지고 문서에서 ③ 이 빠진다.
    // 되돌리려면 체크를 풀고 [양식 기본값으로]를 누른다.
    if (section === "POWER_TEST" && remaining.length === 0) setPowerTestExcluded(true);
    // 「1) 조사작업」도 같다 — 줄을 다 지우면 「조사작업 제외」를 켠다(2026-09-15, 예전의 「손대서
    // 비우면 뺀다」를 이어받는다). 공백뿐인 줄은 문서에 안 나가므로 없는 줄로 본다
    // (isInvestigationScopeEmptied). 켜기만 한다 — 끄는 길은 체크 상자 하나다. 🔴 기본 작업비 중
    // 조사작업 몫이 계산에서 빠지지만, 작업비 칸은 [계산한 작업비 적용]을 누르기 전까지 그대로다.
    if (section === "INVESTIGATION" && isInvestigationScopeEmptied({ touched: true, texts: remaining.map((r) => r.text) })) {
      setInvestigationExcluded(true);
    }
    if (section !== "REPAIR" || !activeLabor) return;
    const next = uncheckRepairTaskForRemovedLine(activeLabor.tasks, taskQuantities, removed.text, remaining.map((r) => r.text));
    if (next !== taskQuantities) setTaskQuantities(next);
  }

  function applyOverhaulRule(nextQuoteKind: QuoteKind, nextLaborKind: WorkflowKind | null) {
    const labor = repairLabor.find((row) => row.equipmentKind === nextLaborKind);
    if (!labor) return;
    // O/H 면 오버홀 작업이 없을 때만 수량 1 로 넣고(있으면 수량을 건드리지
    // 않는다), 아니면 뺀다. 오버홀 작업이 표시돼 있지 않은 장비면 null — 따라
    // 움직일 줄이 없다. 이름으로 맞히지 않는다(schema/repair-labor.ts 의 is_overhaul).
    const next = applyOverhaulQuantities(labor.tasks, taskQuantities, nextQuoteKind === "OVERHAUL");
    if (next === null) return;

    setTaskQuantities(next);
    // 고른 작업이 바뀌었으니 수리작업 목록도 따라간다(손대지 않았을 때만).
    fillRepairScopeFrom(taskNamesOf(labor, next));
  }

  /**
   * 견적서 종류를 바꾼다 — **종류 select 와 엑셀 자동 채우기의 [엑셀 값으로 바꾸기](견적서 ①b)가
   * 이 함수 하나를 부른다.** 종류를 바꾸면 따라 일어나는 일(오버홀 규칙 · 양식 기본 목록)이 있어,
   * 길이 둘이면 한쪽만 그 일을 빠뜨리는 날이 온다.
   */
  function changeKind(next: QuoteKind) {
    setKind(next);
    // 엑셀 전용이면 줄을 건드리지 않는다 — 접힌 구역에 작업 · 작업 내역이 몰래
    // 생기면 서버가 저장을 거절하고, 사람은 그 줄을 볼 수 없다. 끄면 켤 때 넣어
    // 둔 줄이 그대로 돌아온다.
    if (!isExcelOnly) {
      // O/H 로 바꾸면 오버홀 작업이 자동으로 체크되고, 내자로 바꾸면
      // 풀린다(applyOverhaulRule 머리말).
      applyOverhaulRule(next, laborKind);
      // 양식이 바뀌면 조사·통전 기본 목록도 그 양식 것으로 간다.
      fillScopeFromTemplate(next, laborKind);
    }
  }

  /**
   * 공급처 칸의 값 셋을 한 벌로 — 규칙 함수들이 받고 돌려주는 모양이다
   * (quote-customer-pick.ts 의 `QuoteCustomerPick`).
   */
  const customerPick: QuoteCustomerPick = { customerId, customerNameText, customerCreateNew };

  /**
   * 칸에 내밀 제안 여덟 줄. 🔴 **거르는 일은 브라우저에서 한다** — 고객사는 수십 줄이라
   * 글자마다 서버를 부를 까닭이 없다(부품 고르개가 수백 줄을 같은 방식으로 다룬다).
   */
  const customerSuggestions = useMemo(
    () => quoteCustomerSuggestions(customerNameText, customerOptions),
    [customerNameText, customerOptions]
  );

  /** 칸 아래에 무엇을 보일지 — 화면이 가르지 않고 규칙 함수가 답한다. */
  const customerPickState = quoteCustomerPickState(customerPick);

  /**
   * 규칙이 정한 다음 상태를 칸 셋에 **한 번에** 붓는다 — 공급처를 바꾸는 길이 이 함수
   * 하나다. 셋을 따로 건드리는 자리가 생기면 「이름은 바뀌었는데 연결은 옛 회사를
   * 가리키는」 중간 상태가 만들어진다.
   */
  function applyCustomerPick(next: QuoteCustomerPick) {
    setCustomerId(next.customerId);
    setCustomerNameText(next.customerNameText);
    setCustomerCreateNew(next.customerCreateNew);
  }

  /**
   * 공급처 이름을 바꾼다 — 칸에 치는 것과 [엑셀 값으로 바꾸기](견적서 ①b)가 같은 길이다.
   *
   * 🔴 2026-11-06 부터 **끊기만 하지 않는다.** 전에는 글자를 고치면 무조건
   * `setCustomerId(null)` 이었고(이름과 id 가 서로 다른 곳을 가리키지 않게), 그래서 고객사
   * 마스터와 이어질 길이 인수번호 불러오기 하나뿐이었다. 이제 **정규화해서 정확히 맞으면
   * 다시 붙고**, 맞지 않으면 전처럼 풀린다 — 가르는 자는 전부 quote-customer-pick.ts 에 있다.
   */
  function editCustomerName(value: string) {
    applyCustomerPick(quoteCustomerNameEditPatch(value, customerOptions));
  }

  /**
   * 「새 고객사로 등록: 'X'」를 눌렀다 · 그 곁의 [취소]를 눌렀다.
   *
   * 🔴 **여기서는 아무것도 만들지 않는다** — 켜 두기만 하고, 실제로 마스터에 서는 것은
   * [저장]이 도는 트랜잭션 안이다(mutations/quotes.ts). 그래서 저장하지 않고 나가면
   * 고객사도 생기지 않는다.
   */
  function toggleCustomerCreateNew(on: boolean) {
    applyCustomerPick(quoteCustomerCreateNewPatch(customerPick, on));
  }

  /**
   * 발행일자를 바꾼다 — 날짜 칸에 친 것 · [엑셀 값으로 바꾸기] · 엑셀 자동 채우기가 모두 이 길이고,
   * 셋 다 「손댐」을 켠다(견적서 ①b, 2026-09-16 사용자 결정). 빈 칸처럼 채우는 것은 새 견적서의
   * 손대지 않은 처음 기본값 하나뿐이라, 한 번 채운 뒤 다시 고른 엑셀의 날짜는 제안만 한다.
   */
  function editQuoteDate(value: string) {
    setQuoteDate(value);
    setQuoteDateTouched(true);
  }

  /**
   * 고른 작업의 건명들. 목록 차례를 그대로 따른다 — 문서에 적히는 순서다.
   * 🔴 **수량을 보지 않는다** — 수량은 작업비에만 들어가고 문구는 그대로다.
   */
  function taskNamesOf(labor: RepairLaborKindRow, quantities: RepairTaskQuantities): string[] {
    return selectedRepairTaskNames(labor.tasks, quantities);
  }

  /**
   * 이미 담은 출고 부품과 아직 안 담은 것.
   *
   * 일괄 담기가 이것으로 "몇 종이 남았는지"를 말하고, 목록 쪽은 담긴 줄의 단추를
   * 「담김」으로 바꾼다. **두 번 담기는 것을 막는 것이 요점이다** — 두 번 담기면
   * 같은 부품이 두 줄이 되어 청구가 두 배가 되는데, 화면만 보고는 그게 실수인지
   * (두 줄로 나눠 적으려는) 뜻인지 구별되지 않는다.
   */
  const addedSourceKeys = useMemo(
    () => new Set(items.map((row) => row.sourceKey).filter((key): key is string => key !== null)),
    [items]
  );
  /**
   * 아직 **담을 수 있는** 출고 줄. 🔴 **「안 담은 것」과 「담을 수 있는 것」이 다르다**
   * (2026-10-16) — 고객사 품명이 없거나 재고 마스터에서 못 찾은 줄은 목록에 보이지만
   * 담기지 않는다. 일괄 담기의 수가 그 둘을 섞으면 「3종 전부 담기」를 눌렀는데 한 줄만
   * 들어가고, 사람은 무엇이 빠졌는지 모른 채 다음으로 넘어간다.
   */
  const unaddedUsedParts = useMemo(
    () =>
      (usedParts.status === "ok" ? usedParts.value : []).filter(
        (part) => !addedSourceKeys.has(part.sourceKey)
      ),
    [usedParts, addedSourceKeys]
  );
  const addableUsedParts = useMemo(
    () => unaddedUsedParts.filter((part) => canAddQuoteIntakeLine(part.option)),
    [unaddedUsedParts]
  );
  /** 지금 들고 있는 템플릿. 🔵 못 받아 왔으면 null 이고, 그때 화면은 까닭을 따로 그린다. */
  const ohTemplateValue = ohTemplate.status === "ok" ? ohTemplate.value : null;
  const ohTemplateParts = useMemo(() => ohTemplateValue?.parts ?? [], [ohTemplateValue]);
  /** 아직 안 담은 템플릿 줄 · 그중 담을 수 있는 줄(위 출고 줄과 같은 가름). */
  const unaddedOhTemplateParts = useMemo(
    () => ohTemplateParts.filter((part) => !addedSourceKeys.has(part.sourceKey)),
    [ohTemplateParts, addedSourceKeys]
  );
  const addableOhTemplateParts = useMemo(
    () => unaddedOhTemplateParts.filter((part) => canAddQuoteIntakeLine(part.option)),
    [unaddedOhTemplateParts]
  );
  /**
   * 내자 견적서에서 아직 안 담은 줄(2026-12-04). 🔵 위 둘과 달리 **「담을 수 있는
   * 것」을 따로 세지 않는다** — 담을 수 없는 줄(빈 품명 · 수량 없음)은 도메인이
   * 애초에 목록에 넣지 않으므로 둘이 늘 같은 수다.
   */
  const unaddedCarryoverParts = useMemo(
    () => (domesticCarryover?.parts ?? []).filter((part) => !addedSourceKeys.has(part.sourceKey)),
    [domesticCarryover, addedSourceKeys]
  );

  /**
   * ── 참고 구역 셋을 어떻게 접는가 (2026-12-04 사용자 요청) ──────────────
   * 「기본적으로 접혀 있고, 펼치는 형태로」. 🔴 **판정은 여기서 안 한다** —
   * buildQuoteReferenceFold 가 정하고 이 세 줄은 **지금 무엇을 아는가**만 넘긴다.
   * 그래야 「못 불러온 구역은 펼친다」가 한 자리에만 적힌다.
   *
   * 🔴 담은 수는 **total - 안 담은 수**로 센다. 안 담은 목록은 이미 위에서
   * addedSourceKeys 로 걸러 둔 그 배열이라, 따로 세면 두 수가 어긋나는 날이 온다.
   */
  const ohTemplateFold = useMemo(
    () =>
      buildQuoteReferenceFold({
        title: "O/H 부품 템플릿",
        unit: "종",
        availability:
          ohTemplate.status !== "ok"
            ? { kind: "UNAVAILABLE" }
            : ohTemplateParts.length > 0
              ? {
                  kind: "READY",
                  total: ohTemplateParts.length,
                  added: ohTemplateParts.length - unaddedOhTemplateParts.length,
                }
              : // 🔴 담을 줄이 0 인 까닭을 가른다 — 불러오기가 실패했거나 아직 안
                // 불렀으면 「담을 것 없음」이 거짓말이다(도메인 머리말).
                lookupMissed || repairCaseId === null
                ? { kind: "NOT_LOADED" }
                : { kind: "READY", total: 0, added: 0 },
      }),
    [ohTemplate.status, ohTemplateParts.length, unaddedOhTemplateParts.length, lookupMissed, repairCaseId]
  );
  /**
   * 🔵 이 구역은 담을 줄이 하나라도 있을 때만 그려진다(아래 조건) — 그래서
   * 못 불러온 갈래도 빈 갈래도 없다.
   */
  const carryoverFold = useMemo(
    () =>
      buildQuoteReferenceFold({
        title: "이 건의 내자 견적서에 적은 부품",
        unit: "줄",
        availability: {
          kind: "READY",
          total: domesticCarryover?.parts.length ?? 0,
          added: (domesticCarryover?.parts.length ?? 0) - unaddedCarryoverParts.length,
        },
      }),
    [domesticCarryover, unaddedCarryoverParts.length]
  );
  const usedPartsFold = useMemo(
    () =>
      buildQuoteReferenceFold({
        title: "이 접수 건에 출고된 부품",
        unit: "종",
        availability:
          usedParts.status !== "ok"
            ? { kind: "UNAVAILABLE" }
            : {
                kind: "READY",
                total: usedParts.value.length,
                added: usedParts.value.length - unaddedUsedParts.length,
              },
      }),
    [usedParts, unaddedUsedParts.length]
  );

  async function handleLookup() {
    const intakeNumber = intakeNumberText.trim();
    if (intakeNumber === "") {
      setLookupMessage("인수번호를 입력한 뒤 눌러 주세요.");
      return;
    }
    setIsLookingUp(true);
    setLookupMessage(null);
    try {
      const result = await lookupIntakeForQuoteAction({ intakeNumber });
      if (!result.ok) {
        setLookupMessage(result.message);
        /**
         * 🔴 **오류로 끝나도 조회가 받아 온 두 사본은 함께 비운다** — 아래 「못 찾음」
         * 갈래와 **같은 논리**다(2026-09-22). 출고 부품(usedParts)과 O/H 부품
         * 템플릿(ohTemplate)은 사람이 칠 수 없고 **직전
         * 불러오기가 서버에서 받아 온 것을 담아 둔 사본**이며, 그 사본에는 어느
         * 인수번호의 것인지가 적혀 있지 않다. 인수번호를 고쳐 다시 눌렀는데 조회가
         * 오류로 끝나면, 화면에 남은 두 목록은 **지금 칸에 적힌 번호와 아무 상관이
         * 없는 앞 건의 부품**이 된다. 사본은 받아 온 근거가 없어지면 함께 없어져야
         * 한다 — 비우지 않으면 [담기] 단추가 그대로 살아 있고, 담으면 관계없는
         * 부품이 O/H 템플릿 단가까지 달고 청구 줄로 들어간다.
         *
         * 🔴 **사람이 칠 수 있는 칸은 하나도 건드리지 않는다**(아래 갈래와 같다) —
         * 고객사명 · 모델명 · L/N · S/N · 신고증상 · 품명 · 종류 · 부품 줄 · 작업
         * 내역. 조회가 오류로 끝났다고 손으로 다듬어 둔 값을 지우면 안 된다.
         */
        setUsedParts(NO_USED_PARTS);
        setOhTemplate(NO_OH_TEMPLATE);
        setLookupMissed(true);
        return;
      }
      if (!result.found) {
        // 오류가 아니다 — 아직 접수 전인 건으로 먼저 견적을 내는 일이 있다.
        setLookupMessage(`${intakeNumber} 로 접수된 건을 찾지 못했습니다. 아래 칸을 직접 입력해 주세요.`);
        /**
         * 🔴 **비우는 것은 조회가 받아 온 두 목록뿐이다.** 고객사명 · 모델명 · L/N ·
         * S/N · 신고증상 · 품명 · 종류 · 부품 줄 · 작업 내역처럼 **사람이 칠 수 있는
         * 칸은 하나도 건드리지 않는다** — 못 찾았다고 손으로 다듬어 둔 값을 지우면 안 된다.
         *
         * 아래 두 값의 성격이 그 칸들과 다르다. 출고 부품(usedParts)과 O/H 부품
         * 템플릿(ohTemplate)은 사람이 칠 수 없고, **직전
         * 불러오기가 서버에서 받아 온 것을 그대로 담아 둔 사본**이다. 그리고 그 사본에는
         * 어느 인수번호의 것인지가 적혀 있지 않다. 그래서 인수번호를 고쳐 다시 불러
         * 「못 찾음」이 되면, 화면에 남은 두 목록은 **지금 칸에 적힌 인수번호와 아무
         * 상관이 없는 앞 건의 부품**이 된다. 사본은 받아 온 근거가 없어지면 함께
         * 없어져야 한다.
         *
         * 🔴 **O/H 쪽을 비우지 않으면 청구 금액이 틀린다**(2026-09-22 실사용 결함).
         * 출고 부품 구역은 줄이 있을 때만 그려서 비우면 화면에서 사라지지만, O/H
         * 구역은 `kind === "OVERHAUL"` 이기만 하면 값과 무관하게 그려진다 — 비우지
         * 않으면 앞 건 기종의 부품 줄과 [담기] 단추가 그대로 살아 있고, 그것을 담으면
         * 관계없는 부품이 **O/H 견적가까지 달고** 청구 줄로 들어간다. 비워야 그 자리에
         * 안내 문구만 남는다.
         */
        setUsedParts(NO_USED_PARTS);
        setOhTemplate(NO_OH_TEMPLATE);
        /**
         * 비운 까닭을 남긴다. 이것이 없으면 O/H 구역의 빈 상태 문구가 **「이 모델에
         * O/H 부품 템플릿이 이어져 있지 않습니다」**를 띄운다 — 사실은 인수번호를
         * 못 찾은 것인데 사람을 재고 관리 화면으로 보내는 거짓 안내다(2026-09-22).
         * `repairCaseId` 는 사람이 칠 수 있는 칸이라 일부러 안 비우므로 그 값으로는
         * 갈라낼 수 없다.
         */
        setLookupMissed(true);
        return;
      }

      const found = result.found;
      setRepairCaseId(found.repairCaseId);
      /**
       * 🔴 **접수 건이 가리키는 고객사를 그대로 받는다 — 이 길이 이긴다**(2026-11-06).
       * 공급처 칸이 고르개가 된 뒤에도 여기는 **고를 수 있는 목록을 보지 않는다**: 그
       * 목록에는 휴지통에 든 고객사가 없어서, 이름으로 되짚으면 지워진 고객사에 걸린
       * 옛 접수 건의 연결이 조용히 풀린다. 이름은 받아 온 것이 있을 때만 바꾸는 것도
       * 지금까지 그대로다(규칙은 quote-customer-pick.ts 의 quoteCustomerIntakePatch).
       */
      const intakeCustomer = quoteCustomerIntakePatch({
        customerId: found.customerId,
        customerName: found.customerName,
      });
      setCustomerId(intakeCustomer.customerId);
      setCustomerCreateNew(intakeCustomer.customerCreateNew);
      // 🔵 **지금 칸에 적힌 값**을 넘겨받아 접는다(함수꼴 setState) — 불러오기를 누른
      //    뒤 대답이 오기까지 사람이 칸을 고칠 수 있고, 그 사이의 글자를 옛 값으로
      //    되돌리면 안 된다.
      setCustomerNameText((current) => intakeCustomer.customerNameText ?? current);
      setModelNameText(found.modelName ?? "");
      setLotNumberText(found.lotNumber ?? "");
      setSerialNumberText(found.serialNumber ?? "");
      setFaultDescriptionText(found.faultDescription ?? "");

      // 품명은 **비어 있을 때만** 지어 준다. 인수번호를 고쳐 다시 불러올
      // 때마다 손으로 다듬어 둔 품명이 사라지면 안 된다 — 다시 짓고 싶으면
      // 품명 칸 아래의 단추를 누른다.
      if (subject.trim() === "") {
        setSubject(
          buildQuoteSubject({
            modelName: found.modelName,
            lotNumber: found.lotNumber,
            serialNumber: found.serialNumber,
            kind,
          })
        );
      }
      setUsedParts(found.usedParts);
      setOhTemplate(found.ohTemplate);
      // 🔵 2026-12-04 — 이 건의 내자 견적서에서 물려받을 줄. O/H 견적서에서만
      //    구역이 뜨지만 **받아 두는 것은 종류와 무관**하다 — 사람이 종류를
      //    O/H 로 바꾸는 순간 구역이 서야 하고, 그때 다시 불러오게 하면
      //    「불러왔는데 안 뜬다」가 된다.
      setDomesticCarryover(found.domesticCarryover);
      // 받아 온 근거가 다시 생겼다 — 앞서 못 찾아 세워 둔 깃발을 내린다. 안 내리면
      // 이번엔 제대로 찾았는데도 「인수번호를 불러오지 못했다」는 문구가 남는다.
      setLookupMissed(false);
      // 🔴 「못 받아 왔다」를 「없다」로 적지 않는다 — 규칙은 lookupResultMessage 한 곳이다.
      setLookupMessage(lookupResultMessage(found.usedParts, found.ohTemplate));
    } finally {
      setIsLookingUp(false);
    }
  }

  /**
   * 🔴 수리 건의 「견적서」 탭에서 들어왔으면 **「불러오기」를 한 번 대신 눌러
   * 준다.** 방금 그 건에서 눌러 왔는데 인수번호를 손으로 다시 적게 하지 않으려는
   * 것이고, 무엇보다 **`repairCaseId` 가 채워지는 곳이 여기 하나이기 때문**이다 —
   * 그 값이 비면 저장된 견적서가 그 건의 탭에서 영영 보이지 않는다.
   *
   * 값을 서버에서 미리 받아 칸에 꽂지 않는 것이 요점이다. 그러면 폼을 채우는
   * 길이 둘이 되고, 두 입구가 서로 다른 값을 채우기 시작한다(그 차이는 한참 뒤에
   * 금액으로 드러난다). 여기서는 **사람이 누르는 것과 똑같은 길**을 탄다.
   *
   * 새로 만들 때만, 그리고 한 번만 돈다. 고치기(quote !== null)에는 이미 저장된
   * 값이 있어서 불러오기가 그것을 덮어쓰면 안 된다.
   */
  const didAutoLookup = useRef(false);
  useEffect(() => {
    if (quote !== null) return;
    if ((initialIntakeNumber ?? "").trim() === "") return;
    /**
     * 효과 **본문에서 곧바로** 부르지 않는다. 불러오기는 첫 줄부터 상태를
     * 건드려서(`setIsLookingUp(true)`) 그리자마자 렌더가 연쇄한다
     * (react-hooks/set-state-in-effect). 한 틱 미루면 첫 그림은 그대로 나오고,
     * 불러오기는 그 뒤에 시작된다 — 사람 눈에는 차이가 없다.
     *
     * 깃발을 **타이머 안에서** 세운다. 개발 모드의 StrictMode 는 효과를 두 번
     * 도는데, 바깥에서 세우면 첫 번째가 깃발만 세우고 정리(cleanup)에 지워져
     * 불러오기가 아예 안 도는 상태가 된다.
     */
    const timer = setTimeout(() => {
      if (didAutoLookup.current) return;
      didAutoLookup.current = true;
      /**
       * 🔴 끝나면 **기준선을 다시 뜬다**(2026-11-01 — 위 baselineToken). 여기서 채워진
       * 고객사 · 모델명 · L/N · S/N · 신고증상은 **사람이 친 글이 아니다.** 안 올리면
       * 수리 건에서 견적서를 열자마자 「저장되지 않는 내용이 있습니다」가 뜬다.
       *
       * `finally` 인 것은 실패해도 올려야 하기 때문이다 — 못 불러왔으면 칸은
       * 그대로이므로 기준선을 다시 떠도 값은 같고, 던져서 건너뛰면 그다음부터
       * 영영 「고침 있음」으로 남는다.
       */
      void handleLookup().finally(() => setBaselineToken((token) => token + 1));
    }, 0);
    return () => clearTimeout(timer);
    // handleLookup 은 매 렌더 새로 만들어진다 — 넣으면 무한히 다시 불러온다.
    // 위 깃발이 "처음 한 번"을 보장한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote, initialIntakeNumber]);

  /**
   * ============================================================================
   * [새 견적서] 팝업이 건네준 수기 견적서 엑셀 (견적서 ⑤b)
   * ============================================================================
   * 팝업에서 엑셀 전용을 켜고 엑셀을 올린 뒤 [만들기]를 누르면, 파일은 주소에 실리지 못하므로
   * 작은 상자로 건너온다(new-quote-excel-handoff.ts). 여기서 꺼내 **사람이 「수기 견적서
   * 엑셀」 칸에 파일을 고른 것과 똑같은 길**(attachments.pickFile)에 태운다 — 붙이기도 읽기도
   * 그 한 길이 한다. 팝업이 골라 둔 시트 차례는 위 handoffSheetIndex 가 첫 읽기에 실어 준다.
   *
   * 🔴 **비어 있는 것이 보통이다.** 새로고침 · 주소 직접 입력 · 뒤로가기로 들어오면 상자는
   * 비어 있고, 그때 이 폼은 지금까지와 완전히 같다 — 사람이 칸에 직접 붙이면 된다.
   * 🔴 상자는 꺼내는 순간 비워지므로(take), 그 주소를 다시 열어도 엉뚱한 파일이 붙지 않는다.
   *
   * 효과 본문에서 곧바로 부르지 않고 한 틱 미루는 까닭 · 깃발을 타이머 안에서 세우는 까닭은
   * 바로 위 자동 불러오기와 같다(그 머리말). 고치기(quote !== null)에는 상자를 건드리지 않는다.
   * ============================================================================
   */
  const didTakeExcelHandoff = useRef(false);
  useEffect(() => {
    if (quote !== null) return;
    const timer = setTimeout(() => {
      if (didTakeExcelHandoff.current) return;
      didTakeExcelHandoff.current = true;
      const handoff = takeNewQuoteExcelHandoff();
      if (handoff === null) return;
      handoffSheetIndex.current = handoff.sheetIndex ?? undefined;
      attachments.pickFile("QUOTE_EXCEL", handoff.file);
    }, 0);
    return () => clearTimeout(timer);
    // attachments 는 매 렌더 새로 만들어진다 — 넣으면 매번 다시 돈다(위 깃발이 한 번을 보장하지만
    // 타이머를 세웠다 지우기를 되풀이한다). 첫 그림의 것으로 충분하다 — 그때가 상자를 꺼낼 때다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote]);

  /**
   * ============================================================================
   * 발행번호 칸에 다음 번호를 미리 적어 둔다 (2026-10-06)
   * ============================================================================
   * 🔴 **새 견적서에서만, 한 번만** 묻는다(GET /api/quotes/next-number — quote-next-number.ts).
   * 고치기(quote !== null)에는 **묻지 않는다** — 그 장에는 이미 번호가 있다.
   *
   * 🔴 **빈 칸일 때만 채운다.** 넣는 길이 `setQuoteNumber((current) => …)` 인 것이 요점이다 —
   * 받아 오는 사이에 사람이 치기 시작했으면 그 값이 `current` 로 들어와 **그대로 남는다**
   * (fillQuoteNumberIfEmpty). 효과가 시작될 때의 값으로 재면 그 글자를 덮는다.
   *
   * 🔴 **못 받으면 아무 일도 없다.** 공유폴더 설정이 없거나 · 느리거나 · 권한이 없거나 ·
   * 네트워크가 끊기면 null 이 오고, 칸은 지금까지처럼 빈 칸이다. **오류 상자를 띄우지 않는다** —
   * 번호를 못 받은 것은 사람이 할 일을 막지 않는다(손으로 적으면 된다).
   *
   * 🔴 번호 칸은 **여전히 자유 입력**이다 — 받은 값으로 칸을 잠그지 않고, 저장할 때 이 값과
   * 견주지도 않는다(승인된 결정 — lib/storage/quote-number-suggestion.ts 머리말).
   *
   * 효과 본문에서 곧바로 부르지 않고 한 틱 미루는 까닭 · 깃발을 타이머 안에서 세우는 까닭은
   * 위 두 효과와 같다(자동 불러오기의 머리말).
   * ============================================================================
   */
  const didAskNextQuoteNumber = useRef(false);
  useEffect(() => {
    if (quote !== null) return;
    const timer = setTimeout(() => {
      if (didAskNextQuoteNumber.current) return;
      didAskNextQuoteNumber.current = true;
      void (async () => {
        const suggested = await fetchSuggestedQuoteNumber();
        if (suggested === null) return;
        // 🔵 2026-12-04 — 받아 **두기만** 한다. 칸에 넣는 일은 아래 한 곳이 한다
        //    (제안이 둘로 갈려, 넣는 자리가 둘이면 서로 덮는다).
        setSharedFolderQuoteNumber(suggested);
      })();
    }, 0);
    return () => clearTimeout(timer);
  }, [quote]);

  /**
   * ============================================================================
   * 지금 이 폼이 **제안하는** 발행번호 하나 (2026-12-04)
   * ============================================================================
   * 🔴 O/H 견적서는 **그 건의 내자 견적서 번호에 `-1`** 이다(사용자 요청). 공유폴더의
   * 다음 번호보다 **이쪽이 앞선다** — 같은 접수 건의 짝이라는 사실이 「다음 빈 번호」보다
   * 구체적이고, 실제로 쓰이던 번호가 그 모양이다(overhaulQuoteNumberFrom 의 실측).
   *
   * 🔴 번호를 **부품과 같은 장**에서 가져온다(domesticCarryover) — 둘이 다른 장에서 오면
   * 「2026-999 의 부품을 담은 2026-102-1 번 견적서」가 만들어진다.
   *
   * 고치기(quote !== null)에는 제안하지 않는다 — 그 장에는 이미 번호가 있다.
   * ============================================================================
   */
  const desiredQuoteNumberSuggestion = useMemo<QuoteNumberSuggestion | null>(() => {
    if (quote !== null) return null;
    if (kind === "OVERHAUL" && domesticCarryover !== null) {
      const fromDomestic = overhaulQuoteNumberFrom(domesticCarryover.quoteNumber);
      if (fromDomestic !== null) return { value: fromDomestic, source: "DOMESTIC_QUOTE" };
    }
    return sharedFolderQuoteNumber === null
      ? null
      : { value: sharedFolderQuoteNumber, source: "SHARED_FOLDER" };
  }, [quote, kind, domesticCarryover, sharedFolderQuoteNumber]);

  /**
   * 제안이 **바뀌면** 칸에 넣는다 — 넣을지 말지는 순수 함수가 가른다
   * (applyQuoteNumberSuggestion: 빈 칸이거나 기계가 넣어 둔 값일 때만).
   *
   * 🔴 `quoteNumber` 를 의존성에 둔다. 사람이 칠 때마다 이 효과가 돌지만 맨 위 두 줄에서
   * 곧바로 돌아 나간다 — 이미 그 제안을 넣어 둔 뒤이기 때문이다. 빼면 효과가 **옛 값**으로
   * 재서, 기다리는 사이에 친 글자를 덮는다(이 파일의 다른 비동기 효과들과 같은 사정).
   */
  useEffect(() => {
    const desired = desiredQuoteNumberSuggestion;
    if (desired === null) return;
    if (quoteNumberSuggestion !== null && quoteNumberSuggestion.value === desired.value) return;
    const next = applyQuoteNumberSuggestion({
      current: quoteNumber,
      previous: quoteNumberSuggestion?.value ?? null,
      next: desired.value,
    });
    /**
     * 🔴 한 틱 미뤄서 넣는다 — 이 파일의 다른 효과들과 같은 수법이다(위 자동 불러오기의
     * 머리말). 효과 본문에서 곧바로 setState 를 부르면 그리는 중에 다시 그리게 된다.
     *
     * 🔵 그 한 틱 사이에 사람이 치면 `quoteNumber` 가 바뀌어 이 효과가 **다시 돌고**,
     * 아래 cleanup 이 지금 세운 타이머를 지운다 — 그래서 친 글자를 덮지 않는다.
     */
    const timer = setTimeout(() => {
      // 🔵 곁말이 **지금 뜬 값의 출처**를 말해야 하므로, 칸에 안 들어갔더라도 제안은 적어
      //    둔다. 곁말은 칸의 값이 제안과 같을 때만 뜨므로(아래 필드) 거짓말이 되지 않는다.
      setQuoteNumberSuggestion(desired);
      if (next === quoteNumber) return;
      setQuoteNumber(next);
      // 🔴 번호를 **기계가** 적어 넣었다 — 사람이 친 글이 아니므로 기준선을 다시 뜬다
      //    (위 baselineToken). 안 올리면 빈 폼을 열자마자 나갈 때 창이 뜬다.
      //    🔴 **값이 실제로 바뀐 때만** 올린다 — 안 바뀌었는데 올리면 사람이 쳐 둔
      //    글이 「고친 적 없음」으로 둔갑해 나갈 때 창이 안 뜬다.
      setBaselineToken((token) => token + 1);
    }, 0);
    return () => clearTimeout(timer);
  }, [desiredQuoteNumberSuggestion, quoteNumberSuggestion, quoteNumber]);

  /**
   * 출고 부품을 부품 줄에 담는다. 하나든 여럿이든 이 함수 하나를 쓴다 —
   * 일괄 담기가 하나씩 담기를 여러 번 부르면 setItems 가 여러 번 돌아 "빈 첫 줄"
   * 처리가 중간 상태에 걸린다.
   */
  function addUsedParts(list: readonly QuoteUsedPart[]) {
    /* 🔴 **여기서도 거른다.** 단추를 안 그리는 것은 편의이고, 빈 이름이 줄에 들어가지
       않게 하는 울타리는 이 한 줄이다(고르개가 `disabled` 와 `if (pickable)` 를 둘 다
       두는 그 까닭). */
    const rows = list.flatMap((part) =>
      canAddQuoteIntakeLine(part.option) ? [usedPartToItem(part, part.option)] : []
    );
    if (rows.length === 0) return;
    setItems((prev) => {
      // 빈 첫 줄이 남아 있으면 그 자리를 쓴다 — 담을 때마다 빈 줄이 밀려
      // 내려가면 저장할 때 "품명을 입력해 주세요"가 뜬다.
      const next = prev.filter(
        (row) => !(row.partNameText.trim() === "" && row.unitPrice.trim() === "")
      );
      return [...next, ...rows];
    });
  }

  /**
   * O/H 템플릿의 부품을 담는다. 출고 줄과 **다른 함수인 것이 요점이다** —
   * 단가가 오는 곳도(O/H 견적가) 양식에서 갈 자리도(`2) OH 부품 비용`) 다르다.
   */
  function addOhTemplateParts(list: readonly QuoteOhTemplatePart[]) {
    const rows = list.flatMap((part) =>
      canAddQuoteIntakeLine(part.option) ? [ohTemplatePartToItem(part, part.option)] : []
    );
    if (rows.length === 0) return;
    setItems((prev) => {
      const next = prev.filter(
        (row) => !(row.partNameText.trim() === "" && row.unitPrice.trim() === "")
      );
      return [...next, ...rows];
    });
  }

  /**
   * 내자 견적서에서 물려받은 부품을 담는다(2026-12-04). 위 둘과 **다른 함수인
   * 것이 요점**은 같다 — 값이 오는 곳이 재고 마스터가 아니라 **이미 쓴 견적서**다.
   *
   * 🔵 담을 수 있는가를 여기서 따로 가르지 않는다. 위 둘은 고객사 품명이 없는 줄을
   * 막아야 해서 `canAddQuoteIntakeLine` 을 거치는데, 이 목록은 **이미 품명이 적힌
   * 줄만** 들어 있다(도메인이 빈 품명·수량 없는 줄을 두고 온다).
   */
  function addDomesticCarryoverParts(list: readonly QuoteDomesticCarryoverPart[]) {
    const rows = list.map(domesticCarryoverPartToItem);
    if (rows.length === 0) return;
    setItems((prev) => {
      const next = prev.filter(
        (row) => !(row.partNameText.trim() === "" && row.unitPrice.trim() === "")
      );
      return [...next, ...rows];
    });
  }

  function updateItem(key: string, patch: Partial<ItemRow>) {
    setItems((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function removeItem(key: string) {
    setItems((prev) => (prev.length === 1 ? [emptyItem()] : prev.filter((row) => row.key !== key)));
  }

  /**
   * ============================================================================
   * 🔴 줄 수의 상한 — 케이블은 아홉 줄이고, 넘으면 **문서가 만들어지지 않는다**
   * ============================================================================
   * 케이블 양식은 품목 자리가 아홉이고 줄을 늘리지 않는다. 열째 줄을 넣으면 채우개가
   * 자르지 않고 **던진다**(xlsx/cable-quote-template.ts 의 CABLE_QUOTE_MAX_LINES).
   * 그래서 저장에 딸린 엑셀 만들기에서 실패하는 대신 **여기서 막는다.**
   *
   * **설명 줄도 한 자리를 먹는다** — 그래서 종류를 가리지 않고 `items.length` 를 센다.
   * 내자 · OH 는 지금까지와 같은 상한(MAX_QUOTE_ITEMS = 50)이다.
   * ============================================================================
   */
  const maxItemLines = isCable ? cableMaxLines : MAX_QUOTE_ITEMS;
  const itemLinesFull = items.length >= maxItemLines;

  /** 줄 하나를 표 끝에 더한다. 🔴 단추를 잠그는 것과 **별개로** 여기서도 막는다. */
  function addItemRow(row: ItemRow) {
    setItems((prev) => (prev.length >= maxItemLines ? prev : [...prev, row]));
  }

  /**
   * ============================================================================
   * 설명 줄은 **언제나 맨 위**에 들어간다 (2026-09-17 사용자 요청)
   * ============================================================================
   * 설명 줄은 밑에 오는 품목 묶음의 **머리글**이다(`* 20kW RFG 부속케이블 Parts 3종`) —
   * 미리보기도 완성된 문서도 그렇게 읽는다. 그런데 표 끝에 붙이면 방금 적은 품목
   * **밑으로** 들어가, 누를 때마다 사람이 줄을 손으로 끌어 올려야 한다.
   *
   * 처음에는 마지막 품목 줄을 찾아 그 위에 끼웠는데, 사람이 바란 규칙은 그보다 단순했다 —
   * 「설명줄은 무조건 제일 위에 떠야 해」. 그래서 품목을 찾지 않고 **언제나 0번 자리**에
   * 넣는다. 품목 줄이 있든 없든, 설명 줄만 여럿 적어 두든 같은 규칙이다(나중에 더한
   * 설명 줄이 위로 온다).
   *
   * 🔴 **[+ 품목 추가]는 그대로 끝에 붙인다**(addItemRow) — 품목은 적는 차례가 곧 문서의
   *    차례라, 끼워 넣으면 방금 적은 것이 어디로 갔는지 알 수 없다.
   * 🔴 상한은 addItemRow 와 **같은 규칙**이다 — 단추를 잠그는 것과 별개로 여기서도 막는다.
   *    앞에 붙이는 길만 상한을 안 보면 아홉 줄 양식에 열째 줄이 들어가 채우개가 던진다.
   * ============================================================================
   */
  function addNoteRowAtTop(row: ItemRow) {
    setItems((prev) => {
      if (prev.length >= maxItemLines) return prev;
      return [row, ...prev];
    });
  }

  /** 줄마다 「제 종류 안에서 몇 번째인가」 — 자리표시 · 이름표가 쓰는 번호다(lineOrdinalsOf). */
  const lineOrdinals = lineOrdinalsOf(items);

  /**
   * 엑셀 전용 장에 있으면 안 되는 줄의 수 — 서버 규칙이 세는 그대로다(저장이 거르는 빈
   * 줄은 세지 않는다). 하나라도 있으면 켜기 전에 묻는다.
   */
  const excelOnlyLineCounts = countQuoteLinesForExcelOnly({
    items,
    workScopeTexts: QUOTE_WORK_SCOPE_SECTIONS.flatMap((section) => scopeLines[section].map((row) => row.text)),
    repairTaskCount: selectedTasks.length,
  });

  function applyExcelOnlyLines(lines: ExcelOnlyLines) {
    setItems(lines.items);
    setScopeLines(lines.scopeLines);
    setScopeTouched(lines.scopeTouched);
    setTaskQuantities(lines.taskQuantities);
  }

  /**
   * 엑셀 전용 스위치. 판정은 planExcelOnlyToggle(quote-attachment-files.ts) 한 곳이다 —
   * 줄이 있는 채로 켜려 하면 먼저 묻고(`confirmedClear` 가 거짓), 켜면 줄을 넣어 두고
   * 비우며, 끄면 넣어 둔 줄을 그대로 돌려놓는다.
   *
   * 🔴 줄을 **조용히 버리지 않는다.** 서버가 줄이 있는 엑셀 전용 장을 거절하는 까닭(되돌렸을
   * 때 무엇을 적었는지 되찾을 길이 없다)과 같은 판단이라, 비우는 것은 사람이 고른 뒤이고
   * 저장 전에는 끄는 것으로 되돌릴 수 있다.
   */
  function toggleExcelOnly(turnOn: boolean, confirmedClear = false) {
    const plan = planExcelOnlyToggle<ExcelOnlyLines>({
      turnOn,
      confirmedClear,
      counts: excelOnlyLineCounts,
      current: { items, scopeLines, scopeTouched, taskQuantities },
      cleared: clearedExcelOnlyLines(),
      stash: excelOnlyStash,
    });
    if (plan.kind === "ASK_TO_CLEAR") {
      setClearLinesAsk(plan.counts);
      return;
    }
    setClearLinesAsk(null);
    if (plan.lines) applyExcelOnlyLines(plan.lines);
    setExcelOnlyStash(plan.stash);
    setIsExcelOnly(plan.isExcelOnly);
    // 엑셀 전용을 끄면 엑셀 읽기는 할 일이 없다 — 읽는 중이면 그 결과를 버리고 알림을 걷는다(견적서 ①b).
    if (!plan.isExcelOnly) {
      excelReader.cancel();
      setExcelAutofill(null);
    }
  }

  /**
   * 「수기 견적서 엑셀」 칸에 파일을 고른 순간(견적서 ①b — 훅의 onExcelPicked). 붙이기는 훅이 이미
   * 시작했다. 🔴 엑셀 전용 장만 읽는다 — 일반 견적서의 엑셀 칸은 앱이 만든 파일이 들어가는 칸이라
   * 읽을 까닭이 없다(B1b).
   */
  function handleExcelPicked(file: File) {
    if (!isExcelOnly) return;
    void readPickedExcel(file);
  }

  /**
   * 고른 엑셀을 읽어 칸을 채운다. 규칙은 quote-excel-autofill.ts 의 planQuoteExcelAutofill 한 곳이다 —
   * **빈 칸만 채우고**, 이미 적힌 칸이 다르면 덮지 않는다(그 목록은 그릴 때 excelConflicts 가 뽑는다).
   * 🔴 예외는 **엑셀 전용 장의 공급가액** 하나다 — 적혀 있어도 엑셀 값으로 바꾼다(plan.overwrites).
   * 그 장에서는 붙인 엑셀이 곧 견적서라 금액이 나올 곳이 그 칸뿐이기 때문이다(2026-12-11 사용자 요청).
   *
   * 🔴 두 번 고르면 마지막 파일의 결과만 쓴다 — 늦게 온 옛 결과는 읽개가 null 로 돌려주고, 칸을
   * 건드리기 전에 버린다. 🔴 견주는 값은 고른 때가 아니라 **마지막으로 그린** 폼 값이다
   * (latestExcelFormValues) — 읽는 사이 사람이 적은 값을 빈 칸으로 보고 덮지 않게.
   * 읽기가 실패해도 파일은 그대로 붙어 있다(붙이기는 훅이 따로 한다).
   */
  async function readPickedExcel(file: File) {
    setExcelAutofill({ status: "reading" });
    // [새 견적서] 팝업이 골라 둔 시트 — **한 번 쓰고 비운다**(위 handoffSheetIndex).
    const sheetIndex = handoffSheetIndex.current;
    handoffSheetIndex.current = undefined;
    const first = await excelReader.read(file, { sheetIndex });
    if (first === null) return;
    // 🔴 그 장의 **종류에 맞는 탭**으로 맞춰 읽는다(아래 readQuoteKindSheet).
    const result = first.ok ? await readQuoteKindSheet(file, first) : first;
    if (result === null) return;
    if (!result.ok) {
      setExcelAutofill({ status: "failed", reason: result.reason, code: result.code });
      return;
    }
    const plan = planQuoteExcelAutofill(latestExcelFormValues.current, result.fields, { isExcelOnly });
    for (const change of plan.fills) applyExcelValue(change);
    // 🔴 엑셀 전용의 공급가액만 — 적혀 있어도 엑셀 값으로 바꾼다. 빈 칸 채우기와 **같은 길**을 탄다.
    for (const change of plan.overwrites) applyExcelValue(change);
    setExcelAutofill({
      status: "read",
      fields: result.fields,
      sheets: result.sheets,
      sheetIndex: result.sheetIndex,
      filled: plan.fills.map((change) => change.field),
      overwritten: plan.overwrites.map((change) => change.field),
      readCount: plan.fills.length + plan.overwrites.length + plan.conflicts.length + plan.unchanged.length,
      warnings: result.warnings,
    });
  }

  /**
   * ==========================================================================
   * 🔴 **그 장의 종류에 맞는 탭으로 맞춰 읽는다** (2026-12-13)
   * ==========================================================================
   * 수기 엑셀 한 장에 내자 · OH 두 견적서가 들어 있다. [새 견적서] 팝업으로 들어온 첫 읽기는
   * 팝업이 골라 둔 탭 차례를 싣고 오지만(위 handoffSheetIndex), **저장된 견적서를 열어 칸에
   * 직접 붙이는 길**에는 그 값이 없어 통로가 혼자 골랐다 — 대개 그 파일의 **활성 탭**이다.
   *
   * 🔴 그런데 저장하면 그 엑셀은 **그 장의 종류에 맞는 탭**을 활성으로 세워 폴더에 꽂히고
   * (server/services/quote-issue.ts 의 withQuoteKindSheetActive), 도우미는 활성 탭 하나만
   * PDF 로 낸다. 그래서 **사람이 보는 금액과 고객이 받는 금액이 갈렸다** — 내자 장에 활성 탭이
   * OH 인 파일을 붙이면 폼에는 OH 금액이 들어오고 PDF 는 내자 장이 나갔다. 화면 어디에도 그
   * 차이가 보이지 않았다(2026-12-13 에 메운 틈).
   *
   * ── 어떻게 ──────────────────────────────────────────────────────────────
   * 통로는 **읽어 봐야** 그 파일에 어떤 시트가 들었는지 알려 준다(`sheets`). 그래서 차례가
   * 두 번이다: ① 한 번 읽어 목록을 받고 → ② 그 목록에서 **종류로 고른 탭**이 ①이 읽은 탭과
   * 다를 때만 **그 탭으로 다시 읽는다.** 🔵 같은 탭이면 다시 읽지 않는다 — 팝업에서 넘어온
   * 길은 이미 그 탭이라 **요청 수가 한 글자도 늘지 않는다.**
   *
   * ── 손대지 않는 자리 둘 ─────────────────────────────────────────────────
   *  · **그 종류의 탭이 없다**(매쳐만 든 파일 · 케이블 · 알아보지 못한 파일) — null 이다.
   *    그때는 지금까지처럼 **통로가 혼자 고른** 결과를 그대로 쓴다. 🔴 짐작해서 딴 탭을
   *    고르지 않는다 — 서버도 그때는 활성 탭을 세우지 않으므로 둘이 같은 태도가 된다.
   *  · **탭이 하나뿐인 파일** — 그 한 장이 곧 ①이 읽은 탭이라 차례가 같아 다시 읽지 않는다.
   *
   * 🔴 다시 읽기가 실패하면(연결이 끊겼다 등) **그 실패를 그대로 보인다** — ①의 값으로
   * 물러나지 않는다. 틀린 탭의 금액을 말없이 폼에 넣는 것보다 「읽지 못했습니다」가 낫다.
   * 🔵 기다리는 사이 다른 파일을 골랐으면 읽개가 null 을 돌려주고 부르는 쪽이 버린다
   * (「마지막에 고른 파일만」 — quote-excel-parse.ts).
   * ==========================================================================
   */
  async function readQuoteKindSheet(
    file: File,
    first: Extract<QuoteExcelParseResult, { ok: true }>
  ): Promise<QuoteExcelParseResult | null> {
    // 🔴 고른 때가 아니라 **마지막으로 그린** 종류다 — 읽는 사이 종류를 바꿨으면 그쪽이 맞다
    //    (칸 값을 견줄 때 latestExcelFormValues 를 쓰는 것과 같은 까닭).
    const index = quoteExcelSheetIndexForKind(first.sheets, latestExcelFormValues.current.kind);
    if (index === null || index === first.sheetIndex) return first;
    return excelReader.read(file, { sheetIndex: index });
  }

  /**
   * 엑셀 값 하나를 폼 칸에 넣는다 — 빈 칸 채우기와 [엑셀 값으로 바꾸기]가 이 함수 하나를 부른다
   * (견적서 ①b). 🔴 종류는 select 와 같은 changeKind, 공급처는 칸에 치는 것과 같은 editCustomerName
   * 을 탄다. `Record` 라 채울 칸이 하나 늘면 컴파일러가 여기를 짚는다.
   */
  function applyExcelValue(change: QuoteExcelFieldChange) {
    const setters: Record<QuoteExcelAutofillField, (value: string) => void> = {
      kind: (value) => {
        const next = QUOTE_KINDS.find((candidate) => candidate === value);
        if (next) changeKind(next);
      },
      quoteNumber: setQuoteNumber,
      // 채운 날짜 · 바꾼 날짜도 손댐이다 — 다시 고른 엑셀의 날짜는 제안만 한다(2026-09-16 사용자 결정).
      quoteDate: editQuoteDate,
      customerNameText: editCustomerName,
      subject: setSubject,
      modelNameText: setModelNameText,
      lotNumberText: setLotNumberText,
      serialNumberText: setSerialNumberText,
      validity: setValidity,
      delivery: setDelivery,
      payment: setPayment,
      manualSupplyAmount: setManualSupplyAmount,
    };
    setters[change.field](change.excelValue);
  }

  /**
   * 저장에 실어 보낼 값 한 벌.
   *
   * 🔴 **돌려주는 타입을 못 박아 두었다**(2026-11-01 — `QuoteComparableFields`). 저장
   * 말고 한 군데가 더 이 값을 쓰기 때문이다: 「저장 안 된 고침이 있는가」를 재는 자리가
   * **바로 이 모양**을 견준다(domain/quote-form-changed.ts). 칸을 하나 더하면 그쪽
   * 타입에 없는 칸이라 **여기서 tsc 가 막고**, 타입에 더하면 견주는 칸 목록이 또 막는다 —
   * 새 칸이 조용히 비교에서 빠져 「고쳤는데 묻지도 않고 나가는」 일이 없게 하는 이음새다.
   */
  function collectFields(): QuoteComparableFields {
    return {
      quoteNumber,
      kind,
      quoteDate,
      repairCaseId,
      intakeNumberText,
      /**
       * 🔴 공급처 셋은 **규칙이 한 벌로 내준다**(quote-customer-pick.ts 의
       * `quoteCustomerSaveFields`) — 여기서 손으로 풀어 적지 않는다. 특히
       * `newCustomerName` 은 **「새 고객사로 등록」을 눌러 둔 장에만** 실린다:
       * 글자를 칠 때마다 실리면 저장 한 번에 오타가 고객사 마스터로 들어간다.
       */
      ...quoteCustomerSaveFields(customerPick),
      modelNameText,
      lotNumberText,
      serialNumberText,
      faultDescriptionText,
      subject,
      validity,
      delivery,
      payment,
      /**
       * 특이사항은 **케이블 견적서에서만** 보낸다 — 다른 두 양식에는 이 항목이 없어
       * 적힐 자리가 없다. 칸의 글자는 지우지 않으므로(위 remarks) 종류를 되돌리면
       * 그대로 돌아온다. 공급가액이 엑셀 전용일 때만 실리는 것과 같은 규칙이다.
       */
      remarks: isCable ? remarks : null,
      /**
       * ────────────────────────────────────────────────────────────────────
       * 🔴 케이블 견적서는 **작업 값 일곱을 비워 보낸다** (2026-09-16 케이블 ③)
       * ────────────────────────────────────────────────────────────────────
       * 그 양식에는 작업비 구역이 없고, 화면도 그 칸들을 접어 두었다(isCable).
       * 감춘 값을 그대로 실어 보내면 **보이지 않는 작업비가 합계에 들어간다** —
       * 내자로 적다가 종류만 케이블로 바꾼 장이 정확히 그 꼴이 된다(작업비 350만원이
       * 그대로 남는다). 그래서 여기서 비운다:
       *
       *   workCost "0" · laborEquipmentKind null · laborBaseCost null ·
       *   powerTestExcluded false · laborPowerTestDeduction null ·
       *   investigationExcluded false · outgoingInspectionExcluded false ·
       *   documentExcluded false · repairTasks [] · workScopeLines []
       *
       * 🔴 **화면의 상태는 지우지 않는다** — 종류를 되돌리면 적어 둔 작업 내역과
       * 고른 작업이 그대로 돌아온다(엑셀 전용 스위치가 줄을 넣어 두는 것과 같은 판단).
       * 보내지 않을 뿐이다.
       */
      workCost: isCable ? "0" : workCost,
      /**
       * 작업비의 근거. **그때 값의 사본을 보낸다** — 나중에 시간당 단가가 오르거나
       * 공수시간이 고쳐져도 이미 보낸 견적서의 근거는 그대로여야 한다
       * (schema/repair-labor.ts 의 quote_repair_tasks 머리말).
       */
      laborEquipmentKind: isCable ? null : laborKind,
      /**
       * 기본 작업비 스냅숏 — **이 장에 실제로 더해진 금액**이다(정해진 세 공수시간의 합 ×
       * 시간당 단가). 🔴 `repair_labor_settings.base_cost` 를 베끼지 않는다: 2026-09-16 부터
       * 그 칸은 계산의 근거가 아니라 넘어오기 전의 기록이라, 앞으로 공수시간을 고치면 두 값이
       * 갈라진다. 근거로 남길 것은 **그때 청구한 기본 작업비** 쪽이다.
       */
      laborBaseCost:
        isCable || laborSuggestion.baseCost === null ? null : toAmountText(laborSuggestion.baseCost),
      /**
       * 통전작업 제외 — **결정과 그때 뺀 금액을 따로 보낸다.**
       *
       * 🔴 뺀 금액은 **화면이 셈한 값**이다. 서버가 설정 표를 다시 보고
       * 계산하게 하면, 통전 공수시간이 바뀌는 순간 이미 보낸 견적서의 근거가
       * 소리 없이 달라진다(schema/quotes.ts 의 그 항목).
       *
       * 제외를 켰는데 금액이 null 인 것은 **"빼기로 했으나 빼지 못했다"**
       * 이다(그 장비의 통전 공수시간을 아직 정하지 않았다). 화면이 아래에서
       * 그 사실을 말한다.
       */
      powerTestExcluded: isCable ? false : powerTestExcluded,
      laborPowerTestDeduction:
        isCable || powerTestDeduction === null ? null : toAmountText(powerTestDeduction),
      /**
       * 「조사작업 제외」 체크 — 문서는 저장된 이 결정만 읽는다(「① 조사작업」을 뺀다). 빈
       * 칸만으로 가르면 옛 견적서의 빈 칸과 구별되지 않아 따로 보낸다.
       *
       * 🔴 기본 작업비 스냅숏(laborBaseCost)은 **조사 몫을 뺐어도 그대로 보낸다** — 그 장비의
       * 기본 작업비가 얼마였는지는 근거로 남고, 조사 몫을 뺐다는 사실은 이 칸이 말한다. 뺀 조사
       * 몫 자체는 **저장하지 않는다**(칸이 없다 — domain/quote-labor-cost.ts 머리말). 금액은
       * 사람이 [계산한 작업비 적용]으로 넣은 workCost 그대로다.
       */
      investigationExcluded: isCable ? false : investigationExcluded,
      /**
       * 「출하 검사 제외」 체크(2026-12-10) — **금액에만 쓰이는 결정**이다. 문서는 이 칸을
       * 읽지 않는다(견적서에 출하 검사 구역이 없다). 아래 서류와 같이 **뺀 금액은 보내지
       * 않는다** — 담을 칸이 없고, 청구 금액은 사람이 [계산한 작업비 적용]으로 넣은
       * workCost 그대로다.
       */
      outgoingInspectionExcluded: isCable ? false : outgoingInspectionExcluded,
      /**
       * 「서류작업 제외」 체크(2026-09-16) — **금액에만 쓰이는 결정**이다. 문서는 이 칸을
       * 읽지 않는다(견적서에 서류작업 구역이 없다). 조사와 같이 **뺀 금액은 보내지 않는다** —
       * 담을 칸이 없고, 청구 금액은 사람이 [계산한 작업비 적용]으로 넣은 workCost 그대로다.
       */
      documentExcluded: isCable ? false : documentExcluded,
      /**
       * 엑셀 전용 · 손으로 적은 공급가액. 공급가액은 **켜져 있을 때만** 보낸다 — 꺼진 장에
       * 값이 있으면 검증이 거절한다(validation/quote-input.ts 의 quoteExcelOnlyFieldErrors).
       */
      isExcelOnly,
      manualSupplyAmount: isExcelOnly ? manualSupplyAmount : null,
      repairTasks: isCable ? [] : selectedTasks,
      /**
       * 문서에 적히는 작업 내역. 빈 줄은 검증이 걸러 낸다 — 적힐 것이 없는
       * 문장이라 버려도 잃는 것이 없다.
       *
       * 묶음 차례는 배열 순서가 그대로다: 조사 → 수리 → 통전, 양식에 적히는
       * 순서와 같게 보낸다.
       */
      workScopeLines: isCable
        ? []
        : QUOTE_WORK_SCOPE_SECTIONS.flatMap((section) =>
            scopeLines[section].map((row) => ({ section, text: row.text }))
          ),
      // 통째로 빈 줄은 보내지 않는다 — 사람이 `+ 부품 추가`를 눌러 두고 안 채운
      // 줄이 저장을 막으면, 어디가 문제인지 찾느라 폼을 다시 훑게 된다. 설명 줄은
      // 단가 칸이 아예 없으므로 **글자 하나로** 빈 줄인지 가려진다.
      items: items
        .filter((row) => row.partNameText.trim() !== "" || row.unitPrice.trim() !== "")
        .map((row) => {
          const isNote = row.lineKind === "NOTE";
          return {
            partId: row.partId,
            // 내자 견적서에는 OH 칸이 없다 — 종류를 바꿔 저장하면 그 표시를 지운다.
            isOverhaulPart: kind === "OVERHAUL" ? row.isOverhaulPart : false,
            kind: row.lineKind,
            partNameText: row.partNameText,
            /**
             * 규격은 **케이블 견적서에서만** 보낸다 — 다른 두 양식에는 규격 칸이 없다.
             * OH 표시를 종류가 바뀌면 지우는 것과 같은 규칙이다.
             */
            partSpecText: isCable && !isNote ? row.partSpecText : null,
            /**
             * 🔴 설명 줄은 수량 · 단가가 **NULL 이어야 한다**(CHECK
             * quote_items_amounts_item_line_only). 화면에 그 칸이 없으므로 여기서
             * 지어낼 것도 없다 — `Number("")` 가 NaN 으로 새어 나가지 않게 못 박는다.
             */
            quantity: isNote ? null : Number(row.quantity),
            unitPrice: isNote ? null : row.unitPrice,
            /**
             * 🔴 **줄의 기억에서 번호 하나만** 실어 보낸다(2026-10-16 둘째 조각). 저장해 두지
             * 않으면 다시 열었을 때 그 줄이 어느 부품에서 왔는지 알 길이 없어, 상세가 사라지고
             * 품명을 손대는 순간 단가가 비워진다(사용자가 겪은 그 증상).
             *
             * 🔴 **줄을 통째로 넘기지 않는다** — 꺼내는 일은 `quotePickedPartNo` 한 곳이
             *    한다(그 함수의 머리말). 기억에는 집어 넣던 그때의 이름도 함께 있는데, 그것은
             *    저장하지 않는다: 저장된 품명이 곧 그 값이고(되살릴 때 그대로 쓴다), 적어 두면
             *    고객사로 나가는 서류의 뿌리가 되는 표에 우리 쪽 글자가 하나 더 쌓인다.
             * 🔴 **설명 줄에는 안 싣는다** — 그 줄에는 부품이 없다(DB 의 CHECK 와 같은 결).
             */
            inventoryPartNo: isNote ? null : quotePickedPartNo(row),
          };
        }),
    };
  }

  /**
   * ============================================================================
   * 🔴 [저장]이 끝난 **뒤** 엑셀을 PDF 로 바꾼다 (2026-10-08)
   * ============================================================================
   * 사용자 요구: 「[저장]을 누르면 그 엑셀을 PDF 로 변환해서 폴더에 저장되는 기능.」 운영은
   * 리눅스 컨테이너라 서버가 Excel 로 바꿀 수 없어 **쓰는 분 PC 의 Excel** 이 한다 — 화면이
   * `dss-folder://xlsx2pdf/?p=…` 를 열고, **서버가 폴더를 다시 읽어** 확인한다. 흐름과 상한은
   * components/quotes/quote-save-pdf-convert.ts 한 자리에 있다.
   *
   *  · 🔴 **저장을 막지 않는다** — 저장 액션이 이미 돌아온 **뒤에** 부른다. 저장 응답이 이것을
   *    기다리지 않는다.
   *  · 🔴 **저장은 되돌아가지 않는다** — 무슨 일이 나도 `return` 하는 값은 「넘어가도 되는가」
   *    뿐이고, 던져도 여기서 삼킨다(밖의 catch 가 「저장 실패」라고 거짓말하지 않게).
   *  · 넘어가도 되는 결과는 셋이다: 할 일이 없었다(앱 양식이 없는 종류) · 설정이 꺼져 있다 ·
   *    **PDF 를 만들었다**. 그 밖은 사람이 읽을 것이 있어 이 화면에 남는다 — 첫 줄이
   *    「견적서는 저장되었습니다.」이고 곁에 [목록으로]가 선다(못 올린 첨부와 같은 모양).
   *    🔵 2026-12-11 — **엑셀 전용 장은 더 이상 「할 일이 없는 장」이 아니다.** 저장이 그 장의
   *    붙인 수기 엑셀을 견적서 폴더에 꽂으므로 바꿀 원본이 생겼다(services/quote-issue.ts).
   *
   * ── 🔴 도는 동안은 **팝업**이다 (2026-10-12 사용자 요구) ─────────────────
   * 「저장된 엑셀을 PDF 로 바꾸는 중입니다…」를 화면 안 흐릿한 칸이 아니라 **팝업**으로 띄운다.
   * 그 팝업은 저절로 닫히지 않고(변환이 10초까지 걸린다), 끝나면 **같은 팝업**이
   * 「완료되었습니다」로 바뀐 뒤 0.5초 뒤 목록으로 넘어간다. 규칙은 lib/domain/save-popup.ts.
   *
   *  · 🔴 팝업은 **변환이 진짜 시작될 때만** 뜬다 — 흐름이 도우미 주소를 연 그때
   *    (`onConvertStart`). 앱 양식이 없는 종류처럼 할 일이 없는 장과, 폴더에 바꿀 원본이 아직
   *    없는 장(엑셀을 안 올린 엑셀 전용 견적서)은 팝업 없이 지금 그대로다.
   *  · 🔴 **실패하면 팝업을 닫는다**(`cancel`) — 그다음은 지금과 같다. 노란 칸 + [목록으로]가
   *    이 화면에 남는다. 「Excel 이 없는 PC 」 따위는 사람이 **읽어야 하는** 알림이라 0.5초 뒤
   *    사라지는 팝업으로는 전할 수 없다.
   *
   * ── 🔴 **머무는 길**(`stayHere`) — 「안 바뀜」 저장의 다시 시도 (2026-12-11) ──
   * 엑셀 전용 장은 **한 글자도 안 바뀐 저장**에서도 변환을 다시 시도한다(saveQuote 의 그
   * 갈래). 그 길은 떠나지 않고 **이 화면에 머물며** 곧바로 「바뀐 내용이 없습니다」 알림을
   * 띄우므로, 끝맺는 방식 둘이 달라진다:
   *
   *  · 🔴 진행 팝업을 **끝맺지 않고 걷는다**(`cancel`). 끝맺으면 그 팝업이 0.5초 뒤 **스스로
   *    목록으로 넘겨** 버려서, 바로 뒤에 띄우는 그 알림이 **한 번도 보이지 않는다** — 저장
   *    결과 갈래 둘을 변환보다 **먼저** 둔 까닭과 똑같은 고장이다(saveQuote 의 그 자리).
   *  · 🔴 결과 줄의 **첫 줄만 걷는다** — 「견적서는 저장되었습니다.」(QUOTE_SAVE_PDF_SAVED_TEXT)
   *    가 그 길에서는 **거짓**이기 때문이다. 흐름은 모든 결과의 첫 줄에 그 말을 넣는데
   *    (quote-save-pdf-convert.ts 의 savedFirst) 안 바뀐 저장은 DB 에 한 글자도 쓰지 않았다.
   *    같은 화면에 「저장하지 않았습니다」와 「저장되었습니다」가 나란히 서면 어느 쪽도 못
   *    믿게 된다. 나머지 줄(바꿨다 · 못 바꿨다)은 그대로 남아 **이번에 무슨 일이 있었는지**를
   *    말한다 — 알림만 뜨면 PDF 를 다시 만들고도 아무 일도 안 한 것처럼 읽힌다.
   *    🔵 글자를 베껴 적지 않고 내보낸 상수로 견준다. 문장을 고치는 날 한쪽만 고쳐지지 않게.
   *
   * 🔴 팝업을 **띄우는 자리는 그대로 하나**다(`onConvertStart`). 이 길이라고 미리 띄우면
   * 변환이 시작되지 않는 장(폴더에 원본이 아직 없는 장)에서 팝업이 떴다 지는 깜빡임이 된다.
   * ============================================================================
   */
  async function convertSavedQuoteToPdf(
    quoteId: string,
    { stayHere = false }: { stayHere?: boolean } = {}
  ): Promise<QuoteSavePdfNext> {
    setPdfConverting(true);
    // 변환이 **시작됐는가** — 팝업을 띄웠는가와 같은 말이다(흐름이 주소를 연 뒤에만 참).
    let converting = false;
    try {
      const outcome = await runQuoteSavePdfConvert({
        quoteId,
        subject: { kind, isExcelOnly },
        onConvertStart: () => {
          converting = true;
          showSavePopupProgress({
            message: QUOTE_SAVE_PDF_RUNNING_POPUP_TEXT,
            redirectTo: returnHref ?? "/quotes",
            historyMode: leaveGuard.historyMode(),
          });
        },
      });
      // 🔴 머무는 길에서는 첫 줄(「견적서는 저장되었습니다.」)이 거짓이다 — 그 한 줄만 걷는다(머리말).
      const lines = stayHere ? outcome.lines.filter((line) => line.text !== QUOTE_SAVE_PDF_SAVED_TEXT) : outcome.lines;
      setPdfNoticeLines(lines);
      // 🔴 머무는 길은 곧바로 「바뀐 내용이 없습니다」 팝업이 뜬다 — 그 팝업에 **이 줄을 이어**
      //    붙여 둘이 모순으로 읽히지 않게 한다(위 saveNoticeExtraLines). 흐름이 낸 줄 그대로라
      //    성공 · 실패에 맞는 문장이 저절로 따라온다.
      if (stayHere) setSaveNoticeExtraLines(lines.map((line) => line.text));
      const canLeave = outcome.kind === "SKIPPED" || outcome.kind === "DISABLED" || outcome.kind === "CREATED";
      // 팝업을 띄운 적이 없으면 지금까지와 똑같다 — 저장 팝업을 띄우거나, 화면에 남는다.
      if (!converting) return canLeave ? "SAVED" : "STAY";
      // 🔴 머무는 길은 **끝맺지 않고 걷는다** — 끝맺으면 팝업이 스스로 목록으로 넘긴다(머리말).
      if (stayHere) {
        cancelSavePopupProgress();
        return canLeave ? "SAVED" : "STAY";
      }
      if (!canLeave) {
        cancelSavePopupProgress();
        return "STAY";
      }
      finishSavePopupProgress(QUOTE_SAVE_PDF_DONE_POPUP_TEXT);
      return "POPUP";
    } catch (pdfError) {
      // 🔴 오류의 message 를 적지 않는다 — 폴더 이름 · 경로가 섞인다(저장 쪽과 같은 규율).
      console.error("견적서 PDF 변환에서 예상치 못한 오류", {
        name: pdfError instanceof Error ? pdfError.name : typeof pdfError,
      });
      setPdfNoticeLines([]);
      // 🔴 이어 붙일 줄도 함께 걷는다 — 남겨 두면 지난번 변환의 말이 이번 알림에 붙는다.
      setSaveNoticeExtraLines([]);
      // 🔴 떠 있는 진행 팝업을 걷는다 — 안 그러면 아무 말 없이 떠 있는 채로 사람이 갇힌다.
      if (converting) cancelSavePopupProgress();
      return "SAVED";
    } finally {
      setPdfConverting(false);
    }
  }

  /**
   * ==========================================================================
   * 🔴 **결재가 올라가 있으면 저장하기 전에 묻는다** (2026-11-19 사용자 요청)
   * ==========================================================================
   * 「이미 승인이 끝난 건에 들어가서 내용을 고친 다음에 [저장]을 누르면 팝업이 뜨고 …
   * [취소]를 누르면 저장이 안된 채로 팝업이 꺼지도록 해줘.」
   *
   * 🔴 **막는 것이 아니라 묻는 것이다.** 창의 [저장]을 누르면 지금까지와 **한 글자도
   * 다르지 않은** 길(`saveQuote`)을 간다 — 결재 상태가 저장을 거절하는 자리는 이
   * 파일에도 서버에도 없다(2026-09-18 사용자 결정).
   *
   * 🔴 **「내용이 바뀌었는가」를 묻지 않는다.** 폼이 쥔 `dirty` 는 «화면을 연 때 ↔
   * 지금» 이고 서버의 판정은 «DB ↔ 지금» 이라 **서로 다른 것을 잰다**
   * (domain/quote-form-changed.ts 12~18줄). 그것으로 창을 가리면 「뜰 줄 알았는데 안
   * 뜨는」 자리가 생긴다. 안 바뀐 저장에도 창이 뜨는 쪽을 고르고, 그 경우는 **문구가
   * 이미 감당한다**(「필요할 수 **있습니다**」) — 저장이 끝나면 「바뀐 내용이
   * 없습니다」가 결과를 알려 준다.
   *
   * 🔴 **저장은 이 함수에 남겨 두지 않고 `saveQuote` 로 옮겨 두었다.** 창의 [저장]이
   * `requestSubmit()` 으로 여기로 되돌아오면 창이 **또** 뜬다(끝나지 않는 고리).
   * 들어오는 문이 둘(폼 submit · 창의 [저장])이고 저장 몸통이 하나다.
   *
   * ── 🔴 「저장 안 된 내용이 있습니다」 창과 겹칠 때 ───────────────────────
   * 그 창의 [저장]은 `formRef.current?.requestSubmit()` 를 부르므로(leaveGuard.onSave)
   * **창에서 창으로** 이어진다. 그때 이 창에서 [취소]를 누르면 **나가기까지 취소된다** —
   * 저장도 안 하고 화면에도 그대로 남는다. 그렇게 되는 까닭은 저 장치가 나가기를
   * **저장이 끝난 뒤 저장 팝업에게** 맡기기 때문이다(`showSavePopup` 의 `redirectTo`):
   * 저장이 아예 안 돌면 아무도 주소를 밀지 않는다. 🔵 **일부러 그 쪽으로 둔다** —
   * 사람이 저장을 그만둔 것이므로 적던 자리에 남는 쪽이 안전하다. 나가려면 [취소]를
   * 누른 뒤 다시 [취소](나가기)를 눌러 [저장없이 나가기]를 고르면 된다.
   */
  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isSubmitting || isConflict) return;
    if (hasLiveApproval) {
      setAskApprovalSave(true);
      return;
    }
    await saveQuote();
  }

  /**
   * 저장 몸통 — 들어오는 문 둘이 **같은 이것**을 탄다(폼 submit · 위 창의 [저장]).
   *
   * 🔴 문이 둘이라 **잠금 판정을 여기서도 한 번 더** 본다. 창의 [저장]은 폼의 submit 을
   * 지나지 않으므로 위 `handleSubmit` 의 그 줄을 거치지 않는다 — 없으면 창에서 [저장]을
   * 두 번 눌렀을 때 같은 저장이 두 번 돌 수 있다(새 장이면 두 장이 생긴다).
   */
  async function saveQuote() {
    if (isSubmitting || isConflict) return;
    setIsSubmitting(true);
    setSubmitError(null);
    setFieldErrors({});
    // 🔴 지난번 [저장] 때 이어 붙였던 변환 결과 줄을 **먼저 비운다** — 안 비우면 이번에 변환을
    //    부르지 않은 저장(엑셀 전용이 아닌 장)의 알림에 지난번 말이 따라붙는다.
    setSaveNoticeExtraLines([]);

    // 새 장을 만든 뒤에는 화면을 옮기는 중이다. 그 사이에 단추를 되살리면
    // 사람이 한 번 더 눌러 같은 견적서가 두 장 만들어진다 — 아래 finally 가
    // 이 깃발을 보고 `저장 중…` 그대로 둔다.
    let leaving = false;
    try {
      const fields = collectFields();
      // 이 화면에서 방금 만든 장(createdQuote)도 고치기다 — 다시 만들면 두 장이 된다.
      const result = savedQuote
        ? await updateQuoteAction({ id: savedQuote.id, expectedVersion: savedQuote.version, fields })
        : await createQuoteAction({ fields });

      if (!result.ok) {
        if (result.code === "CONFLICT") {
          // 낡은 값을 그대로 다시 밀어 넣지 못하게 폼을 얼린다.
          setIsConflict(true);
          setSubmitError(result.message);
          return;
        }
        setFieldErrors(result.fieldErrors ?? {});
        setSubmitError(result.message);
        return;
      }

      /**
       * 🔴 **저장에 성공했다 — 기준선을 곧바로 다시 뜬다**(2026-11-01 · 위 baselineToken).
       * 안 하면 방금 저장한 그대로인데도 「저장 안 된 고침이 있다」가 참으로 남아, 탭을
       * 닫을 때 브라우저 경고가 뜨고 [목록으로]를 눌러도 창이 묻는다. 이 화면에 머무는
       * 길이 실제로 있다(아래 UNCHANGED · PDF 변환 실패 · 못 올린 첨부).
       *
       * 🔴 `UNCHANGED`(한 글자도 안 바뀌었다) 갈래보다 **앞**이다 — 그때도 화면의 값은
       * DB 와 같으므로 기준선으로 삼는 것이 맞다.
       */
      setBaselineToken((token) => token + 1);

      if (savedQuote) {
        /**
         * ──────────────────────────────────────────────────────────────────
         * 🔴 **지금까지와 다르게 끝난 저장 둘** (2026-10-31)
         * ──────────────────────────────────────────────────────────────────
         * 🔴 **PDF 변환보다 먼저 본다.** 변환이 실제로 돌면 그 진행 팝업이
         * 「완료되었습니다」로 바뀐 뒤 스스로 목록으로 넘겨 버려서, 뒤에 두면 이
         * 알림이 **한 번도 보이지 않는다**(그쪽이 정상 경로다 — 아래
         * convertSavedQuoteToPdf 머리말).
         */
        if (result.outcome === "UNCHANGED") {
          /**
           * 🔴 **한 글자도 저장되지 않았다** — 판 번호도 그대로다. 그러니
           * **이 화면에 머문다**: 사람이 고칠 것이 있어서 눌렀을 가능성이 높고,
           * 넘어가 버리면 적던 자리를 다시 찾아야 한다. 단추는 아래 finally 가
           * 되살린다(`leaving` 을 켜지 않는다).
           *
           * ── 🔴 엑셀 전용 장만은 **변환을 다시 시도한다** (2026-12-11 사용자 요청) ──
           * 「무언가 오류로 인해서 한번에 변환되지 않는 경우도 있을 수 있으니까 저장을
           * 누를 때마다 저장 → 엑셀 → PDF 동작을 하도록 해줘.」
           *
           * 🔴 **전에는 여기가 막다른 길이었다.** 「바뀌었는가」를 재는 비교는 붙인
           * 엑셀을 **한 글자도 보지 않는다**(domain/quote-change-detection.ts 는 칸 ·
           * 품목 · 수리 작업 · 작업 내역만 본다). 그래서 엑셀만 새로 붙이고 [저장]을
           * 누르면 견적서 칸이 그대로라 이리로 오고, 그대로 끝나 PDF 가 **영영**
           * 만들어지지 않았다 — 다시 눌러도 같았다.
           *
           * 🔴 **안 바뀜에서도 바꿀 원본이 있다.** 저장 액션은 `UNCHANGED` 에서도
           * 서류함에 그 장의 문서를 다시 꽂고(server/actions/quotes.ts 의
           * archiveDocumentAfterSave — 「안 바뀜에서도 그대로 부른다」), 엑셀 전용이면
           * 그것이 **붙인 수기 엑셀**이다. 이 줄이 도는 시점에 그 일은 이미 끝나 있다.
           *
           * 🔴 **저장을 한 번 더 부르지 않는다.** 변환만 다시 돈다 — 변환하자고 억지로
           * 저장하면 감사 이력과 수정 시각이 거짓이 된다.
           *
           * 🔴 **엑셀 전용이 아닌 장은 지금 그대로**다(부르지 않는다). 2026-12-11 에 쓰는
           * 분이 **엑셀 전용만** 다시 시도하는 쪽을 골랐다 — 넓히면 안 바뀐 저장마다 모든
           * 견적서가 변환 상한(10초)까지 기다리는 길이 생긴다. 🔵 그 장들의 PDF 가 없을 때
           * 되살리는 길은 지금도 있다: 한 글자라도 고쳐 저장하면 지금까지의 변환이 돈다.
           *
           * 🔴 **머무는 길**로 부른다(`stayHere`) — 돌아온 값을 보지 않는 까닭도 그것이다.
           * 어느 결과든 이 화면에 남고, 바로 아래 알림이 저장 결과를 말한다. 변환 결과는
           * 그 알림 곁의 칸에 남는다(convertSavedQuoteToPdf 머리말 「머무는 길」).
           *
           * 🔴 **그리고 그 결과 줄이 알림 안에도 이어 붙는다**(2026-12-11 — 위
           * `saveNoticeExtraLines`). 「저장하지 않았습니다」와 「PDF 로 바꿔 넣었습니다」가
           * 각각 따로 서면 한 사람 눈에는 모순으로 읽힌다 — 둘 다 참이므로 지우지 않고
           * 한 벌로 잇는다. 이 줄이 변환을 부른 **뒤**에 있어야 그 결과가 담긴다.
           */
          if (isExcelOnly) await convertSavedQuoteToPdf(savedQuote.id, { stayHere: true });
          setSaveNotice("UNCHANGED");
          return;
        }
        if (result.outcome === "APPROVAL_AUTO_REJECTED") {
          /**
           * 🔴 **저장은 끝났고 결재가 물렸다.** 그 사실을 먼저 읽히고, 닫으면
           * 지금까지의 마무리(PDF 변환 → 저장 팝업 → 넘어가기)를 그대로 잇는다
           * (아래 finishSaveAfterNotice). 단추는 그 사이 잠가 둔다 — 열어 두면
           * 사람이 한 번 더 눌러 같은 저장이 두 번 돈다.
           */
          leaving = true;
          setSaveNotice("APPROVAL_AUTO_REJECTED");
          return;
        }

        // 🔴 저장이 끝난 **뒤** 엑셀을 PDF 로 바꾼다(2026-10-08). 사람이 읽을 것이 남으면
        //    넘어가지 않는다 — 견적서는 이미 저장됐고, 안내 곁에 [목록으로]가 있다.
        const afterPdf = await convertSavedQuoteToPdf(savedQuote.id);
        if (afterPdf === "STAY") return;
        // 🔴 바꾼 장은 **진행 중 팝업**이 「완료되었습니다」로 바뀌어 그 팝업이 넘긴다
        //    (2026-10-12). 넘어가는 동안 단추를 잠가 두는 것은 아래와 같다.
        if (afterPdf === "POPUP") {
          leaving = true;
          return;
        }
        // 고친 뒤에도 저장 팝업을 0.5초 띄우고 왔던 목록으로 넘어간다(2026-09-15
        // 사용자 요청). 떠날 화면이라 다시 읽지 않고, 넘어갈 때까지 단추를 잠가 둔다.
        leaving = true;
        showSavePopup({
          message: "견적서를 저장했습니다.",
          redirectTo: returnHref ?? "/quotes",
          historyMode: leaveGuard.historyMode(),
        });
        return;
      }

      /**
       * 새 견적서가 생겼다 — 들고 있던 파일(결재 PDF · 수기 엑셀)을 **지금** 올린다. id 가
       * 이제야 생겼기 때문이다(2026-09-15 Q3).
       *
       * 🔴 올리기 **전에** 만든 장을 기억한다(createdQuote). 올리다 무엇이 잘못돼도 다음
       * [저장]은 고치기가 되어야 한다 — 새로 만들면 같은 견적서가 두 장이 된다.
       *
       * 하나라도 못 올리면 **목록으로 넘기지 않는다** — 견적서는 저장됐고, 이 화면의
       * 「견적서 파일」 칸이 못 올린 파일을 까닭과 함께 들고 [다시 올리기]를 내민다.
       * 올릴 것이 없으면 곧바로 지나간다(예전 그대로).
       */
      setCreatedQuote({ id: result.id, version: result.version });
      const upload = await attachments.uploadQueuedAfterCreate(result.id, (current, total) =>
        setAttachmentNotice(quoteAttachmentUploadProgressText(current, total))
      );
      if (upload.failures.length > 0) {
        setAttachmentNotice(createdWithAttachmentFailuresText(upload.total, upload.failures));
        return;
      }

      /**
       * 🔴 만들기는 **옮기기만 한다 — 뒤에 refresh 를 붙이지 않는다.**
       *
       * `router.push()` 바로 뒤에 `router.refresh()` 를 부르면, 아직 끝나지
       * 않은 이동을 새로고침이 덮어쓴다. 새로고침이 다시 그리는 것은 **지금
       * 있는 주소**(/quotes/new)라서, 서버는 새 견적서 화면을 통째로 다시
       * 그리느라 시간을 쓰고 화면은 폼에 그대로 남는다 — 저장은 됐는데 아무
       * 일도 일어나지 않은 것처럼 보인다(2026-08-28 사용자 신고 — "시간이 많이
       * 걸리면서 넘어가지 않는다". 근거는 next/dist 의 refresh-reducer.js 다:
       * "A refresh is modeled as a navigation to the current URL", navigateType
       * = 'replace').
       *
       * 옮겨 간 곳은 force-dynamic 이라 어차피 서버가 새로 그린다 —
       * 새로고침이 할 일이 애초에 없다. 접수 등록(IntakeFormInner)도 저장 뒤
       * push 하나뿐이고, 이 화면만 달랐다.
       *
       * ── 어디로 옮기는가 ──────────────────────────────────────────────
       * 🔴 **왔던 곳으로 돌아간다.** 수리 건의 「견적서」 탭에서 들어왔으면 그
       * 탭으로 — 방금 만든 장이 그 목록에 붙어 있는 것을 그 자리에서 보게 된다.
       * 그냥 `/quotes/new` 로 들어왔으면 견적서 목록으로 간다(2026-09-15 사용자
       * 요청: 저장하면 목록으로. 그 전에는 새 장의 수정 화면으로 갔다).
       *
       * 옮기는 것은 저장 팝업이 0.5초 뒤에 한다(common/SavePopup.tsx) — 그쪽도
       * push 하나뿐이고 뒤에 refresh 를 붙이지 않는다.
       */
      // 🔴 새로 만든 장도 마찬가지다 — 저장 · 파일 올리기가 끝난 **뒤** PDF 로 바꾼다.
      const afterPdfOnCreate = await convertSavedQuoteToPdf(result.id);
      if (afterPdfOnCreate === "STAY") return;
      // 🔴 **등록**도 같다 — 바꾼 장은 진행 중 팝업이 「완료되었습니다」로 끝내고 넘긴다.
      if (afterPdfOnCreate === "POPUP") {
        leaving = true;
        return;
      }

      leaving = true;
      showSavePopup({
        message: "견적서를 등록했습니다.",
        redirectTo: returnHref ?? "/quotes",
        historyMode: leaveGuard.historyMode(),
      });
    } catch (err) {
      // 액션이 대답을 못 하고 끊긴 자리(서버 재시작·네트워크 끊김). 아무 말도
      // 없이 단추만 되살아나면, 저장이 된 건지 만 건지 알 수 없다.
      console.error("견적서 저장 실패", err);
      setSubmitError(SAVE_FAILED_MESSAGE);
    } finally {
      if (!leaving) setIsSubmitting(false);
    }
  }

  /**
   * ==========================================================================
   * 🔴 「결재가 자동으로 반려됐다」 알림을 닫은 **뒤** (2026-10-31)
   * ==========================================================================
   * 저장은 이미 끝났다. 남은 것은 지금까지의 마무리 그대로다 — 엑셀을 PDF 로
   * 바꾸고, 저장 팝업을 0.5초 띄우고, 왔던 목록으로 넘어간다.
   *
   * 🔴 **PDF 변환을 건너뛰지 않는다.** 건너뛰면 **내용이 바뀐 바로 그 장**의
   * PDF 만 옛 판으로 남는다 — 하필 가장 새로 만들어야 하는 장이다.
   *
   * 🔴 변환 쪽에 읽을 것이 남으면(`STAY`) 이 화면에 머물고 **단추를 되살린다** —
   * 그때는 넘어갈 수 없으므로 잠가 둔 채로 두면 사람이 갇힌다.
   */
  async function finishSaveAfterNotice(quoteId: string) {
    const afterPdf = await convertSavedQuoteToPdf(quoteId);
    if (afterPdf === "STAY") {
      setIsSubmitting(false);
      return;
    }
    // 바꾼 장은 **진행 중 팝업**이 「완료되었습니다」로 바뀌어 그 팝업이 넘긴다(2026-10-12).
    if (afterPdf === "POPUP") return;
    showSavePopup({
      message: "견적서를 저장했습니다.",
      redirectTo: returnHref ?? "/quotes",
      historyMode: leaveGuard.historyMode(),
    });
  }

  const disabled = isSubmitting || isConflict;

  /**
   * ==========================================================================
   * 🔴 **저장 안 된 내용을 두고 나가려 할 때 막는다** (2026-11-01)
   * ==========================================================================
   * 사용자 요구: 「견적서나 보고서에서 내용을 수정하다가 브라우저에서 뒤로가기를
   * 누르거나 취소를 누르면 [저장되지 않는 내용이 있습니다. 저장하시겠습니까?] 라는
   * 팝업이 뜨면서 … 선택할 수 있도록 해줘.」
   *
   * ── 🔴 「바뀌었나」는 **이 한 줄**이다 ──────────────────────────────
   * 나가는 길 셋([취소] · Alt+← · 탭 닫기)이 전부 아래 `dirty` 하나만 본다. 셋이 각자
   * 재면 언젠가 한쪽만 고쳐져 **한 문만 묻는 화면**이 된다(useUnsavedLeaveGuard 머리말).
   *
   * 🔴 견주는 모양은 **저장에 실리는 값 그대로**다(`collectFields()`). 줄의 `key` ·
   * `sourceKey` · 고르개의 기억 같은 화면 전용 값은 그 안에 애초에 없다 — 넣었으면
   * 매 렌더 새 값이라 **늘 「바뀜」**이 됐을 것이다(domain/quote-form-changed.ts).
   *
   * 🔴 **새 견적서도 막는다** — 아직 한 번도 저장하지 않은 장이라 나가면 돌아올 길이
   * 아예 없다. 그 대신 기준선이 «기계가 채우고 난 값»이라(위 baselineToken), 빈 폼을
   * 열었다 그냥 나가는 길에는 묻지 않는다.
   */
  const fields = collectFields();
  /**
   * 🔴 기준선을 **그리는 도중에** 맞춘다 — props/신호가 바뀌었을 때 상태를 고치는
   * React 의 권장 방식이고, 이 저장소가 이미 쓰는 모양이다(common/SavePopup.tsx 의
   * `renderedPathname`). effect 로 하면 기준선이 한 렌더 늦어, 저장 직후 그 한 프레임에
   * 「고침 있음」이 참으로 남는다.
   */
  const [baseline, setBaseline] = useState<{ token: number; fields: QuoteComparableFields }>(() => ({
    token: baselineToken,
    fields,
  }));
  if (baseline.token !== baselineToken) setBaseline({ token: baselineToken, fields });
  const dirty = quoteFormValuesChanged(baseline.fields, fields);

  /**
   * 🔴 [저장]은 **지금 저장 흐름을 그대로 탄다** — 창이 저장을 따로 짓지 않는다.
   * `requestSubmit()` 은 사람이 [저장] 단추를 누른 것과 똑같다: 같은 `handleSubmit`,
   * 같은 필수 칸 검사, 같은 실패 처리. 🔴 **저장이 실패하면 나가지 않는다** — 이미 그렇게
   * 돼 있다(`finally` 가 `leaving` 이 아니면 단추를 되살리고 이 화면에 머문다).
   */
  const formRef = useRef<HTMLFormElement>(null);
  const leaveGuard = useUnsavedLeaveGuard({
    dirty,
    leaveHref: returnHref ?? "/quotes",
    onSave: () => formRef.current?.requestSubmit(),
  });

  /**
   * 지금 고른 장비 종류·견적서 종류에 맞는 양식의 문구.
   *
   * 넷 중 하나를 고르는 규칙은 domain/quote-template-variant.ts 한 곳에만 있다 —
   * 화면과 서버가 같은 규칙을 봐야 "화면에 뜨는 납기와 실제로 나가는 납기가
   * 다른" 일이 생기지 않는다.
   */
  const activePrintHeader = printHeaders[quoteTemplateKey(laborKind, kind)];

  /**
   * 미리보기에 그릴 작업 내역 — **지금 적혀 있는 값**이다(저장된 값이 아니다).
   * 규칙은 previewWorkSections 주석에 있고, 저장된 견적서를 그리는 쪽
   * (`/quotes/{id}/print`)과 같은 답이 나와야 한다.
   */
  const activeWorkSections = previewWorkSections(
    workScopeDefaults[quoteTemplateKey(laborKind, kind)],
    scopeLines
  );

  /**
   * 수리 작업을 하나도 고르지 않았는가 — 그러면 「2) 수리 작업」이 문서에서 빠진다
   * (domain/quote-work-scope-suppression.ts). 고른 작업은 저장되는 그 목록
   * (selectedTasks)으로 센다 — 저장된 견적서를 그리는 쪽이 세는 repairTasks 가 곧
   * 이것이다.
   *
   * 🔴 **장비 종류로 갈리지 않는다**(2026-12-10 — 그 전에는 매쳐만 빠지지 않았다).
   * 양식 넷이 같은 규칙이라 가를 것이 없다.
   */
  const repairSectionDropped = isRepairSectionDropped({
    chosenRepairTaskCount: selectedTasks.length,
  });

  if (showPreview) {
    /**
     * 지금 폼에 적힌 값 그대로 미리보기를 그린다.
     *
     * ── 빈 칸은 null 로 넘긴다 ────────────────────────────────────────
     * 미리보기는 유효기간·납기·결재조건을 `?? 양식의 기본 문구` 로 채우는데,
     * 빈 문자열은 null 이 아니라서 그 기본값이 안 뜬다. 그러면 실제로 나갈
     * 문서에는 "발행일로부터 4주"가 찍히는데 미리보기만 비어 보인다.
     *
     * ── 🔴 미리보기는 지금 폼 값, 파일은 **저장된 값** (2026-10-06) ──────────
     * 미리보기 그림은 지금 폼 값이지만, 공유폴더에 들어가는 견적서 엑셀은 [저장]이 DB 에
     * 적힌 값으로 만든다(server/actions/quotes.ts). 고치는 중이라면 [저장]을 먼저 눌러야
     * 화면과 같은 파일이 폴더에 선다.
     */
    const orNull = (value: string) => (value.trim() === "" ? null : value);
    return (
      <QuotePrintView
        quoteId={savedQuote?.id ?? null}
        onClose={() => setShowPreview(false)}
        header={activePrintHeader}
        workSections={activeWorkSections}
        signedPdf={attachments.signedPdfForPreview}
        hasExcel={attachments.excelAttachedOrQueued}
        /**
         * 🔴 **저장 전에도 엑셀 모양을 그린다**(2026-12-13) — 새 견적서는 고른 엑셀을 아직
         * 올리지 않고 **훅이 들고 있으므로**(pending), 그 파일을 그대로 넘긴다. 미리보기가
         * 저장 전 통로(POST /api/quotes/preview-excel)로 보내 격자를 받는다.
         *
         * 🔴 **새 ref 를 만들지 않는다** — [빼기] · 올리기 성공 · 지우기에서 이 칸이 제대로
         * 비므로 「칸에서 뺐는데 없는 파일로 그린다」가 생기지 않는다. 바로 앞 판(f6a1709a)이
         * 같은 까닭으로 별도 ref 설계를 물렸다.
         *
         * 🔴 저장된 장에서는 미리보기가 이 값을 보지 않는다(quote-print-excel-preview.ts 의
         * quoteExcelPreviewRequestOf) — 거기서 들고 있는 것은 올리기에 실패한 파일이다.
         */
        pendingExcel={attachments.pending.QUOTE_EXCEL ?? null}
        quote={{
          // 엑셀 전용이면 앱 양식 대신 결재 PDF 를 보인다(QuotePrintView 의 엑셀 전용 갈래) —
          // 받아 볼 문서가 손으로 만든 엑셀이기 때문이다. 일반 견적서는 아래 값으로 지금 그대로.
          isExcelOnly,
          manualSupplyAmount: isExcelOnly ? orNull(manualSupplyAmount) : null,
          /**
           * 🔴 종류를 넘겨야 케이블이 **케이블 양식의 모양**으로 그려진다 (2026-09-17
           * 케이블 ④). 안 넘기면 미리보기가 내자 · OH 모양을 그리고, 그 종이에는 없는
           * 작업 범위 · 작업비 구역이 화면에만 뜬다.
           */
          kind,
          /**
           * 🔴 **장비 종류도 넘겨야 금액 칸이 맞는다** (2026-10-31). 양식은 장비 종류 ×
           * 견적서 종류로 갈리는데(위 activePrintHeader 와 **같은 값**), 매쳐 양식에는
           * `2) OH 부품 비용` 칸이 없다 — 안 넘기면 매쳐 O/H 견적서의 미리보기에 그 양식에
           * 없는 칸이 뜬다. 머리말 문구만 매쳐 것이고 금액 칸은 제너레이터 모양인, 두
           * 양식이 섞인 종이가 된다.
           */
          laborEquipmentKind: laborKind,
          quoteNumber,
          quoteDate,
          customerNameText,
          subject,
          validity: orNull(validity),
          delivery: orNull(delivery),
          payment: orNull(payment),
          modelNameText: orNull(modelNameText),
          serialNumberText: orNull(serialNumberText),
          lotNumberText: orNull(lotNumberText),
          workCost,
          // 켜면 미리보기에서도 「③ 통전검사」 묶음이 사라진다 — 파일이 정확히
          // 그렇게 나가기 때문이다. 둘이 다르면 받아 본 쪽이 다른 문서로 읽는다.
          powerTestExcluded,
          // 수리 작업을 하나도 안 골랐으면 「② 수리 작업」도 사라진다 — 같은 이유.
          repairSectionDropped,
          // 「조사작업 제외」를 켜면 「① 인수 조사」도 사라진다 — 저장할 때와 같은 그 상태다.
          investigationExcluded,
          // 저장할 때와 **같은 규칙으로** 거른다 — 여기서만 빈 줄을 남겨 두면
          // 미리보기의 줄 수와 실제 문서의 줄 수가 달라진다.
          // 🔴 설명 줄은 넘기지 않는다 — 내자 · OH 모양을 그리는 쪽은 수량 · 단가가 있는
          // 품목 줄만 안다(queries/quotes.ts 의 items · itemLines). 케이블 모양은 아래
          // itemLines 를 본다 — 두 목록이 갈리는 까닭이 그 조회의 머리말에 있다.
          items: items
            .filter((row) => row.lineKind === "ITEM")
            .filter((row) => row.partNameText.trim() !== "" || row.unitPrice.trim() !== "")
            .map((row) => ({
              partId: row.partId,
              partNameText: row.partNameText,
              isOverhaulPart: kind === "OVERHAUL" ? row.isOverhaulPart : false,
              quantity: Number(row.quantity) || 0,
              unitPrice: row.unitPrice.trim() === "" ? "0" : row.unitPrice,
            })),
          /**
           * 특이사항은 **케이블에만 있는 칸**이다 — 저장에 싣는 규칙(collectFields)과 같게
           * 가른다. 종류를 되돌려도 칸의 글자는 지우지 않으므로 여기서 한 번 더 가른다.
           */
          remarks: isCable ? remarks : null,
          /**
           * 🔴 품목 표 **전체** — 설명 줄까지 **차례 그대로**. 케이블 모양이 이것을 그린다.
           * 위 items 처럼 종류로 거르면 미리보기에서 설명 줄이 사라져, 받아 본 문서와 다른
           * 종이가 된다. 빈 줄을 거르는 규칙은 저장과 같다(collectFields 의 그 항목).
           */
          itemLines: items
            .filter((row) => row.partNameText.trim() !== "" || row.unitPrice.trim() !== "")
            .map((row) => {
              const isNote = row.lineKind === "NOTE";
              return {
                partId: row.partId,
                kind: row.lineKind,
                partNameText: row.partNameText,
                partSpecText: isCable && !isNote ? row.partSpecText : null,
                isOverhaulPart: row.isOverhaulPart,
                // 설명 줄은 수량 · 단가가 **없다** — 0 으로 접으면 합계에 0원짜리 품목으로 섞인다.
                quantity: isNote ? null : Number(row.quantity) || 0,
                unitPrice: isNote ? null : row.unitPrice,
              };
            }),
        }}
      />
    );
  }

  /**
   * 「수기 견적서 엑셀」 칸 곁의 엑셀 읽기 알림(견적서 ①b). 🔴 엑셀 전용일 때만 그린다 — 끄면
   * 아무것도 없다. 「엑셀과 다른 칸」은 그릴 때마다 **지금 폼 값**으로 다시 뽑는다 — 바꾼 칸
   * (또는 사람이 같게 고친 칸)은 저절로 목록에서 빠진다. 단추는 모두 applyExcelValue 를 탄다.
   * 🔴 **공급가액은 이 목록에 오지 않는다** — 읽는 순간 엑셀 값으로 바꿔 두었으니 「덮지
   * 않았습니다」 목록에 띄우면 화면이 거짓말한다(quote-excel-autofill.ts 의 🔴 예외). 그래서
   * 여기에도 같은 `{ isExcelOnly }` 를 넘긴다 — 바꿀 칸과 제안할 칸의 가름이 한 곳이어야 한다.
   */
  const excelConflicts =
    isExcelOnly && excelAutofill?.status === "read"
      ? planQuoteExcelAutofill(excelFormValues, excelAutofill.fields, { isExcelOnly }).conflicts
      : [];
  /**
   * 🔴 **어느 탭으로 채웠는지**를 알림에 싣는 재료(2026-12-13 — quote-excel-autofill.ts 의
   * QuoteExcelReadSheet). 두 이름을 **그릴 때마다 지금 종류로** 다시 뽑는 것이 요점이다 —
   * 엑셀을 읽은 뒤에 사람이 종류를 바꾸면 폼의 값과 저장 뒤 PDF 가 다른 탭이 되는데, 그때
   * 이 줄이 그 사실을 그 자리에서 말한다(「엑셀과 다른 칸」을 다시 뽑는 것과 같은 장치다).
   *
   * 🔴 탭을 고르는 규칙은 **읽을 때와 같은 함수 하나**다(quoteExcelSheetIndexForKind) —
   * 여기서 따로 세면 「이 탭으로 채웠습니다」가 실제로 읽은 탭과 갈리는 날이 온다.
   * 읽은 탭의 이름을 모르면(통로가 차례를 안 줬다 · 목록에 없다) **아무 말도 하지 않는다.**
   */
  const excelReadSheet =
    excelAutofill?.status === "read"
      ? (() => {
          const readName = quoteExcelSheetNameAt(excelAutofill.sheets, excelAutofill.sheetIndex);
          if (readName === null) return null;
          const kindName = quoteExcelSheetNameAt(
            excelAutofill.sheets,
            quoteExcelSheetIndexForKind(excelAutofill.sheets, kind)
          );
          return { readName, kindName, kind };
        })()
      : null;
  const excelAutofillLines =
    excelAutofill?.status === "failed"
      ? quoteExcelAutofillNoticeLines({ kind: "failed", reason: excelAutofill.reason, code: excelAutofill.code })
      : excelAutofill?.status === "read"
        ? quoteExcelAutofillNoticeLines({
            kind: "read",
            sheet: excelReadSheet,
            filled: excelAutofill.filled,
            overwritten: excelAutofill.overwritten,
            readCount: excelAutofill.readCount,
            conflictCount: excelConflicts.length,
            warnings: excelAutofill.warnings,
          })
        : [];
  const excelAutofillPanel =
    isExcelOnly && excelAutofill !== null ? (
      <QuoteExcelAutofillNotice
        reading={excelAutofill.status === "reading"}
        lines={excelAutofillLines}
        conflicts={excelConflicts}
        disabled={disabled}
        onReplace={(change) => applyExcelValue(change)}
        onReplaceAll={() => excelConflicts.forEach((change) => applyExcelValue(change))}
        onDismiss={() => setExcelAutofill(null)}
      />
    ) : null;

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50">
          {savedQuote ? "견적서 수정" : "새 견적서"}
        </h1>
        <div className="flex gap-2">
          {/* 🔴 **지금 화면의 값으로** 그린다 — 저장 여부와 무관하다.
              새 견적서도 저장하기 전에 어떻게 나갈지 볼 수 있어야 하고(그게
              미리보기의 본래 쓸모다), 수정 중일 때도 DB 의 옛 값이 아니라
              방금 고친 값이 보여야 한다. 예전에는 `/quotes/{id}/print` 로
              보냈는데, 그 통로는 저장된 값을 그려서 고치는 중에 누르면 화면과
              다른 문서가 나왔다. */}
          {/* 🔴 **앱 양식이 없는 종류에는 이 단추가 없다**(2026-09-16 케이블 ③). 미리보기는
              내자 · OH 양식을 그리는 화면이라, 케이블 장을 그리면 **다른 종류의 문서**가 보이고
              그대로 인쇄된다. 그 화면과 받기 통로 둘은 **서버에서도 거절한다** — 여기서 감추는
              것은 「눌러서 실패하는 단추를 두지 않는다」이지 그것이 관문인 것은 아니다.
              못 하는 일을 잠긴 단추로 두지 않는 것은 이 저장소의 규칙이다 — 「왜 안 눌리지」가 된다. */}
          {canGetDocument && (
            <button
              type="button"
              onClick={() => setShowPreview(true)}
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-zinc-700"
            >
              미리보기 · PDF
            </button>
          )}
          {/* 🔴 [견적서 받기]는 2026-10-06 에 없앴다 — 사용자 결정으로 **브라우저로 내려받는
              길을 화면에서 모두 걷어냈다.** 2026-09-15 에는 발행 단추(POST …/issue), 그 뒤로는
              받기 링크(GET …/xlsx)가 이 자리에 있었다. 견적서 엑셀은 [저장]이 사내 공유폴더에
              넣으므로(server/actions/quotes.ts), 받는 길은 아래 [폴더 열기]가 여는 그 폴더다. */}
          {/* [폴더 열기](견적서 ④b) — 공유폴더의 이 견적서 폴더를 PC 의 도우미가 탐색기로 연다.
              파일을 만들지 않으므로 저장하지 않은 변경이 있어도 막지 않는다. 저장 중 · 충돌이면 잠근다.
              🔴 Windows 가 아니면 단추 자체가 없다 — 처음 렌더는 감춘 채 그린다. */}
          {savedQuote && (
            <QuoteFolderOpenButton
              quoteId={savedQuote.id}
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm disabled:opacity-50 dark:border-zinc-700"
              disabled={disabled}
              onOutcome={setFolderOpenOutcome}
            />
          )}
          {/* 취소도 왔던 곳으로 — 수리 건에서 들어왔으면 그 건의 「견적서」 탭,
              아니면 지금까지와 같이 PO/내자 목록이다.
              🔴 2026-11-01 부터 **고친 것이 있으면 먼저 묻는다** — 나가는 길 셋이 같은
              판단 하나를 지난다(아래 <UnsavedLeaveConfirmDialog> · leaveGuard).
              🔴 `type="button"` 인 것이 중요하다 — 폼 안이라 빠뜨리면 [취소]가 저장이 된다. */}
          <button
            type="button"
            onClick={leaveGuard.requestLeave}
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm dark:border-zinc-700"
          >
            취소
          </button>
          <button
            type="submit"
            disabled={disabled}
            className="rounded-md bg-primary-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50 dark:bg-primary-100 dark:text-zinc-900"
          >
            {isSubmitting ? "저장 중…" : "저장"}
          </button>
        </div>
      </div>

      {/* 🔴 **지금 안 되는 일**을 말한다(2026-09-16 케이블 ③). 단추를 말없이 감추면 사람은
          화면이 고장 난 줄 안다 — 무엇이 없고 왜 없는지 한 줄로 적는다. 🔴 문장은 서버가
          거절할 때 돌려주는 것과 **같은 하나**다(domain/quote-document-support.ts) — 두 벌이면
          화면과 통로가 다른 말을 한다. */}
      {!canGetDocument && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          {QUOTE_DOCUMENT_UNSUPPORTED_MESSAGE}
        </p>
      )}

      {/* [폴더 열기] 결과 — 머리의 단추들 바로 아래(견적서 ④b). 도우미가 없으면 설치 파일 안내,
          있으면 「탐색기가 열리지 않았다면 [설치 파일 다시 받기]」. */}
      {folderOpenOutcome && (
        <div className="flex justify-end">
          <QuoteFolderOpenNotice
            outcome={folderOpenOutcome}
            className="max-w-xl rounded-md border border-zinc-200 bg-white p-3 text-right dark:border-zinc-800 dark:bg-zinc-900"
          />
        </div>
      )}

      {submitError && (
        <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
          <p>{submitError}</p>
          {isConflict && (
            <button
              type="button"
              onClick={() => router.refresh()}
              className="mt-2 rounded-md border border-red-300 px-2 py-1 text-xs dark:border-red-800"
            >
              다시 불러오기
            </button>
          )}
        </div>
      )}

      {/* 새 견적서 저장 뒤 파일 올리기 — 진행, 또는 못 올린 것(견적서는 이미 저장됐다). */}
      {attachmentNotice && (
        <div
          role="status"
          className={
            isSubmitting
              ? "rounded-md border border-zinc-300 bg-zinc-50 p-3 text-sm text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
              : "rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
          }
        >
          <p>{attachmentNotice}</p>
          {/* 🔴 여기도 같은 문을 쓴다(2026-11-01) — 저장은 끝났으니 보통은 묻지 않고 바로
              나가지만, 못 올린 파일을 보고 **칸을 더 고쳤다면** 그것은 다시 잃을 글이다. */}
          {createdQuote && !isSubmitting && (
            <button
              type="button"
              onClick={leaveGuard.requestLeave}
              className="mt-2 rounded-md border border-amber-400 px-2 py-1 text-xs dark:border-amber-700"
            >
              목록으로
            </button>
          )}
        </div>
      )}

      {/*
        🔴 [저장]이 지금까지와 다르게 끝났을 때의 **읽고 닫는 알림**(2026-10-31).
           · 「바뀐 내용이 없습니다」  → 닫으면 이 화면에 그대로 머문다(저장되지 않았다).
           · 「승인요청이 반려되었습니다」 → 닫으면 지금까지의 마무리를 이어 탄다
             (PDF 변환 → 저장 팝업 → 왔던 곳으로). 그 사이 단추는 잠긴 채다.
        🔴 저절로 닫히는 저장 팝업을 쓰지 않는다 — 읽기 전에 사라진다(NoticePopup 머리말).
        🔴 **줄이 하나 더 붙을 수 있다**(2026-12-11 — saveNoticeExtraLines): 「안 바뀜 × 엑셀
           전용」은 그 자리에서 PDF 변환을 다시 돌리므로, 그 결과를 저장 결과 바로 아래에
           이어 적는다. 그 길이 아니면 비어 있어 지금까지와 한 글자도 다르지 않다.
      */}
      {saveNotice !== null && (
        <NoticePopup
          title={QUOTE_SAVE_NOTICE_TITLES[saveNotice]}
          lines={[QUOTE_SAVE_NOTICE_LINES[saveNotice], ...saveNoticeExtraLines]}
          onClose={() => {
            const closed = saveNotice;
            setSaveNotice(null);
            if (closed === "APPROVAL_AUTO_REJECTED" && savedQuote) {
              void finishSaveAfterNotice(savedQuote.id);
            }
          }}
        />
      )}

      {/* 🔴 [저장] 뒤 엑셀 → PDF 변환의 **결과**(견적서는 이미 저장됐다). 도는 중은 팝업이 맡는다(2026-10-12).
          나가는 단추는 위 [목록으로]와 같은 문을 쓴다(2026-11-01). */}
      <QuoteSavePdfNotice lines={pdfNoticeLines} busy={pdfConverting} onLeave={leaveGuard.requestLeave} />

      {/*
        🔴 **저장 안 된 내용을 두고 나가려 할 때 묻는 창** (2026-11-01).
        글자도 단추 셋도 사용자가 정한 것이고, **보고서와 같은 한 벌**을 쓴다
        (common/UnsavedLeaveConfirmDialog.tsx 머리말 — 두 벌이면 한쪽만 고쳐진다).
        [저장]은 이 폼의 `requestSubmit()` 을 불러 **지금 저장 흐름을 그대로** 탄다.
      */}
      <UnsavedLeaveConfirmDialog
        isOpen={leaveGuard.asking}
        canSave={!disabled}
        cannotSaveReason={
          isConflict
            ? "다른 사람이 먼저 저장해서 지금은 저장할 수 없습니다. [취소]를 누르고 [다시 불러오기]로 최신 내용을 확인해 주세요."
            : "저장이 도는 중입니다. [취소]를 눌러 끝날 때까지 기다려 주세요."
        }
        /* 🔴 어디로 나가는지는 화면이 정한다 — 수리 건에서 들어왔으면 그 건의 「견적서」
           탭이라 「견적서 목록」이 거짓말이 된다. 주소를 글자로 풀 길이 여기 없어
           「왔던 목록」으로 적는다(둘 다 견적서 목록이다). */
        destinationLabel={returnHref === null ? "견적서 목록" : "왔던 목록"}
        onSave={leaveGuard.saveAndLeave}
        onLeave={leaveGuard.leaveWithoutSaving}
        onCancel={leaveGuard.dismiss}
      />

      {/*
        🔴 **결재가 올라가 있는 장을 고쳐 저장하려 할 때 묻는 창** (2026-11-19).
        문구도 단추 둘도 사용자가 정한 그대로다(QuoteApprovalSaveConfirmDialog).
        🔴 [저장]은 **지금 저장 흐름을 그대로** 탄다 — 창이 저장을 따로 짓지 않는다.
           `requestSubmit()` 이 아니라 `saveQuote()` 인 것이 중요하다: 폼 submit 으로
           되돌아가면 위 handleSubmit 이 이 창을 **또** 띄워 끝나지 않는다.
        🔵 그래서 **건너뛰는 검사가 있는가**를 확인했다 — 없다. 이 폼의 칸에는 네이티브
           `required` 가 하나도 붙어 있지 않고(필수 칸 판정은 서버가 해서 `fieldErrors`
           로 돌아온다), 그 서버 검사는 `saveQuote` 안에 그대로 있다. 🔴 언젠가 칸에
           `required` 를 붙이는 날에는 이 자리를 다시 봐야 한다 — 그때는 창을 띄우기
           **전에**(폼 submit 이 시작될 때) 이미 검사가 끝나 있어야 뜻이 맞는다.
        🔴 [취소]는 **창만 닫는다** — 저장도, 나가기도, 적어 둔 값도 건드리지 않는다
           (위 handleSubmit 머리말의 마지막 절).
      */}
      <QuoteApprovalSaveConfirmDialog
        isOpen={askApprovalSave}
        onSave={() => {
          setAskApprovalSave(false);
          void saveQuote();
        }}
        onCancel={() => setAskApprovalSave(false)}
      />


      {/* ── 인수번호로 불러오기 ───────────────────────────────────────────
          🔴 **케이블 견적서에는 없다**(2026-09-16 케이블 ③). 이 구역이 하는 일은 수리 건
          하나를 골라 그 장비의 값을 끌어오고 `repairCaseId` 를 잇는 것인데, 케이블 견적서는
          고칠 물건이 없는 별도 견적서다(schema/quotes.ts 의 'CABLE 은 수리품에 딸린 장이
          아니다'). 검증도 수리 건을 선택 사항으로 본다 — 이어야 할 것이 없다.

          🔴 **이미 이어져 있던 연결은 끊지 않는다** — 내자로 만들어 어느 건에 붙여 둔 장을
          케이블로 바꿔도 `repairCaseId` 는 그대로 보낸다. 끊으면 그 건의 「견적서」 탭에서
          이 장이 소리 없이 사라지고, 되돌릴 길이 화면에 없다. */}
      {!isCable && (
      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-sm font-medium text-zinc-900 dark:text-zinc-50">인수번호로 불러오기</h2>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          접수 건의 고객사 · 모델명 · L/N · S/N · 신고증상을 아래 칸에 채우고, 그 건에 출고된 부품을
          참고용으로 보여 줍니다. 누르기 전에는 아무것도 바뀌지 않습니다.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className={editLabelClass}>인수번호</span>
            <input
              value={intakeNumberText}
              onChange={(e) => setIntakeNumberText(e.target.value)}
              placeholder="D260706"
              className={editInputClass}
              disabled={disabled}
            />
          </label>
          <button
            type="button"
            onClick={handleLookup}
            disabled={disabled || isLookingUp}
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm disabled:opacity-50 dark:border-zinc-700"
          >
            {isLookingUp ? "불러오는 중…" : "불러오기"}
          </button>
        </div>
        {fieldErrors.intakeNumberText && <p className={editErrorClass}>{fieldErrors.intakeNumberText}</p>}
        {lookupMessage && (
          <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">{lookupMessage}</p>
        )}
        {repairCaseId && (
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            접수 건에 연결되어 있습니다. 아래 값을 고쳐도 그 접수 건은 바뀌지 않습니다.
          </p>
        )}
      </section>
      )}

      {/* ── 상단 정보 ───────────────────────────────────────────────────── */}
      <section className="grid gap-4 rounded-lg border border-zinc-200 bg-white p-4 sm:grid-cols-2 dark:border-zinc-800 dark:bg-zinc-900">
        {/* 종류가 첫 칸이다 — 무엇을 만드는지 정하고 나머지를 채운다.
            **O/H 대상 판정과는 별개다**: 대상품이어도 일반 견적서와 OH 견적서를
            모두 발행하므로(사용자 확인), 아래 배지는 알려 주기만 하고 이 칸을
            자동으로 바꾸지 않는다. */}
        <Field label="견적서 종류" error={fieldErrors.kind} required>
          <select
            value={kind}
            // 종류를 바꾸면 따라 일어나는 일(오버홀 규칙 · 양식 기본 목록)은 changeKind 한 곳이다 —
            // 엑셀 자동 채우기의 [엑셀 값으로 바꾸기]도 같은 함수를 부른다(견적서 ①b).
            onChange={(e) => changeKind(e.target.value as QuoteKind)}
            className={editInputClass}
            disabled={disabled}
          >
            {QUOTE_KINDS.map((value) => (
              <option key={value} value={value}>
                {quoteKindLabels[value]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="발행번호" error={fieldErrors.quoteNumber} required>
          {/* 🔴 자유 입력 그대로다 — 제안을 받아도 읽기 전용으로 만들지 않는다(2026-10-06). */}
          <input
            value={quoteNumber}
            onChange={(e) => setQuoteNumber(e.target.value)}
            placeholder="DSS 2026-077"
            className={editInputClass}
            disabled={disabled}
          />
          {/* 미리 적어 둔 번호라는 것과 고쳐도 된다는 것을 알린다. 사람이 한 글자라도 고치면
              값이 제안과 달라져 이 줄은 저절로 사라진다. */}
          {quoteNumberSuggestion !== null && quoteNumber === quoteNumberSuggestion.value && (
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {/* 🔵 2026-12-04 — 곁말이 **출처마다 다르다**. O/H 번호는 공유폴더가 아니라
                  이 건의 내자 견적서에서 왔다. 가르는 일은 도메인 함수 하나가 한다. */}
              {quoteNumberSuggestionHintText(quoteNumberSuggestion.source)}
            </p>
          )}
        </Field>
        <Field label="발행일자" error={fieldErrors.quoteDate} required>
          <input
            type="date"
            // 연도를 네 자리로 묶는다(date-input-limits.ts) — 없으면 연도 칸이
            // 여섯 자리를 받아 월로 넘어가지 않는다.
            max={DATE_INPUT_MAX}
            value={quoteDate}
            // 사람이 고치면 「손댐」이 켜진다 — 엑셀 자동 채우기가 그 날짜를 덮지 않는다(editQuoteDate).
            onChange={(e) => editQuoteDate(e.target.value)}
            className={editInputClass}
            disabled={disabled}
          />
        </Field>
        {/* ── 공급처 — 고르거나 새로 적는다 (2026-11-06) ─────────────────────
            🔴 **자유 입력을 막지 않는다.** `<datalist>` 라 목록에 없는 글자도 그대로
            쳐진다 — 마스터에 없는 거래처로 한 장 내는 일이 있고, 그 결정은 지금도
            그대로다(validation/quote-input.ts 의 「id 는 비어도 된다」).

            🔴 **견적서 갈래 셋이 이 칸 하나를 똑같이 쓴다**(내자 · OH · 기타). 갈래로
            가르지 않는 것은 일부러다: 한 칸이 화면마다 다르게 굴면 사람은 어디서 무엇이
            일어나는지 외워야 한다. 특히 **기타 견적서에는 인수번호로 불러오기 구역이
            없어서**, 이 고르개가 그 갈래가 고객사 마스터와 이어지는 **유일한 길**이다.

            고르개의 규칙(정확히 맞을 때만 잇는다 · 단추를 눌러야 만든다 · 취소된다)은
            전부 quote-customer-pick.ts 에 있다 — 여기서는 그 답을 그리기만 한다. */}
        <Field
          label="공급처"
          /* 🔴 서버가 돌려줄 수 있는 공급처 칸의 오류 셋을 **한 자리에** 보인다 — 이 화면에는
             고객사 id 를 고르는 칸이 따로 없어서, `customerId` · `newCustomerName` 쪽 문장을
             그대로 두면 어디에도 안 붙고 사람은 왜 저장이 안 되는지 모른다. */
          error={fieldErrors.customerNameText ?? fieldErrors.newCustomerName ?? fieldErrors.customerId}
          required
        >
          <input
            list="quoteCustomerName-suggestions"
            /* 브라우저가 기억한 옛 입력이 제안 목록을 덮지 않게 — 접수 폼의 같은 칸과 같다. */
            autoComplete="off"
            value={customerNameText}
            // 이름을 고치면 고객사 연결도 따라간다(editCustomerName — [엑셀 값으로 바꾸기]도 같은 길).
            onChange={(e) => editCustomerName(e.target.value)}
            placeholder="ICD Co.,Ltd"
            className={editInputClass}
            disabled={disabled}
          />
          <datalist id="quoteCustomerName-suggestions">
            {customerSuggestions.map((option) => (
              <option key={option.id} value={option.name} />
            ))}
          </datalist>
          {customerPickState === "LINKED" && (
            <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
              ✓ 등록된 고객사와 연결됩니다.
            </p>
          )}
          {customerPickState === "CREATE_NEW" && (
            <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
              ✓ 새 고객사 &apos;{customerNameText.trim()}&apos;로 등록됩니다.{" "}
              <button
                type="button"
                onClick={() => toggleCustomerCreateNew(false)}
                disabled={disabled}
                className="underline disabled:opacity-50"
              >
                취소
              </button>
            </p>
          )}
          {customerPickState === "UNLINKED" && (
            <div className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
              <button
                type="button"
                onClick={() => toggleCustomerCreateNew(true)}
                disabled={disabled}
                className="underline hover:text-zinc-900 disabled:opacity-50 dark:hover:text-zinc-100"
              >
                새 고객사로 등록: &apos;{customerNameText.trim()}&apos;
              </button>
              {/* 🔴 **누르지 않아도 저장된다**는 것을 말해 둔다 — 안 적으면 사람은 이 단추를
                  저장의 전제 조건으로 읽고, 한 장 내려던 거래처를 마스터에 올리게 된다. */}
              <p className="mt-0.5 text-zinc-500 dark:text-zinc-500">
                누르지 않아도 저장됩니다 — 그때는 적은 글자만 남고 고객사 마스터와 이어지지 않습니다.
              </p>
            </div>
          )}
        </Field>
        <Field label="품명(건명)" error={fieldErrors.subject} required>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="RFK300FH-AD1 Bias Fwd Drop 수리 件"
            className={editInputClass}
            disabled={disabled}
          />
          {/* 종류를 OH 로 바꾸거나 모델명·신고증상을 고친 뒤 다시 지을 수
              있다. 불러오기 때 지어 준 값은 그 시점의 종류 기준이다. */}
          {suggestedSubject !== "" && suggestedSubject !== subject && (
            <div className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
              <button
                type="button"
                onClick={() => setSubject(suggestedSubject)}
                disabled={disabled}
                className="rounded border border-zinc-300 px-2 py-0.5 text-xs disabled:opacity-50 dark:border-zinc-700"
              >
                자동으로 채우기
              </button>{" "}
              <span className="break-all">{suggestedSubject}</span>
            </div>
          )}
        </Field>
        {/* ── 물건 정보 — 내자 · OH 에만 있다 (2026-09-17 사용자 요청) ────────
            케이블 견적서 양식에는 모델명 · L/N · S/N · 신고증상 칸이 **없다.** 고칠 물건이
            아니라 파는 케이블을 적는 장이라 적을 자리가 없어, 케이블에서는 그리지 않는다
            (인수번호로 불러오기 구역을 접는 것과 같은 까닭이다).

            🔴 **감추기만 하고 지우지는 않는다** — 아래 작업비 구역과 일부러 다르다.
            그쪽은 감춘 값이 합계에 섞이므로 collectFields 가 비워 보내지만, 이 네 값은
            섞일 합계가 없다. 게다가 엑셀 자동 채우기가 이 칸들을 채우고
            (quote-excel-autofill 의 fills), 종류를 케이블로 바꿨다 되돌리면 적어 둔 것이
            그대로 돌아와야 한다. 그래서 상태도 저장도 한 글자도 건드리지 않았다.

            🔴 네 덩이를 하나로 묶지 않은 까닭 — 묶으면 `{!isCable && ( <>` 가 두 벌이 되어,
            작업 구역이 접히는지 원본 글자로 보는 시험(quote-edit-cable ㉡)이 작업 구역
            대신 이 덩이를 집는다. 덩이마다 조건을 붙이면 그 시험이 제자리를 가리킨다. */}
        {!isCable && (
          <Field label="모델명" error={fieldErrors.modelNameText}>
            <input value={modelNameText} onChange={(e) => setModelNameText(e.target.value)} className={editInputClass} disabled={disabled} />
          </Field>
        )}
        {!isCable && (
          <div className="grid grid-cols-2 gap-4">
            <Field label="L/N" error={fieldErrors.lotNumberText}>
              <input value={lotNumberText} onChange={(e) => setLotNumberText(e.target.value)} className={editInputClass} disabled={disabled} />
            </Field>
            <Field label="S/N" error={fieldErrors.serialNumberText}>
              <input value={serialNumberText} onChange={(e) => setSerialNumberText(e.target.value)} className={editInputClass} disabled={disabled} />
            </Field>
          </div>
        )}
        {/* S/N 에 생산 연월이 들어 있어 O/H 4년 기준을 볼 수 있다.
            형식이 다른 S/N 이면 아무것도 그리지 않는다(domain/overhaul.ts).
            🔴 S/N 칸과 함께 접는다 — 칸이 없으면 근거가 화면에 없는 딱지가 된다. */}
        {!isCable && (
          <div className="sm:col-span-2">
            <OverhaulBadge serialNumber={serialNumberText} referenceDate={new Date()} />
          </div>
        )}
        {!isCable && (
          <div className="sm:col-span-2">
            <Field label="신고증상" error={fieldErrors.faultDescriptionText}>
              <textarea
                value={faultDescriptionText}
                onChange={(e) => setFaultDescriptionText(e.target.value)}
                className={`${editInputClass} min-h-20 resize-y`}
                disabled={disabled}
              />
            </Field>
          </div>
        )}
        <Field label="유효기간" error={fieldErrors.validity} hint="비우면 양식 문구(발행일로부터 4주)">
          <input value={validity} onChange={(e) => setValidity(e.target.value)} className={editInputClass} disabled={disabled} />
        </Field>
        {/* 🔴 안내 글을 손으로 적지 않는다(2026-12-16) — 전에 여기 적혀 있던
            「발주일로부터 3주 이내」는 **제너레이터 내자 양식에만** 맞는 글자였고,
            매쳐 견적서를 만드는 사람에게는 거짓이었다. 이제 문서에 실제로 들어갈
            그 상수를 그대로 보여 준다. */}
        <Field label="납기" error={fieldErrors.delivery} hint={`비우면 ${QUOTE_DEFAULT_DELIVERY_TERM}`}>
          <input value={delivery} onChange={(e) => setDelivery(e.target.value)} className={editInputClass} disabled={disabled} />
        </Field>
        <Field label="결재조건" error={fieldErrors.payment} hint="비우면 양식 문구(귀사 결제 조건)">
          <input value={payment} onChange={(e) => setPayment(e.target.value)} className={editInputClass} disabled={disabled} />
        </Field>

        {/* ── 특이사항 (케이블 견적서 양식 10번, 2026-09-16) ──────────────
            🔴 **케이블 견적서에만 있다** — 내자 · OH 양식에는 이 항목이 자체가 없어,
            거기서 적으면 어디에도 나가지 않는 글이 된다. 여러 줄이 들어가므로
            textarea 이고, 줄바꿈은 적은 그대로 저장된다(schema/quotes.ts 의 remarks). */}
        {isCable && (
          <div className="sm:col-span-2">
            <Field
              label="특이사항"
              error={fieldErrors.remarks}
              hint="기타 견적서 양식의 10번 항목 · 여러 줄"
            >
              <textarea
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="예) 케이블 길이는 발주 시 확정합니다."
                className={`${editInputClass} min-h-20 resize-y`}
                disabled={disabled}
              />
            </Field>
          </div>
        )}

        {/* ── 엑셀 전용 (2026-09-15 Q3) ──────────────────────────────────
            켜면 아래 부품 · 작업 구역을 접고 공급가액을 손으로 받는다. 켜고 끄는 판정은
            toggleExcelOnly 한 곳 — 줄이 있으면 먼저 묻는다. */}
        <div className="flex flex-col gap-3 border-t border-zinc-200 pt-4 sm:col-span-2 dark:border-zinc-800">
          <ExcelOnlySwitch checked={isExcelOnly} disabled={disabled} onToggle={(next) => toggleExcelOnly(next)} />
          {isExcelOnly && (
            <div className="max-w-md">
              {/* 🔴 **별표(required)를 떼었다**(2026-12-11 사용자 요청 — validation/quote-input.ts 의
                  「엑셀 전용 견적서의 규칙」 2번). 비워 두고도 저장된다. 붙여 두면 화면이 거짓말을
                  하고, 쓰는 분은 저장이 막히는 줄 알고 아무 숫자나 적게 된다. */}
              <Field
                label="공급가액(부가세 별도)"
                error={fieldErrors.manualSupplyAmount}
                hint="엑셀에 적은 공급가액 그대로 — 모르면 비워 두어도 저장됩니다"
              >
                {/* 세 자리마다 콤마를 붙여 보여 준다 — 들고 있는 값은 콤마 없는 그대로다. */}
                <AmountInput value={manualSupplyAmount} onValueChange={setManualSupplyAmount} placeholder="0" className={editInputClass} disabled={disabled} />
              </Field>
            </div>
          )}
          {/* 접힌 구역의 오류 — 줄이 남아 서버가 거절했으면 여기에 보인다(그 자리는 접혀 있다). */}
          {isExcelOnly &&
            [fieldErrors.items, fieldErrors.workScopeLines, fieldErrors.repairTasks]
              .filter((message): message is string => Boolean(message))
              .map((message) => (
                <p key={message} className={editErrorClass}>
                  {message}
                </p>
              ))}
        </div>
      </section>

      {/* ── 견적서 파일(결재 PDF · 수기 엑셀) ─────────────────────────────
          상단 정보 바로 아래. 수정 화면에서는 [저장]과 따로 곧바로 반영되고, 새 견적서는
          [저장] 뒤에 올라간다(QuoteAttachmentsSection.tsx 머리말).

          🔴 **엑셀 전용일 때만 그린다**(2026-10-16 사용자 요청 — 「견적서 파일 구역을
             없애줘」). 보통 견적서에서는 이 구역이 쓸 일이 거의 없는데 자리만 차지했다.
             🔴 **통째로 없애지는 않는다** — 그 안의 「수기 견적서 엑셀」 칸은 엑셀 전용
             견적서에서 **고객에게 나가는 견적서 그 자체**라, 없애면 엑셀 전용 견적서를
             만들 길이 함께 사라진다. 그래서 **보통 견적서에서만 감춘다**(사용자 결정).
          🔵 바꾼 것은 **그리느냐 마느냐 하나**다 — 훅(useQuoteAttachments)도 올리기 통로도
             첨부 분류도 그대로고, 엑셀 전용을 켠 화면은 한 글자도 달라지지 않는다. */}
      {isExcelOnly && (
        <QuoteAttachmentsSection
          controller={attachments}
          isExcelOnly={isExcelOnly}
          disabled={disabled}
          excelSlotDetails={excelAutofillPanel}
        />
      )}

      {/* ── 엑셀 전용이면 부품 · 작업 구역을 접는다 (2026-09-15 Q3) ──────
          줄은 켤 때 비웠고(저장 전에 끄면 돌아온다), 금액은 위의 공급가액 칸이 받는다.
          아래 세 구역(O/H 템플릿 · 출고된 부품 · 부품 비용과 그 안의 수리 작업 · 작업
          내역 · 작업비)은 들여쓰기를 바꾸지 않고 이 조건으로만 감쌌다. */}
      {isExcelOnly ? (
        <section className="rounded-lg border border-dashed border-zinc-300 p-4 text-xs text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
          <p>
            엑셀 전용 견적서 — 부품 · 수리 작업 · 작업 내역 · 작업비 구역을 접었습니다. 금액은 위의 공급가액이고,
            「수기 견적서 엑셀」 칸에 붙인 파일이 곧 보낸 견적서입니다.
          </p>
          {excelOnlyStash !== null && (
            <p className="mt-1">켤 때 비운 줄은 저장하기 전에 엑셀 전용을 끄면 그대로 돌아옵니다.</p>
          )}
        </section>
      ) : (
      <>
      {/* ── O/H 템플릿 부품──────────────────────────────────────────────
          🔴 **O/H 견적은 부품을 출고하기 전에 낸다**(2026-08-31 사용자 확인).
          얼마에 할지를 먼저 알려 주고 승인을 받은 뒤에 뜯기 시작하므로, 그 시점에
          아래 「출고된 부품」은 비어 있는 것이 정상이다. 청구할 부품은 이 기종의
          O/H 템플릿이 답한다.

          O/H 견적서일 때만 그린다. 내자 견적서에는 이 칸 자체가 없다. */}
      {kind === "OVERHAUL" && (
        <QuoteReferenceFoldSection
          fold={ohTemplateFold}
          tone="SKY"
          titleNote={ohTemplateValue ? ohTemplateValue.name || "이름 없음" : null}
        >
          {/* 🔴 **못 받아 온 것을 「없다」로 그리지 않는다**(2026-10-16). 템플릿은 이제 재고
              관리에서 오므로, 저쪽이 꺼진 날 아래 빈 상태 문구를 그리면 「이 모델에 템플릿이
              이어져 있지 않습니다」가 떠서 사람이 멀쩡히 이어 둔 설정을 뒤지러 간다.
              🔵 말투는 부품 요청 칸과 같다(components/repair-cases/detail/PartRequestSection.tsx). */}
          {ohTemplate.status !== "ok" ? (
            <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
              O/H 부품 템플릿을 재고 관리에서 불러오지 못했습니다 —{" "}
              {inventoryUnreachableMessage(ohTemplate.reason)} 이 기종에 템플릿이{" "}
              <b>없는 것이 아니라 확인하지 못한 것</b>입니다. 부품은 아래 부품 비용 칸에 손으로
              적을 수 있습니다.
            </p>
          ) : ohTemplateParts.length === 0 ? (
            // 못 담는 이유가 넷이고 **고쳐야 할 자리가 다 다르다.** 한 문장으로
            // 뭉치면 사람이 어디로 가야 하는지 알 수 없다.
            //
            // 🔴 **「직전 불러오기가 값 없이 끝났다」를 맨 앞에서 본다**(2026-09-22).
            // 못 찾거나 오류로 끝나면 세 사본을 비우는데 `repairCaseId` 는 사람이 칠
            // 수 있는 칸이라 앞 건의 값이 남는다 — 그러면 아래 둘째 갈래가 열려
            // 「모델에 템플릿이 이어져 있지 않습니다」를 띄우고, 사람이 재고 관리
            // 화면을 헛되게 뒤진다. 처음 연 폼에서 없는 번호를 불러 본 경우
            // (`repairCaseId` 도 null)에도 「먼저 불러오세요」보다 이 문구가 사실에
            // 가깝다 — 이미 눌렀고 못 찾은 것이다.
            //
            // 오류 갈래도 **같은 문구**를 쓴다. 두 경우 모두 사람이 할 일이 「위
            // 인수번호 칸의 안내를 보고 다시 불러오기」로 같고, 오류 쪽의 까닭(서버가
            // 준 글자)은 그 칸에 이미 그대로 적혀 있다. 여기서 둘을 갈라 적으면 같은
            // 지시를 두 번 다르게 말하게 된다.
            <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
              {lookupMissed
                ? "인수번호를 불러오지 못해 O/H 부품을 가져오지 못했습니다 — 위 인수번호 칸의 안내를 확인하고 번호를 고친 뒤 [불러오기]를 다시 눌러 주세요."
                : repairCaseId === null
                  ? "인수번호를 먼저 불러오면 그 장비의 기종에 맞는 O/H 부품을 여기서 담을 수 있습니다."
                  : ohTemplateValue === null
                    ? /* 🔴 이어 주는 자리가 **재고 관리 시스템**으로 옮겨갔다(2026-10-16) —
                         A/S 안의 메뉴를 가리키던 문구를 그대로 두면 사람이 이 시스템을 뒤진다. */
                      "이 장비의 제품 모델에 O/H 부품 템플릿이 이어져 있지 않습니다 — 재고 관리 시스템 › O/H 부품 템플릿에서 이 제품 모델을 이어 주세요."
                    : `${ohTemplateValue.name || "이"} 템플릿에 담긴 부품이 없습니다 — 재고 관리 시스템 › O/H 부품 템플릿에서 부품을 넣어 주세요.`}
            </p>
          ) : (
            <>
              <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
                단가는 재고 관리에 적어 둔 <b>O/H 견적가</b>가 따라옵니다 — 출고된 부품이 일반
                견적가를 쓰는 것과 다릅니다. 담은 줄은 견적서의 <b>2) OH 부품 비용</b> 칸으로
                갑니다. 줄에 적히는 이름은 <b>고객사 품명</b>이라, 그 이름이 없는 부품은 담을 수
                없습니다 — 재고 관리에서 채운 뒤 [불러오기]를 다시 눌러 주세요.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => addOhTemplateParts(addableOhTemplateParts)}
                  disabled={disabled || addableOhTemplateParts.length === 0}
                  className="rounded border border-sky-500 bg-white px-2 py-1 text-xs font-medium text-sky-900 disabled:opacity-50 dark:border-sky-600 dark:bg-zinc-900 dark:text-sky-200"
                >
                  {addableOhTemplateParts.length > 0
                    ? `O/H 템플릿에서 불러오기 (${addableOhTemplateParts.length}종)`
                    : unaddedOhTemplateParts.length === 0
                      ? "전부 담았습니다"
                      : "담을 수 있는 줄이 없습니다"}
                </button>
                <span className="text-xs text-zinc-600 dark:text-zinc-300">
                  이미 담은 것은 건너뜁니다. 담은 뒤에도 줄마다 고치거나 지울 수 있습니다.
                </span>
              </div>
              <ul className="mt-2 flex flex-col gap-1">
                {ohTemplateParts.map((part) => {
                  const added = addedSourceKeys.has(part.sourceKey);
                  const option = part.option;
                  const addable = canAddQuoteIntakeLine(option);
                  return (
                    <li key={part.sourceKey} className="flex flex-wrap items-center gap-2 text-sm">
                      {/* 🔴 줄에 **적힐 이름**은 고객사 품명이다. 없으면 고르개와 **같은 문구**로
                          까닭을 적고 담기를 막는다 — 🔵 감추지는 않는다(목록에서 사라지면 사람이
                          청구를 빠뜨린다). */}
                      {addable ? (
                        <span className="text-zinc-800 dark:text-zinc-200">
                          {partPickName(option, "customer")}
                        </span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-400">
                          {option === null
                            ? OH_TEMPLATE_PART_NOT_LINKED_MESSAGE
                            : CUSTOMER_PART_NAME_REQUIRED_MESSAGE}
                        </span>
                      )}
                      {/* 어느 부품인지 알아보는 자리 — 템플릿에 적힌 이름과 재고의 품명이 다를 수 있다. */}
                      <span className="text-xs text-zinc-500 dark:text-zinc-400">
                        {option === null ? part.templateName : quoteIntakePartDetail(option)}
                      </span>
                      <span className="text-xs text-zinc-500 dark:text-zinc-400">{part.quantity}개</span>
                      <span className="text-xs text-zinc-500 dark:text-zinc-400">
                        {isPriceUnset(part.overhaulUnitPrice) ? (
                          /* 🔴 「미정」이지 0원이 아니다 — 일반 견적가로 때우지도 않는다. */
                          <span className="text-amber-700 dark:text-amber-400">O/H 견적가 미정</span>
                        ) : (
                          `O/H 견적가 ₩${AMOUNT_FORMAT.format(Number(part.overhaulUnitPrice))}`
                        )}
                      </span>
                      {added ? (
                        <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">담김 ✓</span>
                      ) : (
                        addable && (
                          <button
                            type="button"
                            onClick={() => addOhTemplateParts([part])}
                            disabled={disabled}
                            className="rounded border border-zinc-300 px-2 py-0.5 text-xs disabled:opacity-50 dark:border-zinc-700"
                          >
                            부품 줄에 담기
                          </button>
                        )
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </QuoteReferenceFoldSection>
      )}

      {/* ── 사용한 부품 (참고) ────────────────────────────────────────────
          🔴 케이블 견적서에는 그리지 않는다 — 출고된 부품은 수리 건에 딸린 값이고, 그
          종류에는 수리 건이 없다. (내자로 불러온 뒤 종류만 바꾼 장에서도 감춘다.) */}
      {/* ──────────────────────────────────────────────────────────────────
          내자 견적서에서 물려받기 (2026-12-04 사용자 요청)

          🔴 **O/H 견적서에서만 뜬다.** 내자 견적서를 쓰면서 제 부품을 저에게 다시
          담으라고 권하는 꼴이 되면 안 되고, 케이블은 아예 다른 양식이다.
          🔵 구역 자체는 담을 줄이 하나도 없으면 안 그린다 — 「물려받을 것이 없다」를
          빈 상자로 말하면 화면만 길어진다. 내자 견적서가 있다는 사실은 아래
          안내 문구가 말한다. */}
      {kind === "OVERHAUL" && domesticCarryover !== null && domesticCarryover.parts.length > 0 && (
        <QuoteReferenceFoldSection fold={carryoverFold} tone="SKY" titleNote="(참고용)">
          <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
            <b>{domesticCarryover.quoteNumber}</b>
            <span className="text-zinc-500 dark:text-zinc-400"> ({domesticCarryover.quoteDate})</span> 에 적은
            부품입니다. 담으면 품명 · 수량 · 단가가 <b>그 견적서에 적힌 그대로</b> 들어오고,{" "}
            <b>O/H 부품이 아닌</b> 줄로 — 양식의 <b>1) 부품 비용</b> 칸으로 — 갑니다. 재고의 값으로 다시
            셈하지 않습니다.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => addDomesticCarryoverParts(unaddedCarryoverParts)}
              disabled={disabled || unaddedCarryoverParts.length === 0}
              className="rounded border border-zinc-400 bg-white px-2 py-1 text-xs font-medium text-zinc-800 disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
            >
              {unaddedCarryoverParts.length > 0
                ? `내자 견적서의 부품 ${unaddedCarryoverParts.length}줄 전부 담기`
                : "전부 담았습니다"}
            </button>
            <span className="text-xs text-zinc-600 dark:text-zinc-300">
              담은 뒤에도 줄마다 고치거나 지울 수 있습니다.
            </span>
          </div>
          <ul className="mt-2 flex flex-col gap-1">
            {domesticCarryover.parts.map((part) => {
              const added = addedSourceKeys.has(part.sourceKey);
              return (
                <li key={part.sourceKey} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-zinc-800 dark:text-zinc-200">{part.partNameText}</span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">{part.quantity}개</span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    {isPriceUnset(toPriceFieldValue(part.unitPrice)) ? (
                      // 🔵 「0 원」과 「안 적음」은 다른 값이다 — 0 을 「미정」으로 적으면
                      //    무상 부품이 금액 미정으로 둔갑한다.
                      <span className="text-amber-700 dark:text-amber-400">단가 미정</span>
                    ) : (
                      `₩${AMOUNT_FORMAT.format(Number(part.unitPrice))}`
                    )}
                  </span>
                  {added ? (
                    <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">담김 ✓</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => addDomesticCarryoverParts([part])}
                      disabled={disabled}
                      className="rounded border border-zinc-400 bg-white px-2 py-0.5 text-xs text-zinc-800 disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
                    >
                      담기
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </QuoteReferenceFoldSection>
      )}

      {!isCable && (usedParts.status !== "ok" || usedParts.value.length > 0) && (
        <QuoteReferenceFoldSection fold={usedPartsFold} tone="AMBER" titleNote="(참고용)">
          {/* 🔴 **못 받아 온 것을 「없다」로 그리지 않는다**(2026-10-16). 이 목록은 이제 재고
              관리에서 오고, 저쪽이 꺼진 날 구역을 통째로 감추면 화면이 「이 건에 나간 부품이
              없다」고 말한 것과 같다 — 사람은 그 말을 믿고 청구를 빠뜨린다. */}
          {usedParts.status !== "ok" ? (
            <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
              이 건에 출고된 부품을 재고 관리에서 불러오지 못했습니다 —{" "}
              {inventoryUnreachableMessage(usedParts.reason)} 나간 부품이{" "}
              <b>없는 것이 아니라 확인하지 못한 것</b>입니다. 재고 관리에서 이 건의 반출 내역을
              확인하고 아래 부품 비용 칸에 적어 주세요.
            </p>
          ) : (
            <>
          <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300">
            재고에서 나간 것과 청구하는 것이 늘 같지는 않습니다. 담을 것만 골라 주세요. 단가는 재고 관리에
            부품마다 적어 둔 <b>견적가</b>가 따라오고, 정해 두지 않았으면 빈칸으로 들어옵니다. 줄에 적히는
            이름은 <b>고객사 품명</b>이라, 그 이름이 없는 부품은 담을 수 없습니다 — 재고 관리에서 채운 뒤
            [불러오기]를 다시 눌러 주세요.
          </p>
          {/* 일괄 담기. 출고된 부품이 열 종을 넘는 일이 흔한데 하나씩 누르게
              두면 사람이 중간에 하나를 빠뜨리고, 빠뜨린 것은 청구에서 통째로
              사라진다. **이미 담은 것은 건너뛴다** — 두 번 담기면 청구가 두 배가
              되고 화면만 봐서는 실수인지 뜻인지 구별되지 않는다. */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => addUsedParts(addableUsedParts)}
              disabled={disabled || addableUsedParts.length === 0}
              className="rounded border border-zinc-400 bg-white px-2 py-1 text-xs font-medium text-zinc-800 disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-100"
            >
              {addableUsedParts.length > 0
                ? `출고된 부품 ${addableUsedParts.length}종 전부 담기`
                : unaddedUsedParts.length === 0
                  ? "전부 담았습니다"
                  : "담을 수 있는 줄이 없습니다"}
            </button>
            <span className="text-xs text-zinc-600 dark:text-zinc-300">
              담은 뒤에도 줄마다 고치거나 지울 수 있습니다.
            </span>
          </div>
          <ul className="mt-2 flex flex-col gap-1">
            {usedParts.value.map((part) => {
              const added = addedSourceKeys.has(part.sourceKey);
              const option = part.option;
              const addable = canAddQuoteIntakeLine(option);
              return (
              <li key={part.sourceKey} className="flex flex-wrap items-center gap-2 text-sm">
                {/* 🔴 줄에 **적힐 이름**은 고객사 품명이다(위 안내). 없으면 고르개와 **같은
                    문구**로 까닭을 적고 담기를 막되, 🔵 줄은 **감추지 않는다** — 나간 부품이
                    목록에서 사라지면 사람이 청구를 빠뜨린다. */}
                {addable ? (
                  <span className="text-zinc-800 dark:text-zinc-200">
                    {partPickName(option, "customer")}
                  </span>
                ) : (
                  <span className="text-amber-700 dark:text-amber-400">
                    {option === null
                      ? USED_PART_NOT_IN_INVENTORY_MESSAGE
                      : CUSTOMER_PART_NAME_REQUIRED_MESSAGE}
                  </span>
                )}
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  {option === null ? part.requestedName : quoteIntakePartDetail(option)}
                </span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  {part.ownerLabel === "" ? "" : `${part.ownerLabel} · `}
                  {part.quantity}개 출고
                </span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  {isPriceUnset(part.unitPrice) ? (
                    <span className="text-amber-700 dark:text-amber-400">견적가 미정</span>
                  ) : (
                    `견적가 ₩${AMOUNT_FORMAT.format(Number(part.unitPrice))}`
                  )}
                </span>
                {added ? (
                  // 담긴 줄은 단추를 없앤다. 회색으로 잠가 두기만 하면 "왜 안
                  // 눌리지" 가 되고, 그건 이 저장소가 이미 한 번 겪은 고장 신고다.
                  <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">담김 ✓</span>
                ) : (
                  addable && (
                    <button
                      type="button"
                      onClick={() => addUsedParts([part])}
                      disabled={disabled}
                      className="rounded border border-zinc-300 px-2 py-0.5 text-xs disabled:opacity-50 dark:border-zinc-700"
                    >
                      부품 줄에 담기
                    </button>
                  )
                )}
              </li>
              );
            })}
          </ul>
            </>
          )}
        </QuoteReferenceFoldSection>
      )}

      {/* ── 부품 줄 ───────────────────────────────────────────────────────
          케이블 견적서에서는 이 표가 **품목 표 전체**다 — 그 양식에는 작업비 구역이
          없고(아래 세 구역을 접는다), 칸이 하나 더 많으며(규격), 금액 없는 설명 줄이 낀다. */}
      <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
            {isCable ? "품목" : "부품 비용"}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {/* 🔴 설명 줄은 **따로 더한다** — 줄마다 종류를 바꾸는 스위치를 두지 않았다.
                바꾸는 순간 이미 적어 둔 수량 · 단가를 어떻게 할지(지울지, 숨긴 채 들고
                있을지) 정해야 하는데, 숨긴 채 들고 있으면 DB 가 거절하고 지우면 되돌릴
                길이 없다. 더하고 지우는 두 길만 두면 그 물음이 생기지 않는다. */}
            {isCable && (
              <button
                type="button"
                onClick={() => addNoteRowAtTop(emptyNoteItem())}
                disabled={disabled || itemLinesFull}
                className="rounded-md border border-zinc-300 px-2 py-1 text-xs disabled:opacity-50 dark:border-zinc-700"
              >
                + 설명 줄 추가
              </button>
            )}
            <button
              type="button"
              onClick={() => addItemRow(emptyItem())}
              disabled={disabled || itemLinesFull}
              className="rounded-md border border-zinc-300 px-2 py-1 text-xs disabled:opacity-50 dark:border-zinc-700"
            >
              {isCable ? "+ 품목 추가" : "+ 부품 추가"}
            </button>
          </div>
        </div>

        {/* 찾아 고르는 길이 생긴 것을 칸만 보고는 알 수 없다 — 지금까지 자유 글자였기
            때문이다. 손으로 적는 길이 그대로라는 것도 함께 적는다.
            🔴 찾는 칸에 **고객사 품명**이 들어갔다(2026-10-16) — 고객사에 나가는 서류에
               쓰는 이름이라 사람이 그 글자로 찾는데, 지금까지는 아무것도 안 나왔다. */}
        <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">
          품명 칸에 글자를 치면 재고 관리의 부품을{" "}
          <b>품명 / 품명2 / 고객사 품명 / 도번 / 교산 품번</b>으로 찾아 고를 수 있습니다. 고르면
          품명과 단가가 채워지고, 이름을 손으로 고쳐도 됩니다 — 재고 관리에 없는{" "}
          {isCable ? "품목" : "부품"}은 지금처럼 그냥 적으면 됩니다.
        </p>

        {/* 🔴 못 받아 왔을 때. 후보가 안 뜨는 것을 「재고에 부품이 하나도 없다」로 읽으면
            사람은 멀쩡한 부품을 두고 다른 길을 찾는다 — 부품 요청 칸과 **같은 말투**로
            까닭을 적는다(components/repair-cases/detail/PartRequestSection.tsx).
            🔵 손으로 적는 길은 그대로 열어 둔다 — 재고 관리가 꺼져 있다고 견적서를 못
               쓰게 되면 그것이 더 큰 사고다. */}
        {partOptions.status !== "ok" && (
          <p className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            재고 관리의 부품 목록을 불러오지 못했습니다 — {inventoryUnreachableMessage(partOptions.reason)}{" "}
            찾아 고를 수 없을 뿐, 부품이 <b>없는 것이 아니라 확인하지 못한 것</b>입니다. 품명과
            단가는 손으로 적을 수 있습니다.
          </p>
        )}

        {kind === "OVERHAUL" && (
          <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">
            <b>OH</b> 를 체크한 줄은 양식의 <b>2) OH 부품 비용</b> 칸으로, 체크하지 않은 줄은
            <b> 1) 부품 비용</b> 칸으로 갑니다. 두 칸 모두 담을 만큼 줄이 늘어납니다.
          </p>
        )}

        {isCable && (
          <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-300">
            품목 줄과 설명 줄을 합쳐 <b>{cableMaxLines}줄</b>까지 넣을 수 있습니다 — 양식의 품목
            자리가 그만큼입니다. 설명 줄은 글자만 적히고 <b>합계에 들어가지 않습니다</b>. 적어 둔
            차례가 그대로 문서의 차례입니다. [+ 설명 줄 추가]는 <b>언제나 맨 위</b>에
            들어갑니다 — 밑에 오는 품목들의 머리글이기 때문입니다.
          </p>
        )}
        {/* 🔴 상한에 닿으면 **까닭을 적는다.** 단추만 잠가 두면 「왜 안 눌리지」가 된다. */}
        {isCable && itemLinesFull && (
          <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
            줄이 {cableMaxLines}줄을 다 찼습니다 — 기타 견적서 양식에 더 넣을 자리가 없습니다.
            줄을 지우거나 견적서를 나눠 주세요.
          </p>
        )}

        <div className="mt-3 flex flex-col gap-2">
          {items.map((row, index) =>
            /**
             * 🔴 설명 줄에는 **수량 · 단가 칸이 없다.** 잠가 두는 것이 아니라 아예 그리지
             * 않는다 — 잠가 두면 이미 적혀 있던 값이 그대로 실려 가고, DB 가 그 줄을
             * 거절한다(CHECK quote_items_amounts_item_line_only).
             */
            row.lineKind === "NOTE" ? (
              <div key={row.key} className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_1fr_auto]">
                <span className="self-center rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                  설명 줄
                </span>
                <div>
                  <input
                    value={row.partNameText}
                    onChange={(e) => updateItem(row.key, { partNameText: e.target.value })}
                    placeholder="* 20kW RFG 부속케이블 Parts 3종"
                    aria-label={`${lineOrdinals[index]}번째 설명 줄`}
                    className={editInputClass}
                    disabled={disabled}
                  />
                  {fieldErrors[`items.${index}.partNameText`] && (
                    <p className={editErrorClass}>{fieldErrors[`items.${index}.partNameText`]}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => removeItem(row.key)}
                  disabled={disabled}
                  aria-label={`${lineOrdinals[index]}번째 설명 줄 지우기`}
                  className="rounded-md border border-zinc-300 px-2 text-sm text-zinc-500 disabled:opacity-50 dark:border-zinc-700"
                >
                  ×
                </button>
              </div>
            ) : (
            <div
              key={row.key}
              className={`grid grid-cols-1 gap-2 ${
                isCable
                  ? "sm:grid-cols-[1fr_1fr_5rem_8rem_auto]"
                  : kind === "OVERHAUL"
                    ? "sm:grid-cols-[1fr_5rem_8rem_auto_auto]"
                    : "sm:grid-cols-[1fr_5rem_8rem_auto]"
              }`}
            >
              {/* 🔴 `relative` — 부품 후보 목록이 이 칸 **바로 밑에 떠야** 한다. 흐름 안에
                  두면 목록이 뜰 때마다 밑의 줄들이 통째로 밀려 내려가, 고르려던 자리가
                  눈앞에서 움직인다. */}
              <div className="relative">
                <input
                  value={row.partNameText}
                  /**
                   * 🔴 글자를 치면 재고 연결을 **푼다**(partId: null). 고른 뒤 이름만 고쳤는데
                   * part_id 가 남아 있으면 화면의 글자와 통계가 세는 부품이 서로 다른 것을
                   * 가리킨다. 마스터에 없는 부품을 손으로 적는 길이 그대로 남는 까닭이기도
                   * 하다 — 고르면 붙고, 고쳐 쓰면 풀린다.
                   *
                   * 🔴 **`pickedPart` 는 일부러 안 건드린다**(2026-10-16 요청 ②). 여기서 지우면
                   * 「이름만 손보고 **같은 부품**을 다시 고른」 사람의 금액이 덮인다 — 줄이
                   * 마지막으로 고른 부품을 잊어버려 다시 고르는 것이 전부 「다른 부품」이 되기
                   * 때문이다. 🔵 대신 **상세는 사라진다**: 적힌 이름이 그 부품에서 온 이름이
                   * 아니게 되면 그리지 않는다(아래 `quotePickedPartOf`).
                   *
                   * 🔴 그리고 **상세가 사라지면 단가도 비운다**(2026-10-16 사용자 요청 —
                   * 「선택된 부품이 없으면 단가도 사라지도록」). 🔴 판정은 여기서 하지 않는다 —
                   * `quotePartNameEditPatch` 한 곳이다(규칙과 까닭은 그 머리말에 전부 있다:
                   * 목록을 못 받아 온 날 금액이 날아가지 않게 **줄이 들고 있는 기억만** 보고,
                   * 비우는 값은 `0` 이 아니라 **빈 글자**이며, `pickedPart` 는 그대로 둔다).
                   */
                  onChange={(e) => {
                    updateItem(row.key, quotePartNameEditPatch(row, e.target.value));
                    setPartPickerKey(row.key);
                  }}
                  onFocus={() => setPartPickerKey(row.key)}
                  /* 다른 줄을 이미 펴 두었으면 그것을 닫지 않는다 — 닫는 것은 제 줄뿐이다. */
                  onBlur={() => setPartPickerKey((prev) => (prev === row.key ? null : prev))}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setPartPickerKey(null);
                  }}
                  placeholder={`${lineOrdinals[index]}번째 ${isCable ? "품목 품명" : "부품 품명"}`}
                  className={editInputClass}
                  disabled={disabled}
                  /* 브라우저가 제 기억으로 만든 목록이 부품 후보 위에 겹쳐 뜨지 않게. */
                  autoComplete="off"
                />
                {partPickerKey === row.key && !disabled && (
                  <PartSuggestionList
                    options={filterPartOptions(partOptionRows, row.partNameText)}
                    listLabel={`${lineOrdinals[index]}번째 ${isCable ? "품목" : "부품"} 후보`}
                    /**
                     * 🔴 **견적서에 적히는 품명은 고객사 품명이다**(2026-10-16 사용자 요청).
                     * 이 종이는 고객사로 나가고, 고객사는 제 이름으로 부품을 부른다 — 우리
                     * 품명을 적어 보내면 받는 쪽이 무엇인지 모른다.
                     *
                     * 🔴 **고객사 품명이 빈 부품은 이 목록에서 고를 수 없다**(사용자 결정).
                     * 고르개가 그 줄을 눌리지 않게 하고 「고객사 품명을 설정해 주세요」를
                     * 그 자리에 적는다 — 🔵 **감추지는 않는다**. 있는데 못 고르는 것과 아예
                     * 없는 것은 다른 말이고, 뒤로 읽히면 사람은 손으로 적어 버린다.
                     * 🔵 채워 넣는 길은 **수리 건 상세의 부품 요청 칸**에 있다(거기서 채우면
                     *    여기서 바로 고를 수 있게 된다).
                     *
                     * 🔵 **사용 부품 칸은 이 값을 넘기지 않는다** — 그쪽은 내부 기록이라
                     *    지금까지처럼 우리 품명으로 적고, 막지도 않는다(고르개의 기본값).
                     *
                     * 🔴 **고른 값을 붓는 `quotePartPickPatch` 와 같은 값이어야 한다.** 한쪽만
                     *    넘기면 「목록에 보인 이름」과 「줄에 적히는 이름」이 어긋난다 — 보기엔
                     *    막혔는데 적히거나, 고를 수 있는데 빈 이름이 들어간다. 그래서 그 함수는
                     *    `"customer"` 를 **제 안에** 들고 있다(quote-part-pick.ts).
                     */
                    nameSource="customer"
                    /**
                     * 🔴 고르면 **단가도 함께** 채운다(2026-09-17 사용자 요청). 그리고 2026-10-16
                     * 부터 **부품이 바뀌면 단가가 따라간다**(요청 ②) — 규칙과 까닭은 전부
                     * `quote-part-pick.ts` 머리말에 있다. 여기서는 그 판단에 필요한 둘만 건넨다:
                     *
                     *  · `prices` — 단가가 적힌 부품들(페이지가 한 번 실어 보낸 그 목록)
                     *  · `isOverhaulPart` — 🔴 **`2) OH 부품 비용` 칸으로 갈 줄일 때만** true 다.
                     *    OH 표시는 O/H 견적서에만 그리고, 저장도 그때만 싣는다(collectFields 의
                     *    같은 식) — 종류를 바꿔 표시가 사라진 줄은 일반 단가로 청구된다.
                     *
                     * 🔴 「덮지 않는다」와 「따라간다」를 가르는 값(`currentUnitPrice`)은 **여기서
                     *    정하지 않는다** — 줄이 기억하는 부품과 견주어야 알 수 있고, 그 판단이 두
                     *    곳에 있으면 언젠가 갈린다. 🔴 **`partId` 는 그 함수가 언제나 null 로 준다**
                     *    (재고 관리의 부품 번호는 A/S `parts.id` 가 아니라 FK 에 못 넣는다).
                     */
                    onPick={(option) => {
                      updateItem(
                        row.key,
                        quotePartPickPatch(row, option, {
                          prices: partPrices,
                          isOverhaulPart: kind === "OVERHAUL" && row.isOverhaulPart,
                        })
                      );
                      setPartPickerKey(null);
                    }}
                  />
                )}
                {/**
                  * 🔴 **고른 부품의 상세 — 작성자만 본다** (2026-10-16 요청 ①).
                  *
                  * 이 줄에 적히는 품명은 **고객사 품명**이라, 적어 놓고 보면 작성자도 그게 우리 쪽
                  * 어느 부품인지 알 수 없다. 그래서 칸 밑에 **작은 글씨로** 그 부품의 다섯 가지를
                  * 적는다(차례는 `PART_FIELD_ORDER` 한 곳이 정한다 — 요청 ③).
                  *
                  * 🔴 **이것은 화면에만 있다.** 저장 · 인쇄 · 엑셀 어디에도 실리지 않는다 — 고객사가
                  *    받는 종이에 우리 품번과 우리 품명이 찍히면 안 된다(quote-part-pick.ts 머리말과
                  *    그 시험이 나가는 길 셋을 지킨다).
                  * 🔵 **고른 적이 없거나 · 고른 뒤 이름을 손으로 고쳤으면 안 그린다** — 그때는 그
                  *    상세가 이 줄의 설명이 아니다(`quotePickedPartOf`).
                  */}
                {(() => {
                  const picked = quotePickedPartOf(row, partOptionRows);
                  if (picked === null) return null;
                  return (
                    <p className="mt-0.5 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                      {QUOTE_PICKED_PART_PREFIX} — {quotePickedPartDetail(picked)}
                    </p>
                  );
                })()}
                {fieldErrors[`items.${index}.partNameText`] && (
                  <p className={editErrorClass}>{fieldErrors[`items.${index}.partNameText`]}</p>
                )}
              </div>
              {/* 🔴 규격 칸은 **케이블 견적서에만** 있다 — 내자 · OH 양식에는 그 칸이 없어,
                  거기서 적으면 어디에도 안 나가는 값이 된다(저장도 하지 않는다 — collectFields). */}
              {isCable && (
                <div>
                  <input
                    value={row.partSpecText}
                    onChange={(e) => updateItem(row.key, { partSpecText: e.target.value })}
                    placeholder="규격 (없으면 비워 두세요)"
                    aria-label={`${lineOrdinals[index]}번째 품목 규격`}
                    className={editInputClass}
                    disabled={disabled}
                  />
                  {fieldErrors[`items.${index}.partSpecText`] && (
                    <p className={editErrorClass}>{fieldErrors[`items.${index}.partSpecText`]}</p>
                  )}
                </div>
              )}
              <div>
                <input
                  value={row.quantity}
                  onChange={(e) => updateItem(row.key, { quantity: e.target.value })}
                  inputMode="numeric"
                  aria-label={`${lineOrdinals[index]}번째 ${isCable ? "품목" : "부품"} 수량`}
                  className={editInputClass}
                  disabled={disabled}
                />
                {fieldErrors[`items.${index}.quantity`] && (
                  <p className={editErrorClass}>{fieldErrors[`items.${index}.quantity`]}</p>
                )}
              </div>
              <div>
                {/* 세 자리마다 콤마를 붙여 보여 준다 — 들고 있는 값은 콤마 없는 그대로다
                    (common/AmountInput.tsx). */}
                <AmountInput
                  value={row.unitPrice}
                  onValueChange={(raw) => updateItem(row.key, { unitPrice: raw })}
                  placeholder="단가"
                  aria-label={`${lineOrdinals[index]}번째 ${isCable ? "품목" : "부품"} 단가`}
                  className={editInputClass}
                  disabled={disabled}
                />
                {fieldErrors[`items.${index}.unitPrice`] && (
                  <p className={editErrorClass}>{fieldErrors[`items.${index}.unitPrice`]}</p>
                )}
              </div>
              {kind === "OVERHAUL" && (
                <label className="flex items-center gap-1 whitespace-nowrap text-xs text-zinc-600 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    checked={row.isOverhaulPart}
                    onChange={(e) => updateItem(row.key, { isOverhaulPart: e.target.checked })}
                    disabled={disabled}
                  />
                  OH
                </label>
              )}
              <button
                type="button"
                onClick={() => removeItem(row.key)}
                disabled={disabled}
                aria-label={`${lineOrdinals[index]}번째 ${isCable ? "품목" : "부품"} 줄 지우기`}
                className="rounded-md border border-zinc-300 px-2 text-sm text-zinc-500 disabled:opacity-50 dark:border-zinc-700"
              >
                ×
              </button>
            </div>
            )
          )}
        </div>
        {fieldErrors.items && <p className={editErrorClass}>{fieldErrors.items}</p>}

        {/* ── 🔴 케이블이면 여기부터 세 구역을 접는다 (2026-09-16 케이블 ③) ──
            수리 작업 목록 · 세 가지 제외 · 작업 내역(조사 · 수리 · 통전) · 작업비 —
            케이블 양식에는 그 구역이 하나도 없다(xlsx/cable-quote-template.ts 머리말의
            '작업 범위 구역이 없다'). 엑셀 전용이 부품 · 작업 구역을 접는 것과 같은 방식이고,
            아래 세 덩이는 **들여쓰기를 바꾸지 않고** 이 조건으로만 감쌌다.

            🔴 접기만 하면 모자라다 — 감춘 값이 저장에 실리지 않게 collectFields 가
            비워 보낸다(그 함수의 '작업 값 일곱을 비워 보낸다'). 상태는 그대로 두므로
            종류를 되돌리면 적어 둔 것이 그대로 돌아온다. */}
        {!isCable && (
        <>

        {/* ── 수리 작업 목록 ─────────────────────────────────────────────
            🔴 **작업비는 부품이 아니라 '작업'에 붙는다**(2026-08-31 사용자 정정).
            여기서 고른 작업들이 `기본 작업비 + Σ(공수시간 × 시간당 단가)` 로
            작업비를 만든다. 오버홀도 이 목록의 한 줄이다. */}
        <div className="mt-5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-zinc-900 dark:text-zinc-50">수리 작업 목록</span>
            <select
              value={laborKind ?? ""}
              onChange={(e) => {
                const next = (e.target.value || null) as WorkflowKind | null;
                setLaborKind(next);
                applyOverhaulRule(kind, next);
                fillScopeFromTemplate(kind, next);
              }}
              disabled={disabled}
              aria-label="작업 목록의 장비 종류"
              className="rounded-md border border-zinc-300 px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
            >
              <option value="">장비 종류를 고르세요…</option>
              {repairLabor.map((row) => (
                <option key={row.equipmentKind} value={row.equipmentKind}>
                  {workflowKindLabels[row.equipmentKind]} ({row.tasks.length}건)
                </option>
              ))}
            </select>

            {/* ── 통전작업 제외 ─────────────────────────────────────────
                🔴 기본 작업비 안에 **통전작업 몫이 이미 들어 있다**(2026-09-04
                사용자: 350만원 중 14시간 = 140만원). 켜면 그 몫이 빠져 210만원이
                되고, 문서에서도 「③ 통전검사」 구역이 사라진다 — 하지 않은
                시험을 했다고 적어 보내지 않기 위해서다. */}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={powerTestExcluded}
                onChange={(e) => setPowerTestExcluded(e.target.checked)}
                disabled={disabled}
                className="h-4 w-4"
              />
              <span className="text-zinc-800 dark:text-zinc-200">통전작업 제외</span>
            </label>
            {/* ── 조사작업 제외 (2026-09-15 사용자 결정) ──────────────────────
                🔴 켜면 문서에서 「① 조사작업」 구역이 빠지고, 기본 작업비 중 **인수 검사 몫
                (인수 검사 공수시간 × 시간당 작업비)**이 작업비 계산에서 빠진다. 기본 작업비는
                네 몫의 합이라, 다른 체크를 함께 켜면 그 몫들도 함께 빠진다
                (domain/quote-labor-cost.ts). 조사 칸의 마지막 줄을 지우면 저절로 켜진다.
                🔴 2026-12-10 부터 이 체크가 빼는 금액은 **인수 검사 몫뿐**이다 — 출하 검사는
                옆의 「출하 검사 제외」가 따로 맡는다. 문서 쪽 뜻은 한 글자도 안 바뀌었다. */}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={investigationExcluded}
                onChange={(e) => toggleInvestigationExcluded(e.target.checked)}
                disabled={disabled}
                className="h-4 w-4"
              />
              <span className="text-zinc-800 dark:text-zinc-200">조사작업 제외</span>
            </label>
            {/* ── 출하 검사 제외 (2026-12-10 사용자 결정) ────────────────────
                2026-12-10 에 「조사」 몫이 **인수 검사 · 출하 검사** 둘로 갈라졌다. 옆의
                「조사작업 제외」가 인수 쪽을 맡고 이것이 출하 쪽을 맡는다.
                🔴 **문서는 이것에 반응하지 않는다** — 아래 「서류작업 제외」와 똑같은
                성격이다. 견적서의 구역은 조사 · 수리 · 통전 셋뿐이라 출하 검사는 적히는
                자리가 없다. 그래서 **금액만** 빠진다는 것을 같은 모양의 곁말로 적는다:
                이 한 줄이 없으면 옆의 「조사작업 제외」와 같은 일을 한다고 읽는다. */}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={outgoingInspectionExcluded}
                onChange={(e) => setOutgoingInspectionExcluded(e.target.checked)}
                disabled={disabled}
                className="h-4 w-4"
              />
              <span className="text-zinc-800 dark:text-zinc-200">출하 검사 제외</span>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                (견적서에는 출하 검사 항목이 없어 금액만 빠집니다)
              </span>
            </label>
            {/* ── 서류작업 제외 (2026-09-16 사용자 결정) ──────────────────────
                🔴 **문서는 이것에 반응하지 않는다.** 견적서의 구역은 조사 · 수리 · 통전
                셋뿐이라 서류작업은 적히는 자리가 없다 — 옆의 「조사작업 제외」가 문서에서
                「① 조사작업」까지 빼는 것과 다르다. 그래서 **금액만** 빠진다는 것을 곁말로
                적는다: 이 한 줄이 없으면 조사와 같은 일을 한다고 읽는다. */}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={documentExcluded}
                onChange={(e) => setDocumentExcluded(e.target.checked)}
                disabled={disabled}
                className="h-4 w-4"
              />
              <span className="text-zinc-800 dark:text-zinc-200">서류작업 제외</span>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                (견적서에는 서류작업 항목이 없어 금액만 빠집니다)
              </span>
            </label>
          </div>

          {activeLabor === null ? (
            <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
              장비 종류를 고르면 그 장비의 수리 작업 목록이 나옵니다. 고른 작업으로 작업비가 계산됩니다.
            </p>
          ) : (
            <>
              {/* 🔴 작업 목록이 비어 있어도 계산 내역은 그린다 — T/C 가 그렇다.
                  목록이 없다고 셈까지 숨기면, 통전작업 제외를 켰는데 왜 금액이
                  그대로인지(통전 공수시간을 아직 안 정했다) 말할 자리가 없다. */}
              {activeLabor.tasks.length === 0 ? (
                <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                  {workflowKindLabels[activeLabor.equipmentKind]}의 작업 목록이 아직 없습니다 —
                  [PO/내자] › 수리 작업 비용에서 넣어 주세요.
                </p>
              ) : (
                <ul className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                  {activeLabor.tasks.map((task) => {
                    const quantity = repairTaskQuantityOf(taskQuantities, task.id);
                    const checked = quantity > 0;
                    return (
                      <li key={task.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = setRepairTaskChecked(taskQuantities, task.id, e.target.checked);
                              setTaskQuantities(next);
                              // 고른 작업이 곧 문서의 「2) 수리작업」이다
                              // (손대지 않았을 때만 따라간다).
                              fillRepairScopeFrom(taskNamesOf(activeLabor, next));
                            }}
                            disabled={disabled}
                            className="h-4 w-4"
                          />
                          <span className="text-zinc-800 dark:text-zinc-200">{task.taskName}</span>
                          {/* 오버홀 줄임을 표시한다 — 견적서 종류를 바꾸면 이 줄이
                              저절로 움직이는데, 어느 줄인지 안 보이면 사람은 자기가
                              체크한 것이 왜 풀렸는지 알 수 없다. */}
                          {task.isOverhaul && (
                            <span className="rounded bg-sky-100 px-1 text-[10px] text-sky-800 dark:bg-sky-900 dark:text-sky-200">
                              O/H
                            </span>
                          )}
                          {/* 수량이 2 이상이면 그 줄이 실제로 더하는 금액을 보인다 —
                              합계만 늘고 줄의 금액이 그대로면 어디서 늘었는지 모른다. */}
                          <span className="text-xs text-zinc-500 dark:text-zinc-400">
                            {task.hours}시간 ·{" "}
                            <span className="tabular-nums">
                              {formatAmount(task.hours * Number(activeLabor.hourlyRate) * Math.max(quantity, 1))}
                            </span>
                          </span>
                        </label>
                        {/* ── 수량 ─────────────────────────────────────────
                            같은 작업을 여러 번 더한다(2026-09-11). **체크된 작업에만**
                            보인다. − 로 0 이 되지 않는다 — 빼려면 체크를 푼다.
                            🔴 수량은 작업비에만 들어가고 「2) 수리작업」 문구는 그대로라,
                            여기서는 그 칸을 다시 채우지 않는다. */}
                        {checked && (
                          <span
                            role="group"
                            aria-label={`${task.taskName} 수량`}
                            className="inline-flex items-center rounded-md border border-zinc-300 text-xs dark:border-zinc-700"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setTaskQuantities(setRepairTaskQuantity(taskQuantities, task.id, quantity - 1))
                              }
                              disabled={disabled || quantity <= MIN_REPAIR_TASK_QUANTITY}
                              aria-label={`${task.taskName} 수량 줄이기`}
                              className="px-1.5 py-0.5 text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:text-zinc-300 dark:hover:bg-zinc-800"
                            >
                              −
                            </button>
                            <span
                              aria-live="polite"
                              className="min-w-[1.75rem] border-x border-zinc-300 px-1 text-center tabular-nums text-zinc-900 dark:border-zinc-700 dark:text-zinc-50"
                            >
                              {quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setTaskQuantities(setRepairTaskQuantity(taskQuantities, task.id, quantity + 1))
                              }
                              disabled={disabled || quantity >= MAX_REPAIR_TASK_QUANTITY}
                              aria-label={`${task.taskName} 수량 늘리기`}
                              className="px-1.5 py-0.5 text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:text-zinc-300 dark:hover:bg-zinc-800"
                            >
                              +
                            </button>
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* 🔴 식을 그대로 보여 준다. 합계 하나만 보이면 "왜 이 숫자지"에
                  답할 것이 없고, 기본 작업비가 더해진 것도 드러나지 않는다.
                  통전작업 제외도 마찬가지다 — **뺀 금액을 눈에 보이게 적는다.**
                  「고른 작업 N건」은 **줄 수**다 — 같은 작업을 두 번 더했으면 2건이다. */}
              <p className="mt-3 text-xs text-zinc-600 dark:text-zinc-300">
                기본 작업비{" "}
                {laborSuggestion.baseCost === null ? (
                  <b className="text-amber-700 dark:text-amber-400">정하지 않음</b>
                ) : (
                  <b className="tabular-nums">{formatAmount(laborSuggestion.baseCost)}</b>
                )}{" "}
                {/* 🔴 뺀 몫과 까닭을 말한다 — 이유 없이 금액만 작아지면 사람은 계산이 틀린 줄 안다.
                    기본 작업비에서 조사 몫만 빠진다(통전 몫은 남는다 — 통전 차감은 아래에 따로다). */}
                {investigationDeduction !== null && (
                  <>
                    <span className="text-zinc-500 dark:text-zinc-400">− 인수 검사 몫</span>{" "}
                    <b className="tabular-nums text-amber-700 dark:text-amber-400">
                      {formatAmount(investigationDeduction)}
                    </b>
                    <span className="text-zinc-500 dark:text-zinc-400">(조사작업 제외)</span>{" "}
                  </>
                )}
                {/* 출하 검사 몫도 기본 작업비의 한 조각이라 같은 자리에 같은 모양으로 적는다 —
                    빠진 것은 금액뿐이고 문서는 그대로다(2026-12-10). */}
                {outgoingInspectionDeduction !== null && (
                  <>
                    <span className="text-zinc-500 dark:text-zinc-400">− 출하 검사 몫</span>{" "}
                    <b className="tabular-nums text-amber-700 dark:text-amber-400">
                      {formatAmount(outgoingInspectionDeduction)}
                    </b>
                    <span className="text-zinc-500 dark:text-zinc-400">(출하 검사 제외)</span>{" "}
                  </>
                )}
                {/* 서류 몫도 기본 작업비의 한 조각이라 같은 자리에 같은 모양으로 적는다 —
                    빠진 것은 금액뿐이고 문서는 그대로다. */}
                {documentDeduction !== null && (
                  <>
                    <span className="text-zinc-500 dark:text-zinc-400">− 서류작업 몫</span>{" "}
                    <b className="tabular-nums text-amber-700 dark:text-amber-400">
                      {formatAmount(documentDeduction)}
                    </b>
                    <span className="text-zinc-500 dark:text-zinc-400">(서류작업 제외)</span>{" "}
                  </>
                )}
                + 고른 작업 {selectedTasks.length}건{" "}
                <b className="tabular-nums">{formatAmount(laborSuggestion.tasksTotal)}</b>{" "}
                {powerTestDeduction !== null && (
                  <>
                    <span className="text-zinc-500 dark:text-zinc-400">· 통전작업 제외</span>{" "}
                    <b className="tabular-nums text-amber-700 dark:text-amber-400">
                      −{formatAmount(powerTestDeduction)}
                    </b>{" "}
                  </>
                )}
                ={" "}
                <b className="tabular-nums text-zinc-900 dark:text-zinc-50">
                  {formatAmount(laborSuggestion.total)}
                </b>
              </p>
              {laborSuggestion.baseCost === null && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                  {workflowKindLabels[activeLabor.equipmentKind]}의 인수 검사·출하 검사·통전·서류
                  공수시간을 하나도 정하지 않아 기본 작업비가 합계에 더해지지 않았습니다 —
                  [PO/내자] › 수리 작업 비용에서 적어 주세요.
                </p>
              )}
              {/* 🔴 못 뺐으면 못 뺐다고 말한다. 조용히 두면 사람은 210만원이
                  나온 줄 알고 그대로 고객사에 보낸다. 세 갈래가 저마다 제 공수시간을
                  보므로 까닭도 갈래마다 따로다(domain/quote-labor-cost.ts). 🔵 넷 중 문서까지
                  건드리는 것은 「조사작업 제외」 하나뿐이다. */}
              {laborSuggestion.powerTestNotice === "NO_HOURS" && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                  {workflowKindLabels[activeLabor.equipmentKind]}의 통전 공수시간을 먼저 정해 주세요 —
                  정하기 전까지는 통전작업 몫을 빼지 않습니다([PO/내자] › 작업 비용 › 통전).
                </p>
              )}
              {laborSuggestion.powerTestNotice === "UNKNOWN_HOURLY_RATE" && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                  시간당 작업비를 읽지 못해 통전작업 몫을 빼지 않았습니다 — [PO/내자] › 작업 비용에서
                  확인해 주세요.
                </p>
              )}
              {/* 🔴 조사작업 몫도 같다 — 조사 공수시간을 모르면 뺄 금액을 모른다.
                  예전에는 「기본 작업비 − 통전 몫」이라 통전 쪽을 함께 봐야 했지만,
                  이제 조사 몫은 제 공수시간 하나로 정해진다. */}
              {laborSuggestion.investigationNotice === "NO_HOURS" && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                  {workflowKindLabels[activeLabor.equipmentKind]}의 인수 검사 공수시간을 먼저 정해
                  주세요 — 정하기 전까지는 인수 검사 몫을 빼지 않습니다([PO/내자] › 작업 비용 ›
                  인수 검사).
                </p>
              )}
              {laborSuggestion.investigationNotice === "UNKNOWN_HOURLY_RATE" && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                  시간당 작업비를 읽지 못해 인수 검사 몫을 빼지 않았습니다 — [PO/내자] › 작업 비용에서
                  확인해 주세요.
                </p>
              )}
              {/* 🔴 출하 검사 몫도 같다(2026-12-10). 갈라져 나온 직후라 **그 장비의 출하 검사
                  공수시간을 아직 안 정한 길**이 실제로 생길 수 있다 — 켰는데 합계가 그대로인
                  까닭을 여기서만 말한다. */}
              {laborSuggestion.outgoingInspectionNotice === "NO_HOURS" && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                  {workflowKindLabels[activeLabor.equipmentKind]}의 출하 검사 공수시간을 먼저 정해
                  주세요 — 정하기 전까지는 출하 검사 몫을 빼지 않습니다([PO/내자] › 작업 비용 ›
                  출하 검사).
                </p>
              )}
              {laborSuggestion.outgoingInspectionNotice === "UNKNOWN_HOURLY_RATE" && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                  시간당 작업비를 읽지 못해 출하 검사 몫을 빼지 않았습니다 — [PO/내자] › 작업 비용에서
                  확인해 주세요.
                </p>
              )}
              {/* 🔴 서류작업 몫도 같다. **T/C 만** 서류 공수시간이 비어 있어 그 장비에서 **이
                  안내가 실제로 뜬다** — 켰는데 합계가 그대로인 까닭을 여기서만 말한다
                  (2026-12-10 개발 DB 실측: 제너레이터 8 · 매쳐 8 · T/C NULL). */}
              {laborSuggestion.documentNotice === "NO_HOURS" && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                  {workflowKindLabels[activeLabor.equipmentKind]}의 서류 공수시간을 먼저 정해 주세요 —
                  정하기 전까지는 서류작업 몫을 빼지 않습니다([PO/내자] › 작업 비용 › 서류).
                </p>
              )}
              {laborSuggestion.documentNotice === "UNKNOWN_HOURLY_RATE" && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                  시간당 작업비를 읽지 못해 서류작업 몫을 빼지 않았습니다 — [PO/내자] › 작업 비용에서
                  확인해 주세요.
                </p>
              )}
              {laborSuggestion.unknown.length > 0 && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                  값을 읽지 못해 합계에서 빠진 작업이 있습니다: {laborSuggestion.unknown.join(", ")}
                </p>
              )}
            </>
          )}
        </div>

        {/* ── 작업 내역 ───────────────────────────────────────────────────
            견적서의 `2. 작업 비용` 아래에 세 묶음으로 적히는 글이다.
            조사·통전은 양식의 기본 목록에서, 수리는 위에서 고른 작업에서
            채워지고, 셋 다 사람이 고치거나 줄을 더할 수 있다.

            양식 넷 모두 이 구역이 있다 — 머리글만 다르다(매쳐는 `조사작업`,
            제너레이터는 `인수 조사`·`통전검사[출하검사]`). 비워 두면 그 양식의
            기본 목록이 그대로 문서에 적혀 나간다. */}
        <div className="mt-5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-sm font-medium text-zinc-900 dark:text-zinc-50">작업 내역</span>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              견적서의 <b>2. 작업 비용</b> 아래에 적힙니다
            </span>
          </div>

          <div className="mt-3 grid gap-4 lg:grid-cols-3">
            {QUOTE_WORK_SCOPE_SECTIONS.map((section) => {
              const rows = scopeLines[section];
              const templateDefaults =
                workScopeDefaults[quoteTemplateKey(laborKind, kind)]?.[section]?.items ?? [];
              /**
               * 문서에 나가지 않는 칸인가 — 「통전작업 제외」를 켜면 「3) 통전작업」이
               * 그렇다. 판정은 xlsx 생성기와 같은 규칙이다(domain/quote-work-scope-
               * suppression.ts). 줄이 떠 있으면 사람은 견적서에 나가는 줄로 읽는다.
               *
               * 🔴 **그리기만 감춘다.** scopeLines·scopeTouched 는 건드리지 않는다 —
               * 체크를 풀면 손으로 고쳐 둔 줄까지 그대로 돌아와야 하고, 저장하는
               * 값도 지금과 같다(collectFields 의 workScopeLines). 칸 제목은 남긴다 —
               * 칸이 통째로 사라지면 어디 갔는지 모른다.
               */
              // 「조사작업 제외」를 켜면 「1) 조사작업」도 감춘다 — 체크를 풀면 되돌아오므로 통전과
              // 같다(예전에는 되돌리는 체크 상자가 없어 감추지 않고 칸 안에 안내를 띄웠다).
              const suppressed = isWorkScopeSectionSuppressed(section, {
                powerTestExcluded,
                repairSectionDropped,
                investigationExcluded,
              });
              return (
                <div key={section} className="rounded-md border border-zinc-200 p-3 dark:border-zinc-800">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={editLabelClass}>
                      {QUOTE_WORK_SCOPE_SECTIONS.indexOf(section) + 1}){" "}
                      {quoteWorkScopeSectionLabels[section]}
                    </span>
                    {/* 다시 맞추는 길을 열어 둔다 — 손댄 뒤로는 자동으로 따라가지
                        않으므로, 되돌리고 싶을 때 누를 곳이 없으면 사람이 손으로
                        지우고 다시 적게 된다. 감춘 칸에는 두지 않는다. */}
                    {suppressed ? null : section === "REPAIR" ? (
                      <button
                        type="button"
                        onClick={() =>
                          fillRepairScopeFrom(
                            activeLabor ? taskNamesOf(activeLabor, taskQuantities) : [],
                            true
                          )
                        }
                        disabled={disabled || activeLabor === null}
                        className="rounded border border-zinc-300 px-1.5 py-0.5 text-[11px] disabled:opacity-50 dark:border-zinc-700"
                      >
                        고른 작업으로
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => resetScopeToTemplate(section)}
                        disabled={disabled || templateDefaults.length === 0}
                        className="rounded border border-zinc-300 px-1.5 py-0.5 text-[11px] disabled:opacity-50 dark:border-zinc-700"
                      >
                        양식 기본값으로
                      </button>
                    )}
                  </div>

                  {suppressed ? (
                    <p className="mt-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                      {SUPPRESSED_SCOPE_NOTICES[section]}
                    </p>
                  ) : (
                    <>
                      <div className="mt-2 flex flex-col gap-1.5">
                        {rows.map((row, index) => (
                          <div key={row.key} className="flex items-center gap-1.5">
                            <span className="text-xs text-zinc-400">-</span>
                            <input
                              value={row.text}
                              onChange={(e) =>
                                editScope(
                                  section,
                                  rows.map((r) => (r.key === row.key ? { ...r, text: e.target.value } : r))
                                )
                              }
                              aria-label={`${quoteWorkScopeSectionLabels[section]} ${index + 1}번째 줄`}
                              className={editInputClass}
                              disabled={disabled}
                            />
                            <button
                              type="button"
                              onClick={() => removeScopeRow(section, rows, row)}
                              disabled={disabled}
                              aria-label={`${quoteWorkScopeSectionLabels[section]} ${index + 1}번째 줄 지우기`}
                              className="rounded border border-zinc-300 px-1.5 text-sm text-zinc-500 disabled:opacity-50 dark:border-zinc-700"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                        {rows.length === 0 && (
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            아직 없습니다. 아래에서 줄을 더하세요.
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          editScope(section, [...rows, { key: generateClientUuid(), text: "" }])
                        }
                        disabled={disabled}
                        className="mt-2 rounded-md border border-zinc-300 px-2 py-1 text-xs disabled:opacity-50 dark:border-zinc-700"
                      >
                        + 줄 추가
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-4 max-w-md">
          <Field
            label="작업비"
            error={fieldErrors.workCost}
            hint="기본 작업비 + 고른 작업(공수시간 × 시간당 단가)"
          >
            {/* 세 자리마다 콤마를 붙여 보여 준다 — 들고 있는 값은 콤마 없는 그대로다. */}
            <AmountInput value={workCost} onValueChange={setWorkCost} className={editInputClass} disabled={disabled} />
          </Field>
          {/* 작업 목록이 비어 있는 장비(T/C)에서도 적용할 것이 있다 — 기본
              작업비와 통전작업 제외가 그것이다. */}
          {activeLabor !== null && (
            <button
              type="button"
              onClick={() => setWorkCost(String(laborSuggestion.total))}
              disabled={disabled}
              className="mt-2 rounded border border-zinc-300 px-2 py-0.5 text-xs disabled:opacity-50 dark:border-zinc-700"
            >
              계산한 작업비 적용 ({formatAmount(laborSuggestion.total)})
            </button>
          )}
        </div>

        </>
        )}
      </section>
      </>
      )}

      {/* ── 합계 미리보기───────────────────────────────────────────────── */}
      <section className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900">
        <dl className="flex flex-wrap justify-end gap-x-8 gap-y-1 tabular-nums">
          <div className="flex gap-3">
            <dt className="text-zinc-500 dark:text-zinc-400">공 급 가</dt>
            <dd className="text-zinc-900 dark:text-zinc-50">{formatMaybeAmount(supplyAmount)}</dd>
          </div>
          <div className="flex gap-3">
            <dt className="text-zinc-500 dark:text-zinc-400">부 가 세</dt>
            <dd className="text-zinc-900 dark:text-zinc-50">{formatMaybeAmount(vat)}</dd>
          </div>
          <div className="flex gap-3 font-medium">
            <dt className="text-zinc-500 dark:text-zinc-400">합　　계</dt>
            <dd className="text-zinc-900 dark:text-zinc-50">{formatMaybeAmount(supplyAmount === null || vat === null ? null : supplyAmount + vat)}</dd>
          </div>
        </dl>
        <p className="mt-2 text-right text-xs text-zinc-500 dark:text-zinc-400">
          {isExcelOnly
            ? "엑셀 전용 견적서의 공급가는 위에 적은 공급가액입니다. 보낸 견적서는 붙인 엑셀 그대로입니다."
            : isCable
              ? "미리보기입니다. 설명 줄은 합계에 들어가지 않고, 견적서 파일에서는 양식의 수식이 계산합니다."
              : "미리보기입니다. 저장되는 값은 수량과 단가뿐이고, 견적서 파일에서는 양식의 수식이 계산합니다."}
        </p>
      </section>

      {/* 줄이 있는 채로 엑셀 전용을 켜려 할 때 — 비울지 묻는다(toggleExcelOnly). */}
      {clearLinesAsk && (
        <ExcelOnlyClearLinesDialog
          counts={clearLinesAsk}
          onConfirm={() => toggleExcelOnly(true, true)}
          onCancel={() => setClearLinesAsk(null)}
        />
      )}
    </form>
  );
}

function Field({
  label,
  error,
  hint,
  required,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className={editLabelClass}>
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
        {hint && <span className="ml-2 font-normal text-zinc-400 dark:text-zinc-500">{hint}</span>}
      </span>
      {children}
      {error && <p className={editErrorClass}>{error}</p>}
    </label>
  );
}

