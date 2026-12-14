"use client";

import { useId, useMemo, useState, useTransition, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { showSavePopup } from "@/components/common/SavePopup";
import NoticePopup from "@/components/common/NoticePopup";
/**
 * 🔴 복수 선택 거르개는 **공용 부품**이다 — 이 화면에 따로 만들지 않는다. 2026-11-11
 * 에 일곱 칸([전체 A/S 현황] 다섯 · [기타건 현황] 둘)이 이것으로 옮겨 왔고, 내자
 * 정리의 상태·고객사 둘이 2026-11-18 에 여덟·아홉째가 됐다. 닫힌 칸의 글자(「전체」 /
 * 이름 / 「첫째 이름 외 N개」) · 바깥 누르기와 Esc 로 접기가 화면마다 다르게 굴면
 * 안 된다(그 파일 머리말).
 */
import CheckboxFilterDropdown from "@/components/common/CheckboxFilterDropdown";
import {
  LIST_CARD_GRID,
  ResponsiveList,
  setStoredChoice,
  useStoredChoice,
} from "@/components/common/responsive-list";
import {
  MasterDataDeleteDialog,
  MasterDataPermanentDeleteDialog,
  MasterDataRestoreDialog,
} from "@/components/common/master-data-trash-dialogs";
import MasterDataTrashRetentionBadge from "@/components/common/master-data-trash-retention-badge";
import { useMasterDataTrash, type MasterDataTrashTarget } from "@/lib/hooks/useMasterDataTrash";
import { MASTER_DATA_TRASH_RETENTION_DAYS } from "@/lib/domain/master-data-trash-retention";
import type {
  CustomerOption,
  DeletedDomesticOrderRow,
  DomesticOrderListItem,
  RepairCaseLinkOption,
} from "@/lib/db/queries/domestic-orders";
/**
 * 🔴 빈 값 표시 · 금액 서식 · 입금 여부 · 안내 두 줄은 **이 파일에 있던 것**을
 * 2026-11-06 에 중립 자리로 내린 것이다(한 글자도 안 바꿨다). 「기타건 상세」가
 * 같은 줄을 그리는데, 이 파일은 `"use client"` 라 서버 컴포넌트가 여기서 내보낸
 * 함수를 부를 수 없다 — 그 사정과 왜 이름을 그대로 뒀는지는 그 파일 머리말에 있다.
 */
import {
  dash,
  formatAmount,
  formatMinorUnits,
  NO_ORDER_DATE_LABEL,
  paymentLabel,
  toMinorUnits,
} from "@/lib/domain/domestic-order-display";
import { DOMESTIC_ORDER_DELIVERED_DATE_NOTE } from "@/lib/domain/delivered-date-link";
import { resolveDomesticOrderModelLink } from "@/lib/domain/domestic-order-detail-link";
import {
  collectDomesticOrderCustomerOptions,
  collectDomesticOrderYears,
  countDomesticOrdersWithoutOrderYear,
  DOMESTIC_ORDER_STATUS_FILTER_LABELS,
  DOMESTIC_ORDER_STATUS_FILTER_VALUES,
  filterDomesticOrdersByCustomerNames,
  filterDomesticOrdersBySearch,
  filterDomesticOrdersByStatus,
  filterDomesticOrdersByYear,
  groupDomesticOrdersByCustomer,
  isDomesticOrderCompleted,
  domesticOrderQuoteLines,
  formatDomesticOrderQuoteNumbers,
  isDomesticOrderSearchActive,
  nextDomesticOrderOrderIssuedSort,
  resolveInitialDomesticOrderYear,
  sortDomesticOrderGroupRowsByOrderIssuedDate,
  type DomesticOrderOrderIssuedSort,
  type DomesticOrderStatusFilterValue,
} from "@/lib/domain/domestic-order-list";
/**
 * 🔴 **완료된 줄에서 고치는 길을 그릴 것인가**(2026-11-19) — 판정도 글자도 도메인
 * 하나가 쥔다. 표와 카드가 **같은 함수**를 불러야 한쪽만 고쳐지는 날이 없다(이
 * 화면에서 반복된 함정이다 — 한쪽만 고치면 좁은 화면에서만 단추가 남는다).
 */
import {
  canEditDomesticOrderWhenCompleted,
  DOMESTIC_ORDER_COMPLETED_READ_ONLY_HINT,
  DOMESTIC_ORDER_COMPLETED_READ_ONLY_LABEL,
  showDomesticOrderCompletedReadOnlyNote,
  showDomesticOrderDueDateConfirmControls,
  type DomesticOrderEditAccess,
} from "@/lib/domain/domestic-order-completed-edit-access";
import {
  DOMESTIC_ORDER_DUE_DATE_LINK_NOTE,
  resolveDomesticOrderDueDateDisplay,
} from "@/lib/domain/requested-due-date-link";
// 「납기 역전」 — 말도 옷도 판정도 도메인 하나에서 온다. 수리 건 상세와 같은 자리다.
import {
  DUE_DATE_INVERSION_NOTE_CLASS,
  DUE_DATE_INVERSION_SHORT_NOTE,
  DUE_DATE_INVERSION_SHORT_NOTE_TITLE,
  isDomesticOrderDueDateInverted,
} from "@/lib/domain/due-date-inversion";
import { DUE_DATE_NEAR_TEXT_CLASS } from "@/components/repair-cases/due-date-near";
import {
  customerRowColorClass,
  customerRowColorInteractiveClass,
  customerRowColorStyle,
} from "@/lib/domain/customer-row-color";
import type { InlineEditCellWrapping } from "@/components/common/inline-edit-cell-button";
import type { DomesticOrderInlineEditableField } from "@/lib/domain/domestic-order-cell-edit";
import {
  deleteDomesticOrdersAction,
  permanentlyDeleteDomesticOrdersAction,
  restoreDomesticOrdersAction,
  saveDomesticOrderSheetHeadingAction,
  setDomesticOrderCompletionAction,
  setDomesticOrderDueDateRowCompletionAction,
  setDomesticOrderDueDateRowConfirmationAction,
  type DomesticOrderTrashItem,
} from "@/lib/server/actions/domestic-orders";
import { domesticOrderDueDateRowLabel } from "@/lib/domain/domestic-order-due-date-label";
import type { DomesticOrderSheetHeadingView } from "@/lib/db/queries/domestic-order-sheet-settings";
import {
  countSheetHeadingChars,
  DEFAULT_DOMESTIC_ORDER_SHEET_GREETING,
  DEFAULT_DOMESTIC_ORDER_SHEET_MEMO,
  DOMESTIC_ORDER_SHEET_AS_OF_DATE_PLACEHOLDER,
  DOMESTIC_ORDER_SHEET_GREETING_MAX_CHARS,
  DOMESTIC_ORDER_SHEET_MEMO_MAX_CHARS,
  resolveSheetGreetingLines,
  resolveSheetInternalMemo,
  validateDomesticOrderSheetHeadingInput,
  type DomesticOrderSheetHeadingFieldErrors,
  type SheetIndentLevel,
} from "@/lib/domain/domestic-order-sheet-heading";
import FinalShipmentApprovedBadge from "@/components/approvals/FinalShipmentApprovedBadge";
import DomesticOrderCompletionReleaseDialog from "./DomesticOrderCompletionReleaseDialog";
import DomesticOrderEditForm, { type QuoteOption } from "./DomesticOrderEditForm";
import DomesticOrderQuoteLinesCell from "@/components/domestic-orders/DomesticOrderQuoteLinesCell";
import DomesticOrderTextCell from "./DomesticOrderTextCell";
import DomesticOrderDueDatesCell from "./DomesticOrderDueDatesCell";
import DomesticOrderDeliveriesCell from "./DomesticOrderDeliveriesCell";
// 🔴 「저장은 됐는데 수리 건이 못 따라갔다」를 모으는 그 한 곳(2026-12-14 부터 네
// 번째 통로인 [납기일 확정]도 같은 함수를 부른다 — 그 파일 머리말).
import {
  domesticOrderLinkNoticeText,
  domesticOrderLinkNotices,
} from "./domestic-order-link-notices";
// 🔴 납품 두 칸이 그리는 것 — 「기타건 현황」과 **같은 부품**이다(한쪽만 고쳐지면
// 같은 줄이 메뉴에 따라 다른 글자로 보인다).
import { DeliveredByCellContent, DeliveredDateCellContent } from "./delivered-cell-content";
// 🔴 이 화면에 서던 작은 표식 넷 — 2026-11-13 에 **제 파일로 내렸다**(그 파일 머리말).
// 모양은 한 글자도 안 바뀌었고, 옮긴 까닭은 설정 화면이 그 모양을 보여 줄 수 있게
// 하려는 것이다([시스템 설정] → [배지 표시] 의 보기 배지는 베낀 사본을 쓰지 않는다).
import {
  DomesticOrderCompletedBadge,
  DueDateFromRepairCaseBadge,
  DueDateRowCompletedBadge,
  OrderIssuedDateMissingBadge,
  OrderIssuedDateMissingText,
} from "./badges";
import { domesticOrderTrashLabel } from "./domestic-order-trash-label";

/**
 * ============================================================================
 * 내자 정리 — 목록과 한 줄 편집 (2단계) + 년도 · 완료 · 고객사 묶기 (3단계)
 * ============================================================================
 * 손으로 관리하던 `내자 시트`를 그대로 옮겨 놓은 화면이다. 표의 22칼럼·머리말·
 * 합계는 1단계 그대로이고, 그 위에 **행 추가**와 **줄 수정**(2단계),
 * **발주 년도 고르기 · 완료 처리 · 고객사 묶기**(3단계)를 얹었다.
 * 휴지통은 2026-09-11 에 붙었다 — 아래 '휴지통은 자리를 새로 차지하지 않는다'.
 *
 * ── 휴지통은 자리를 새로 차지하지 않는다 ────────────────────────────────
 * 다른 휴지통(고객사·견적서·부품)과 같은 3단계다: 휴지통으로 보냄 → 15일 보관
 * (그동안 복원) → 완전 삭제(관리자가 바로, 또는 15일 뒤 정리 스크립트). 확인 창·
 * 보관 배지·창 상태 훅도 그쪽 것을 그대로 쓴다(master-data-trash-dialogs ·
 * master-data-trash-retention-badge · useMasterDataTrash).
 *
 * 다른 화면과 다른 것은 **자리**다. 이 화면은 위쪽이 쓰고 남은 높이를 표가 받는
 * 구조라(아래 '열 제목은 화면에 붙어 있다'), 다른 화면처럼 표 위에 탭 줄을 한 줄
 * 더 세우면 그 높이(약 49px)가 그대로 표에서 빠진다. 그래서:
 *
 *  1. **보기 전환(사용중 / 휴지통)은 머리말의 제목 줄에 선다**(SheetHeading 의
 *     viewSwitch). 이미 있는 줄이고, 옆의 `머리말 펼치기` 단추와 같은 높이라
 *     그 줄이 자라지 않는다.
 *  2. **`휴지통으로 보내기` 는 `줄 수정` 폼의 제목 줄에 선다**(DomesticOrderEditForm
 *     의 onRequestDelete). 표의 22칼럼과 순번 칸(수정·완료 단추)은 그대로다 —
 *     순번 칸에 단추를 하나 더 세우면 모든 줄의 폭이 늘고, 그 칸의 sr-only 함정
 *     (EditRowButton 주석)을 한 번 더 밟을 자리가 생긴다.
 *
 * 둘 다 **지울 수 있는 세션(canDelete)에서만** 그려진다. 휴지통의 줄도 그 세션에만
 * 서버가 실어 보낸다(page.tsx) — 볼 수 없는 휴지통의 존재를 알릴 이유가 없다.
 * 화면이 감춘 것은 경계가 아니다: 서버 액션이 hasPermission("domesticOrders",
 * "MANAGE") 로 매번 다시 본다.
 *
 * 휴지통을 보는 동안에는 검색·년도·합계 줄과 표 대신 휴지통 목록이 선다. 열려
 * 있던 `줄 수정` 폼은 **지우지 않고 감춰 둔다**(display: contents / hidden) —
 * 휴지통을 잠깐 들여다봤다고 적던 글이 사라지면 안 된다.
 *
 * ── 무엇을 보여 줄지 정하는 규칙은 여기 없다 ────────────────────────────
 * 년도 후보를 뽑고, 년도로 거르고, 고객사로 묶고, 완료인지 판정하는 일은
 * domain/domestic-order-list.ts 가 한다. 이 파일은 그 결과를 그릴 뿐이다 —
 * 규칙을 화면 안에 두면 "발주일 없는 줄이 왜 안 사라지는가" 같은 것을 시험할
 * 방법이 브라우저를 띄우는 것밖에 없어진다.
 *
 * ── 발주일 없는 줄은 어느 년도에서도 함께 보인다 ────────────────────────
 * 그 줄은 아직 발주가 나지 않았다는 뜻이라 가장 챙겨야 하는 줄이다. 년도로
 * 감추면 어느 해를 골라도 나오지 않아 잊힌다. 그래서 년도 칸 옆에 몇 건인지
 * 적고, 그 줄의 **발주발행일 칸에 `발주일 미정`을 띄운다** — "-"로만 두면
 * 왜 2026년을 골랐는데 이 줄이 함께 있는지 알 길이 없다.
 *
 * ── 검색칸은 하나이고, 그 하나가 여덟 칸을 함께 본다 ────────────────────
 * 고객사 · 인수번호 · 발주서번호 · 견적서번호 · PJT · 형식 · S/N · L/N.
 * 칸마다 검색칸을 두지 않는 이유는 사람이 손에 쥔 것이 번호 하나뿐이어서다 —
 * 그것이 무슨 번호인지 먼저 골라 달라고 하면 고르는 일부터 틀린다.
 *
 * 무엇이 걸리는지 정하는 일은 여기서 하지 않는다(domain 의
 * filterDomesticOrdersBySearch · 위 '규칙은 여기 없다'와 같은 이유). 화면은
 * 친 글자를 그 함수에 넘기고 돌아온 줄을 그릴 뿐이다.
 *
 * **검색어가 있으면 년도를 보지 않는다.** 견적서번호를 칠 때 그게 몇 년도
 * 건인지 기억하는 사람은 없어서, 고른 해 안에서만 찾으면 **있는 건을 "없다"고
 * 보게 된다.** 그래서 검색 중에는 filterDomesticOrdersByYear 를 아예 부르지
 * 않고, **그 사실을 화면에 한 줄로 적는다** — 다른 해의 줄이 말없이 섞여
 * 나오면 사람은 년도 고르개가 고장 났다고 읽는다.
 *
 * 그동안 년도 고르개는 **없애지 않고 disabled 로 둔다.** 없애면 검색어를 지운
 * 뒤에야 어느 해를 보고 있었는지 알 수 있고, 그대로 열어 두면 골라도 화면이
 * 바뀌지 않는 조작이 되어 그쪽이 고장으로 읽힌다. 고른 값(selectedYear)은
 * 상태에 그대로 남아 있어, 검색어를 지우면 보던 해로 그대로 돌아온다.
 *
 * ── 🔴 거르개 둘(상태 · 고객사)과 발주발행일 세모 (2026-11-18) ───────────
 * 사용자 요구: 「상태 필터, 고객사 필터를 드롭박스로 … 복수 선택을 할 수 있도록 …
 * 발주 발행일 옆에 작은 세모를 둬서 고객사 별로 … 오름차순·내림차순으로 (고객사들이
 * 섞이지 않게 고객사 안에서)」.
 *
 * 규칙은 여기 없다 — 무엇이 어느 상태인지, 고를 수 있는 고객사가 누구인지, 세모를
 * 눌렀을 때 다음이 무엇인지는 전부 domain/domestic-order-list.ts 가 정한다(위
 * '규칙은 여기 없다'와 같은 이유). 이 파일은 그 함수들을 잇기만 한다.
 *
 * 🔵 **거르는 차례는 네 겹이고, 종류끼리는 AND 다**: (검색 또는 년도) → 상태 →
 * 고객사. 한 종류 **안에서는 OR** 이고 빈 선택이 「전체」다(도메인 쪽 머리말).
 *
 * 🔴 **고객사 선택지는 `customerOptions` prop 에서 뽑지 않는다.** 그것은 고객사
 * 마스터이고 `canEdit` 인 세션에만 내려오므로(page.tsx), 그것으로 만들면 **수정
 * 권한이 없는 분에게 고객사 필터가 통째로 사라진다.** 지금 화면에 올라온 줄
 * (rows)에서 뽑는다 — [전체 A/S 현황]·[기타건 현황]이 같은 까닭으로 같은 선택을 했다.
 *
 * 🔴 **세모는 기본이 꺼짐이고, 꺼진 동안은 이 변경 전과 한 글자도 다르지 않다.**
 * 묶음 안의 차례는 사람이 손으로 매긴 순번(display_order)이고 그 숫자가 `순번` 칸에
 * 그대로 찍히므로, 발행일순으로 세우면 그 숫자가 뒤죽박죽으로 보인다. 그래서
 *   · 켜기 전에는 세우는 함수를 **아예 부르지 않고**(아래 groups 의 가지),
 *   · 켜 두면 **표 위에 그 사실을 한 줄로 적고** 끄는 단추를 그 옆에 둔다.
 * 끄는 길은 둘이다: 세모를 세 번째 누르기(오름 → 내림 → 꺼짐)와 그 단추. 세 번
 * 눌러야 꺼진다는 것은 눌러 보기 전에 알 수 없는 규칙이라 단추가 따로 있어야 한다
 * (검색칸 옆의 `검색 지우기` 와 같은 판단).
 *
 * 🔵 **그 한 줄은 지금 상태만 말한다**(2026-11-18 사용자 요구) — 「발주발행일
 * 내림차순으로 보고 있습니다」 + [순번 차례로] 단추다. 뒤에 붙어 있던 설명(묶음
 * 안에서만 세운다 · 발주일 미정은 맨 뒤 · 순번 칸은 사람이 매긴 값이다)은 걷어냈다.
 * 세우는 규칙은 그대로 돌고, 같은 말이 머리글 세모의 title 에 남아 있다
 * (ORDER_ISSUED_SORT_HINT).
 *
 * ── 조작 줄은 **이름표도 전부 칸 옆**이다 (2026-11-18) ────────────────────
 * 넷(검색 · 발주 년도 · 상태 · 고객사)이 같은 높이로 선다. 복수 선택 칸 둘은 공용
 * 부품의 기본이 이름을 칸 **위**에 적는 모양이라 그 둘만 한 줄 높았고, 이 화면은
 * 위가 쓰고 남은 높이를 표가 받는 구조라(아래 '열 제목은 화면에 붙어 있다') 그
 * 높이가 그대로 표에서 빠졌다. 그래서 부품에 **이름을 옆에 두는 모양을 선택으로**
 * 더하고(labelPlacement="inline") 여기서만 넘긴다 — 기본값은 예전 모양이라 그 부품을
 * 함께 쓰는 일곱 칸([전체 A/S 현황] 다섯 · [기타건 현황] 둘)은 그대로다.
 *
 * 🔵 **접히는 단위는 「이름표 + 칸」이다.** 낱개로 늘어놓으면 좁은 화면에서 이름표만
 * 윗줄에 남고 칸이 다음 줄로 내려간다(사용자 스크린샷 — 폰에서 「검색」이 혼자 한
 * 줄을 썼다). 짝끼리 제 상자에 담아 한 덩어리로 접히게 하고, 복수 선택 칸 둘은
 * 폰에서 한 치수 작은 폭을 쓴다(w-40/w-52 → sm: 에서 w-44/w-56).
 *
 * ── 🔴 `줄 수정` 은 **[수정] 버튼으로만** 열린다 (2026-11-06) ───────────
 * 사용자 결정 그대로다: 「내자정리의 표에서 줄을 클릭했을때 [줄 수정]창이 뜨는
 * 기능을 없애줘. [줄 수정]은 표에서 [수정] 버튼을 눌렀을 때만 뜨도록 해줘」.
 * 표의 `<tr>` 과 카드의 바깥 상자에서 `onClick` 과 `cursor-pointer` 를 함께 걷었다.
 *
 * 걷은 까닭은 그 동작이 **다른 조작과 자리를 다퉜기** 때문이다 — 이 표에는 칸을
 * 눌러 그 자리에서 고치는 열두 칸과 링크 둘(인수번호 · 형식)이 있어서, 줄 전체가
 * 누르기 대상이면 어디를 눌러도 무언가 열리는 표가 된다.
 *
 * ── 인수번호는 링크, 수정은 버튼 ───────────────────────────────────────
 * 연결된 줄의 인수번호를 누르면 그 수리 건 상세로 넘어간다. 연결이 없는 줄은
 * 시트에 적혀 있던 글자뿐이라 링크가 아니다(갈 곳이 없다). 그 링크들의
 * stopPropagation 은 **지금 막는 것이 없다** — 남겨 둔 까닭은 그 자리에 적었다.
 *
 * 그 대신 **수정 버튼을 순번 칸으로 옮겼다.** 예전에는 인수번호 칸이 폼을 여는
 * <button> 이었다 — <tr> 은 키보드 포커스를 받지 못해서, 22칼럼을 늘리지 않고
 * 포커스 가능한 조작을 줄 유일한 자리였기 때문이다. 인수번호를 링크로 바꾸면
 * 그 자리가 사라지므로, 키보드로 폼을 여는 길이 없어지지 않도록 완료 버튼 옆에
 * 나란히 둔다. 칼럼은 여전히 22개다.
 *
 * ── 열두 칸은 칸을 눌러 그 자리에서 고친다 ──────────────────────────────
 * 한 줄짜리 다섯(발주서번호 · PJT · 견적서번호 · 납품자 · 일본 송금), 여러
 * 줄짜리 넷(고장내역 · 현황 · 이력 · 기타), 날짜 셋(발주발행일 · 견적발행일 ·
 * 세금계산서발행일). 이 열둘은 `줄 수정` 폼을 열지 않고 **그 칸을 눌러 바로**
 * 고친다(DomesticOrderTextCell) — 번호 하나를 고치려고 칸 22개짜리 폼을 여는 것은
 * 실제로 가장 자주 하는 일에 가장 긴 길을 내주는 셈이다. 주간보고의 비고 칸이
 * 같은 방식이고, 겉모습도 셋이 나눠 쓴다
 * (components/common/inline-edit-cell-button.ts).
 *
 * 여러 줄 칸의 편집칸은 `<textarea>` 다. `<input>` 으로 열면 기존 값의 줄바꿈이
 * 말없이 사라진 채 저장되고, 무엇보다 Enter 로 줄을 바꿀 수가 없다 — 그래서 이
 * 넷은 Enter 가 아니라 버튼으로 저장한다(그 파일 헤더). 날짜 셋은
 * `<input type="date">` 다 — 글자로 받으면 사람이 `2026.5.11` 처럼 쳐서 저장할
 * 때마다 검증에 걸린다. 무엇으로 열지는 화면이 아니라 도메인이 정한다
 * (domesticOrderInlineEditControl).
 *
 * ⚠️ **발주발행일을 고치면 그 줄이 지금 고른 년도에서 사라질 수 있다.** 이
 * 목록이 그 칸의 년도로 줄을 가르기 때문이고(filterDomesticOrdersByYear), 고장이
 * 아니라 규칙대로 움직인 결과다. 그래도 미리 말해 두지 않으면 "저장했더니 줄이
 * 없어졌다"로 읽히므로, 그 칸의 편집칸 아래에 두 줄이 붙는다(도메인의
 * domesticOrderInlineEditYearNotice). 년도 거르기 규칙 자체는 그대로다.
 *
 * **열둘뿐인 것은 일부러다.** 금액·입금완료·고르기 칸은 다루는 방식이 제각각이라
 * (쉼표가 섞인 숫자, 체크상자, UUID 를 고르는 드롭다운) 아직 같은 방식으로 묶지
 * 않았다 — 금액은 견적서에서 가져오는 값이라 칸 편집을 두지 않기로 했다(사용자
 * 결정 2026-09-11). 날짜 중에서도 **납품일은 들어오지 않는다** — 연결된 줄은
 * 수리 건의 출하일이라 적는 값이 아니고, 연결 없는 줄은 `줄 수정` 폼에서만
 * 적는다(아래 '납품일은 연결된 수리 건의 실제 출하일이다'). 그 칸들은 지금도
 * `줄 수정` 폼에서 고친다 — **`행 추가` 와 `줄 수정` 은 그대로 남고**, 줄의
 * 나머지를 누르면 폼이 열리는 동작도 그대로다.
 *
 * **납기요청일은 열둘과 따로 눌러 고친다(2026-09-11).** 한 칸에 날짜가 여럿인
 * 별도 표라 편집칸이 **날짜 목록**이다(DomesticOrderDueDatesCell — 추가 · 삭제 ·
 * 고치기). 🔴 이 줄에 날짜가 없어 수리 건의 요청일을 빌려 보여 주는 칸이라도
 * 편집 목록은 **빈 목록으로** 열린다 — 빌린 날짜를 채우면 저장 한 번에 수리 건
 * 값이 이 줄의 납기요청일로 굳는다(그 파일 헤더 ②).
 *
 * ⚠️ **견적서가 연결된 줄의 견적서번호 · 견적발행일은 눌러 고치지 않는다.** 그
 * 둘은 견적서의 값으로 덮여 보이는 칸이라, 고쳐도 화면이 바뀌지 않는다
 * (DomesticOrderTextCell 헤더). 그 줄에서는 글자만 그리고 까닭을 title 로 띄운다.
 *
 * ⚠️ 이 화면의 저장은 **보낸 칸만 고치지 않는다.** 칸 하나를 고쳐도 그 줄의 값
 * 전체를 실어 보내야 하고, 그러지 않으면 나머지 칸이 지워진다. 그 규칙과 까닭은
 * domain/domestic-order-cell-edit.ts 와 DomesticOrderTextCell 헤더에 있다.
 *
 * ⚠️ **고장내역만은 보이는 값과 고치는 칸이 다르다.** 표·카드가 그리는 것은
 * 계산된 값(reportedSymptom — 그 줄에 적힌 것이 먼저, 없으면 연결된 수리 건의
 * 것)이고, 저장되는 것은 원본 칸(faultDescriptionText)이다. 편집칸은 **원본
 * 칸으로** 열리고, 비어 있는 채로 열릴 때 무엇이 보이게 되는지는 편집칸 아래
 * 한 줄이 말해 준다 — `줄 수정` 폼과 같은 규칙이다.
 *
 * 표와 카드가 **같은 열두 칸**을 고칠 수 있다. 한쪽만 되면 같은 자료가 화면
 * 크기에 따라 다르게 다뤄진다 — 카드 쪽은 아래 CARD_FIELD_GROUPS 의 edit 이
 * 그 짝을 맞춘다. **안 고칠 때 보이는 것은 열두 칸 모두 이 변경 전과 똑같다**:
 * 접는 방식을 컴포넌트가 정하지 않고 그 자리가 쓰던 값을 그대로 넘기기 때문이고
 * (wrapping), 표의 날짜 칸은 자릿수 폭까지 그대로 넘긴다(numeric — `<td>` 의
 * tabular-nums 는 버튼 안까지 내려오지 않는다). 발주발행일의 `발주일 미정`
 * 배지도 글자가 아니라 마디째 넘겨 그대로 남는다(OrderIssuedDateContent).
 *
 * ── 고객사마다 줄 배경색, 완료 회색이 그 위에 있다 ──────────────────────
 * 고객사 관리에서 정해 둔 색(customers.row_color)으로 그 고객사의 줄과 묶음
 * 소제목을 함께 칠한다. 22칼럼을 옆으로 밀어 보는 표라, 색이 있어야 스크롤
 * 도중에도 어느 고객사의 줄인지 놓치지 않는다. 소제목까지 같은 색인 이유는
 * 소제목과 그 아래 줄들이 한 덩어리로 읽혀야 해서다.
 *
 * **완료된 줄에는 고객사 색을 칠하지 않는다.** 완료의 회색이 이긴다 — 색을
 * 겹쳐 칠하면 "끝난 건인가"라는, 이 표에서 제일 자주 보는 판단이 고객사마다
 * 다른 모양이 된다. 색은 어디까지나 묶음을 알아보는 표시이고, 완료는 그 줄의
 * 상태다.
 *
 * 색 → 클래스는 domain/customer-row-color.ts 가 정한다. 여기서 색 코드를 직접
 * 적지 않는 이유는 그 파일 머리에 적혀 있다.
 *
 * ── 완료는 감추는 것이 아니라 회색으로 두는 것이다 ──────────────────────
 * 완료된 줄도 자리를 지킨다. 아래로 내리거나 접지 않는다 — 이 표에는 사람이
 * 매긴 순번이 있어서, 순서를 흔들면 순번 칸과 눈에 보이는 차례가 어긋난다.
 * 회색이지만 글자는 흐리게 하지 않는다 — 회색이 "못 누른다"로 읽히면 완료된
 * 줄의 입금 사실을 나중에 적을 수 없게 된다.
 *
 * ── 🔴 다만 **완료된 줄을 고치는 데는 권한이 하나 더 든다** (2026-11-19) ──
 * 사용자 지시: 「[완료시 수정]권한이 없으면 [완료]건에 대해서 [수정],
 * [완료해제]버튼이 **보이지 않도록** 해줘.」 그래서 `canEditCompleted` 가 거짓인
 * 세션에서는 **완료된 줄에서만** [수정] · [완료 해제] · 회차 [N차 해제] · 눌러
 * 고치는 칸이 **아예 안 그려진다**(흐려지는 것이 아니다). 그 자리에는 「읽기
 * 전용」 넉 자가 선다 — 단추가 말없이 사라지면 고장으로 읽힌다.
 *
 * 🔴 **완료 안 된 줄은 한 픽셀도 안 바뀐다.** 판정이 줄마다 완료 여부를 함께
 * 보기 때문이다(`rowCanEdit` — 표와 카드가 같은 도메인 함수를 부른다).
 * 🔵 값은 전부 그대로 보이고, [삭제]도 그대로다(다른 권한이 정한다).
 * 규칙과 까닭의 전문은 domain/domestic-order-completed-edit-access.ts 에 있다.
 *
 * ── 고칠 수 없는 사람에게는 1단계와 똑같이 보인다 ───────────────────────
 * canEdit 이 거짓이면 추가 버튼도, 누를 수 있는 줄도 없다. 그것은 편의일 뿐
 * 경계가 아니라서, 서버 액션은 화면이 무엇을 그렸든 매번 다시 검사한다
 * (server/actions/domestic-orders.ts). 바로 위 완료 쪽도 마찬가지다 — 그쪽은
 * 저장 경로 **안**에 울타리가 한 겹 더 있다(db/mutations/domestic-orders.ts).
 *
 * ── 표 22칼럼, 가로 스크롤은 표 안에서만 ────────────────────────────────
 * 시트의 22칼럼을 순서 그대로 둔다. 이 표는 웬만한 화면 폭에 들어가지 않는데,
 * 스크롤 래퍼를 여기서 따로 두르지 않는다 — ResponsiveList 가 표 껍데기를
 * 소유하고(그 파일의 '표 껍데기는 여기가 소유한다'), overflow-x-auto 도 거기
 * 있다. 여기서 한 겹 더 감싸면 넘침이 안쪽에서 흡수돼 바깥은 영원히
 * "들어간다"고 답하고, 그러면 표/카드 자동 전환이 고장 난다. 스크롤이 표
 * 컨테이너 안에서만 일어나므로 화면 전체(body)는 좌우로 밀리지 않는다.
 *
 * 표/카드 전환을 여기서 분기하지 않는 것도 같은 이유다 — 서비스 전체에서
 * 목록의 기준은 responsive-list.tsx 하나뿐이다.
 *
 * ── ⚠️ 열 제목은 화면에 붙어 있다. 그래서 세로 스크롤바가 둘이다 ─────────
 * 22칼럼 장부라 줄을 내리다 보면 지금 보는 칸이 발주발행일인지 견적발행일인지
 * 알 수 없게 된다. 그래서 `<thead>` 를 sticky top-0 으로 붙여 둔다. 다만 그
 * 선언만으로는 아무 일도 일어나지 않는다 — sticky 는 가장 가까운 **굴러가는**
 * 스크롤 상자를 기준으로 붙는데 표 껍데기에는 높이 제한이 없어 표 높이만큼
 * 자랄 뿐이었다. 그래서 ResponsiveList 에 stickyHeader 를 켜 그 껍데기가 표
 * 높이와 무관한 높이를 갖게 하고, 상자가 자기 안에서 실제로 굴러가게 만든다.
 *
 * ⚠️ **그 높이는 이 파일이 준다.** 맨 바깥 상자가 h-full 이라 이 화면은 <main>
 * 의 남는 높이를 꼭 채우고, 표는 그 세로 배치의 마지막 칸이라 **위 요소들이
 * 쓰고 남은 높이**를 그대로 받는다. 처음에는 70dvh 라는 어림값이었는데, 어림이라
 * 표 아래에 남는 공간이 생기고 페이지가 표와 따로 굴러갔다 — 표를 다 보려면
 * 페이지를 먼저 내려야 하고 페이지는 표 아래로 더 내려갔다(사용자 지적). 지금은
 * 스크롤이 실질적으로 표 하나다. **h-full 을 지우면 이 계산이 통째로 무너진다.**
 *
 * ⚠️ **h-full 만으로는 모자란다 — 받는 쪽도 있어야 한다.** h-full 은 이 바깥
 * 상자의 높이를 807px(=<main> 안쪽) 로 못 박을 뿐이고, 그 안의 항목이 줄어들지
 * 못하면 상자는 그냥 넘친다. 실제로 그렇게 넘쳤다: flex 항목의 min-height 기본값
 * auto 는 **제 내용의 최소 높이**로 계산되는데(css-flexbox-1 §4.5), 목록의 루트는
 * overflow 가 visible 이라 그 규칙을 그대로 받아 표 높이 아래로 한 픽셀도 줄지
 * 않았다. 실측: <main> clientHeight 855 / scrollHeight 1322 — 위 요소 340px 에
 * 목록이 제 높이 934px 을 그대로 얹어 467px 이 밖으로 나갔고, 껍데기 안쪽에는
 * 스크롤이 아예 없어 sticky 머리글도 함께 화면 밖으로 밀려났다. 지금은
 * ResponsiveList 의 루트가 min-h 로 그 자동 최소 높이를 걷고 flex-1 로 남는
 * 높이를 받는다 — 값과 실측은 responsive-list.tsx 의 같은 항목에 있다.
 *
 * 다만 `줄 수정` 폼이 열리면 위쪽이 화면 절반을 먹어서 남는 높이가 거의 없어진다.
 * 그때는 표가 바닥(min-h-[18rem])에 걸리고 **페이지가 다시 굴러간다** — 폼을
 * 보려면 어차피 위로 올라가야 하니 그게 맞다. 값과 근거는 responsive-list.tsx
 * 의 '높이는 값이 아니라 자리로 정해진다' 항목에 있다.
 *
 * ⚠️ 그 대가로 표에 **세로 스크롤바가 생긴다**(그리고 폼이 열려 바닥에 걸릴
 * 때만 페이지 것이 하나 더 붙는다). 주간보고 화면 헤더가 같은 모양을 **고장**
 * 으로 적어 두었는데 종류가 다르다 — 거기서는 스크롤 상자가 의도치 않게 생겼고,
 * 여기서는 머리글을 붙여 두려고 알고 만들었다. 다른 선택지(표의 가로 스크롤
 * 상자를 없애 페이지 전체를 굴리는 것)는 옆으로 밀 때 제목·검색칸·합계까지 함께
 * 밀려나가서 버렸다. **stickyHeader 를 떼면 머리글 고정이 다시 헛돈다** —
 * 스크롤바가 보인다는 이유로 걷어내지 말 것.
 *
 * 머리글이 지나가는 줄을 가리게 하는 것은 z-10 하나뿐이다. 배경은 이미 그 줄에
 * 있었다(bg-white dark:bg-zinc-900) — 밝은 화면·어두운 화면 모두 아래 줄이
 * 비치지 않는다. **고객사 묶음 소제목은 붙이지 않았다**: 둘을 함께 붙이려면
 * 소제목의 top 값을 머리글 높이에 맞춰 손으로 적어야 하는데 그 높이는 글꼴에
 * 따라 달라지고, 묶음이 여럿이라 소제목끼리도 겹쳐 쌓인다. 소제목이 이미 가진
 * sticky left-0(가로로만 붙는다)은 그대로 살아 있고, z-index 가 없어 z-10 인
 * 머리글 **아래로** 지나간다 — 둘이 부딪히지 않는다.
 *
 * ── 표 위쪽은 자리를 적게 쓴다 — 머리말 접기 · 한 줄 합치기 ─────────────
 * 위가 남는 높이를 다 받는 구조라, **표 위에 있는 것은 전부 표에서 빼 온
 * 높이다.** 그런데 위가 화면의 절반 가까이를 먹고 있었다(사용자 지적).
 *
 * 실측(<main> 안쪽 869px):
 *
 *     머리말 상자 202 · 검색 줄 30 · 건수/`행 추가`/합계 줄 28 ·
 *     납품일 안내 16 · gap-4 넷 64  →  표에 남는 것 **529**
 *
 * 둘을 했다. **머리말 상자를 접고**(SheetHeading — 기본 접힘, 제목과 기준일은
 * 남는다), **검색 줄 · 건수 줄 · 납품일 안내를 한 상자로 합쳤다**(아래 그 줄의
 * 주석 — 조작 한 줄과 안내 한 줄, 사이는 gap-4 가 아니라 gap-y-2). 그때는 어느
 * 쪽도 글자를 지우지 않았다.
 *
 * 🔵 **2026-11-18 에 납품일 안내 한 문단을 사용자 요구로 걷어냈다**(그 자리의 주석).
 * 그만큼 표가 더 받는다. 남은 안내는 둘이다 — 발주일 미정 N건 · 검색 중 년도 안내.
 *
 * 같은 화면에서 다시 재면:
 *
 *     머리말 46(접힘) · 조작+안내 54 · gap-4 둘 32  →  표에 남는 것 **737**
 *     펼쳐 두어도 202 · 54 · 32               →  표에 남는 것 **581**
 *
 * 펼친 채로도 예전보다 52px 넓은 것은 줄 합치기 몫이다. 좁은 화면에서는 조작이
 * 여러 줄로 접혀 그만큼 줄지만(1024px 에서 표 681, 480px 에서 557), 그 폭에서는
 * 애초에 표가 아니라 카드가 나온다.
 *
 * ⚠️ **자리를 줄이는 방법으로 sr-only 를 쓰지 말 것.** Tailwind 의 sr-only 는
 * position:absolute 라, 기준이 되는 조상 없이 쓰면 표 껍데기의 스크롤을 빠져
 * 나가 문서 바닥에 자리를 주장한다 — 이 화면이 바로 그것으로 405px 을 흘렸다
 * (EditRowButton 주석의 실측). 자리를 줄이려다 자리를 새로 만드는 셈이 된다.
 *
 * ── 🔴 납품일·납품자는 **납기요청일 줄마다 하나**다 (2026-11-08) ──────────
 * 사용자 요구 원문: 「납기 요청일을 여러줄로 두면, 납품일, 납품자도 그 수에 맞게
 * 설정할 수 있도록 해주고, **납품일을 표에서 직접 바꿀 수 있도록** 해주고, 납품일과
 * 수리건 상세의 실제 출하일이 **서로 연동**되도록 해줘.」
 *
 * 그래서 이 두 칸은 **1번 줄 ↔ 1번 줄**로 납기요청일 칸과 자리가 맞고, 두 칸의 줄
 * 수는 늘 같다(안 적은 회차도 "-" 한 줄을 차지한다 —
 * ./delivered-cell-content.tsx). 칼럼은 여전히 22개이고, 늘어나는 것은 옆이 아니라
 * 그 줄의 높이뿐이다(납기요청일 칸과 같은 판단).
 *
 * **아무 줄에도 안 적혀 있으면** 연결된 수리 건의 실제 출하일을 빌려 그리고, 거기엔
 * `수리 건 출하일` 꼬리표가 붙는다 — 표시 없이 날짜만 그리면 「이 줄에 적어 둔 값」
 * 으로 읽히고, 나중에 수리 건 쪽이 바뀌면 아무도 안 건드렸는데 값이 달라진 것으로
 * 보인다(납기요청일 꼬리표와 같은 까닭).
 *
 * **그래서 이 칸은 빈칸일 수 있다** — 아직 안 나간 줄, 행이 아예 없는 줄이 그렇다.
 * 아무 말 없이 비워 두면 **자료가 사라진 것으로 읽히므로**, 표 머리말(납품일 ·
 * 납품자 `<th>`)과 카드 이름표 · 편집 폼에 같은 말을 title 로 붙인다
 * (DOMESTIC_ORDER_DELIVERED_DATE_NOTE). 22칼럼을 옆으로 밀어 보는 표라, 설명은 그
 * 칸에 닿았을 때 뜨는 쪽이 쓸모 있다.
 *
 * 🔵 **표 위에 늘 서 있던 같은 글자 한 문단은 2026-11-18 에 사용자 요구로 걷어냈다.**
 * 상수도 title 도 그대로이고, 사라진 것은 목록 위의 그 한 줄뿐이다.
 *
 * 🔴 **이 두 칸은 이제 눌러서 고친다** — 2026-11-07 까지 「붙이지 않는다」고 적혀
 * 있던 바로 그 자리다. 그때의 까닭은 「연결된 줄의 납품일은 수리 건의 출하일이라
 * 사람이 적는 값이 아니고, 칸 편집을 붙이면 따라오던 출하일이 이 줄에 박제된다」
 * 였는데, **박제를 막는 방법이 숨기기에서 맞추기로 바뀌었다**(사용자 결정 2 —
 * 양방향). 눌러 열리는 것은 열한 칸짜리 글자 편집이 아니라 **회차별 납품 편집**이고
 * (DomesticOrderDeliveriesCell), 두 칸 어느 쪽을 눌러도 같은 목록이 열린다.
 *
 * 🔵 옛 칼럼(`domestic_orders.delivered_date`·`delivered_by`)은 **지우지 않았지만
 * 이 화면 어디에도 안 보인다**(사용자 결정 11 — PO 가 같은 DB 에서 쓴다). 그래서
 * `deliveredBy` 는 눌러 고치는 칸 목록에서 빠졌다 — 보이지 않는 값을 고치는 단추는
 * 글자를 적어도 아무 데도 안 뜨는 죽은 단추다.
 *
 * ── 납기요청일이 비어 있으면 수리 건의 고객 요청 납기일이 대신 보인다 ────
 * 그 줄의 딸린 표에 날짜가 하나라도 있으면 **그것이 전부**이고, 하나도 없을
 * 때만 연결된 수리 건의 `고객 요청 납기일` 을 빌려 온다. 고르는 규칙은 여기
 * 없다 — domain/requested-due-date-link.ts 가 갖는다(이 파일의 '규칙은 여기
 * 없다'와 같은 이유). 양쪽 다 없으면 지금처럼 "-"다.
 *
 * ⚠️ **빌려 온 날짜에는 `수리 건 요청일` 꼬리표가 붙는다.** 두 값은 뜻이 다르고
 * (발주서에 적힌 날짜 / 고객이 접수 때 말한 날짜) 각자 자기 자리에 그대로
 * 저장되므로, 표시 없이 날짜만 그리면 "이 줄에 적어 둔 값"으로 읽힌다. 그
 * 판단이 고객사·형식 다섯 칸과 왜 다른지는 그 도메인 파일 헤더에 있다.
 *
 * ⚠️ **이 칸은 여전히 저장에 실리지 않는 계산된 값이다.** 빌려 온 날짜가 그 줄의
 * 딸린 표에 들어가는 일은 없다 — 목록 한 줄(DomesticOrderListItem)에는 이
 * 계산 결과를 담는 칸조차 없고, 그릴 때 그 자리에서 계산한다. 고장내역·납품일이
 * 겪은 함정과 같은 종류라 같은 방식으로 막는다
 * (domain/domestic-order-cell-edit.ts 헤더의 함정 ②).
 *
 * ── 빈 값은 "-" ────────────────────────────────────────────────────────
 * 시트에는 아직 안 정해진 칸이 많다(견적은 냈는데 납품 전, 납품은 했는데 입금
 * 전). 빈 칸을 그냥 비워 두면 표가 어디까지가 한 줄인지 읽히지 않아서, 이
 * 저장소의 다른 목록과 같이 "-"로 채운다. 자료를 "-"로 바꾸는 일은 화면에서만
 * 한다 — 질의 쪽은 null 을 null 그대로 내려보낸다(queries/domestic-orders.ts).
 *
 * ── 금액은 문자열로 받아 정수로 더한다 ──────────────────────────────────
 * numeric 컬럼이라 문자열로 온다. 소수점이 있는 채로 더하면 합계가
 * 세금계산서와 1원씩 어긋나기 시작하므로(부동소수 오차), **소수점을 없앤
 * 정수**로 바꿔 더하고 다시 문자열로 되돌린다(toMinorUnits 주석). 표시는
 * tabular-nums 로 자릿수를 맞춰 오른쪽 정렬한다 — 금액은 자릿수를 세로로 훑어
 * 읽는 값이다.
 * ============================================================================
 */

/** 표의 칼럼 수. 고객사 소제목 줄이 표 전체 폭을 덮는 데 쓴다. */
const TABLE_COLUMN_COUNT = 22;

/**
 * 검색칸과 년도 고르개가 함께 쓰는 모양. 둘은 한 줄에 나란히 서므로 높이나
 * 테두리가 어긋나면 한쪽이 다른 성격의 조작처럼 보인다.
 */
const filterControlClass =
  "rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";

/**
 * 검색칸에 적는 예시. 사람이 실제로 손에 쥐고 오는 것 넷만 적는다 — 여덟 칸을
 * 다 늘어놓으면 칸 폭을 넘겨 뒤가 잘리고, 잘린 예시는 없는 것과 같다.
 * 나머지 넷은 아래 SEARCH_FIELDS_HINT 가 말해 준다.
 */
const SEARCH_PLACEHOLDER = "고객사 · 인수번호 · 발주서번호 · 견적서번호 등";

/**
 * 실제로 무엇을 뒤지는지. **여기 적힌 칸이 도메인 함수가 보는 칸과 같아야
 * 한다**(domain 의 DOMESTIC_ORDER_SEARCH_FIELDS) — 적어 놓고 안 걸리면 그것은
 * 고장으로 읽힌다. 칸 옆에 늘어놓지 않고 마우스를 올렸을 때 뜨게 두는 것은,
 * 이 줄에 이미 년도 고르개와 안내가 함께 서 있어서다.
 */
const SEARCH_FIELDS_HINT =
  "고객사 · 인수번호 · 발주서번호 · 견적서번호 · PJT · 형식 · S/N · L/N 에서 찾습니다";

/**
 * 발주발행일 머리글에 마우스를 올렸을 때 뜨는 말(2026-11-18). **세 번째 누름이
 * 꺼짐**이라는 것은 눌러 보기 전에는 알 수 없는 규칙이라, 적어도 한 군데에는
 * 적혀 있어야 한다 — 끄는 단추는 켜 둔 동안에만 서므로 그 전에는 보이지 않는다.
 */
const ORDER_ISSUED_SORT_HINT =
  "누를 때마다 오름차순 → 내림차순 → 원래 차례(순번)로 돌아갑니다. 고객사 묶음 안에서만 다시 세웁니다.";

function sumAmounts(rows: DomesticOrderListItem[]): { total: string; skipped: number } {
  let total = 0;
  let skipped = 0;
  for (const row of rows) {
    // 줄마다 화면에 보이는 금액(연결된 견적서가 이긴 값)을 더한다 — 원본 칸을
    // 더하면 합계가 표의 금액 칸과 어긋난다.
    if (row.displayAmountExcludingVat === null) continue;
    const minor = toMinorUnits(row.displayAmountExcludingVat);
    // 합계 자체가 안전 정수 범위를 넘으면 그 뒤의 값은 믿을 수 없다 — 더하지
    // 않고 뺀 건수로 센다.
    if (minor === null || !Number.isSafeInteger(total + minor)) {
      skipped += 1;
      continue;
    }
    total += minor;
  }
  return { total: formatMinorUnits(total), skipped };
}

/**
 * 빌려 온 값 옆에 붙는 작은 꼬리표(「수리 건 요청일」)는 **이 파일에 없다** — 모양은
 * 2026-11-08 에 납품 두 칸이 같은 꼬리표를 쓰게 되면서 공용 자리로 내렸고
 * (./delivered-cell-content.tsx 의 borrowedBadgeClass), 조각 자체는 2026-11-13 에
 * ./badges.tsx 로 내렸다(DueDateFromRepairCaseBadge — 설정 화면이 그 모양을 그대로
 * 가져다 보여 준다). `발주일 미정` 배지와 **일부러 다른 색**인 까닭은 그대로다:
 * 저쪽은 "챙겨야 하는 줄"이라는 주의 표시(amber)이고, 이것은 값의 출처를 알리는
 * 중립적인 꼬리표다. 같은 색으로 두면 빌려 온 날짜가 전부 경고로 읽힌다.
 */
/**
 * 표의 `납기요청일` 칸. **칼럼은 여전히 22개다** — 날짜가 여럿이 될 수 있게
 * 됐다고 칸을 늘리지 않는다(파일 헤더의 '표 22칼럼'). 늘어나는 것은 옆이 아니라
 * 아래, 그 줄의 높이뿐이다.
 *
 * **한 줄에 날짜 하나씩 전부 적는다.** 무엇을 어떤 글자로 적을지, 그리고 그
 * 날짜가 **이 줄의 것인지 빌려 온 것인지**는 도메인 함수가 정하고
 * (resolveDomesticOrderDueDateDisplay), 여기는 그 줄들을 <div> 로 쌓기만 한다 —
 * 줄바꿈 문자와 CSS 에 맡기지 않는 이유는, 그러면 무엇이 한 줄인지가 이 칸의
 * whitespace 설정(줄 전체에 걸린 whitespace-nowrap)에 달리기 때문이다.
 *
 * ── ⚠️ 빌려 온 날짜에는 표시가 붙는다 ───────────────────────────────────
 * 이 줄에 납기요청일이 하나도 없으면 연결된 수리 건의 고객 요청 납기일이 대신
 * 보인다. 그냥 날짜만 그리면 "이 줄에 내가 적어 둔 값"으로 읽히고, 나중에 수리
 * 건 쪽이 바뀌면 영문 모를 변화가 된다 — 그래서 `수리 건 요청일` 꼬리표를 함께
 * 그린다. 왜 이 칸만 표시가 붙고 고객사·형식 다섯 칸은 안 붙는지는 도메인 파일
 * 헤더에 적혀 있다(같은 사실의 두 이름이 아니라 뜻이 다른 두 날짜다).
 *
 * 빌려 온 값은 언제나 **한 줄**이다(수리 건의 그 칸은 날짜 하나다). 그래서
 * 꼬리표가 두 번 그려질 일이 없다.
 *
 * title 과 sr-only 보조 한 줄은 두지 않는다. 접힌 것이 없으니 되찾을 것도 없고,
 * 보이는 글자를 sr-only 로 한 번 더 적으면 화면 낭독기에는 같은 날짜가 두 번
 * 읽힌다. 꼬리표에만 title 이 붙는다 — 그 표시가 무슨 뜻인지는 보이는 글자만으로
 * 다 말할 수 없다.
 *
 * 날짜가 양쪽 다 없으면 다른 칸과 똑같이 "-"다.
 *
 * ── 🔴 「납기 역전」이면 날짜가 붉어지고 짧은 메모가 붙는다 (2026-10-30) ─────
 * 사내 목표 완료일이 **이 칸에 보이는 날짜**보다 늦으면, 지금 고쳐야 하는 것은 일정이
 * 아니라 고객과의 약속이라 사람이 전화를 걸어야 한다. 판정은 여기서 하지 않는다 —
 * 수리 건 상세와 **같은 함수** 하나가 한다(domain/due-date-inversion.ts 의
 * isDomesticOrderDueDateInverted). 화면이 날짜를 다시 견주면 같은 건이 화면마다 다른
 * 말을 하게 된다.
 *
 * 🔴 **상자에 긴 문장을 넣지 않는다.** 수리 건 상세는 그 칸 아래에 「납기 요청일
 * 협의가 필요합니다.」를 통째로 적지만, 여기는 22칼럼짜리 표의 한 칸이라 그 문장을
 * 넣으면 **이 칼럼만 넓어져 표가 옆으로 길어진다**(파일 헤더 · 빌려 온 날짜의 꼬리표가
 * 짧은 것과 같은 까닭). 그래서 보이는 것은 「협의 필요」 넉 자이고, 긴 문장과 까닭은
 * 마우스를 올렸을 때 나온다(DUE_DATE_INVERSION_SHORT_NOTE_TITLE). 그 넉 자는 날짜
 * 한 줄보다 좁아 칼럼 너비를 바꾸지 않는다.
 *
 * 🔴 **빌려 왔다는 꼬리표는 함께 붉어지지 않는다** — 그것은 경보가 아니라 값이 어디서
 * 왔는지를 말하는 표시다(수리 건 상세가 같은 자리에서 같은 선을 긋는다).
 *
 * 🔴 **역전이 아니면 나오는 HTML 이 예전과 한 글자도 다르지 않다.** 날짜를 감싸는
 * 마디도, 메모 줄도 참일 때만 더해진다 — 이 칸은 모든 줄이 함께 쓰므로 평소 모양이
 * 바뀌면 표 전체가 한꺼번에 바뀐다.
 */
/**
 * 견적서 칸 둘(견적발행일 · 견적서번호)의 **줄마다 한 줄**(2026-12-03).
 *
 * 🔴 **두 칸이 같은 함수에서 줄을 받는다**(domesticOrderQuoteLines). 각자 세면 줄
 * 수가 어긋나 1번 견적서의 번호와 2번 견적서의 발행일이 같은 높이에 서게 된다 —
 * 표에서는 그것이 곧 틀린 자료로 읽힌다.
 *
 * 🔵 바로 아래 납기요청일 칸과 같은 꼴이다 — `<span className="block">` 으로 제
 * 마디를 나누므로 바깥 칸의 줄바꿈 설정을 건드리지 않는다.
 */
function QuoteLinesCellContent({
  row,
  pick,
}: {
  row: DomesticOrderListItem;
  pick: "quoteNumber" | "quoteIssuedDate";
}) {
  const lines = domesticOrderQuoteLines(row);
  if (lines.length === 0) return <>{dash(null)}</>;
  return (
    <>
      {lines.map((line, index) => (
        // 🔵 열쇠가 index 인 까닭: 이 목록은 **그리기 전용**이고 줄이 끼어들거나
        //    바뀌지 않는다(바뀌는 것은 편집칸 쪽이고 거기는 제 열쇠를 쓴다).
        <span key={index} className="block">
          {dash(line[pick])}
        </span>
      ))}
    </>
  );
}

function DueDateCellContent({ row }: { row: DomesticOrderListItem }) {
  const display = resolveDomesticOrderDueDateDisplay(row);
  if (display.lines.length === 0) return <>-</>;
  // 그릴 날짜가 하나도 없는 줄은 위에서 이미 돌아갔다 — 견줄 것이 없는 줄에
  // 경보만 서는 일이 없다(판정도 날짜가 비면 거짓이다).
  const inverted = isDomesticOrderDueDateInverted(row);
  return (
    <>
      {display.lines.map((line, index) => (
        // 같은 날짜에 같은 메모가 두 번 적힐 수 있어(사람이 적는 값이다) 글자를
        // key 로 쓰지 않는다. 이 목록은 다시 정렬되지 않으므로 차례가 곧 신원이다.
        //
        // <div> 가 아니라 block 인 <span> 이다 — 고칠 수 있는 사람에게는 이 줄들이
        // 눌러서 여는 <button> 안에 들어가는데(DomesticOrderDueDatesCell), 버튼 안에는
        // 구문 요소(phrasing content)만 둘 수 있다. 화면에서는 <div> 와 똑같이 한
        // 줄에 날짜 하나로 쌓인다.
        <span key={index} className="block">
          {/* 역전이면 날짜만 굵은 붉은색이다 — 옆의 꼬리표는 그대로 둔다. 거짓일
              때는 감싸는 마디 없이 글자 그대로라, 예전 HTML 과 같다. */}
          {inverted ? <span className={DUE_DATE_NEAR_TEXT_CLASS}>{line}</span> : line}
          {/* 🔴 꼬리표는 **끌 수 있다**(2026-11-13) — 자리를 넘기면 [시스템 설정] →
              [배지 표시]의 「수리 건 요청일」을 끈 곳에서 사라진다. 🔴 **날짜는 그대로
              남는다**: 끄는 것은 꼬리표 하나이고 날짜는 이 칸의 값이다. 빈칸까지
              꼬리표 쪽이라는 것도 그 조각이 쥐고 있다(./badges.tsx). */}
          {display.borrowed && (
            <DueDateFromRepairCaseBadge placeKey="domesticOrderList" />
          )}
        </span>
      ))}
      {/* 날짜 줄들 **뒤**다 — 먼저 날짜를, 그다음 그것이 어디서 온 값인지를, 마지막에
          무엇을 해야 하는지를 읽는다(수리 건 상세가 같은 차례로 쌓는다).
          ⚠️ <div> 가 아니라 <span> 인 것은 윗줄들과 같은 까닭이다 — 고칠 수 있는
          사람에게는 이 전부가 <button> 안에 들어간다(구문 요소만 둘 수 있다). */}
      {inverted && (
        <span className={DUE_DATE_INVERSION_NOTE_CLASS} title={DUE_DATE_INVERSION_SHORT_NOTE_TITLE}>
          {DUE_DATE_INVERSION_SHORT_NOTE}
        </span>
      )}
    </>
  );
}

/**
 * 표의 `발주발행일` 칸에 그릴 것. **이 칸만 빈 값이 "-" 가 아니다** — 날짜가
 * 없으면 `발주일 미정` 배지를 그린다(파일 헤더의 '발주일 없는 줄은 어느
 * 년도에서도 함께 보인다').
 *
 * 함수로 떼어 둔 이유는 **같은 자리를 두 갈래가 그리기 때문이다.** 고칠 수 있는
 * 사람에게는 이것이 눌러서 여는 버튼의 내용이 되고, 못 고치는 사람에게는 칸에
 * 그대로 그려진다. 두 곳에 각각 적으면 언젠가 한쪽만 고쳐져, 같은 줄이 사람에
 * 따라 다른 모양으로 보인다 — 하필 이 칸은 "왜 이 줄이 어느 해에서도 보이는가"를
 * 설명하는 유일한 자리다.
 *
 * ⚠️ 그래서 이 칸에 넘기는 것은 글자가 아니라 마디다(DomesticOrderTextCell 의
 * displayText). 글자만 넘기면 눌러서 고칠 수 있게 되는 순간 배지가 사라진다.
 *
 * 🔴 **알약 자체는 이제 ./badges.tsx 에 있다**(2026-11-13). 자리를 넘기므로 [시스템
 * 설정] → [배지 표시]의 「발주일 미정」을 끈 곳에서는 알약 대신 다른 빈 칸과 같은
 * "-" 가 남는다 — **칸이 통째로 비면 위의 그 단추를 누를 수 없게 된다**(그 조각의
 * 머리말 ①).
 */
function OrderIssuedDateContent({ row }: { row: DomesticOrderListItem }) {
  if (row.orderIssuedDate !== null) return <>{row.orderIssuedDate}</>;
  return <OrderIssuedDateMissingBadge placeKey="domesticOrderList" />;
}

/**
 * 머리말을 펼쳐 두었는지를 브라우저에 적어 두는 이름. **표/카드 토글이 쓰는
 * 장치와 같은 것을 같은 규약으로 쓴다**(responsive-list.tsx 의 useStoredChoice ·
 * setStoredChoice, 키는 `무엇:어디` 꼴). 접기를 새로 만들면서 저장 장치까지 새로
 * 만들면, 저장값과 첫 그림이 어긋나 화면이 한 번 깜빡이는 함정을 여기서 다시
 * 밟는다 — 그 파일이 이미 풀어 둔 문제다.
 *
 * 값이 "COLLAPSED"·"EXPANDED" 인 것은 표/카드가 "TABLE"·"CARD" 를 적는 것과
 * 같은 이유다. true/false 로 적으면 나중에 세 번째 상태(예: 인사문만 보기)가
 * 생겼을 때 적어 둔 값을 읽는 규칙부터 바뀐다.
 */
const SHEET_HEADING_STORAGE_KEY = "sheet-heading:domestic-orders";
const SHEET_HEADING_EXPANDED = "EXPANDED";
const SHEET_HEADING_COLLAPSED = "COLLAPSED";

/**
 * 시트 머리말. 원본 2~8행을 그대로 옮긴다.
 *
 * 이 화면은 목록이기 전에 **고객사에 보내는 문서**다. 인사문과 연락 안내가
 * 빠지면 표만 남고, 그러면 이 자료가 무엇을 위한 것인지가 사라진다. 날짜는
 * 서버가 정해 내려보낸다 — 클라이언트에서 new Date() 를 부르면 서버가 그린
 * 것과 달라져 hydration 이 어긋난다.
 *
 * ── ⚠️ 기본은 접힘이다. 내용은 하나도 지우지 않았다 ─────────────────────
 * 이 상자는 펼쳐 두면 **202px**, 접으면 **46px** 다(실측). 그 차이는 그대로
 * 표로 간다 — 이 화면은 <main> 의 남는 높이를 표가 받는 구조라(파일 헤더 '열
 * 제목은 화면에 붙어 있다'), 위가 줄면 표가 정확히 그만큼 커진다. 인사문은
 * 매일 볼 글이 아니고 표는 매일 훑는 장부라, 기본을 접힘으로 두었다(사용자
 * 결정).
 *
 * **접혀도 제목과 기준일은 남는다.** 이 화면이 무엇이고 언제 기준인지는 늘
 * 보여야 한다 — 그 둘까지 접으면 접힌 상자가 무엇을 접어 둔 것인지 알 수 없다.
 * 펼치면 인사문 네 줄과 내부 메모가 **접기 전과 한 글자도 다르지 않게** 나온다.
 *
 * ── 접었는지 펼쳤는지는 브라우저가 기억한다 ─────────────────────────────
 * 매번 다시 접어야 하면 안 고친 것과 같다. 이 화면이 이미 쓰고 있는 장치를
 * 그대로 쓴다(위 SHEET_HEADING_STORAGE_KEY).
 *
 * ── 접기 버튼은 진짜 <button> 이다 ──────────────────────────────────────
 * 키보드로 닿고 Enter·Space 로 열린다. 지금 어느 쪽인지는 aria-expanded 가
 * 말한다. <details>/<summary> 를 쓰지 않는 까닭은 FilterDisclosure 헤더에
 * 있고, 그 파일과 같은 모양(이름 + ▸)을 쓴다 — 한 서비스 안에서 접는 것이
 * 화면마다 다르게 생기면 접힌다는 사실 자체가 안 읽힌다.
 *
 * ⚠️ **버튼에 sr-only 를 쓰지 않았다.** 보이는 글자("머리말 접기"/"머리말
 * 펼치기")가 이미 무슨 버튼인지 다 말하고, 이 화면에 하나뿐이라 어느 줄의
 * 것인지 밝힐 일도 없다. Tailwind 의 sr-only 는 position:absolute 라 기준이
 * 되는 조상이 없으면 문서 바닥에 자리를 주장하고, 바로 앞 커밋이 이 화면에서
 * 그것 때문에 405px 이 새던 것을 고쳤다(EditRowButton 주석의 실측). 자리를
 * 줄이려는 변경에서 같은 종류를 새로 만들지 않는다 — **여기에 sr-only 를
 * 새로 넣게 되면 그 버튼에 relative 를 함께 붙일 것.**
 *
 * ⚠️ 접힌 몸통은 지우지 않고 **hidden 으로 둔다**(FilterDisclosure 와 같다).
 * 조건부로 아예 안 그리면 aria-controls 가 없는 id 를 가리키게 된다. display:
 * none 인 자식은 flex 항목이 아니라 gap 도 함께 사라지므로, 접었을 때 이 상자는
 * 제목 줄 하나 높이 그대로다.
 *
 * ── 인사문과 메모는 이제 저장된 글이다 (2026-09-11) ──────────────────────
 * 전에는 이 함수에 글자로 박혀 있었다. 지금은 서버가 내려준 글(heading)을
 * domain/domestic-order-sheet-heading.ts 가 줄과 들여쓰기로 펴고, `{기준일}` 을
 * 위 asOfDate 로 바꾼다. **저장된 행이 없으면 그 글이 전에 박혀 있던 문구 그대로라**
 * 그린 결과가 한 글자도 다르지 않다(도메인 시험이 옛 JSX 의 글자와 대조한다).
 *
 * [머리말 편집] 단추는 **펼쳤을 때만, 고칠 수 있는 세션(canEditHeading)에만** 제목
 * 줄에 선다 — 접기 단추와 같은 높이라 제목 줄이 자라지 않고, 접힌 상태의 높이는
 * 전과 같다. 누르면 펼친 몸통 **그 자리에서** 인사문·메모가 편집칸으로 바뀐다
 * (SheetHeadingEditor). 편집 상자는 펼친 머리말 안에서만 자라고, 표 위에 새 줄을
 * 세우지 않는다. 화면이 감춘 단추는 경계가 아니다 — 저장 액션이 다시 본다.
 *
 * 편집 중에 머리말을 접어도 적던 글은 사라지지 않는다 — 몸통이 hidden 으로 남는
 * 위 규칙 그대로다.
 */
function SheetHeading({
  asOfDate,
  heading,
  canEditHeading,
  viewSwitch,
}: {
  asOfDate: string;
  /** 서버가 읽은 머리말. 저장된 행이 없으면 코드의 기본 문구다(page.tsx). */
  heading: DomesticOrderSheetHeadingView;
  /** 머리말을 고칠 수 있는가 — 행 추가·수정과 같은 판정(domesticOrders WRITE). */
  canEditHeading: boolean;
  /**
   * 사용중 / 휴지통 전환(ViewSwitch). 지울 수 있는 세션에서만 넘어온다 —
   * 넘어오지 않으면 이 줄은 이 변경 전과 똑같다. 제목 줄에 세우는 까닭은 파일
   * 머리말의 '휴지통은 자리를 새로 차지하지 않는다'.
   */
  viewSwitch?: ReactNode;
}) {
  const stored = useStoredChoice(SHEET_HEADING_STORAGE_KEY);
  // 적어 둔 적이 없으면(서버가 그릴 때도 그렇다) 접힘이다 — 기본이 접힘이라
  // 서버가 그린 화면과 저장값이 없는 첫 그림이 같다.
  const isExpanded = stored === SHEET_HEADING_EXPANDED;
  const panelId = useId();
  const [isEditingHeading, setIsEditingHeading] = useState(false);
  // 권한을 잃은 채 편집칸이 남지 않게 한다(새로고침으로 canEditHeading 이 거짓이 되면).
  const showEditor = canEditHeading && isEditingHeading;

  const greetingLines = useMemo(
    () => resolveSheetGreetingLines(heading.greetingText, asOfDate),
    [heading.greetingText, asOfDate]
  );
  const internalMemo = resolveSheetInternalMemo(heading.internalMemo, asOfDate);

  return (
    <section
      className={`flex flex-col gap-2 rounded-lg border border-zinc-200 bg-white text-sm text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 ${
        // 접었을 때는 위아래 여백도 함께 줄인다. 제목 한 줄짜리 띠에 p-4 를
        // 그대로 두면 접어서 번 자리의 3분의 1을 여백이 도로 가져간다.
        isExpanded ? "p-4" : "px-4 py-2"
      }`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-2">
          <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50">내자 정리</h1>
          <button
            type="button"
            onClick={() =>
              setStoredChoice(
                SHEET_HEADING_STORAGE_KEY,
                isExpanded ? SHEET_HEADING_COLLAPSED : SHEET_HEADING_EXPANDED
              )
            }
            aria-expanded={isExpanded}
            aria-controls={panelId}
            className="flex items-center gap-1 rounded-md border border-zinc-300 px-2 py-0.5 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            {isExpanded ? "머리말 접기" : "머리말 펼치기"}
            {/* 화면 낭독기에는 aria-expanded 가 이미 같은 사실을 말한다 —
                이 표시는 눈으로 보는 사람 몫이라 읽히지 않게 둔다. */}
            <span
              aria-hidden="true"
              className={`text-zinc-400 transition-transform dark:text-zinc-500 ${
                isExpanded ? "rotate-90" : ""
              }`}
            >
              ▸
            </span>
          </button>
          {/* 펼쳤을 때만, 고칠 수 있는 세션에만. 접기 단추와 같은 높이라 제목 줄이
              자라지 않는다. sr-only 를 쓰지 않는다 — 보이는 글자가 다 말한다(위 ⚠️).
              인쇄에서는 빠진다 — 이 머리말은 고객사에 보내는 문서의 일부다. */}
          {canEditHeading && isExpanded && !showEditor && (
            <button
              type="button"
              onClick={() => setIsEditingHeading(true)}
              className="rounded-md border border-zinc-300 px-2 py-0.5 text-xs text-zinc-700 hover:bg-zinc-100 print:hidden dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              머리말 편집
            </button>
          )}
        </div>
        {viewSwitch ? (
          // 전환 단추와 기준일을 한 덩어리로 오른쪽 끝에 둔다 — 따로 두면 좁아질
          // 때 기준일만 제목 쪽으로 흘러가 무엇의 기준일인지 흐려진다.
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {viewSwitch}
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{asOfDate} 기준</p>
          </div>
        ) : (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">{asOfDate} 기준</p>
        )}
      </div>
      <div id={panelId} className={isExpanded ? "flex flex-col gap-2" : "hidden"}>
        {showEditor ? (
          <SheetHeadingEditor heading={heading} onClose={() => setIsEditingHeading(false)} />
        ) : (
          <>
            <ol className="flex list-none flex-col gap-1">
              {greetingLines.map((line, index) => (
                // 줄에는 id 가 없고 순서가 곧 정체다 — 글이 바뀌면 목록 전체가
                // 새로 그려지므로 index 로 충분하다.
                <li key={index} className={SHEET_INDENT_CLASS[line.indentLevel]}>
                  {/* 빈 줄도 문서의 한 줄이다 — 글자가 없으면 li 높이가 0 이 되어
                      사람이 넣은 빈 줄이 사라진다. 줄 높이만 차지하는 공백(NBSP)을 둔다. */}
                  {line.text === "" ? NBSP : line.text}
                </li>
              ))}
            </ol>
            {/* 시트 머리말에 함께 적혀 있던 내부 메모다. 고객사에 보내는 문장이
                아니라 우리 쪽 확인 사항이라 따로 떼어 둔다 — 위 인사문과 같은 줄에
                두면 문서에 그대로 실려 나갈 말처럼 읽힌다. **메모가 비어 있으면
                상자를 그리지 않는다.** 이름표("내부 메모 —")는 여기서 붙인다 —
                저장된 글에 들어 있지 않다. 여러 줄 메모는 줄바꿈을 그대로
                그린다(whitespace-pre-line — 한 줄짜리는 전과 모양이 같다). */}
            {internalMemo !== null && (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-xs whitespace-pre-line text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                내부 메모 — {internalMemo}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

/**
 * 인사문 들여쓰기 단 → 클래스. 0단은 클래스를 달지 않는다(undefined) — 이 기능 전
 * 들여쓰지 않은 줄이 className 없는 <li> 였던 것과 같다. 1단이 전의 pl-4 다.
 * 규칙(공백 두 칸마다 한 단, 세 단까지)은 domain/domestic-order-sheet-heading.ts.
 */
/** 줄바꿈 없는 공백(U+00A0). 소스에 글자 그대로 두면 보통 공백과 구별되지 않는다. */
const NBSP = String.fromCharCode(0xa0);

const SHEET_INDENT_CLASS: Record<SheetIndentLevel, string | undefined> = {
  0: undefined,
  1: "pl-4",
  2: "pl-8",
  3: "pl-12",
};

/**
 * 머리말 편집칸 — 펼친 머리말 몸통 **그 자리에** 선다(SheetHeading 주석).
 *
 * ── 단추 셋 ─────────────────────────────────────────────────────────────
 *  - [저장]: 서버 액션으로 보낸다. 성공하면 편집칸을 닫고 서버에서 다시 받아
 *    새 문구로 그린다(router.refresh — 저장된 글의 정규화 결과는 서버가 안다).
 *  - [취소]: 적던 글을 버리고 닫는다. 서버에 아무것도 보내지 않는다.
 *  - [기본 문구로]: 편집칸을 코드의 기본 문구로 **채우기만** 한다. [저장]을 눌러야
 *    적용되고, 그때 서버는 저장된 행을 지운다(행이 없다 = 기본 문구). 화면 문구
 *    편집기(UiTextEditor 의 「모든 문구를 기본값으로」)와 같은 방식이다 — 누르자마자
 *    지우면 잘못 누른 한 번에 적어 둔 문구가 사라진다.
 *
 * ── 검증은 도메인 함수 하나 ─────────────────────────────────────────────
 * 서버 액션과 같은 validateDomesticOrderSheetHeadingInput 을 저장 전에 부른다 —
 * 막힐 것을 미리 알려 줄 뿐이고, 판정은 서버가 다시 한다. 글자 수도 서버와 같은
 * 잣대(코드 포인트)로 센다.
 *
 * ⚠️ 이름표는 보이는 <label> 이다 — sr-only 를 쓰지 않는다(SheetHeading 주석의 ⚠️).
 */
function SheetHeadingEditor({
  heading,
  onClose,
}: {
  heading: DomesticOrderSheetHeadingView;
  onClose: () => void;
}) {
  const router = useRouter();
  const greetingId = useId();
  const memoId = useId();
  const [greetingText, setGreetingText] = useState(heading.greetingText);
  const [internalMemo, setInternalMemo] = useState(heading.internalMemo);
  const [fieldErrors, setFieldErrors] = useState<DomesticOrderSheetHeadingFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  // 저장 뒤 서버에서 새 문구를 받아 오는 동안. 그 사이 옛 문구가 한순간 비치지 않게,
  // 닫기와 새로고침을 한 전환(transition)으로 묶는다.
  const [isRefreshing, startRefresh] = useTransition();
  const isBusy = isSaving || isRefreshing;

  const greetingCount = countSheetHeadingChars(greetingText);
  const memoCount = countSheetHeadingChars(internalMemo);
  // 편집칸 높이 — 적힌 줄 수에 맞추되 상한을 둔다. 그 이상은 칸 안에서 굴러간다
  // (펼친 머리말이 표의 높이를 끝없이 가져가지 않게).
  const greetingRows = Math.min(Math.max(greetingText.split("\n").length, 4), 8);

  function fillWithDefaults() {
    setGreetingText(DEFAULT_DOMESTIC_ORDER_SHEET_GREETING);
    setInternalMemo(DEFAULT_DOMESTIC_ORDER_SHEET_MEMO);
    setFieldErrors({});
    setFormError(null);
    setNotice("기본 문구로 채웠습니다 — [저장]을 눌러야 적용됩니다.");
  }

  async function save() {
    if (isBusy) return;
    setFormError(null);
    setNotice(null);
    const checked = validateDomesticOrderSheetHeadingInput({ greetingText, internalMemo });
    if (!checked.ok) {
      setFieldErrors(checked.fieldErrors);
      return;
    }
    setFieldErrors({});
    setIsSaving(true);
    try {
      const result = await saveDomesticOrderSheetHeadingAction(checked.data);
      if (!result.ok) {
        setFieldErrors(result.fieldErrors ?? {});
        setFormError(result.message);
        return;
      }
      startRefresh(() => {
        onClose();
        router.refresh();
      });
      showSavePopup({ message: "머리말을 저장했습니다.", redirectTo: null });
    } catch {
      setFormError("일시적으로 저장할 수 없습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 print:hidden">
      <div className="flex flex-col gap-1">
        <label htmlFor={greetingId} className={SHEET_EDIT_LABEL_CLASS}>
          인사문 <span className="tabular-nums">({greetingCount} / {DOMESTIC_ORDER_SHEET_GREETING_MAX_CHARS}자)</span>
        </label>
        <textarea
          id={greetingId}
          value={greetingText}
          onChange={(event) => setGreetingText(event.target.value)}
          rows={greetingRows}
          disabled={isBusy}
          aria-invalid={fieldErrors.greetingText ? true : undefined}
          className={SHEET_EDIT_TEXTAREA_CLASS}
        />
        <p className={SHEET_EDIT_HINT_CLASS}>
          한 줄이 문서 한 줄입니다. 줄 앞에 공백 두 칸마다 한 단씩 들여씁니다(세 단까지).{" "}
          <code>{DOMESTIC_ORDER_SHEET_AS_OF_DATE_PLACEHOLDER}</code> 은 기준일로 바뀝니다.
        </p>
        {fieldErrors.greetingText && <p className={SHEET_EDIT_ERROR_CLASS}>{fieldErrors.greetingText}</p>}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={memoId} className={SHEET_EDIT_LABEL_CLASS}>
          내부 메모 <span className="tabular-nums">({memoCount} / {DOMESTIC_ORDER_SHEET_MEMO_MAX_CHARS}자)</span>
        </label>
        <textarea
          id={memoId}
          value={internalMemo}
          onChange={(event) => setInternalMemo(event.target.value)}
          rows={2}
          disabled={isBusy}
          aria-invalid={fieldErrors.internalMemo ? true : undefined}
          className={SHEET_EDIT_TEXTAREA_CLASS}
        />
        <p className={SHEET_EDIT_HINT_CLASS}>
          우리 쪽 확인 사항입니다. 비워 두면 메모 상자가 보이지 않습니다.
        </p>
        {fieldErrors.internalMemo && <p className={SHEET_EDIT_ERROR_CLASS}>{fieldErrors.internalMemo}</p>}
      </div>
      {formError && (
        <p
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-400"
        >
          {formError}
        </p>
      )}
      {notice && <p className={SHEET_EDIT_HINT_CLASS}>{notice}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={fillWithDefaults}
          disabled={isBusy}
          className={SHEET_EDIT_SECONDARY_BUTTON_CLASS}
        >
          기본 문구로
        </button>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={isBusy} className={SHEET_EDIT_SECONDARY_BUTTON_CLASS}>
            취소
          </button>
          <button
            type="button"
            onClick={save}
            disabled={isBusy}
            aria-busy={isBusy}
            className="rounded-md bg-primary-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-primary-50 dark:text-zinc-900 dark:hover:bg-primary-200"
          >
            {isBusy ? "저장 중..." : "저장"}
          </button>
        </div>
      </div>
    </div>
  );
}

// 편집칸 모양은 이 저장소의 편집 폼(EditSectionActions 의 editInputClass · 저장/취소
// 단추)과 같다. 그 파일에서 가져오지 않고 적는 까닭은 [기본 문구로] 단추가 하나 더
// 있어 그쪽 단추 묶음을 그대로 쓸 수 없어서다 — 글자 그대로 맞춰 둔다.
const SHEET_EDIT_LABEL_CLASS = "text-xs text-zinc-500 dark:text-zinc-400";
const SHEET_EDIT_HINT_CLASS = "text-xs text-zinc-500 dark:text-zinc-400";
const SHEET_EDIT_ERROR_CLASS = "text-xs text-red-600 dark:text-red-400";
const SHEET_EDIT_TEXTAREA_CLASS =
  "w-full resize-y rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-sm text-zinc-900 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50";
const SHEET_EDIT_SECONDARY_BUTTON_CLASS =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800";

const CARD_FIELD_GROUPS: {
  label: string;
  fields: {
    label: string;
    /**
     * 이 칸에 그릴 것. **거의 모든 칸은 글자 하나를 돌려준다** — 그 글자가 눌러서
     * 고치는 부품의 displayText 로도 그대로 들어가고(아래 edit · dueDatesEdit),
     * 안 고칠 때는 `<dd>` 에 그대로 놓인다.
     *
     * 🔴 **마디를 돌려줘도 된다**(2026-10-30 — 지금은 납기요청일 하나가 그렇다).
     * 그 칸은 표와 **같은 부품**을 쓴다(DueDateCellContent): 역전이면 날짜가 굵은
     * 붉은색이 되고 「협의 필요」가 테두리 상자로 붙는 경보라, 글자로는 같은 세기로
     * 말할 수 없다. 좁은 화면에서는 카드가 **세로로 서므로** 그 칸만 생김새가 달라도
     * 옆줄이 밀리지 않는다(2026-10-30 사용자 결정 — 그 전까지는 카드에 배지도 색도
     * 두지 않았다).
     *
     * ⚠️ 마디를 돌려주는 칸은 **multiline 을 켜지 않는다.** 줄 나눔을 `\n` 이 아니라
     * 제 마디가 하므로 pre-line 은 할 일이 없는데, 켜 두면 접는 방식만 둘로 갈린다
     * (아래 multiline 과 edit·dueDatesEdit 의 wrapping 은 늘 한 쌍이다).
     */
    of: (row: DomesticOrderListItem) => ReactNode;
    /**
     * 값에 든 줄바꿈을 진짜 줄바꿈으로 그릴 칸인가. 켠 칸만 whitespace-pre-line
     * 이 붙는다 — 줄 단위로 만들어 내는 칸(납기요청일)과 사람이 줄바꿈을 섞어
     * 적는 칸(현황·이력·기타)만 켠다. 모든 칸에 걸면 날짜·번호·금액·이름처럼
     * 한 줄로 나란히 서야 할 값의 생김새까지 함께 바뀐다.
     *
     * 켜고 끄는 것은 줄바꿈뿐이다 — 긴 낱말을 접는 break-words 는 카드의 모든
     * 칸이 이미 함께 쓴다(아래 <dd>). pre-line 은 사람이 넣은 줄바꿈만 살릴 뿐
     * 줄바꿈 없이 길게 이어 적은 한 덩어리는 접어 주지 못하므로, 둘은 늘 짝이다.
     *
     * 카드는 표와 **일부러 다르다.** 표의 세 칸은 pre 로 바꿔 폭이 모자라도
     * 접지 않게 했지만(noteCellContentClass), 카드가 나오는 좁은 화면에서
     * 좌우 스크롤은 사실상 못 쓰는 조작이라 접지 않으면 글자가 화면 밖으로
     * 나가 아예 안 보인다. 그래서 카드는 break-words + pre-line 을 유지한다.
     * 사람이 친 줄바꿈이 살아나는 것은 표와 카드가 똑같고, **폭이 모자랄 때만**
     * 다르게 군다.
     */
    multiline?: boolean;
    /**
     * 이름표에 마우스를 올렸을 때 뜨는 설명. **표 머리말의 title 과 같은 글자를
     * 넘긴다** — 좁은 화면으로 옮겼다고 설명이 사라지면, 같은 칸이 화면 크기에
     * 따라 다른 규칙으로 읽힌다(파일 헤더의 표/카드 원칙).
     *
     * 지금 이것이 붙은 칸은 납품일 하나다. 다른 칸에 같은 자리를 만들어 두는
     * 것은, 설명이 필요한 칸이 또 생겼을 때 카드 쪽만 빠뜨리지 않기 위해서다.
     */
    hint?: string;
    /**
     * 칸을 눌러 그 자리에서 고칠 수 있는 칸인가. **표에서 고칠 수 있는 열두 칸과
     * 정확히 같아야 한다** — 좁은 화면으로 옮겼다고 고칠 수 있던 칸이 사라지면
     * 같은 자료가 화면 크기에 따라 다르게 다뤄진다(파일 헤더).
     *
     * ⚠️ 여기에는 표가 날짜 칸에 넘기는 numeric 이 없다. 카드의 `<dd>` 에는
     * 원래 tabular-nums 가 없어서, 켜면 **없던 생김새가 생긴다** — 표와 카드는
     * 일부러 다른 자리이고 양쪽 다 기준은 "지금 보이는 그대로"다.
     *
     * 켠 칸의 `<dd>` 는 글자 대신 DomesticOrderTextCell 을 그린다. 안 고칠 때
     * 보이는 글자는 위 `of` 가 그대로 정하므로, 켜고 끄는 것으로 값의 생김새가
     * 달라지지는 않는다.
     *
     * ⚠️ **칸 이름과 접는 방식이 한 덩어리인 것은 일부러다.** 둘을 따로 둘 수
     * 있게 하면 한쪽만 적힌 칸이 생기고, 그때 이 칸은 눌러서 고칠 수는 있는데
     * 안 고칠 때의 생김새가 옆 칸과 달라진다. 접는 방식은 **바로 아래 `<dd>` 가
     * 쓰는 것과 결과가 같아야 한다**(위 multiline 이 정하는 그것) — 눌러서 고칠
     * 수 있게 되었다는 이유로 카드의 생김새가 함께 바뀌면 안 된다.
     */
    edit?: {
      field: DomesticOrderInlineEditableField;
      wrapping: InlineEditCellWrapping;
    };
    /**
     * 납기요청일 칸 — 날짜 **목록**을 그 자리에서 고친다(DomesticOrderDueDatesCell).
     * 위 edit 와 따로인 것은 값이 문자열 하나가 아니라서다(그 파일 헤더). 표의 같은
     * 칸도 같은 부품을 쓴다 — 좁은 화면으로 옮겼다고 고칠 수 있던 칸이 사라지면
     * 안 된다. 접는 방식은 바로 아래 `<dd>` 가 쓰는 것과 결과가 같은 값이다.
     */
    dueDatesEdit?: { wrapping: InlineEditCellWrapping };
    /**
     * 🔴 납품일·납품자 칸 — **회차별 납품**을 그 자리에서 고친다
     * (DomesticOrderDeliveriesCell, 2026-11-08). 위 둘과 또 따로인 것은 값이
     * **행마다 둘**이라서다(그 파일 헤더).
     *
     * 🔵 **두 칸이 같은 편집칸을 연다.** 납품일과 납품자는 같은 행의 두 값이라,
     * 따로 열면 한쪽을 저장하는 동안 다른 쪽이 낡은 값을 들고 있게 된다. 어느
     * 칸을 눌렀든 열리는 것은 같은 목록이다.
     */
    deliveriesEdit?: { wrapping: InlineEditCellWrapping };
  }[];
}[] = [
  {
    label: "발주",
    fields: [
      {
        label: "발주서번호",
        of: (row) => dash(row.purchaseOrderNumber),
        edit: { field: "purchaseOrderNumber", wrapping: "whitespace-nowrap" },
      },
      {
        label: "PJT",
        of: (row) => dash(row.projectName),
        edit: { field: "projectName", wrapping: "whitespace-nowrap" },
      },
      // 표와 같은 말을 쓴다 — 카드로 보고 있어도 이 줄이 왜 늘 보이는지 알 수
      // 있어야 한다.
      //
      // ⚠️ 표는 이 자리에 배지를 그리고 카드는 글자만 적는다. 원래부터 다른
      // 자리이고(카드에는 배지가 없었다), 눌러서 고칠 수 있게 되었다는 이유로
      // 한쪽 생김새를 다른 쪽에 맞추지 않는다. 카드에서 눌렀을 때도 편집칸 아래
      // 두 줄은 똑같이 붙는다 — 그 판정은 칸 이름이 하지 화면이 하지 않는다.
      //
      // 🔴 **생김새는 갈려 있어도 끄는 설정은 양쪽이 함께 듣는다**(2026-11-13).
      // 사람이 끄는 것은 모양이 아니라 「발주일 미정」이라는 표식이고 자리도 같은
      // 한 자리(내자 정리 — 목록)다. 표에서만 들으면 **폰으로 보는 사람에게만
      // 안 꺼진** 꼴이 되고, 그 어긋남은 오류 없이 화면 폭에 따라서만 드러난다.
      // 켜져 있을 때 나오는 글자는 예전과 한 글자도 다르지 않다(./badges.tsx).
      {
        label: "발주발행일",
        of: (row) =>
          row.orderIssuedDate === null ? (
            <OrderIssuedDateMissingText placeKey="domesticOrderList" />
          ) : (
            row.orderIssuedDate
          ),
        edit: { field: "orderIssuedDate", wrapping: "whitespace-nowrap" },
      },
      // 표와 같은 규칙이다 — 한 줄에 날짜 하나씩 전부, 어느 쪽 날짜인지도 같은
      // 도메인 함수가 정한다. 좁은 화면이라고 접거나 표시를 빼면 같은 자료가
      // 화면마다 다른 값으로 읽힌다(파일 헤더).
      //
      // 🔴 **이 칸만은 표와 똑같은 부품을 그대로 쓴다**(2026-10-30 사용자 결정).
      // 바로 위 발주발행일은 아직 「표는 배지, 카드는 글자」로 갈라져 있지만, 이 칸에는
      // 「납기 역전」 경보가 붙는다 — 날짜가 굵은 붉은색이 되고 「협의 필요」가 테두리
      // 상자로 선다. 글자 한 줄로는 그 경보를 **같은 세기로 말할 수 없고**, 좁은
      // 화면에서만 약한 경보가 되는 쪽이 생김새가 어긋나는 것보다 나쁘다.
      //
      // 🔵 그 생김새 문제는 **좁은 화면에서는 애초에 생기지 않는다** — 카드는 칸들이
      // 세로로 서므로 이 칸이 조금 높아져도 옆줄이 밀리지 않는다(2026-10-30 사용자
      // 지적). 한 부품을 같이 쓰게 되어 표와 카드가 갈라질 여지 자체가 없어졌다:
      // 날짜·출처 꼬리표·경보가 셋 다 양쪽에서 같은 모양이다.
      {
        label: "납기요청일",
        of: (row) => <DueDateCellContent row={row} />,
        hint: DOMESTIC_ORDER_DUE_DATE_LINK_NOTE,
        // 줄 나눔은 이 부품이 제 마디로 한다(`<span className="block">`) — 넘길 `\n`
        // 이 없으니 multiline 을 켜지 않고, 편집 목록도 `<dd>` 의 break-words 와
        // 결과가 같은 값을 받는다(위 of 의 ⚠️). 빌려 온 날짜가 보이는 줄이라도 편집
        // 목록은 빈 목록으로 열린다(DomesticOrderDueDatesCell ②).
        dueDatesEdit: { wrapping: "break-words whitespace-normal" },
      },
    ],
  },
  {
    label: "제품",
    fields: [
      // 🔴 표와 **같은 조각**이다(2026-11-06) — 수리 건이 안 붙은 줄에서는 이 칸이
      // 「기타건 상세」로 가는 링크다. 좁은 화면이라고 눌리던 칸이 글자가 되면 같은
      // 줄이 화면 폭에 따라 다르게 굴러간다(파일 헤더의 표/카드 원칙 · 인수번호가
      // 양쪽에서 IntakeNumberLink 를 같이 쓰는 것과 같다).
      //
      // ⚠️ 마디를 돌려주는 둘째 칸이다 — 그래서 **multiline 을 켜지 않는다**(위
      // `of` 의 주석). 링크 글자 하나라 접는 방식은 `<dd>` 의 break-words 그대로다.
      { label: "형식", of: (row) => <ModelNameLink row={row} /> },
      { label: "L/N", of: (row) => dash(row.lotNumber) },
      { label: "S/N", of: (row) => dash(row.serialNumber) },
      // ⚠️ 보여 주는 것은 **계산된 값**(reportedSymptom)이고 고쳐 보내는 것은
      // **원본 칸**(faultDescriptionText)이다 — 이 열둘 중 둘이 다른 칸은 여기
      // 하나뿐이다. multiline 을 켜지 않은 것도 일부러다: 이 칸의 표시 규칙은
      // 아직 줄바꿈을 살리지 않고 있고(표 쪽 noteCellContentClass 의 '고장내역은
      // 아직 켜지 않았다'), 눌러서 고칠 수 있게 되었다는 이유로 안 고칠 때의
      // 생김새까지 함께 바꾸지는 않는다. wrapping 이 그 지금 모습 그대로다.
      {
        label: "고장내역",
        of: (row) => dash(row.reportedSymptom),
        edit: { field: "faultDescriptionText", wrapping: "break-words whitespace-normal" },
      },
    ],
  },
  {
    label: "견적 · 납품",
    fields: [
      // ⚠️ 견적발행일 · 견적서번호 · (정산의) 금액은 **그리는 값**(display* —
      // 연결된 견적서가 이긴다)과 **편집칸을 채우고 저장되는 원본 칸**(edit.field)이
      // 다르다(queries 의 mapDomesticOrderRow 머리말). 연결된 줄의 두 칸은 눌러도
      // 열리지 않는다(domesticOrderInlineEditQuoteLock). 표와 같은 값이다.
      {
        label: "견적발행일",
        of: (row) => dash(row.displayQuoteIssuedDate),
        edit: { field: "quoteIssuedDate", wrapping: "whitespace-nowrap" },
      },
      {
        label: "견적서번호",
        // 🔵 기타건은 견적서가 여럿이다(2026-12-03) — 첫 줄만 그리면 방금 더한
        //    번호가 안 보여 「저장이 안 됐다」로 읽힌다. 🔴 고치는 것은 여전히
        //    부모 칸 하나다(아래 edit.field) — 이 글자는 보여 주기만 한다.
        of: (row) => dash(formatDomesticOrderQuoteNumbers(row.displayQuoteNumber, row.quoteLinks)),
        edit: { field: "quoteNumber", wrapping: "whitespace-nowrap" },
      },
      // 사람이 <textarea> 에 줄바꿈을 섞어 적는 칸이다 — 표와 마찬가지로
      // 적은 그대로 여러 줄로 그린다(표 쪽은 noteCellContentClass).
      {
        label: "현황",
        of: (row) => dash(row.progressNote),
        multiline: true,
        edit: { field: "progressNote", wrapping: "break-words whitespace-pre-line" },
      },
      // 🔴 표와 **같은 부품**이다(2026-11-08). 납품일·납품자는 납기요청일 행마다
      // 하나씩이라 둘 다 여러 줄이 될 수 있고, 두 칸의 줄 수는 늘 같다 — 그리는 일을
      // 한 부품에 맡기지 않으면 좁은 화면에서만 짝이 어긋난다(파일 헤더의 표/카드
      // 원칙). 눌러서 고치는 것도 표와 같은 부품이다(deliveriesEdit).
      {
        label: "납품일",
        of: (row) => <DeliveredDateCellContent row={row} />,
        hint: DOMESTIC_ORDER_DELIVERED_DATE_NOTE,
        deliveriesEdit: { wrapping: "break-words whitespace-normal" },
      },
      {
        label: "납품자",
        of: (row) => <DeliveredByCellContent row={row} />,
        hint: DOMESTIC_ORDER_DELIVERED_DATE_NOTE,
        deliveriesEdit: { wrapping: "break-words whitespace-normal" },
      },
    ],
  },
  {
    label: "정산",
    fields: [
      {
        label: "세금계산서발행일",
        of: (row) => dash(row.taxInvoiceDate),
        edit: { field: "taxInvoiceDate", wrapping: "whitespace-nowrap" },
      },
      { label: "금액(VAT별도)", of: (row) => formatAmount(row.displayAmountExcludingVat) },
      { label: "입금완료 여부", of: (row) => paymentLabel(row.paymentCompleted) },
      {
        label: "일본 송금",
        of: (row) => dash(row.japanRemittanceNote),
        edit: { field: "japanRemittanceNote", wrapping: "whitespace-nowrap" },
      },
    ],
  },
  {
    label: "기타",
    fields: [
      // 현황과 같다 — 사람이 줄바꿈을 섞어 적는 칸이라 적은 그대로 여러 줄로.
      {
        label: "이력",
        of: (row) => dash(row.historyNote),
        multiline: true,
        edit: { field: "historyNote", wrapping: "break-words whitespace-pre-line" },
      },
      {
        label: "기타",
        of: (row) => dash(row.etcNote),
        multiline: true,
        edit: { field: "etcNote", wrapping: "break-words whitespace-pre-line" },
      },
    ],
  },
];

/**
 * 🔴 승인이 하나도 안 붙은 줄이 받는 **빈 목록 한 벌**(2026-11-08). 줄마다 `[]` 를
 * 새로 만들면 이 표(한 해치 수백 줄 × 표·카드 두 벌)가 그릴 때마다 쓰레기를 만든다.
 */
const NO_APPROVED_UNITS: readonly number[] = [];

/**
 * 순번 칸에 나란히 서는 작은 버튼들의 모양. 수정과 완료가 같은 자리에 붙어
 * 있으므로 둘의 크기와 색이 어긋나면 한쪽이 다른 성격의 조작처럼 보인다.
 */
const rowActionButtonClass =
  "rounded border border-zinc-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold leading-none text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-700";

/**
 * 표의 현황·이력·기타 칸 **안쪽 블록**의 모양.
 *
 * ── 왜 이 세 칸만인가 ───────────────────────────────────────────────────
 * 편집 폼에서 <textarea> 로 받는 칸이고(DomesticOrderEditForm 의 long 칸),
 * 사람이 넣은 줄바꿈이 자료에 그대로 들어 있다. 그런데 줄 전체에 걸린
 * whitespace-nowrap 이 그것을 공백 하나로 뭉개 한 줄로 그리고 있었다 — 자료는
 * 멀쩡한데 화면만 못 보여 주던 셈이다. 나머지 칸(날짜·번호·금액·이름)은
 * 지금처럼 한 줄이라야 22칼럼을 세로로 훑어 읽는다.
 *
 * 같은 <textarea> 칸인 고장내역은 아직 켜지 않았다. 표시 규칙을 한 번에
 * 넓히지 않고, 실제로 줄바꿈을 섞어 적고 있는 칸부터 맞춘 것이다. **그 칸이
 * 눌러서 고칠 수 있게 된 뒤에도 그대로다** — 고칠 수 있게 되었다는 것과 어떻게
 * 보이는가는 다른 결정이라, 한쪽을 바꾸면서 다른 쪽을 함께 바꾸지 않는다.
 *
 * ── 이 값은 버튼에도 그대로 넘어간다 ────────────────────────────────────
 * 이 세 칸은 이제 글자 자체가 `<button>` 이고(DomesticOrderTextCell), 그 버튼이
 * 접는 방식을 **자기 것으로 다시 선언한다** — 바깥의 것이 폼 컨트롤 안까지
 * 내려온다는 보장이 없어서다(inline-edit-cell-button.ts). 그래서 이 상수를
 * wrapping 인자로 그대로 넘긴다: 두 자리에 같은 글자를 따로 적으면 언젠가
 * 한쪽만 고쳐져, 같은 칸이 고칠 수 있을 때와 없을 때 다르게 보인다.
 *
 * ⚠️ 그래서 이 값은 **InlineEditCellWrapping 에 있는 것이어야 한다.** 다른
 * 문자열로 바꾸려면 그 타입에도 함께 늘려야 한다(타입이 막아 준다).
 *
 * ── 왜 pre-line 이 아니라 pre 인가 ──────────────────────────────────────
 * 처음에는 whitespace-pre-line 이었다. pre-line 은 사람이 넣은 줄바꿈을
 * 살리기는 하는데 **폭이 모자라면 거기서 또 접는다.** 그래서 화면에 보이는
 * 줄바꿈이 두 종류로 섞인다 — 사람이 친 것과 칸 폭이 만든 것. 읽는 사람은
 * 둘을 구별할 수 없고, 창 폭이 바뀌면 같은 메모가 다른 모양으로 읽힌다.
 * 이 칸에서 줄이 바뀌는 근거는 **사람이 친 줄바꿈 하나뿐**이어야 한다.
 * white-space: pre 가 정확히 그것이다 — 사람이 친 곳에서만 바꾸고, 폭이
 * 모자라도 접지 않는다.
 *
 * pre 는 pre-line 과 달리 연이은 공백도 그대로 남긴다. 손으로 칸을 맞춰
 * 적는 메모라 적은 대로 보이는 편이 맞으므로, 이것은 부작용이 아니라 덤이다.
 *
 * ── 최대 폭과 break-words 는 일부러 뺐다. 다시 넣지 말 것 ───────────────
 * 예전에는 max-w-[280px] 와 break-words 가 함께 걸려 있었다. 표가 옆으로
 * 길어지는 것을 막으려던 것인데, 그 둘이 남아 있으면 pre 로 바꿔도 아무
 * 소용이 없다 — 폭에서 접히지 않으려고 pre 를 쓰는데 폭을 끊어 두면 결국
 * 같은 자리에서 접힌다. 그래서 둘 다 뺐고, 남은 것은 whitespace-pre 하나다.
 *
 * 대가는 분명하다: 줄바꿈 없이 길게 이어 적은 메모가 하나라도 있으면 그
 * 칼럼이 그만큼 늘어나 표가 옆으로 길어진다. 이것은 고장이 아니라 맞바꾼
 * 것이다 — "친 대로 보인다"를 얻고 "칼럼 폭이 일정하다"를 내주기로 사용자가
 * 정했다. **max-w 나 break-words 를 되돌려 넣지 말 것.** 넣는 순간 이 칸은
 * 원래 문제로 돌아간다.
 *
 * 표가 넓어져도 화면 전체가 밀리지는 않는다. 가로 스크롤은 ResponsiveList 가
 * 두른 overflow-x-auto 래퍼 안에서만 일어난다(파일 헤더의 '스크롤 래퍼를
 * 여기서 따로 두르지 않는다'). 그 래퍼를 없애거나 여기서 한 겹 더 감싸면
 * 표가 파란 헤더와 사이드바까지 밀어낸다.
 *
 * ── 카드 쪽은 왜 여전히 접히는가 ────────────────────────────────────────
 * 좁은 화면에서 그려지는 카드(CARD_FIELD_GROUPS 의 multiline)는 지금도
 * break-words + pre-line 이고, 그대로 둔다. 폰에서 좌우 스크롤은 사실상 못
 * 쓰는 조작이라, 접지 않으면 글자가 화면 밖으로 나가 아예 안 보이기 때문이다.
 * 사람이 친 줄바꿈이 살아나는 것은 표와 카드가 똑같고, **폭이 모자랄 때만**
 * 다르게 군다.
 */
const noteCellContentClass = "whitespace-pre";

/**
 * 수정 폼을 여는 버튼. 🔴 **2026-11-06 부터 이 표에서 `줄 수정` 을 여는 유일한
 * 길**이다(사용자 결정 — 파일 헤더). 그전에도 **키보드로는** 유일한 길이었다:
 * <tr> 은 포커스를 받지 못하고, 인수번호는 수리 건으로 가는 링크다.
 *
 * stopPropagation 은 남겨 둔다. 지금은 올라갈 곳이 없어 없어도 결과가 같지만,
 * 줄에 누르기가 다시 붙는 날 이 버튼이 두 가지 일을 하게 되는 것을 막는다.
 *
 * 이름표에 인수번호를 함께 읽히는 이유: 이 버튼은 한 화면에 열두 개가 있고,
 * "수정" 한 마디만으로는 화면 낭독기가 어느 줄의 것인지 말할 수 없다.
 */
function EditRowButton({
  row,
  onOpen,
}: {
  row: DomesticOrderListItem;
  onOpen: (id: string) => void;
}) {
  return (
    // ⚠️ **relative 를 떼지 말 것 — 떼면 페이지가 표 아래로 계속 굴러간다.**
    // 아래 sr-only 는 position:absolute 다(Tailwind 의 sr-only 가 그렇다). 이
    // 버튼에 relative 가 없으면 그 span 의 컨테이닝 블록을 만들어 주는 조상이
    // 표 껍데기 **바깥**(ResponsiveList 루트)이 되고, overflow 는 자기보다
    // 바깥에 컨테이닝 블록을 둔 절대위치 자손을 자르지 못하므로 span 이 껍데기의
    // 세로 스크롤을 그대로 빠져나가 **줄이 원래 있었을 자리**에 자리를 주장한다.
    // 줄마다 하나씩이라 표가 길수록 그만큼 아래로 뻗는다. 실측: 23줄에서
    // <main> clientHeight 917 / scrollHeight 1322 — 405px 이 전부 sr-only 였고,
    // 그 405px 만큼 페이지가 굴러가면 sticky 머리글도 함께 화면 밖으로 나간다.
    // 같은 고장의 경위는 WeeklyReportScreen 의 고객사 <section> 주석에 있다.
    //
    // relative 는 좌표를 주지 않으면 아무것도 옮기지 않고 z-index:auto 라 쌓임
    // 맥락도 만들지 않는다 — 기준점만 준다. rowActionButtonClass 에 넣지 않는
    // 것은 그 값이 "수정과 완료가 같은 크기·색으로 보인다"만 뜻하고, 같이 쓰는
    // 완료 버튼에는 sr-only 가 없어서다(주간보고가 SIDE_BY_SIDE_GRID 에 넣지
    // 않은 것과 같은 이유).
    <button
      type="button"
      className={`${rowActionButtonClass} relative`}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        onOpen(row.id);
      }}
    >
      수정
      <span className="sr-only"> — {dash(row.displayIntakeNumber)}</span>
    </button>
  );
}

/**
 * ============================================================================
 * 🔴 **읽기 전용이 된 까닭을 그 줄에 적는다** (2026-11-19)
 * ============================================================================
 * [수정]과 [완료 해제]가 **말없이 사라지면** 사람은 권한이 아니라 **고장**으로 읽는다.
 * 어제까지 있던 단추가 배포 즉시 없어지는 변경이라 더 그렇다(기본값이 최고관리자·
 * 관리자라, 영업·엔지니어의 완료된 줄에서 함께 사라진다).
 *
 * ── 🔴 **배지가 아니다** ────────────────────────────────────────────────
 * 옆의 「완료」 표(DomesticOrderCompletedBadge)와 **일부러 다른 모양**이다. 저것은
 * 배지 표시 설정으로 **끌 수 있는 값**이고(domain/badge-visibility.ts), 이 글자는
 * 꺼지면 안 된다 — 단추가 사라진 까닭을 말하는 유일한 자리다. 배지처럼 생기면 설정
 * 화면에서 찾게 되고, 거기 없으면 그것이 또 고장으로 읽힌다. 그래서 채운 알약이
 * 아니라 **옅은 글자**다.
 *
 * ── 🔴 **단추처럼 보이면 안 된다** ──────────────────────────────────────
 * 같은 칸의 [수정]·[완료 처리]는 흰 바탕에 테두리다(rowActionButtonClass). 테두리를
 * 두르면 「눌러도 아무 일이 없는 단추」가 되어 지금보다 나쁘다.
 *
 * ── 🔵 까닭 한 줄은 `title` 에 둔다 ─────────────────────────────────────
 * 22칼럼을 옆으로 밀어 보는 표의 순번 칸이고 줄마다 하나씩이라, 한 문장을 적으면 표가
 * 가로로 밀린다. 글자와 그 한 줄은 둘 다 도메인이 쥔다(그 파일) — 서버가 거절할 때
 * 돌려주는 문장과 **같은 낱말**(「완료 시 수정」)을 말해야 해서다.
 * ⚠️ **마우스를 올려야 보이는 글이라 폰에서는 안 뜬다.** 보이는 「읽기 전용」 넉 자가
 * 「고장이 아니다」를 말하는 몫이고, 받아야 할 권한의 이름은 데스크톱에서만 바로
 * 읽힌다 — 더 적으면 표가 밀리는 쪽이 커서 여기서 멈춘 것이다.
 */
function CompletedReadOnlyNote() {
  return (
    <span
      className="text-[11px] leading-none text-zinc-500 dark:text-zinc-400"
      title={DOMESTIC_ORDER_COMPLETED_READ_ONLY_HINT}
    >
      {DOMESTIC_ORDER_COMPLETED_READ_ONLY_LABEL}
    </span>
  );
}

/**
 * 인수번호 칸. 연결이 있으면 그 수리 건 상세로 가는 링크이고, 없으면 시트에
 * 적혀 있던 글자 그대로다(파일 헤더).
 *
 * 연결 없는 줄을 링크로 만들지 않는 것은 갈 곳이 없어서다. 링크처럼 보이는데
 * 눌러도 아무 일이 없으면, 사람은 그 줄이 고장 났다고 읽는다.
 */
function IntakeNumberLink({ row }: { row: DomesticOrderListItem }) {
  const label = dash(row.displayIntakeNumber);
  if (row.repairCaseId === null) return <>{label}</>;
  return (
    <Link
      href={`/repair-cases/${row.repairCaseId}`}
      // 🔵 **줄 전체를 누르는 동작은 2026-11-06 에 없어졌다**(사용자 결정 — 위 `<tr>`
      // 주석). 그래서 지금은 막을 것이 없지만 이 한 줄은 남겨 둔다: 줄에 누르기가 다시
      // 붙는 날, 이 링크가 조용히 두 가지 일을 하게 되는 것을 막는다. 떼어도 지금
      // 화면은 똑같다 — 「지금 막고 있다」가 아니라 「다시 붙어도 안전하다」가 까닭이다.
      onClick={(event) => event.stopPropagation()}
      // ⚠️ **relative 를 떼지 말 것.** 아래 sr-only 는 position:absolute 라,
      // 기준이 되는 조상이 없으면 표 껍데기의 세로 스크롤을 빠져나가 문서에
      // 자리를 주장한다 — 줄마다 하나씩이라 페이지가 그만큼 아래로 굴러가고
      // sticky 머리글이 화면 밖으로 나간다(바로 위 EditRowButton 주석에 실측이
      // 있다). 주간보고의 같은 링크(GoalPrefix)와 **한 글자도 다르지 않은**
      // 문자열이다 — 같은 경로·같은 모양이니 한쪽만 고쳐지지 않게 맞춰 둔다.
      className="relative text-blue-700 underline underline-offset-2 hover:text-blue-900 dark:text-blue-400 dark:hover:text-blue-300"
    >
      {label}
      <span className="sr-only"> 수리 건 상세로 이동</span>
    </Link>
  );
}

/**
 * 형식 칸(2026-11-06). **수리 건이 붙지 않은 줄에서만** 「기타건 상세」로 가는
 * 링크이고, 붙은 줄에서는 예전 그대로 글자다.
 *
 * 🔴 **어느 줄에 링크가 서는지 여기서 정하지 않는다** — 규칙은 전부 도메인 하나에
 * 있다(domain/domestic-order-detail-link.ts 의 resolveDomesticOrderModelLink).
 * 그 파일에 「왜 붙은 줄에는 안 서는가」(인수번호가 이미 수리 건으로 가는 링크라
 * 한 줄에 서로 다른 곳으로 가는 링크가 둘이 된다)와 「형식이 비면 무엇을 누르는가」
 * (`(형식 없음)` — 빈 칸을 못 누르면 그 줄은 상세로 갈 길이 없다)가 적혀 있다.
 *
 * 🔴 **표와 카드가 이 한 조각을 같이 쓴다.** 두 자리에 각각 적으면 한쪽만 고쳐져
 * 같은 줄이 화면 폭에 따라 눌리기도 안 눌리기도 한다 — 이 화면이 IntakeNumberLink
 * 를 양쪽에서 같이 쓰는 것과 같은 까닭이다. 휴지통은 이것을 쓰지 않는다(지운 줄은
 * 상세 조회가 읽지 않아 전부 404 가 되고, 휴지통 행에는 `repairCaseId` 가 아예
 * 없어 위 규칙을 판정할 재료도 없다 — 그 파일 머리말).
 *
 * 생김새와 ⚠️ relative 는 바로 위 IntakeNumberLink 와 **한 글자도 다르지 않다** —
 * 같은 표의 같은 성격의 링크라 한쪽만 고쳐지지 않게 맞춰 둔다(그 주석에 실측이
 * 있다. 떼면 sr-only 가 표 껍데기의 스크롤을 빠져나가 페이지가 아래로 굴러간다).
 */
function ModelNameLink({ row }: { row: DomesticOrderListItem }) {
  const link = resolveDomesticOrderModelLink(row);
  if (link.kind === "TEXT") return <>{link.label}</>;
  return (
    <Link
      href={link.href}
      // 🔵 위 IntakeNumberLink 와 **같은 사정**이다 — 줄(카드) 전체를 누르는 동작은
      // 2026-11-06 에 없어졌고, 이 한 줄은 다시 붙을 날을 위해 남겨 둔다.
      onClick={(event) => event.stopPropagation()}
      className="relative text-blue-700 underline underline-offset-2 hover:text-blue-900 dark:text-blue-400 dark:hover:text-blue-300"
    >
      {link.label}
      <span className="sr-only"> 기타건 상세로 이동</span>
    </Link>
  );
}

/**
 * 완료 처리 · 완료 해제 버튼. 고칠 수 있는 사람에게만 그려지지만, 그것은
 * 편의일 뿐 경계가 아니다 — 서버 액션이 매번 다시 검사한다.
 *
 * stopPropagation 은 남겨 둔다 — 줄 전체를 누르는 동작은 2026-11-06 에 없어져
 * (파일 헤더) 지금은 막을 것이 없지만, 다시 붙으면 완료를 누르는 순간 폼이 함께
 * 열려 방금 바뀐 값이 아니라 낡은 값을 담은 폼이 뜬다.
 *
 * 실패는 조용히 넘기지 않고 부르는 쪽에 올린다. 특히 CONFLICT 는 그 사이 남이
 * 이 줄을 고쳤다는 뜻이라, 아무 일도 없었던 것처럼 두면 사람은 완료가 된 줄
 * 안다.
 *
 * ── 🔴 완료 처리는 수리 건까지 함께 움직인다 (2026-10-18) ───────────────
 * [완료 처리]는 붙어 있는 수리 건을 함께 출하 완료로 넘긴다
 * (server/services/complete-domestic-order.ts). 그래서 결과가 셋이다:
 *
 *  · 수리 건까지 함께 넘어갔다  → 성공 팝업 문구가 그 사실을 말한다.
 *  · 내자 줄만 완료됐다          → 예전 문구 그대로(붙은 건이 없거나 이미 출하 완료).
 *  · 🔴 수리 건이 막혔다         → **내자 줄도 완료되지 않는다.** 이때만
 *    `onBlocked` 로 올려 보내 **읽고 닫아야 하는 알림**(NoticePopup)을 띄운다.
 *    줄 위 빨간 글씨 한 줄로는 놓치기 쉽고, 무엇보다 "내자 줄도 안 됐다"를
 *    함께 전해야 한다.
 *
 * 가르는 기준은 **코드**(SHIPMENT_COMPLETION_BLOCKED)다 — 메시지 글자를
 * 비교하지 않는다. 막히는 까닭마다 서버가 돌려주는 문장이 다르다.
 *
 * ── 🔴 기타건은 **승인이 없으면 완료되지 않는다** (2026-11-07) ──────────
 * 수리 건이 붙지 않은 줄(= 기타건)은 [기타건 최종 출하 승인]이 유효해야 완료된다
 * (사용자 결정). 막히면 서버가 `APPROVAL_REQUIRED` 를 돌려주고, 그때도 **아무것도
 * 저장되지 않는다** — 그래서 위와 같은 길로 읽고 닫아야 하는 알림을 띄운다. 길이
 * 하나 더 생긴 까닭은 **할 말이 다르기 때문**이다(그 상태 변수 주석).
 *
 * 🔴 **단추를 미리 잠그지 않는다.** 그러려면 목록이 줄마다 승인 상태를 싣고 와야
 * 하는데, 이 화면의 표에는 수리 건이 붙은 줄과 기타건이 섞여 있고 한 해치가 수백
 * 줄이다. 수리 건 쪽도 **눌러야 막힌 까닭을 안다**(그쪽 관문은 전이 안에 있다) —
 * 두 종류가 같게 동작하는 편이 「왜 이 줄만 단추가 흐린가」보다 읽기 쉽다.
 *
 * 🔴 팝업을 이 안에서 그리지 않고 화면 위쪽으로 올리는 이유: 이 단추는 표의
 * `<td>` 안에 산다. 팝업이 거기서 태어나면 칸의 CSS(가운데·오른쪽 정렬 등)를
 * 그대로 물려받아 글이 한쪽으로 쏠린다.
 *
 * ── 🔴 [완료 해제]는 **여기서 아무것도 보내지 않는다** (2026-10-18) ──────
 * 해제도 수리 건의 출하 완료를 함께 되돌리는 조작이 되었다
 * (server/services/release-domestic-order.ts). 한 번의 클릭으로 그 일이
 * 일어나면 안 된다는 것이 사용자 요청이라, 이 단추는 **확인 창을 열어 달라고
 * 부모에게 알릴 뿐**이고(onRequestRelease) 실제 요청은 부모가 보낸다. 창과
 * 전송 중 상태를 부모가 소유하는 까닭도 같다 — 창을 이 `<td>` 안에서 그리면
 * 칸의 CSS 를 물려받는다(위와 같은 이유).
 *
 * ── 🔴 [완료 해제]는 **「완료 시 수정」이 없으면 안 그린다** (2026-11-19) ──
 * 사용자 지시: 「[완료시 수정]권한이 없으면 … [완료해제]버튼이 **보이지 않도록**」.
 *
 * 🔴 **[완료 처리] 쪽은 한 글자도 안 바뀐다** — 그 일은 예전처럼 `domesticOrders.edit`
 * 하나가 정한다(서버도 같다: 관문이 `!params.completed` 에만 선다). 그래서 판정을
 * **단추마다** 한다: 이 줄이 완료라서 지금 글자가 「완료 해제」인 그 단추만 사라진다.
 *
 * 🔴 **부모가 이 부품을 통째로 감추지 않는 까닭**이 여기 있다. 감추면 완료된 줄에서
 * **[최종 출하 승인 완료] 배지와 회차별 완료 표까지** 함께 사라진다 — 그것은 「고치는
 * 길」이 아니라 **사실**이고, 권한이 없는 사람도 봐야 한다(값은 그대로 보인다는 규칙).
 */
function CompletionToggle({
  row,
  access,
  approvedRowOrders,
  onError,
  onBlocked,
  onApprovalBlocked,
  onRequestRelease,
}: {
  row: DomesticOrderListItem;
  /**
   * 🔴 **이 세션이 가진 것 둘**(2026-11-19). 여기서 보는 것은 [완료 해제]를 그릴지
   * 하나뿐이고, 판정은 도메인이 한다(canEditDomesticOrderWhenCompleted).
   */
  access: DomesticOrderEditAccess;
  /**
   * 🔴 **[최종 출하 승인 완료]** 가 붙는 단위 번호들(2026-11-08). 단추가 하나인
   * 줄의 단위 번호는 **1** 이다 — 세 갈래의 뜻은 화면 props 머리말에 전문이 있다
   * (finalShipmentApprovedUnits).
   */
  approvedRowOrders: readonly number[];
  onError: (message: string | null) => void;
  /** 출하 완료가 막혀 아무것도 저장되지 않았다 — 서버가 돌려준 까닭 한 줄. */
  onBlocked: (reason: string) => void;
  /**
   * 🔴 **기타건의 승인이 없어** 완료 처리가 막혔다 — 그때도 아무것도 저장되지
   * 않았다(2026-11-07). 위 `onBlocked` 와 나눈 까닭은 사람에게 할 말이 다르기
   * 때문이다(부모의 상태 변수 주석).
   */
  onApprovalBlocked: (reason: string) => void;
  /** [완료 해제]를 눌렀다. 보내지 않고 **확인 창을 열어 달라**는 뜻이다. */
  onRequestRelease: (row: DomesticOrderListItem) => void;
}) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const completed = isDomesticOrderCompleted(row);

  // 🔴 **회차가 둘 이상인 기타건은 단추가 회차마다 하나씩**이다(2026-11-08, 사용자
  //    결정 7 — 「납품일이 여러개라면 각각에 [완료처리]버튼을 만들어줘」). 줄 하나짜리
  //    단추를 함께 두지 않는 까닭도 그 결정이다: 「[완료 처리]가 자동으로 안 찍고」.
  // 🔵 수리 건이 붙은 줄은 납기요청일이 하나로 제한되어 있어(결정 9 울타리) 언제나
  //    아래 길이다 — 그래서 이 조각은 **수리 건 줄을 한 글자도 바꾸지 않는다.**
  if (row.repairCaseId === null && row.dueDates.length >= 2) {
    return (
      <DueDateRowCompletionToggles
        row={row}
        // 🔴 회차 쪽도 같은 열쇠를 봐야 한다(2026-11-19) — 그쪽은 **회차마다** 판정한다.
        access={access}
        approvedRowOrders={approvedRowOrders}
        onError={onError}
        onApprovalBlocked={onApprovalBlocked}
      />
    );
  }

  /**
   * 🔴 **이 단추를 그릴 것인가**(2026-11-19). 완료 전에는 늘 참이고(= [완료 처리]는
   * 예전 그대로), 완료된 줄에서만 「완료 시 수정」을 묻는다. 거짓이면 **단추만** 빠지고
   * 아래 승인 배지는 그대로 선다 — 배지는 고치는 길이 아니라 사실이다(머리말).
   */
  const canToggle = canEditDomesticOrderWhenCompleted(row, access);
  // 🔴 **그릴 것이 하나도 없으면 감싸개도 만들지 않는다**(2026-11-19). 빈 `<span>` 도
  //    바깥 줄(순번 칸)의 flex 항목이라, 남겨 두면 `gap-2` 만큼의 빈 자리가 생긴다 —
  //    「완료됐고 · 권한이 없고 · 승인 배지도 없는」 줄에서만 보이는 틈이라 눈에 띄기
  //    전에 못 박는다.
  // 🔵 단추가 하나인 줄의 단위 번호는 **1** 이다(화면 props 머리말). 아래 배지와 **같은
  //    식을 두 번 적는다** — 한 변수로 묶지 않는 까닭은 배지가 조건을 잃지 않았는지
  //    세는 시험이 그 식을 배지 바로 옆에서 찾기 때문이다
  //    (approvals/final-shipment-approved-badge-screens.test.tsx 의 ⑤).
  if (!canToggle && !approvedRowOrders.includes(1)) return null;

  async function toggle(event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    if (isPending) return;
    if (completed) {
      // 🔴 해제는 묻고 나서 한다. 여기서는 창만 연다.
      onError(null);
      onRequestRelease(row);
      return;
    }
    setIsPending(true);
    onError(null);
    try {
      // 여기까지 오는 것은 [완료 처리] 하나뿐이다(해제는 위에서 돌아갔다).
      const result = await setDomesticOrderCompletionAction({
        id: row.id,
        expectedVersion: row.version,
        completed: true,
      });
      if (!result.ok) {
        if (result.code === "SHIPMENT_COMPLETION_BLOCKED") {
          onBlocked(result.message);
          return;
        }
        // 🔴 기타건인데 승인이 유효하지 않다 — 이때도 이 줄은 한 글자도 안 바뀌었다.
        if (result.code === "APPROVAL_REQUIRED") {
          onApprovalBlocked(result.message);
          return;
        }
        onError(result.message);
        return;
      }
      router.refresh();
      showSavePopup({
        message: result.repairCaseShipmentCompleted
          ? "완료로 표시하고, 연결된 수리 건도 출하 완료로 처리했습니다."
          : "완료로 표시했습니다.",
        redirectTo: null,
      });
    } finally {
      setIsPending(false);
    }
  }

  return (
    // 🔴 배지가 단추의 **오른쪽**에 선다(2026-11-08 사용자 지정: 「내자정리의
    //    [완료 처리]버튼의 오른쪽」). 감싸개를 하나 두는 까닭은 순번 칸의 바깥 줄이
    //    `items-center gap-2` 라 그대로 두면 배지가 [수정]·[완료] 사이로 끼어들
    //    자리에 서기 때문이다 — 단추와 그 단추의 배지는 **한 덩이**로 묶인다.
    <span className="inline-flex items-center gap-1">
      {canToggle && (
        <button
          type="button"
          onClick={toggle}
          disabled={isPending}
          className={rowActionButtonClass}
        >
          {completed ? "완료 해제" : "완료 처리"}
        </button>
      )}
      {/* 🔵 단추가 하나인 줄의 단위 번호는 **1** 이다(props 머리말). 수리 건이
          붙은 줄이면 그 수리 건의 최종 출하 승인, 기타건이면 그 하나뿐인 회차의
          승인이다 — 어느 쪽이든 「이 단추가 열리는가」와 같은 물음이다. */}
      <FinalShipmentApprovedBadge
        size="compact"
        approved={approvedRowOrders.includes(1)}
        placeKey="domesticOrderList"
      />
    </span>
  );
}

/**
 * ============================================================================
 * 🔴 **회차별 [완료 처리] · [완료 해제]** (2026-11-08)
 * ============================================================================
 * 사용자 결정 7: 「납품일이 여러개라면 **각각에 [완료처리]버튼**을 만들어줘」.
 * 사용자 결정 13: 「납기 요청일에 대한 최종출하승인이 완료되지 않으면 납기 요청일에
 * 대한 [완료 처리]가 안 되도록」.
 *
 * ── 🔴 왜 **이 자리**인가 (납품 편집칸이 아니라) ────────────────────────
 * [완료 처리]가 살던 자리 그대로다 — 순번 칸의 단추 줄. 사람이 완료를 누르러 오는
 * 자리를 회차가 생겼다고 옮기면, 회차 하나짜리 줄과 여럿인 줄의 단추가 **다른 곳에**
 * 서게 된다. 🔴 회차별 납품 편집칸(DomesticOrderDeliveriesCell) 안에 넣지 않은 까닭은
 * 더 분명하다: 그것은 **저장을 기다리는 폼**이고, 그 안에 상태를 바꾸는 단추를 두면
 * 「아직 저장 안 한 납품일」과 「방금 찍은 완료」가 한 상자에서 다툰다.
 *
 * ── 🔴 **해제에는 확인 창이 없다** ──────────────────────────────────────
 * 줄 단위 [완료 해제]는 확인 창을 연다 — 붙어 있는 **수리 건의 출하 완료까지 되돌리는**
 * 조작이기 때문이다(CompletionToggle 머리말). 회차별 완료는 **기타건 전용**이라
 * (저장 경로가 그것을 강제한다) 되돌릴 수리 건이 애초에 없고, 그 창의 문장도 수리 건
 * 이야기다. 창을 그대로 띄우면 **일어나지 않을 일을 경고**하게 된다.
 * 🔵 마지막 회차를 풀면 줄의 완료도 함께 풀린다(저장 경로가 한다 — 결정 8 의 거울).
 *
 * ── 🔴 막히는 까닭은 **눌러야 안다** ────────────────────────────────────
 * 단추를 미리 잠그지 않는다. 막히면 서버가 **어느 회차가 왜 막혔는지** 글로 돌려주고
 * (APPROVAL_REQUIRED), 화면 위쪽이 읽고 닫는 알림으로 띄운다.
 *
 * 🔴 **2026-11-08 에 승인 상태가 실려 오게 되었는데도 그대로 둔다.** 배지를 그리려고
 * 싣는 값이지(아래) 단추를 잠그려고 싣는 값이 아니다 — 수리 건이 붙은 줄도 **눌러야
 * 막힌 까닭을 안다**(그쪽 관문은 전이 안에 있다). 두 종류가 같게 동작하는 편이
 * 「왜 이 줄만 단추가 흐린가」보다 읽기 쉽다(CompletionToggle 머리말의 그 판단).
 *
 * ── 🔴 **회차 하나가 한 덩이다 — 표 · 단추 · 배지** (2026-11-08) ─────────
 * 회차마다 셋이 나란히 선다. 사용자 지적이 둘 다 이 자리였다:
 *  · 「[1차 완료]가 되었다는게 **시각적으로 한눈에 파악이 안되는 것** 같아」
 *    → **완료 표**(DueDateRowCompletedBadge)가 단추 **왼쪽**에 선다.
 *  · 「최종출하승인이 되면 [최종 출하 승인 완료]라는 베찌가 … **[완료 처리]버튼의
 *    오른쪽**에」 → 승인 배지가 단추 **오른쪽**에 선다.
 * 🔴 셋을 한 `<span>` 으로 묶는 것이 요점이다 — 바깥 줄이 접히는 상자라, 안 묶으면
 * 좁은 화면에서 2차의 배지가 1차 단추 옆으로 올라붙는다.
 * ============================================================================
 */
function DueDateRowCompletionToggles({
  row,
  access,
  approvedRowOrders,
  onError,
  onApprovalBlocked,
}: {
  row: DomesticOrderListItem;
  /**
   * 🔴 **이 세션이 가진 것 둘**(2026-11-19). [N차 해제]만 「완료 시 수정」을 묻는다.
   *
   * 🔴 **회차마다 따로 판정한다 — 줄의 완료 여부로 재면 틀린다.** 1차만 끝나고 줄은
   * 아직 완료가 아닌 상태가 이 표에서 가장 흔하고, 그때 줄로 재면 **완료된 1차의
   * [1차 해제]가 그려진다** — 눌러도 서버가 거절한다(그 관문은 회차 쪽도
   * `!params.completed` 에만 선다).
   */
  access: DomesticOrderEditAccess;
  /** 🔴 **[최종 출하 승인 완료]** 가 붙는 회차 번호들(화면 props 머리말). */
  approvedRowOrders: readonly number[];
  onError: (message: string | null) => void;
  onApprovalBlocked: (reason: string) => void;
}) {
  const router = useRouter();
  /** 🔴 **어느 회차를 보내는 중인가** — 하나로 두면 단추 셋이 함께 흐려진다. */
  const [pendingRowOrder, setPendingRowOrder] = useState<number | null>(null);

  async function toggle(event: MouseEvent<HTMLButtonElement>, rowOrder: number, completed: boolean) {
    event.stopPropagation();
    if (pendingRowOrder !== null) return;
    setPendingRowOrder(rowOrder);
    onError(null);
    try {
      const result = await setDomesticOrderDueDateRowCompletionAction({
        id: row.id,
        // 🔴 줄 전체를 덮어쓰는 저장이 아니지만 version 은 그대로 싣는다 — 그 사이
        //    남이 납기요청일을 고쳤으면 **회차 번호가 다른 것을 가리킨다.**
        expectedVersion: row.version,
        dueDateRowOrder: rowOrder,
        completed,
      });
      if (!result.ok) {
        // 🔴 그 회차의 승인이 유효하지 않다 — 이때도 한 글자도 안 바뀌었다.
        if (result.code === "APPROVAL_REQUIRED") {
          onApprovalBlocked(result.message);
          return;
        }
        onError(result.message);
        return;
      }
      router.refresh();
      showSavePopup({
        message: completed ? "이 회차를 완료로 표시했습니다." : "이 회차의 완료를 해제했습니다.",
        redirectTo: null,
      });
    } finally {
      setPendingRowOrder(null);
    }
  }

  return (
    // 🔴 칸이 좁으므로 접히게 둔다 — `nowrap` 이면 회차 셋이 표를 가로로 밀어낸다.
    <span className="flex flex-wrap items-center gap-1">
      {row.dueDates.map((dueDate, index) => {
        const rowOrder = index + 1;
        const completed = dueDate.completedAt !== null;
        // 🔴 글자를 지어내지 않는다 — [승인] 탭의 회차 머리·드롭다운과 **같은 한 줄**
        //    이다(domain/domestic-order-due-date-label.ts). 단추에는 짧은 「N차」만
        //    적고, 긴 이름은 title 로 둔다(표 칸이 좁다).
        const label = domesticOrderDueDateRowLabel(rowOrder, dueDate);
        return (
          // 🔴 **회차 하나가 한 덩이**다(2026-11-08) — 완료 표 · 단추 · 승인 배지
          //    셋이 흩어지면 「1차의 승인」이 2차 단추 옆에 선 것처럼 읽힌다.
          //    바깥 줄만 접히게 두고 이 안쪽은 묶어 둔다.
          <span key={dueDate.id} className="inline-flex items-center gap-1">
            {/* 🔴 **완료 표가 단추 왼쪽**이다 — 줄 단위가 「[완료] [완료 해제]」로
                세우는 차례 그대로다(위 순번 칸). 사실을 먼저 말하고 그다음이
                조작이다. */}
            {completed && <DueDateRowCompletedBadge rowOrder={rowOrder} label={label} placeKey="domesticOrderList" />}
            {/* 🔴 **이 회차의 단추를 그릴 것인가**(2026-11-19) — 아직인 회차의
                [N차 완료]는 예전 그대로이고, **끝난 회차의 [N차 해제]만** 「완료 시
                수정」을 묻는다. 🔵 왼쪽의 완료 표와 오른쪽의 승인 배지는 그대로
                남는다: 그 둘은 고치는 길이 아니라 **사실**이다. */}
            {canEditDomesticOrderWhenCompleted(dueDate, access) && (
              <button
                type="button"
                onClick={(event) => void toggle(event, rowOrder, !completed)}
                disabled={pendingRowOrder !== null}
                title={`${label} — ${completed ? "완료 해제" : "완료 처리"}`}
                className={rowActionButtonClass}
              >
                {rowOrder}차 {completed ? "해제" : "완료"}
              </button>
            )}
            {/* 🔴 **승인 배지는 단추의 오른쪽**(사용자 지정). 회차가 여럿이라
                보이는 글자만으로는 어느 회차의 승인인지 알 수 없어 `title` 에
                회차 이름을 단다 — 단추가 같은 까닭으로 같은 일을 한다. */}
            <FinalShipmentApprovedBadge
              size="compact"
              approved={approvedRowOrders.includes(rowOrder)}
              title={label}
              placeKey="domesticOrderList"
            />
          </span>
        );
      })}
    </span>
  );
}

/**
 * ============================================================================
 * 🔴 **회차별 [납기일 확정] · [확정 해제]** (2026-11-25)
 * ============================================================================
 * 사용자 요구 원문: 「납기 요청일 옆에 **[납기일 확정] 버튼**을 만들어줘, 이 버튼은
 * **납기 요청일이 작성되어 있을 때** 생기고, 이 버튼을 누르면 포털의 알림 중에
 * **[납기 임박] 알림이 뜨지 않도록** 해줘.」
 *
 * ── 🔴 왜 **납기요청일 칸**인가 (순번 칸이 아니라) ──────────────────────
 * 사용자가 자리를 짚었다 — 「납기 요청일 **옆에**」. 회차별 [완료 처리]가 순번 칸에
 * 사는 것과 **일부러 다르다**: 저쪽은 「이 회차를 끝냈다」라 줄의 조작들과 한 묶음이고,
 * 이쪽은 **그 날짜 자체에 거는 잠금**이라 날짜 옆에 서야 무엇을 잠갔는지 보인다.
 *
 * ── 🔴 `<button>` 안에 `<button>` 을 넣지 않는다 ────────────────────────
 * 고칠 수 있는 사람에게는 납기요청일 칸 **자체가 눌러서 여는 `<button>`** 이다
 * (DomesticOrderDueDatesCell). 그 안에 단추를 넣으면 HTML 이 깨지고 React 가 경고도
 * 없이 한쪽을 삼킨다. 그래서 이 묶음은 그 칸 **밖**, 같은 `<td>` 안에 선다 —
 * 날짜 줄들 바로 아래다.
 *
 * ── 🔴 **날짜가 보이는 줄에 선다** (사용자 요구 그대로) ──────────────────
 * 칸에 "-" 만 보이는 줄에는 아무것도 그리지 않는다 — 적을 날짜가 없는데 잠글 수는
 * 없다.
 *
 * 🔴 **2026-11-25 에 여기가 뒤집혔다.** 그 전까지는 「회차가 0이면 안 그린다」였고,
 * 그래서 **수리 건에서 빌려 온 날짜**가 보이는 줄에는 단추가 서지 않았다(날짜는
 * 보이는데 확정할 수가 없었다). 사용자 결정이 그것을 뒤집었다: 「[내자정리]에서
 * **[수리건 요청일]도** 내자정리에서 작성한 [납기요청일]과 **같은 취급**을 해줘.」
 * 이제 그 줄에서도 단추가 서고, 누르면 **그 날짜로 1차 회차가 생기면서 확정된다**
 * (만드는 일은 서버가 한다 — mutations 의 setDomesticOrderDueDateRowConfirmation).
 *
 * 🔴 **그러면 「수리 건 요청일」 꼬리표가 사라진다 — 받아들인 결과다.** 그 꼬리표가
 * 뜨는 조건은 「이 줄에 회차가 0개다」 하나뿐이라(DueDateCellContent), 회차가 생기는
 * 순간 저절로 없어진다. 사용자 결정 그대로다: 「난 애초에 [수리 건 요청일] 표시가
 * 필요 없다고 생각했어. 난 [수리건 상세]와 [내자정리]의 [납기 요청일]이 **완벽히
 * 동기화** 되는 걸 바랬어.」 🔵 **확정하지 않은 줄에는 꼬리표가 그대로 뜬다** —
 * 없애라는 말은 없었다.
 *
 * ── 🔴 **단추를 그리는 판정은 줄과 같다**(rowCanEdit 과 같은 값) ────────
 * `canEditDomesticOrderWhenCompleted(row, access)` — 서버가 막는 그 조건과 한 글자도
 * 같다(mutations 의 setDomesticOrderDueDateRowConfirmation 머리말). 🔴 **회차의 완료
 * 여부로 재지 않는다**: 확정은 완료와 뜻이 다른 값이라(그 표의 칸 주석), 끝난 회차의
 * 확정을 푸는 일과 아직인 회차의 확정을 푸는 일이 다를 까닭이 없다.
 *
 * ── 🔴 **완료된 건에서는 셋이 전부 사라진다** (2026-11-25, 같은 날 뒤에 온 지시) ──
 * 사용자 지시 원문: 「이미 **완료처리가 된 건**은 [내자관리]에서 **[납기일 확정],
 * [확정], [확정 해제] 등이 뜨지 않도록** 해줘.」 단추 둘뿐 아니라 **「확정 ✓」 표까지**
 * 함께 사라지는 것이 그 지시이고, 판정은 도메인이 쥔다
 * (showDomesticOrderDueDateConfirmControls — 완료 둘을 왜 둘 다 보는지, 표를 감추면서
 * 무엇을 잃는지까지 그 함수 머리말에 전문이 있다).
 *
 * 🔴 **권한 판정(canToggle)과 AND 로 쓴다 — 한쪽이 다른 쪽을 대신하지 않는다.**
 * 저쪽은 「완료 시 수정」을 가진 사람에게 완료된 줄에서도 참을 주므로, 그것만으로는
 * 바로 이 지시가 이뤄지지 않는다.
 * 🔵 **서버는 한 글자도 안 바뀌었다** — 이미 찍힌 확정이 풀리는 일도 없다.
 *
 * ── 🔵 **그 밖에는, 확정됐다는 사실이 권한과 상관없이 보인다** ─────────────
 * 완료 전인 줄에서는 단추가 안 그려지는 세션에서도 「N차 확정됨」 표가 그대로 선다 —
 * 그것은 고치는 길이 아니라 **사실**이다(회차별 완료 표가 같은 자리에서 같은 선을
 * 긋는다). 🔴 **완료된 줄에서만** 그 선이 접힌다(바로 위 절).
 * 🔴 그런데도 [시스템 설정] → [배지 표시]에 **등록하지 않았다**: 그 등록은 설정
 * 화면의 보기 배지·기본값·시험 넷을 함께 건드리는 일이라 이 조각의 범위 밖이다.
 * 지금은 꺼지지 않는 표식이고, 그래서 모양도 알약이 아니라 **글자에 가깝게** 두었다.
 *
 * ── 🔴 **이 조각은 종을 끄지 않는다** ───────────────────────────────────
 * 확정하면 두 칸이 찍히는 것이 전부다. 「납기 임박」 종이 그 값을 보고 빠지는 일은
 * **다음 조각**이 한다 — 그래서 지금은 확정해도 종이 울리는 것이 맞다.
 *
 * ── 🔴 **확정하면 수리 건의 사내 목표 완료일도 그 날짜가 된다** (2026-12-14) ──
 * 쓰는 분 요구 원문: 「내자정리에서 **납기일 확정**을 누르면 수리건 상세의 **[사내
 * 목표 완료일]**도 그 확정된 날짜가 되도록 해 줘.」 쓰는 일은 전부 서버가 하고(이 단추는
 * 보내는 값이 한 글자도 안 늘었다), 화면이 더한 일은 하나뿐이다 — **못 맞췄을 때 그
 * 사실을 읽고 닫아야 하는 알림으로 올려 보내는 것**(아래 `onLinkNotice`).
 * 🔴 조용히 버리면 사람은 「확정했습니다」만 보고 두 화면이 같은 날짜인 줄 안다.
 * ============================================================================
 */
function DueDateRowConfirmToggles({
  row,
  access,
  onError,
  onLinkNotice,
}: {
  row: DomesticOrderListItem;
  /**
   * 🔴 **이 세션이 가진 것 둘**. 여기서 보는 것은 단추를 그릴지 하나뿐이고, 판정은
   * 도메인이 한다(canEditDomesticOrderWhenCompleted — 줄의 [수정]·눌러 고치는 칸들과
   * **같은 값**이다).
   */
  access: DomesticOrderEditAccess;
  onError: (message: string | null) => void;
  /**
   * 🔴 **확정은 됐는데 수리 건의 사내 목표 완료일이 못 따라갔다**(2026-12-14). 위
   * `onError` 와 **자리가 다르다**: 저쪽은 조작이 실패한 것이고, 이쪽은 **성공한
   * 조작의 반쪽**이라 글이 「납기일은 확정했습니다」로 시작한다. 그래서 0.5초 저장
   * 팝업이 아니라 읽어야 닫히는 알림으로 간다(common/NoticePopup.tsx 머리말).
   */
  onLinkNotice: (message: string) => void;
}) {
  const router = useRouter();
  /** 🔴 **어느 회차를 보내는 중인가** — 하나로 두면 단추 셋이 함께 흐려진다. */
  const [pendingRowOrder, setPendingRowOrder] = useState<number | null>(null);

  // 🔴 **이 줄에 적어 둔 회차가 없을 때 화면이 빌려 그리는 날짜**(2026-11-25, 머리말).
  //    🔴 **판정을 여기서 다시 적지 않는다** — 칸을 그리는 그 함수에 그대로 물어본다
  //    (resolveDomesticOrderDueDateDisplay). 따로 적으면 「날짜는 보이는데 단추가
  //    없는」 또는 그 반대인 줄이 생긴다. 회차가 하나라도 있으면 `borrowed` 는 거짓이다.
  const display = resolveDomesticOrderDueDateDisplay(row);
  const borrowedDueDate = display.borrowed ? display.lines[0] : null;

  // 🔴 칸에 "-" 만 보이는 줄에는 아무것도 그리지 않는다(머리말) — 적어 둔 회차도 없고
  //    빌려 올 날짜도 없는 줄이다.
  if (row.dueDates.length === 0 && borrowedDueDate === null) return null;

  // 🔴 줄의 [수정]·칸 편집과 **같은 판정**이다(머리말). 거짓이면 단추가 하나도 안
  //    그려지지만, 완료 전인 줄에서는 아래 확정 표가 그대로 선다 — 사실은 권한과
  //    상관이 없다.
  const canToggle = canEditDomesticOrderWhenCompleted(row, access);

  async function toggle(event: MouseEvent<HTMLButtonElement>, rowOrder: number, confirmed: boolean) {
    // 🔴 **누름을 위로 퍼뜨리지 않는다.** 이 단추는 납기요청일 `<td>` 안에 사는데,
    //    그 칸의 편집 단추는 **형제**라 지금은 이 누름이 거기로 가지 않는다 — 막는
    //    것은 **줄 전체를 누르는 동작**이다. 그 동작은 2026-11-06 에 걷혔고 자리는
    //    남아 있어서(이 파일의 `<tr>` 주석), 납기요청일 칸·납품 칸이 같은 까닭으로
    //    같은 한 줄을 그대로 들고 있다.
    event.stopPropagation();
    if (pendingRowOrder !== null) return;
    setPendingRowOrder(rowOrder);
    onError(null);
    try {
      const result = await setDomesticOrderDueDateRowConfirmationAction({
        id: row.id,
        // 🔴 줄 전체를 덮어쓰는 저장이 아니지만 version 은 그대로 싣는다 — 그 사이
        //    남이 납기요청일을 고쳤으면 **회차 번호가 다른 것을 가리킨다**(회차 완료와
        //    같은 까닭).
        expectedVersion: row.version,
        dueDateRowOrder: rowOrder,
        confirmed,
      });
      if (!result.ok) {
        onError(result.message);
        return;
      }
      router.refresh();
      // 🔴 「확정은 됐는데 수리 건의 사내 목표 완료일이 그대로」인 경우(2026-12-14).
      //    모으는 일은 저장 통로 셋과 **같은 함수**가 한다 — 따로 적으면 네 번째
      //    통로에서만 알림이 사라지는 날이 온다(domestic-order-link-notices.ts 머리말).
      // 🔵 지금 실려 올 수 있는 글은 하나뿐이지만 **모으는 함수를 거친다**: 글이 둘이
      //    되는 날 이 자리를 고칠 일이 없다.
      const noticeText = domesticOrderLinkNoticeText(domesticOrderLinkNotices(result));
      if (noticeText !== null) {
        onLinkNotice(noticeText);
        return;
      }
      showSavePopup({
        message: confirmed ? "이 회차의 납기일을 확정했습니다." : "이 회차의 납기일 확정을 해제했습니다.",
        redirectTo: null,
      });
    } finally {
      setPendingRowOrder(null);
    }
  }

  /**
   * 🔴 **단추가 설 자리들** — 적어 둔 회차가 있으면 그 회차들, 하나도 없으면 **빌려
   * 그리는 날짜 하나**(2026-11-25). 갈림은 바로 위 `borrowedDueDate` 가 이미 정했다.
   *
   * 🔵 빌려 그리는 쪽은 **언제나 1차 하나**다 — 수리 건의 그 칸이 날짜 하나이고
   * (repair_cases.customer_requested_due_date), 서버도 1차 회차 하나를 만든다.
   * 확정일 수가 없는 것도 분명하다: 아직 행이 없다.
   */
  const units =
    row.dueDates.length > 0
      ? row.dueDates.map((dueDate, index) => {
          const rowOrder = index + 1;
          return {
            key: dueDate.id,
            rowOrder,
            confirmed: dueDate.confirmedAt !== null,
            // 🔴 **그 회차의 완료 칸을 그대로 들고 간다**(2026-11-25) — 아래 거르기가
            //    도메인에 물어볼 값이다. 여기서 `!== null` 로 접지 않는 까닭은 판정을
            //    두 벌로 만들지 않기 위해서다(접는 일은 도메인 한 곳이 한다).
            completedAt: dueDate.completedAt,
            // 🔴 글자를 지어내지 않는다 — [승인] 탭의 회차 머리·회차별 완료 단추와
            //    **같은 한 줄**이다(domain/domestic-order-due-date-label.ts). 단추에는
            //    짧은 말만 적고 긴 이름은 title 로 둔다(표 칸이 좁다).
            label: domesticOrderDueDateRowLabel(rowOrder, dueDate),
            // 🔵 회차가 하나뿐인 줄에서는 번호를 말하지 않는다 — 가리킬 다른 회차가
            //    없는데 「1차」를 붙이면 없는 구분을 있는 것처럼 읽게 한다(승인 거절
            //    문장이 같은 자리에서 같은 판단을 한다 — nameTheRow).
            name: row.dueDates.length > 1 ? `${rowOrder}차 ` : "",
          };
        })
      : [
          {
            key: "borrowed",
            rowOrder: 1,
            confirmed: false,
            // 🔵 **완료일 수가 없다** — 아직 행이 없다(확정이 거짓인 것과 같은 까닭).
            completedAt: null,
            // 🔴 비고는 없다 — 빌려 온 날짜에는 메모가 딸려 오지 않는다(수리 건의
            //    그 칸은 날짜 하나다). 서버가 만드는 회차도 비고가 비어 있다.
            label: domesticOrderDueDateRowLabel(1, { dueDate: borrowedDueDate, note: null }),
            name: "",
          },
        ];

  /**
   * 🔴 **정말로 그릴 덩이들** — 거르는 까닭이 둘이고, 둘은 **서로를 대신하지 않는다**.
   *
   *  ① 🔴 **완료 처리된 건에는 셋이 전부 안 뜬다**(2026-11-25 사용자 지시 — 머리말).
   *     줄의 완료든 그 회차의 완료든 같다. 판정을 여기 적지 않고 도메인에 물어보는
   *     까닭은 **「완료」가 이 표에 둘**이라서다 — 한쪽만 보는 지름길이 생기면 그날부터
   *     가려지지 않는 자리가 생긴다(showDomesticOrderDueDateConfirmControls 머리말).
   *  ② 🔵 못 고치는 세션에서는 **확정된 회차만** 남는다 — 「확정 ✓」는 고치는 길이
   *     아니라 사실이다. 여기서 ①을 통과한 뒤에 걸러야 ①이 이긴다.
   *
   * 🔴 **그릴 것이 하나도 없으면 감싸개도 만들지 않는다.** 빈 `<span>` 도 이 칸의
   * 흐름에 자리를 차지해 `mt-1` 만큼 줄 높이를 늘린다 — 완료된 줄 **전부**가 그 자리라
   * (이 조각 전에는 「고칠 수 없고 확정된 회차도 없는」 줄뿐이었다) 더 눈에 띈다.
   * 회차별 완료 단추 묶음이 같은 까닭으로 같은 줄을 들고 있다.
   */
  const visibleUnits = units.filter(
    (unit) => showDomesticOrderDueDateConfirmControls(row, unit) && (canToggle || unit.confirmed)
  );
  if (visibleUnits.length === 0) return null;

  return (
    // 🔴 칸이 좁으므로 접히게 둔다 — `nowrap` 이면 회차 셋이 표를 가로로 밀어낸다
    //    (회차별 완료 단추 묶음이 같은 까닭으로 같은 모양이다).
    <span className="mt-1 flex flex-wrap items-center gap-1">
      {visibleUnits.map(({ key, rowOrder, confirmed, label, name }) => {
        return (
          // 🔴 **회차 하나가 한 덩이**다 — 표와 단추가 흩어지면 「1차의 확정」이 2차
          //    단추 옆에 선 것처럼 읽힌다. 바깥 줄만 접히게 두고 안쪽은 묶는다.
          <span key={key} className="inline-flex items-center gap-1">
            {confirmed && (
              // 🔴 **표가 단추 왼쪽**이다 — 사실을 먼저 말하고 그다음이 조작이다
              //    (회차별 완료 표가 세우는 차례 그대로다).
              <span
                title={`${label} — 납기일 확정됨`}
                className="inline-flex items-center rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] leading-none font-medium whitespace-nowrap text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
              >
                {name}확정 ✓
              </span>
            )}
            {canToggle && (
              <button
                type="button"
                onClick={(event) => void toggle(event, rowOrder, !confirmed)}
                disabled={pendingRowOrder !== null}
                title={`${label} — ${confirmed ? "확정 해제" : "납기일 확정"}`}
                className={rowActionButtonClass}
              >
                {name}
                {confirmed ? "확정 해제" : "납기일 확정"}
              </button>
            )}
          </span>
        );
      })}
    </span>
  );
}

/** 지금 보고 있는 것 — 사용중인 줄인가, 휴지통인가. */
type ListView = "active" | "trash";

/**
 * 사용중 / 휴지통 전환. 머리말의 제목 줄에 선다(파일 머리말의 '휴지통은 자리를
 * 새로 차지하지 않는다').
 *
 * 글자는 다른 휴지통 화면의 탭과 **같다**(`사용중 (N)` · `휴지통 (N)` — 고객사·
 * 견적서). 생김새만 탭 줄 대신 붙은 단추 둘이다 — 표/카드 토글(responsive-list
 * 의 ViewToggle)과 같은 모양이라 "둘 중 하나를 고르는 것"으로 읽힌다. 높이는
 * 옆의 `머리말 펼치기` 단추와 같다(text-xs · py-0.5 · 테두리) — 이 줄이 자라지
 * 않는 근거가 그것이다.
 *
 * 인쇄에서는 빠진다 — 이 화면은 고객사에 보내는 문서이기도 하다(SheetHeading).
 * sr-only 는 쓰지 않는다: 보이는 글자가 이미 무슨 단추인지 다 말한다.
 */
function ViewSwitch({
  view,
  activeCount,
  trashCount,
  onChange,
}: {
  view: ListView;
  activeCount: number;
  trashCount: number;
  onChange: (next: ListView) => void;
}) {
  const buttonClass = (selected: boolean) =>
    `px-2 py-0.5 text-xs ${
      selected
        ? "bg-zinc-900 font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
        : "bg-white text-zinc-700 hover:bg-zinc-100 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
    }`;
  return (
    <div
      role="group"
      aria-label="내자 정리 보기"
      className="flex overflow-hidden rounded-md border border-zinc-300 dark:border-zinc-700 print:hidden"
    >
      <button
        type="button"
        aria-pressed={view === "active"}
        onClick={() => onChange("active")}
        className={buttonClass(view === "active")}
      >
        사용중 ({activeCount})
      </button>
      <button
        type="button"
        aria-pressed={view === "trash"}
        onClick={() => onChange("trash")}
        className={`border-l border-zinc-300 dark:border-zinc-700 ${buttonClass(view === "trash")}`}
      >
        휴지통 ({trashCount})
      </button>
    </div>
  );
}

/**
 * 지운 시각 — 한국 표준시로 "2026-09-11 14:03". 시각까지 적는 것은 휴지통이
 * 지운 순서(최신순)로 늘어서기 때문이다 — 같은 날 여러 줄을 지우면 날짜만으로는
 * 그 순서가 읽히지 않는다.
 *
 * 표준시를 못 박는 이유는 이 화면의 다른 날짜와 같다(page.tsx 의 asOfDate) —
 * 서버가 어디서 돌든, 브라우저가 어느 시간대든 같은 글자가 나와야 한다.
 */
const DELETED_AT_FORMAT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function formatDeletedAt(iso: string | null): string {
  if (iso === null) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    DELETED_AT_FORMAT.formatToParts(date).find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
}

/**
 * 휴지통. 줄마다 보관 만료 배지와 [복원] · [완전 삭제] 가 선다 — 고객사
 * 휴지통(CustomerTrashTab)과 같은 칸·같은 단추 이름이다. 누르면 공용 확인 창이
 * 열리고(부르는 쪽이 소유한다), 브라우저 기본 확인창(window.confirm)은 쓰지 않는다.
 *
 * 한 번에 한 줄씩 다룬다. 고객사처럼 여럿을 골라 한꺼번에 하는 선택 막대는
 * 두지 않았다 — 내자 정리 줄은 하나씩 지우는 자료이고, 체크박스 칸을 세우면 그
 * 자리만큼 폭을 쓴다. 서버 액션은 이미 여러 건을 받으므로(actions/
 * domestic-orders.ts) 필요해지면 화면만 늘리면 된다.
 *
 * 배지는 지운 시각이 있을 때만 그린다 — 없는 줄은 정상 경로로는 생기지 않지만
 * (queries 의 DeletedDomesticOrderRow.deletedAt 주석), 지어낸 시각으로 배지를
 * 그리면 거짓말이 된다.
 *
 * ── 🔴 여기의 [형식]은 링크가 **아니다** (2026-11-06) ──────────────────────
 * 목록의 같은 칸은 수리 건이 안 붙은 줄에서 「기타건 상세」로 가는 링크가 됐지만,
 * 휴지통은 ModelNameLink 를 쓰지 않는다. 까닭 둘:
 *  · 휴지통 줄은 `is_deleted = true` 이고 상세 조회는 살아 있는 줄만 읽는다
 *    (queries 의 getDomesticOrderDetail) — 링크를 세우면 **전부 404** 다.
 *  · 이 표가 받는 행(DeletedDomesticOrderRow)에는 `repairCaseId` 가 아예 없다.
 *    「수리 건이 붙었는가」를 가를 재료가 없어, 억지로 세우면 붙은 줄까지 링크가
 *    되어 그 줄에 서로 다른 곳으로 가는 링크가 둘 생긴다.
 * [복원]을 누르면 목록에서 링크가 다시 선다.
 */
function DomesticOrderTrashPanel({
  rows,
  isSubmitting,
  onRestore,
  onPermanentDelete,
}: {
  rows: DeletedDomesticOrderRow[];
  isSubmitting: boolean;
  onRestore: (row: DeletedDomesticOrderRow) => void;
  onPermanentDelete: (row: DeletedDomesticOrderRow) => void;
}) {
  return (
    <section className="flex flex-col gap-3">
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        삭제한 지 {MASTER_DATA_TRASH_RETENTION_DAYS}일이 지나면 자동으로 완전히 삭제됩니다. 그
        전에는 언제든 복원할 수 있습니다. 휴지통에 있는 줄은 주간보고 · 수리 건 상세 · 고객 안내
        현황에서도 빠집니다.
      </p>
      {rows.length === 0 ? (
        <div className="rounded-lg border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
          휴지통이 비어 있습니다.
        </div>
      ) : (
        <ResponsiveList
          listId="domestic-orders-trash"
          measureKey={[rows.length]}
          table={
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-white text-left text-xs font-semibold whitespace-nowrap text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                  <th className="px-3 py-2">인수번호</th>
                  <th className="px-3 py-2">고객사</th>
                  <th className="px-3 py-2">형식</th>
                  <th className="px-3 py-2">발주서번호</th>
                  <th className="px-3 py-2">PJT</th>
                  <th className="px-3 py-2">발주발행일</th>
                  <th className="px-3 py-2">삭제 시각</th>
                  <th className="px-3 py-2">삭제자</th>
                  <th className="px-3 py-2">삭제 사유</th>
                  <th className="px-3 py-2">보존</th>
                  <th className="px-3 py-2">작업</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-zinc-100 last:border-0 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/60"
                  >
                    <td className="px-3 py-2 font-medium whitespace-nowrap text-zinc-900 dark:text-zinc-50">
                      {dash(row.displayIntakeNumber)}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{dash(row.customerName)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{dash(row.modelName)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{dash(row.purchaseOrderNumber)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{dash(row.projectName)}</td>
                    <td className="px-3 py-2 whitespace-nowrap tabular-nums">{dash(row.orderIssuedDate)}</td>
                    <td className="px-3 py-2 whitespace-nowrap tabular-nums">{formatDeletedAt(row.deletedAt)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{dash(row.deletedByUserName)}</td>
                    <td className="px-3 py-2">{dash(row.deleteReason)}</td>
                    <td className="px-3 py-2">
                      {row.deletedAt !== null && <MasterDataTrashRetentionBadge deletedAt={row.deletedAt} />}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => onRestore(row)}
                          disabled={isSubmitting}
                          className="text-sm text-blue-700 underline-offset-2 hover:underline disabled:opacity-50 dark:text-blue-400"
                        >
                          복원
                        </button>
                        <button
                          type="button"
                          onClick={() => onPermanentDelete(row)}
                          disabled={isSubmitting}
                          className="text-sm text-red-700 underline-offset-2 hover:underline disabled:opacity-50 dark:text-red-400"
                        >
                          완전 삭제
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
          cards={
            <div className={LIST_CARD_GRID}>
              {rows.map((row) => (
                <div
                  key={row.id}
                  className="flex flex-col gap-2 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold text-zinc-900 dark:text-zinc-50">
                      {dash(row.displayIntakeNumber)}
                    </span>
                    {row.deletedAt !== null && <MasterDataTrashRetentionBadge deletedAt={row.deletedAt} />}
                  </div>
                  <p className="text-sm text-zinc-700 dark:text-zinc-300">{dash(row.customerName)}</p>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm text-zinc-600 dark:text-zinc-400">
                    <div>
                      <dt className="text-xs text-zinc-500 dark:text-zinc-500">형식</dt>
                      <dd className="break-words">{dash(row.modelName)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-zinc-500 dark:text-zinc-500">발주서번호</dt>
                      <dd className="break-words">{dash(row.purchaseOrderNumber)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-zinc-500 dark:text-zinc-500">PJT</dt>
                      <dd className="break-words">{dash(row.projectName)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-zinc-500 dark:text-zinc-500">발주발행일</dt>
                      <dd>{dash(row.orderIssuedDate)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-zinc-500 dark:text-zinc-500">삭제 시각</dt>
                      <dd>{formatDeletedAt(row.deletedAt)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-zinc-500 dark:text-zinc-500">삭제자</dt>
                      <dd>{dash(row.deletedByUserName)}</dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-xs text-zinc-500 dark:text-zinc-500">삭제 사유</dt>
                      <dd className="break-words">{dash(row.deleteReason)}</dd>
                    </div>
                  </dl>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => onRestore(row)}
                      disabled={isSubmitting}
                      className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      복원
                    </button>
                    <button
                      type="button"
                      onClick={() => onPermanentDelete(row)}
                      disabled={isSubmitting}
                      className="rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950"
                    >
                      완전 삭제
                    </button>
                  </div>
                </div>
              ))}
            </div>
          }
        />
      )}
    </section>
  );
}

/** 확인 창에 넘길 한 건 — 서버 액션이 받는 두 칸에 창에 나열할 이름을 붙인다. */
function trashTarget(row: {
  id: string;
  version: number;
  displayIntakeNumber: string | null;
  customerName: string | null;
  purchaseOrderNumber: string | null;
  modelName: string | null;
}): MasterDataTrashTarget<DomesticOrderTrashItem> {
  return { id: row.id, expectedVersion: row.version, name: domesticOrderTrashLabel(row) };
}

/**
 * 지금 무엇을 편집하고 있는가. null 이면 편집 중이 아니고, "new" 는 행 추가,
 * 그 밖의 값은 그 id 의 줄을 고치는 중이다.
 *
 * 하나의 상태로 묶어 둔 이유: "추가 중"과 "수정 중"을 각각 두면 둘 다 참인
 * 상태가 만들어질 수 있고, 그러면 화면에 폼이 두 개 뜬다.
 */
type EditTarget = { kind: "new" } | { kind: "row"; id: string } | null;

export default function DomesticOrderListScreen({
  rows,
  asOfDate,
  currentYear,
  canEdit,
  canEditCompleted = false,
  repairCaseOptions,
  customerOptions,
  quoteOptions,
  canDelete = false,
  trashRows = [],
  sheetHeading,
  finalShipmentApprovedUnits,
}: {
  rows: DomesticOrderListItem[];
  /** 서버가 정한 "오늘". 머리말의 진행 상황 날짜다. */
  asOfDate: string;
  /**
   * 서버가 한국 표준시로 정한 "올해"("YYYY"). 발주 년도 칸의 기본값이다 —
   * 클라이언트에서 정하면 서버가 그린 것과 달라진다(page.tsx 주석).
   */
  currentYear: string;
  /** 행을 추가·수정할 수 있는가. 거짓이면 1단계와 똑같이 보인다. */
  canEdit: boolean;
  /**
   * 🔴 **완료된 줄도 고칠 수 있는가**(2026-11-19) — 거짓이면 **완료된 줄에서만**
   * [수정] · [완료 해제] · 회차 [N차 해제] · 눌러 고치는 칸이 **안 그려진다.**
   *
   * 🔴 **완료 안 된 줄은 한 픽셀도 안 바뀐다** — 판정이 줄마다 완료 여부를 함께 보기
   * 때문이다(domain/domestic-order-completed-edit-access.ts). 그 파일에 왜 흐리게가
   * 아니라 안 그리는지, 왜 [삭제]는 그대로인지가 적혀 있다.
   *
   * 🔴 **서버가 잎 둘의 AND 를 이미 접어 내려보낸 값**이다(page.tsx) —
   * `domesticOrders.edit` WRITE **그리고** `domesticOrders.completedEdit` WRITE.
   * 화면이 다시 canEdit 과 겹쳐 묻지 않는다.
   *
   * 🔵 **기본값이 거짓**이라 안 넘기는 자리(시험)에서는 완료된 줄이 읽기 전용으로
   * 그려진다. 못 미더운 쪽으로 떨어뜨리는 것이 맞다 — 참이 기본이면 이 값을 안
   * 내려보내는 페이지가 생기는 날 조용히 전부 열린다.
   */
  canEditCompleted?: boolean;
  /** 수정 폼의 '수리 건 연결' 목록. 고칠 수 없는 역할에게는 빈 배열이다. */
  repairCaseOptions: RepairCaseLinkOption[];
  /** 수정 폼의 '고객사' 목록. 같은 이유로 고칠 수 없는 역할에게는 빈 배열이다. */
  customerOptions: CustomerOption[];
  /** 견적서 연결 드롭다운. 고칠 수 없는 세션에는 빈 배열이 온다. */
  quoteOptions: QuoteOption[];
  /**
   * 휴지통으로 보내고·복원하고·완전 삭제할 수 있는가(domesticOrders MANAGE).
   * 거짓이면 보기 전환도 `휴지통으로 보내기` 도 없고, 화면은 이 변경 전과 똑같다.
   * 서버가 판정해 내려보낸다(page.tsx) — 화면이 감춘 것은 경계가 아니다.
   */
  canDelete?: boolean;
  /** 휴지통의 줄. 지울 수 있는 세션에만 서버가 채워 넘긴다 — 그 밖에는 빈 배열이다. */
  trashRows?: DeletedDomesticOrderRow[];
  /**
   * 머리말의 인사문 · 내부 메모(2026-09-11). 저장된 행이 없으면 서버가 코드의 기본
   * 문구를 넘긴다 — 그때 머리말은 이 기능 전과 한 글자도 다르지 않다. 고칠 수
   * 있는지는 canEdit 과 같은 판정이다(page.tsx).
   */
  sheetHeading: DomesticOrderSheetHeadingView;
  /**
   * ==========================================================================
   * 🔴 **[최종 출하 승인 완료] 배지의 근거** — 줄 → 승인된 **단위 번호**들
   * ==========================================================================
   * 2026-11-08 사용자 요구: 「수리건과 기타건 모두 최종출하승인이 되면 [최종 출하
   * 승인 완료]라는 베찌가 … **내자정리의 [완료 처리]버튼의 오른쪽**에」.
   *
   * ── 🔴 **번호는 「단위」다 — 회차가 없는 줄에서도 1 이다** ───────────────
   * 이 표의 [완료 처리]는 줄에 따라 **단추가 하나이기도 여럿이기도** 하다:
   *  · 수리 건이 붙은 줄 → 단추 하나. 승인은 **그 수리 건의** 최종 출하 승인이고,
   *    여기서는 단위 번호 **1** 로 싣는다.
   *  · 기타건이고 회차가 0·1 → 단추 하나. 승인 단위도 하나이고 번호는 1 이다
   *    (domain/domestic-order-approval-rules.ts 의 domesticOrderApprovalUnitCount
   *    가 「0행도 단위 하나」라고 못 박아 둔 그 셈이다).
   *  · 기타건이고 회차 둘 이상 → **회차마다** 단추. 번호가 곧 회차다.
   * 🔴 그래서 받는 쪽은 **단추의 단위 번호가 이 목록에 있는가**만 보면 된다 — 세
   * 갈래에 세 가지 판정을 두지 않는다.
   *
   * ── 🔴 **판정도 질의도 서버가 한다**(N+1 아님) ───────────────────────────
   * 승인 상태는 이 줄의 칸이 아니라 다른 표의 최신 결재 행으로 나오는 파생값이고,
   * 이 표에는 수리 건이 붙은 줄과 기타건이 섞여 있어 **읽을 표가 둘**이다. 페이지가
   * 질의 **둘**(기타건 승인 · 수리 건 승인)로 통째로 걷어 와 이 모양으로 접어 준다
   * (app/(app)/domestic-orders/page.tsx).
   *
   * 🔵 **없으면 아무 배지도 안 붙는다.** 이 화면을 값만 보려고 그려 보는 자리
   * (시험)에서 승인 조회까지 세우게 만들지 않는다.
   * ==========================================================================
   */
  finalShipmentApprovedUnits?: Record<string, readonly number[]>;
}) {
  /**
   * 그 줄에서 **[최종 출하 승인 완료]** 가 붙는 단위 번호들. 안 실려 오면 빈 목록이다.
   *
   * 🔵 `NO_APPROVED_UNITS` 한 벌을 돌려 쓰는 까닭은 **새 배열을 매 줄 만들지 않기
   * 위해서**다 — 이 표는 한 해치가 수백 줄이고, 표와 카드 두 벌이 그려진다.
   */
  const approvedUnitsOf = (rowId: string): readonly number[] =>
    finalShipmentApprovedUnits?.[rowId] ?? NO_APPROVED_UNITS;

  /**
   * 🔴 **고치는 길을 그릴지 정할 때 쓰는 한 묶음**(2026-11-19). 줄마다 이것과 그 줄의
   * 완료 여부를 함께 보아 정한다 — `canEdit` 하나로 정하던 자리를 전부 바꾼 것이 이
   * 조각이고, 전부 바꾸면 **완료 안 된 줄까지 막힌다**는 것이 가장 조심한 자리다.
   *
   * 🔵 매 렌더 새로 만드는 객체지만 훅의 의존 목록에 들어가지 않는다 — 읽는 쪽은 전부
   * 그리는 중에 부르는 순수 함수다.
   */
  const editAccess: DomesticOrderEditAccess = { canEdit, canEditCompleted };

  const [editTarget, setEditTarget] = useState<EditTarget>(null);
  const [view, setView] = useState<ListView>("active");
  /**
   * 휴지통 확인 창 셋의 상태. 창은 자기 상태를 갖지 않고 여기가 소유한다
   * (master-data-trash-dialogs.tsx 머리말). 성공하면 훅이 router.refresh() 로
   * 서버 목록을 다시 받는다 — 휴지통 줄의 지운 시각·지운 사람은 서버만 안다.
   */
  const trash = useMasterDataTrash<DomesticOrderTrashItem>({
    onDelete: deleteDomesticOrdersAction,
    onRestore: restoreDomesticOrdersAction,
    onPermanentDelete: permanentlyDeleteDomesticOrdersAction,
    // 폼에서 지웠으면 폼을 닫는다. 목록이 다시 오면 그 줄이 없어 어차피 닫히지만
    // (아래 isFormOpen), 새로고침이 오기 전 한순간 지운 줄의 폼이 남지 않게 한다.
    onAllSucceeded: () => setEditTarget(null),
  });
  // 권한을 잃은 채로 휴지통 보기가 남아 있지 않게 한다(새로고침으로 canDelete 가
  // 거짓이 되면 전환 단추가 사라지므로, 돌아올 길이 없는 화면이 된다).
  const showTrash = canDelete && view === "trash";
  const [selectedYear, setSelectedYear] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");
  /**
   * 거르개 둘(2026-11-18). **빈 배열이 「전체」**이고, 한 종류 안에서는 OR 이다 —
   * 값과 규칙은 도메인이 갖는다(파일 머리말).
   *
   * 🔴 **상태는 2026-11-19 에 단독 선택이 됐다**(사용자 결정). 그래서
   * `statusFilters` 에는 이제 **0개 또는 1개**만 들어간다. 🔵 그래도 배열 상태를
   * 한 값(`DomesticOrderStatusFilterValue | null`)으로 바꾸지 않았다 — 거르개 함수도
   * 공용 드롭다운도 배열을 주고받으므로, 여기만 한 값으로 두면 양쪽에서 변환이
   * 생기고 되돌리는 날 세 군데를 고쳐야 한다. 🔵 **고객사는 복수 선택 그대로**다.
   * 선택지를 **거르기 전의 rows** 에서 뽑으므로 고른 값이 선택지에서 빠질 일이
   * 없고, 설사 빠져도 공용 부품이 그 값을 버리지 않고 닫힌 칸에 그대로 적는다
   * (checkbox-filter-dropdown.ts 의 orderSelection — 「사람이 풀 수 없는 필터」를
   * 막는 그 규칙).
   */
  const [statusFilters, setStatusFilters] = useState<DomesticOrderStatusFilterValue[]>([]);
  const [customerFilters, setCustomerFilters] = useState<string[]>([]);
  /**
   * 발주발행일 세우기. **null 이 꺼짐이고 그것이 기본값**이다 — 켜기 전에는 묶음 안
   * 차례가 사람이 매긴 순번 그대로여야 한다(파일 머리말).
   */
  const [orderIssuedSort, setOrderIssuedSort] = useState<DomesticOrderOrderIssuedSort>(null);
  const [completionError, setCompletionError] = useState<string | null>(null);
  /**
   * 출하 완료가 막혀 **아무것도 저장되지 않았을 때** 띄우는 알림의 까닭 한 줄
   * (null 이면 안 떠 있다). 상태가 여기 있는 이유는 CompletionToggle 머리말에
   * 적었다 — 표 칸 안에서 팝업을 그리면 칸의 CSS 를 물려받는다.
   */
  const [shipmentBlockedReason, setShipmentBlockedReason] = useState<string | null>(null);
  /**
   * 🔴 **기타건인데 승인이 없어** 완료 처리가 막혔을 때의 까닭 한 줄(2026-11-07,
   * null 이면 안 떠 있다). 서버가 지금 어느 상태라서 막혔고 무엇을 해야 하는지까지
   * 담아 보낸다(domain/domestic-order-approval-rules.ts 의 관문).
   *
   * 🔴 **위 `shipmentBlockedReason` 과 상태를 나눈 까닭**은 할 말이 다르기 때문이다 —
   * 그쪽은 「연결된 수리 건을 넘기지 못했다」인데, 여기서 막힌 줄에는 **수리 건이 아예
   * 없다.** 한 상태로 합치면 기타건에 「수리 건 쪽을 먼저 처리하세요」라는 거짓말이
   * 뜬다. 둘은 동시에 뜨지 않는다(서버가 코드 하나만 돌려준다).
   */
  const [approvalBlockedReason, setApprovalBlockedReason] = useState<string | null>(null);
  /**
   * 되돌리기가 막혀 **아무것도 저장되지 않았을 때**의 까닭 한 줄(2026-10-18).
   * 위 완료 처리 쪽과 **상태를 나눈 이유**는 팝업의 글이 다르기 때문이다 —
   * 서버가 쓰는 코드는 하나지만(SHIPMENT_COMPLETION_BLOCKED), 사람에게 할 말은
   * "완료 처리가 안 됐다"와 "완료 해제가 안 됐다"로 갈린다. 둘은 동시에 뜨지
   * 않는다(한 번에 한 단추만 누른다).
   */
  const [revertBlockedReason, setRevertBlockedReason] = useState<string | null>(null);
  /**
   * 🔴 납기요청일은 저장됐는데 **수리 건의 고객 요청 납기일이 못 따라갔을 때**의 글
   * (2026-10-30, null 이면 안 떠 있다). 상태가 여기 있는 까닭은 위 둘과 같다 — 띄우는
   * 쪽(납기요청일 칸 · `줄 수정` 폼)은 표의 `<td>` 안이거나 저장하면 닫히는 폼이다.
   *
   * 🔵 위 둘과 다른 점: 이 알림이 뜰 때 **이 줄의 저장은 성공했다.** 그래서 글이
   * "납기요청일은 저장했습니다"로 시작한다(domain/requested-due-date-link.ts).
   */
  const [requestedDueDateNotLinked, setRequestedDueDateNotLinked] = useState<string | null>(null);
  /**
   * [완료 해제] 확인 창이 묻고 있는 줄(null 이면 창이 닫혀 있다). 🔴 한 번의
   * 클릭으로 해제되지 않게 하는 장치다 — 단추는 이 상태를 세우기만 하고, 실제
   * 요청은 아래 releaseCompletion 이 보낸다(CompletionToggle 머리말).
   */
  const [releaseTarget, setReleaseTarget] = useState<DomesticOrderListItem | null>(null);
  const [isReleasing, setIsReleasing] = useState(false);
  const router = useRouter();

  /**
   * 확인 창에서 [완료 해제]를 눌렀다. 성공 문구가 **두 갈래**다 — 수리 건의
   * 출하 완료까지 되돌렸는가(서버가 알려 준다), 아니면 이 줄의 표시만 풀렸는가.
   */
  async function releaseCompletion() {
    if (releaseTarget === null || isReleasing) return;
    setIsReleasing(true);
    setCompletionError(null);
    try {
      const result = await setDomesticOrderCompletionAction({
        id: releaseTarget.id,
        expectedVersion: releaseTarget.version,
        completed: false,
      });
      // 결과가 무엇이든 창은 닫는다 — 막힌 까닭은 팝업이, 그 밖의 실패는 목록
      // 위 빨간 줄이 말한다(완료 처리 쪽과 같은 두 길을 그대로 쓴다).
      setReleaseTarget(null);
      if (!result.ok) {
        if (result.code === "SHIPMENT_COMPLETION_BLOCKED") {
          setRevertBlockedReason(result.message);
          return;
        }
        setCompletionError(result.message);
        return;
      }
      router.refresh();
      showSavePopup({
        message: result.repairCaseShipmentReverted
          ? "완료 표시를 풀고, 연결된 수리 건의 출하 완료도 되돌렸습니다."
          : "완료 표시를 풀었습니다.",
        redirectTo: null,
      });
    } finally {
      setIsReleasing(false);
    }
  }

  const years = useMemo(() => collectDomesticOrderYears(rows), [rows]);
  /**
   * 아직 고른 적이 없으면(selectedYear === null) 올해가 기본값이고, 골라 둔
   * 해가 목록에서 사라졌으면(그 해의 마지막 줄에서 발주일을 지운 경우) 다시
   * 기본값으로 내려온다. effect 로 되돌리지 않고 매번 계산하는 이유는, 그 사이
   * 한 프레임 동안 없는 해가 골라진 화면이 스쳐 지나가지 않게 하기 위해서다.
   */
  const activeYear =
    selectedYear !== null && years.includes(selectedYear)
      ? selectedYear
      : resolveInitialDomesticOrderYear(years, currentYear);

  /**
   * 검색 중인가. 이 판정을 화면에서 직접 하지 않는 이유는 도메인 쪽 주석에
   * 적혀 있다 — 공백 한 칸을 "검색 중"으로 세면, 아무것도 걸러지지 않은 목록
   * 위에 "모든 해에서 찾는 중"이라고 적히는 어긋난 상태가 만들어진다.
   */
  const isSearching = isDomesticOrderSearchActive(searchText);

  /**
   * **검색 중에는 년도로 거르지 않는다**(파일 헤더). 두 거르기를 겹쳐 쓰지
   * 않고 한쪽만 쓴다 — 겹치면 다른 해의 건은 검색해도 끝내 나오지 않고, 그
   * 건이 없는 것인지 해가 달라 가려진 것인지 화면에서 구분할 길이 없다.
   *
   * 거르는 일은 표/카드보다 **앞 단계**에 있다. 아래 groups 하나를 표와 카드가
   * 함께 쓰므로, 어느 폭에서 보든 같은 줄이 남는다.
   */
  const visibleRows = useMemo(() => {
    const byYearOrSearch = isSearching
      ? filterDomesticOrdersBySearch(rows, searchText)
      : filterDomesticOrdersByYear(rows, activeYear);
    // 🔴 **종류끼리는 AND**(상태를 걸고 그 안에서 다시 고객사를 건다), 한 종류
    //    안에서는 OR — 그 판단은 두 함수가 각자 갖는다(도메인 머리말).
    const byStatus = filterDomesticOrdersByStatus(byYearOrSearch, statusFilters);
    return filterDomesticOrdersByCustomerNames(byStatus, customerFilters);
  }, [rows, activeYear, isSearching, searchText, statusFilters, customerFilters]);

  /**
   * 고를 수 있는 고객사. 🔴 **거르기 전의 `rows`** 에서 뽑는다 — 거른 뒤에서 뽑으면
   * 하나를 고르는 순간 나머지가 선택지에서 사라져 되돌아갈 수 없고, 년도를 옮기면
   * 지금 골라 둔 고객사마저 사라진다(도메인 쪽 collectDomesticOrderCustomerOptions
   * 의 🔴 주석). 그 대가로 지금 고른 년도에 한 줄도 없는 고객사가 목록에 설 수
   * 있는데, 그쪽이 「풀 수 없는 필터」보다 낫다.
   */
  const customerFilterOptions = useMemo(() => collectDomesticOrderCustomerOptions(rows), [rows]);

  const groups = useMemo(() => {
    const base = groupDomesticOrdersByCustomer(visibleRows);
    // 🔴 **꺼져 있으면 세우는 함수를 아예 부르지 않는다.** 묶음 안 차례가 원본
    //    그대로라는 사실이 그 함수의 정확성에 매달리지 않게 하는 자리다 —
    //    domain/domestic-order-list.ts 의 groupDomesticOrdersByCustomer 머리말.
    if (orderIssuedSort === null) return base;
    return sortDomesticOrderGroupRowsByOrderIssuedDate(base, orderIssuedSort);
  }, [visibleRows, orderIssuedSort]);
  const alwaysVisibleCount = useMemo(() => countDomesticOrdersWithoutOrderYear(rows), [rows]);

  // 합계는 1단계와 같은 함수다. 다만 **지금 보이는 줄**을 더한다 — 화면에 없는
  // 해의 금액이 합계에 섞이면, 표를 세로로 훑어 더한 값과 맞지 않는다.
  const { total, skipped } = sumAmounts(visibleRows);

  /**
   * 「발주일 미정 N건은 어느 년도를 골라도 함께 보입니다」를 지금 적는가. 조건은
   * 예전 그대로다 — 년도로 거르는 중일 때만 하는 말이라, 검색 중에는 적지 않는다
   * (검색 중에는 어느 줄도 년도로 가려지지 않는다).
   *
   * 이름을 붙인 이유는 하나뿐이다: 안내 묶음이 **하나도 안 적힐 때는 그 상자까지
   * 그리지 말아야** 한다. 빈 상자를 남기면 한 줄을 통째로 차지하는 자리(w-full)에
   * 높이 0짜리 항목이 남아 그 위 여백만 덩그러니 생긴다.
   *
   * 🔵 **납품일 안내를 그리던 짝(showDeliveredDateNote)은 걷어냈다**(2026-11-18
   * 사용자 요구 — 그 문단을 통째로 없앴다). 글자만 사라졌고 납품일이 도는 길은
   * 그대로다.
   */
  const showAlwaysVisibleNote = alwaysVisibleCount > 0 && years.length > 0 && !isSearching;

  /**
   * 거르개 둘 중 하나라도 걸려 있는가(2026-11-18). 검색·년도는 세지 않는다 — 그
   * 둘은 저마다 자기 자리에서 지우는 길과 안내를 이미 갖고 있다.
   *
   * 🔴 이 값이 필요한 까닭은 **거르개 때문에 표가 통째로 비는 일이 생겼기**
   * 때문이다. 이 변경 전에는 검색 말고는 빈 표가 나올 수 없었다(고를 수 있는 년도는
   * 자료에 있는 해뿐이고, 발주일 없는 줄은 어느 해에서도 남는다). 아무 말 없이
   * 머리말만 남은 표를 두면 자료가 사라진 것으로 읽힌다.
   */
  const hasRowFilters = statusFilters.length > 0 || customerFilters.length > 0;
  /**
   * 🔴 발행일순으로 보고 있다는 사실을 **표 위에 적는다.** 세모를 누른 사실은
   * 머리글의 작은 삼각형 하나로만 남는데, 22칼럼을 옆으로 밀어 보는 표라 그
   * 머리글이 화면 밖일 수 있다 — 그러면 왜 차례가 달라졌는지 알 길이 없다.
   * 이 값이 끄는 단추([순번 차례로])를 세우는 조건이기도 하다.
   */
  const showOrderIssuedSortNote = orderIssuedSort !== null;

  const editingRow =
    editTarget?.kind === "row" ? (rows.find((row) => row.id === editTarget.id) ?? null) : null;
  // 고치려던 줄이 목록에서 사라졌으면(남이 지웠다) 폼을 열지 않는다 — 없는
  // 줄에 대고 저장해 봐야 NOT_FOUND 만 돌아온다.
  const isFormOpen = editTarget?.kind === "new" || editingRow !== null;

  function openRow(id: string) {
    if (!canEdit) return;
    setEditTarget({ kind: "row", id });
  }

  return (
    /*
      h-full — 이 화면은 <main> 의 남는 높이를 **꼭 채우고 끝난다.** 표가 그
      마지막 칸이라, 위 요소들이 쓰고 남은 높이가 그대로 표 껍데기의 높이가 된다
      (파일 헤더 '열 제목은 화면에 붙어 있다'). 이 한 줄이 없으면 이 상자는 제
      내용만큼 자라고, 표는 다시 제 높이만큼 자라 페이지가 표와 따로 굴러간다.

      min-h-full 이 아니라 h-full 인 것이 중요하다 — min-height 로 주면 내용이
      길어질 때 상자가 내용만큼 자라 **줄어들 자리가 사라지고**, 표가 통째로
      늘어나 머리글 고정이 헛돈다. h-full 은 높이를 못 박아 두므로 모자랄 때
      줄어드는 쪽은 언제나 표다(글 상자들은 자기 내용보다 작아지지 않는다).

      ⚠️ 다만 **못을 박는 것만으로는 아무것도 줄지 않는다.** 줄어드는 쪽인 표
      목록이 자기 자동 최소 높이(= 제 내용 높이)를 걷어내고 남는 높이를 받아야
      비로소 이 계산이 성립한다 — 그 일은 ResponsiveList 의 stickyHeader 가
      한다(파일 헤더의 ⚠️ 두 번째 항목). **둘은 한 짝이고, 한쪽만 있으면
      페이지가 다시 굴러간다.**

      print:h-auto — 인쇄에서는 못을 뺀다. 화면 높이에 맞춰 두면 표가 한 장에서
      잘린다(responsive-list.tsx 의 같은 항목).
    */
    <div className="flex h-full flex-col gap-4 print:h-auto">
      <SheetHeading
        asOfDate={asOfDate}
        heading={sheetHeading}
        canEditHeading={canEdit}
        viewSwitch={
          canDelete ? (
            <ViewSwitch
              view={showTrash ? "trash" : "active"}
              activeCount={rows.length}
              trashCount={trashRows.length}
              onChange={setView}
            />
          ) : undefined
        }
      />

      {isFormOpen && (
        // 휴지통을 보는 동안에는 폼을 **지우지 않고 감춘다**(파일 머리말). 사용중
        // 보기에서는 display: contents 라 이 감싸개는 상자를 만들지 않는다 — 폼이
        // 예전처럼 바깥 flex 의 항목 그대로다(gap · 높이 계산이 이 변경 전과 같다).
        <div className={showTrash ? "hidden" : "contents"}>
          <DomesticOrderEditForm
            // 다른 줄을 누르면 폼 전체를 새로 만든다. key 가 없으면 이전 줄의
            // 입력 상태가 그대로 남아 다른 줄에 저장된다.
            key={editTarget?.kind === "new" ? "new" : editingRow?.id}
            row={editingRow}
            repairCaseOptions={repairCaseOptions}
            customerOptions={customerOptions}
            quoteOptions={quoteOptions}
            onDone={() => setEditTarget(null)}
            onRequestedDueDateNotLinked={setRequestedDueDateNotLinked}
            onRequestDelete={
              canDelete && editingRow
                ? () => trash.open("DELETE", [trashTarget(editingRow)])
                : undefined
            }
          />
        </div>
      )}

      {showTrash ? (
        <DomesticOrderTrashPanel
          rows={trashRows}
          isSubmitting={trash.isSubmitting}
          onRestore={(row) => trash.open("RESTORE", [trashTarget(row)])}
          onPermanentDelete={(row) => trash.open("PERMANENT_DELETE", [trashTarget(row)])}
        />
      ) : (
      <>

      {/* 검색칸은 년도와 달리 **늘 있다** — 고를 년도가 하나도 없는 자료
          (발주일이 전부 비어 있는 경우)에서도 번호로 찾는 일은 그대로 필요하다.
          그래서 이 줄 전체를 years 로 감싸지 않고, 년도 부분만 감싼다.

          ── ⚠️ 이 한 상자가 예전의 세 덩어리다 ─────────────────────────
          검색·년도 고르개가 한 줄, 건수·`행 추가`·합계가 또 한 줄, 납품일 안내가
          또 한 줄이었다. 30 + 28 + 16 에 사이 여백 16 이 둘이면 106px 이고, 그
          높이는 그대로 표에서 빠진다(파일 헤더의 '표 위쪽은 자리를 적게 쓴다').
          한 상자에 넣으면 **조작 한 줄(30) + 안내 한 줄(16)** 에 사이 여백 8 로
          54px 다 — 바깥 상자의 gap-4 를 안쪽 gap-y-2 로 바꿔 치는 셈이라, 줄
          수를 줄이지 않고도 여백이 준다.

          **넣는 순서가 곧 접히는 순서다.** 조작 다섯이 먼저, 그다음 건수 묶음,
          안내 묶음이 맨 뒤다. 안내 묶음은 w-full 이라 **언제나 제 줄에서
          시작한다** — 폭에 따라 어떤 때는 합계 옆에 붙고 어떤 때는 아래로
          내려가면, 같은 화면이 창 크기마다 다른 모양이 된다.

          **좁아지면 저절로 여러 줄이 된다**(flex-wrap · gap-y-2). 억지로 한 줄에
          밀어 넣지 않는 이유는 이 줄에 든 것이 이미 여럿이어서다 — 접히지 않으면
          검색칸이 줄을 밀어내 body 가 좌우로 흔들린다(검색칸의 max-w-full ·
          min-w-0 주석, 파일 헤더의 가로 스크롤 규칙).

          🔴 **접히는 단위는 「조작 하나」가 아니라 「이름표 + 칸」이다**
          (2026-11-18). 이름표와 칸을 낱개로 늘어놓으면 폰에서 「검색」만 윗줄에
          남고 칸이 다음 줄로 내려간다(사용자 스크린샷) — 그래서 짝끼리 제 상자에
          넣어 **한 덩어리로 접히게** 했다. 복수 선택 칸 둘은 부품이 제 안에서
          이름표와 칸을 한 줄로 세운다(labelPlacement="inline"). */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* 검색 묶음. min-w-0 이 이 상자에도 있어야 안쪽 입력칸이 줄어든다 — flex
            칸의 기본값은 min-width:auto 라, 없으면 상자가 제 줄을 넘겨 버린다
            (입력칸에만 적어 두면 한 겹 바깥에서 막힌다). 지우는 단추를 안에 넣은
            것은 그것이 **이 칸에 친 글자를 지우는** 단추여서다. */}
        <div className="flex min-w-0 items-center gap-2">
          <label
            className="shrink-0 text-sm font-medium text-zinc-700 dark:text-zinc-300"
            htmlFor="domestic-order-search"
          >
            검색
          </label>
          <input
            id="domestic-order-search"
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder={SEARCH_PLACEHOLDER}
            title={SEARCH_FIELDS_HINT}
            aria-label={`내자 정리 검색 — ${SEARCH_FIELDS_HINT}`}
            autoComplete="off"
            // 예시가 들어갈 만큼 넓게 두되, **폭은 화면 폭을 넘지 않는다** —
            // max-w-full · min-w-0 이 없으면 좁은 화면에서 이 칸 하나가 줄을
            // 밀어내 body 가 좌우로 흔들린다(파일 헤더의 가로 스크롤 규칙).
            className={`w-80 max-w-full min-w-0 ${filterControlClass}`}
          />
          {isSearching && (
            // 지우는 길을 눈에 보이게 둔다. type="search" 의 X 는 브라우저마다
            // 있기도 없기도 하고, 검색 중에는 년도가 잠겨 있어 "원래대로"가
            // 이 버튼 하나뿐이다.
            <button
              type="button"
              onClick={() => setSearchText("")}
              className="shrink-0 rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              검색 지우기
            </button>
          )}
        </div>

        {years.length > 0 && (
          <div className="flex items-center gap-2">
            <label
              className="shrink-0 text-sm font-medium text-zinc-700 dark:text-zinc-300"
              htmlFor="domestic-order-year"
            >
              발주 년도
            </label>
            {/* 검색 중에는 잠근다 — 지금 이 고르개는 아무것도 정하지 않는다
                (모든 해에서 찾는 중이다). 열어 두면 골라도 화면이 바뀌지 않아
                고장으로 읽히고, 아예 없애면 검색어를 지우기 전까지 어느 해로
                돌아갈지 알 수 없다. 고른 값은 그대로 남는다(파일 헤더). */}
            <select
              id="domestic-order-year"
              value={activeYear ?? ""}
              onChange={(e) => setSelectedYear(e.target.value)}
              disabled={isSearching}
              className={`${filterControlClass} disabled:opacity-50`}
            >
              {/* 자료에 있는 해만 낸다 — 없는 해를 고르면 빈 표가 나오고, 그것이
                  자료가 없다는 뜻인지 해가 없다는 뜻인지 구분되지 않는다. */}
              {years.map((year) => (
                <option key={year} value={year}>
                  {year}년
                </option>
              ))}
            </select>
          </div>
        )}

        {/* ── 거르개 둘(2026-11-18). **검색칸처럼 늘 있다** ─────────────────
            년도는 고를 해가 없으면 통째로 빠지지만(바로 위 years.length), 상태는
            자료가 어떻든 고를 수 있는 값 넷이라 가릴 까닭이 없다. 고객사는 줄이
            하나도 없으면 선택지가 빈 목록이 되는데, 그때 아래에 서 있는 것은
            「등록된 내자 정리 항목이 없습니다」 한 줄뿐이라 열어 볼 일이 없다 —
            조건을 붙여 가리면 「어떤 때는 있고 어떤 때는 없는 칸」이 되어 그쪽이
            더 어지럽다(검색칸을 years 로 감싸지 않은 것과 같은 판단).

            🔴 **이름표를 칸 옆에 둔다**(labelPlacement="inline", 2026-11-18 사용자
            결정 — 「전부 옆으로」). 공용 부품의 기본은 칸 **위**이고 그 모양이면 이
            둘만 검색칸보다 한 줄 높아 조작 줄이 들쭉날쭉해진다 — 이 화면은 위가
            쓰고 남은 높이를 표가 받는 구조라 그 한 줄이 그대로 표에서 빠진다.
            🔵 넘기는 자리는 여기뿐이다. 같은 부품을 쓰는 일곱 칸([전체 A/S 현황]
            다섯 · [기타건 현황] 둘)은 이 값을 안 넘겨 예전 모양 그대로다.

            폭을 못 박아 두는 것은 닫힌 칸의 글자가 「전체」에서 「발주 완료」(상태) ·
            「가온전자 외 1개」(고객사)로 바뀔 때마다 칸이 늘었다 줄었다 하면 옆의
            조작들이 함께 밀리기 때문이다.
            이름표가 안으로 들어온 만큼 폭을 키웠다(칸 자체는 예전과 같은 144 ·
            176). **폰에서는 한 치수 작다**(w-40 / w-52 → sm: 에서 w-44 / w-56) —
            좁은 화면에서 「발주 년도」 묶음과 「상태」가 한 줄에 서려면 그만큼이
            필요하고, 줄어드는 것은 닫힌 칸의 글자가 잘리는 폭뿐이다(truncate). */}
        <div className="w-40 shrink-0 sm:w-44">
          <CheckboxFilterDropdown<DomesticOrderStatusFilterValue>
            id="domestic-order-status-filter"
            label="상태"
            labelPlacement="inline"
            // 🔴 **이 칸만 단독 선택이다**(2026-11-19 사용자 결정 — 「[상태]필터를 복수
            //    선택이 아니라 단독선택으로」). 바로 아래 고객사 칸은 **안 넘긴다** =
            //    복수 선택 그대로이고, 이 부품을 쓰는 나머지 일곱 칸도 마찬가지다.
            //    🔵 브라우저 기본 <select> 를 쓰지 않는 것도 사용자가 못박은 것이다
            //    (「자체적으로 만든 드롭다운 형식을 사용해줘」) — 그래서 같은 부품에
            //    고르는 방식 하나를 더한 것이지 칸을 갈아 끼운 것이 아니다.
            selectionMode="single"
            // 🔴 손으로 네 줄 적지 않는다 — 값도 글자도 도메인이 갖고, 보일 차례는
            //    그 상수의 차례다. 적어 두면 상태가 하나 느는 날 여기서만 조용히 빠진다.
            //    🔵 실제로 그날이 왔다(2026-11-19 「발주 완료」 추가) — 이 자리는 한
            //    글자도 안 고쳤고 드롭다운에 네 번째 줄이 그대로 섰다.
            options={DOMESTIC_ORDER_STATUS_FILTER_VALUES.map((value) => ({
              value,
              label: DOMESTIC_ORDER_STATUS_FILTER_LABELS[value],
            }))}
            selected={statusFilters}
            onChange={setStatusFilters}
          />
        </div>

        <div className="w-52 shrink-0 sm:w-56">
          {/* 🔴 선택지를 여기서 만들지 않는다 — **거르기 전의 rows** 에서 뽑은 것을
              그대로 넘긴다(위 customerFilterOptions). 고객사 마스터(customerOptions
              prop)를 쓰면 수정 권한이 없는 분에게 이 칸이 통째로 비어 버린다. 이름이
              수십 줄까지 늘 수 있지만 부품이 목록 높이를 묶고 제 안에서 굴린다
              (CheckboxFilterPanel 의 max-h-60). */}
          <CheckboxFilterDropdown
            id="domestic-order-customer-filter"
            label="고객사"
            labelPlacement="inline"
            options={customerFilterOptions}
            selected={customerFilters}
            onChange={setCustomerFilters}
          />
        </div>

        {/* 거르개를 한 번에 푸는 길. **걸려 있을 때만 선다** — 늘 두면 아무것도
            안 걸린 평상시에 아무 일도 안 하는 단추가 하나 서 있게 된다(검색칸의
            `검색 지우기` 와 같은 판단·같은 모양). 드롭다운을 하나씩 열어 체크를
            풀 수도 있지만, 둘을 걸어 표가 비었을 때 되돌아갈 길이 한 번에 보여야
            한다. 🔵 검색어와 년도는 건드리지 않는다 — 그 둘은 제 자리에 지우는
            길이 따로 있고, 여기서 함께 지우면 「필터 지우기」가 어디까지 지우는지
            눌러 보기 전에는 알 수 없게 된다. */}
        {hasRowFilters && (
          <button
            type="button"
            onClick={() => {
              setStatusFilters([]);
              setCustomerFilters([]);
            }}
            className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            필터 지우기
          </button>
        )}

        {/* 건수 · `행 추가` · 합계. 셋을 한 덩어리로 묶어 **줄의 오른쪽 끝**에
            둔다(ml-auto) — 예전 줄이 justify-between 으로 합계를 오른쪽에 두던
            자리를 그대로 지킨다. 묶지 않고 낱개로 늘어놓으면 좁아졌을 때 셋이
            제각기 다른 줄로 흩어져, 지금 보고 있는 건수와 그 합계가 서로 다른
            줄에 적힌다.

            ml-auto 는 **이 묶음이 놓인 줄에서만** 민다. 넓으면 검색칸과 한 줄에
            서서 오른쪽 끝으로 가고, 좁아 줄이 접히면 제 줄에서 오른쪽에 붙는다
            — 어느 쪽이든 합계가 오른쪽이라는 사실은 변하지 않는다.

            안쪽 gap-y 가 바깥(2)보다 작은 것은 이 셋이 한 덩어리라서다. 덩어리
            안에서 접힐 때는 덩어리 사이보다 좁게 벌어져야 한 묶음으로 읽힌다. */}
        <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
          <p aria-live="polite" className="text-sm text-zinc-600 dark:text-zinc-400">
            {/* 검색 중에는 년도를 앞에 적지 않는다 — 모든 해에서 찾는 중이라
                "2026년 3건"은 사실이 아니다. */}
            {isSearching ? "검색 결과 " : activeYear !== null ? `${activeYear}년 ` : null}
            {visibleRows.length}건
            {visibleRows.length !== rows.length && (
              <span className="ml-1 text-xs text-zinc-500 dark:text-zinc-500">
                (전체 {rows.length}건)
              </span>
            )}
          </p>
          {canEdit && !isFormOpen && (
            <button
              type="button"
              onClick={() => setEditTarget({ kind: "new" })}
              className="rounded-md bg-primary-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-800 dark:bg-primary-50 dark:text-zinc-900 dark:hover:bg-primary-200"
            >
              행 추가
            </button>
          )}
          <p className="text-sm text-zinc-700 dark:text-zinc-300">
            합계 <span className="font-semibold tabular-nums">{total}</span>{" "}
            <span className="text-xs text-zinc-500 dark:text-zinc-400">(부가세미포함)</span>
            {skipped > 0 && (
              <span className="ml-2 text-xs text-red-600 dark:text-red-400">
                금액을 읽을 수 없는 {skipped}건은 합계에서 빠졌습니다
              </span>
            )}
          </p>
        </div>

        {/* ── 안내 줄. **w-full 이라 언제나 제 줄에서 시작한다** ────────────
            "지금 보이는 것이 왜 이런가"를 말하는 참고 문장이라 한 자리에 모았다.
            조작 사이에 끼워 두면 폭에 따라 어떤 때는 고르개 옆에, 어떤 때는 합계
            아래에 붙어 같은 화면이 창 크기마다 달리 읽힌다.

            바깥 상자 안에 있으므로 이 줄과 조작 줄 사이는 gap-y-2(8px)다 —
            예전처럼 바깥 gap-4(16px)로 벌어지지 않는다. 표에 8px 이 더 간다.

            🔵 **지금 여기 서는 것은 둘이다**(2026-11-18 에 납품일 안내를 걷어냈다):
            발행일순 안내 + 끄는 단추, 그리고 「발주일 미정 N건」. 둘 다 안 적을
            때는 이 상자 자체를 그리지 않는다 — w-full 짜리 빈 항목은 제 줄을
            차지하고 위 여백만 남긴다. */}
        {(showAlwaysVisibleNote || showOrderIssuedSortNote) && (
          <div className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1">
            {/* 🔴 발행일순으로 보고 있을 때만 서는 줄(2026-11-18). **지금 무엇으로
                세워 보고 있는지**를 말한다 — 세모를 누른 사실은 머리글의 작은
                삼각형 하나로만 남는데, 22칼럼을 옆으로 밀어 보는 표라 그 머리글이
                화면 밖일 수 있다.

                🔵 **설명은 적지 않는다**(2026-11-18 사용자 요구로 걷어냈다 —
                「고객사 묶음 안에서만 다시 세웠고 …」 한 문장). 세우는 규칙 자체는
                그대로 돌고, 머리글 세모의 title 에도 같은 말이 남아 있다
                (ORDER_ISSUED_SORT_HINT).

                끄는 단추를 같은 줄에 둔다. 세모를 세 번째 누르면 꺼지지만 그것은
                눌러 보기 전에 알 수 없는 규칙이고, 여기서도 머리글이 화면 밖일 수
                있다는 사정은 같다.

                role="status" 로 두어 화면 낭독기에도 전해지게 한다 — 머리글의
                aria-sort 는 그 칸에 닿아야 들린다. */}
            {showOrderIssuedSortNote && (
              <p
                role="status"
                className="flex flex-wrap items-baseline gap-x-2 text-xs text-zinc-600 dark:text-zinc-400"
              >
                <span>
                  발주발행일 {orderIssuedSort === "asc" ? "오름차순" : "내림차순"}으로 보고
                  있습니다
                </span>
                <button
                  type="button"
                  onClick={() => setOrderIssuedSort(null)}
                  className="rounded-md border border-zinc-300 bg-white px-2 py-0.5 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  순번 차례로
                </button>
              </p>
            )}
            {/* 년도로 거르는 중일 때만 하는 말이다 — 검색 중에는 어느 줄도
                년도로 가려지지 않으므로, 그대로 두면 지금 걸려 있지도 않은
                조건을 설명하는 문장이 된다. */}
            {showAlwaysVisibleNote && (
              <p className="text-xs text-amber-800 dark:text-amber-300">
                {NO_ORDER_DATE_LABEL} {alwaysVisibleCount}건은 어느 년도를 골라도 함께
                보입니다.
              </p>
            )}
            {/* 🔵 **납품일 안내는 여기서 걷어냈다**(2026-11-18 사용자 요구). 표 위에
                늘 서 있던 긴 한 문단(DOMESTIC_ORDER_DELIVERED_DATE_NOTE)이다.
                🔴 글자만 사라졌고 **납품일 ↔ 수리 건 출하일 맞추기는 그대로 돈다.**
                같은 글자는 표 머리말(납품일 · 납품자 `<th>` 의 title)과 카드
                이름표 · 편집 폼에 그대로 남아 있다 — 그쪽이 칸에 닿았을 때 뜨는
                설명이라, 늘 서 있던 이 한 줄보다 자리를 안 쓴다. */}
          </div>
        )}
      </div>

      {/* 검색 중에 다른 해의 줄이 말없이 섞여 나오면 년도 고르개가 고장 난
          것으로 읽힌다. 그 한 줄을 여기서 적는다(파일 헤더). role="status" 로
          두어 화면 낭독기에도 같은 사실이 전해지게 한다. */}
      {isSearching && (
        <p
          role="status"
          className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200"
        >
          검색 중에는 발주 년도를 가리지 않고 모든 해에서 찾습니다.
          {activeYear !== null
            ? ` 검색어를 지우면 ${activeYear}년으로 돌아갑니다.`
            : " 검색어를 지우면 원래 목록으로 돌아갑니다."}
        </p>
      )}

      {completionError && (
        <p
          role="status"
          className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        >
          {completionError}
        </p>
      )}

      {/* 🔴 출하 완료가 막혀 **내자 줄까지 그대로**인 경우. 사람이 닫아야 닫히는
          알림이라야 한다 — 읽기 전에 사라지면 "완료된 줄 알고" 넘어간다.
          무엇이 막혔는지(서버가 돌려준 까닭)와 **무엇이 저장되지 않았는지**,
          그리고 다음에 무엇을 해야 하는지를 함께 적는다. */}
      {shipmentBlockedReason !== null && (
        <NoticePopup
          title="완료 처리를 하지 못했습니다"
          lines={[
            "이 줄에 연결된 수리 건을 출하 완료로 넘기지 못했습니다.",
            shipmentBlockedReason,
            "그래서 내자 정리의 완료 처리도 되지 않았습니다. 수리 건 쪽을 먼저 처리한 뒤 [완료 처리]를 다시 눌러 주세요.",
          ]}
          onClose={() => setShipmentBlockedReason(null)}
        />
      )}

      {/* 🔴 **기타건인데 [기타건 최종 출하 승인]이 유효하지 않아** 완료 처리가 막힌
          경우(2026-11-07). 위 상자와 같은 까닭으로 사람이 닫아야 닫히는 알림이다 —
          읽기 전에 사라지면 "완료된 줄 알고" 넘어간다.

          🔵 가운뎃줄(서버가 준 까닭)에 **지금 어느 상태라서 막혔고 어디로 가야
          하는지**가 이미 들어 있다. 그래서 여기서 다음 행동을 또 적지 않는다 — 두
          곳에 적으면 상태마다 달라야 하는 안내가 한 문장으로 굳는다. */}
      {approvalBlockedReason !== null && (
        <NoticePopup
          title="완료 처리를 하지 못했습니다"
          lines={[approvalBlockedReason, "그래서 내자 정리의 완료 처리도 되지 않았습니다."]}
          onClose={() => setApprovalBlockedReason(null)}
        />
      )}

      {/* 🔴 되돌리기가 막혀 **내자 줄까지 그대로**인 경우(2026-10-18). 위
          완료 처리 쪽과 같은 길을 그대로 타되 글만 해제 상황으로 바꾼다 —
          여기서도 "내자 줄도 안 풀렸다"를 함께 전해야 한다. */}
      {revertBlockedReason !== null && (
        <NoticePopup
          title="완료 해제를 하지 못했습니다"
          lines={[
            "이 줄에 연결된 수리 건의 출하 완료를 되돌리지 못했습니다.",
            revertBlockedReason,
            "그래서 내자 정리의 완료 표시도 그대로입니다. 수리 건 쪽을 먼저 확인한 뒤 [완료 해제]를 다시 눌러 주세요.",
          ]}
          onClose={() => setRevertBlockedReason(null)}
        />
      )}

      {/* 🔴 이 줄은 저장됐는데 **수리 건의 칸이 그대로**인 경우. 위 둘과 달리 **이 줄의
          저장은 성공했다** — 그래서 서버가 준 글이 "…은 저장했습니다"로 시작하고, 이
          상자는 못 따라간 까닭과 어디서 맞춰야 하는지를 전한다. 0.5초 저장 팝업으로는
          전할 수 없는 글이다.

          🔴 **묶이는 칸이 둘이다**(2026-10-30 납기요청일 ↔ 고객 요청 납기일,
          2026-11-08 납품일 ↔ 실제 출하일). 한 저장이 둘 다 못 맞출 수 있어 글도 둘이
          올라오므로(domestic-order-link-notices.ts), 제목에 어느 칸인지를 박지 않는다 —
          박으면 나머지 하나가 **제목이 가리키지 않는 글**로 상자 안에 섞인다.
          어느 칸이 안 바뀌었는지는 서버가 준 문장이 저마다 말한다. */}
      {requestedDueDateNotLinked !== null && (
        <NoticePopup
          title="수리 건의 날짜는 바뀌지 않았습니다"
          lines={requestedDueDateNotLinked.split("\n\n")}
          onClose={() => setRequestedDueDateNotLinked(null)}
        />
      )}

      {/* 🔴 한 번의 클릭으로 완료 해제가 되지 않게 하는 확인 창. 표 칸이 아니라
          여기서 그린다 — 칸 안에서 태어나면 칸의 정렬 CSS 를 물려받는다(위
          NoticePopup 과 같은 자리·같은 까닭). */}
      <DomesticOrderCompletionReleaseDialog
        isOpen={releaseTarget !== null}
        intakeNumber={releaseTarget?.displayIntakeNumber ?? null}
        hasLinkedRepairCase={releaseTarget?.repairCaseId != null}
        isSubmitting={isReleasing}
        onConfirm={releaseCompletion}
        onCancel={() => {
          if (!isReleasing) setReleaseTarget(null);
        }}
      />

      {rows.length === 0 ? (
        <div className="rounded-lg border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
          등록된 내자 정리 항목이 없습니다.
        </div>
      ) : isSearching && visibleRows.length === 0 ? (
        // 아무것도 안 걸렸다는 사실을 말해 준다. 머리말만 남은 빈 표를 두면
        // 자료가 없는 것인지 화면이 덜 그려진 것인지 구분할 길이 없다.
        // 위의 "등록된 …이 없습니다"와 같은 말투를 쓴다 — 같은 자리에 나오는
        // 두 문장이 서로 다른 투로 적히면 다른 화면처럼 읽힌다.
        <div
          role="status"
          className="rounded-lg border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
        >
          검색어에 맞는 내자 정리 항목이 없습니다. 검색어를 지우면 전체 {rows.length}건이 다시
          보입니다.
          {/* 🔴 거르개가 **함께** 걸려 있으면 그 사실도 말해야 한다(2026-11-18). 이
              한마디가 없으면 검색어만 지워 보고 "역시 없네"로 끝낸다 — 상태·고객사는
              검색 중에도 그대로 걸려 있다. */}
          {hasRowFilters && " 상태·고객사 필터도 함께 걸려 있습니다 — [필터 지우기]로 그쪽도 풀 수 있습니다."}
        </div>
      ) : visibleRows.length === 0 ? (
        // 🔴 거르개 때문에 한 줄도 안 남았다(2026-11-18). 위 검색 쪽과 **가르는**
        // 까닭은 되돌아가는 길이 다르기 때문이다 — 저쪽은 검색어를 지우는 것이고
        // 여기는 체크를 푸는 것이다. 한 문장으로 합치면 지금 무엇이 걸려 있는지
        // 모르는 채로 엉뚱한 곳을 지우게 된다. 말투는 위 두 문장과 맞춘다.
        <div
          role="status"
          className="rounded-lg border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
        >
          지금 걸린 조건에 맞는 내자 정리 항목이 없습니다.
          {/* 🔵 걸려 있는 것이 거르개일 때만 그 단추를 가리킨다. 년도만으로는 이
              자리에 올 수 없지만(고를 수 있는 해는 자료에 있는 해뿐이고 발주일 없는
              줄은 어느 해에서도 남는다), 「언제나 거르개 탓」이라고 적어 두면 그
              전제가 깨지는 날 화면이 거짓말을 한다. */}
          {hasRowFilters && " 위의 [필터 지우기]를 누르면 상태 · 고객사 조건이 풀립니다."}
        </div>
      ) : (
        <ResponsiveList
          listId="domestic-orders"
          // 년도를 바꾸면 줄 수가, 완료 버튼이 붙고 떨어지면 순번 칸의 폭이
          // 달라진다 — 표가 지금 폭에 들어가는지 다시 재야 하는 조건들이다.
          // 🔴 `canEditCompleted` 도 같은 까닭으로 들어간다(2026-11-19) — 이 값이
          //    거짓이면 완료된 줄의 [수정]·[완료 해제]가 빠지고 「읽기 전용」 넉 자가
          //    대신 서서 **순번 칸의 폭이 달라진다.**
          measureKey={[visibleRows.length, groups.length, canEdit, canEditCompleted]}
          // 목록이 위 요소들이 쓰고 **남은 높이**를 받고, 표 껍데기가 그 안에서
          // 굴러가게 한다 — 아래 <thead> 의 sticky top-0 이 붙을 자리를 만드는
          // 유일한 장치다(파일 헤더 '열 제목은 화면에 붙어 있다'). 남는 높이를
          // 셀 수 있는 것은 맨 바깥 상자의 h-full 덕이므로 **둘은 한 짝이고,
          // 한쪽만 있으면 페이지가 다시 굴러간다.** 이 서비스에서 이것을 켠
          // 목록은 여기 하나뿐이다.
          stickyHeader
          table={
            <table className="w-full border-collapse text-sm">
              {/* z-10 은 머리글이 지나가는 줄 **위**에 그려지게 한다. 배경은
                  아래 <tr> 이 이미 갖고 있어(bg-white dark:bg-zinc-900) 밝은
                  화면·어두운 화면 모두 글자가 겹쳐 보이지 않는다. */}
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-zinc-200 bg-white text-left text-xs font-semibold whitespace-nowrap text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                  <th className="px-3 py-2">순번</th>
                  <th className="px-3 py-2">고객사</th>
                  <th className="px-3 py-2">발주서번호</th>
                  <th className="px-3 py-2">PJT</th>
                  {/* 🔴 22칼럼 가운데 **이 칸 하나만 눌러서 세우는 칸**이다
                      (2026-11-18 사용자 요구 — 「발주 발행일 옆에 작은 세모」).
                      누를 때마다 꺼짐 → 오름 → 내림 → 꺼짐으로 돈다. 세 번째
                      칸(꺼짐)이 왜 이 화면에만 있는지는 도메인의
                      nextDomesticOrderOrderIssuedSort 주석에 있다.

                      🔵 **꺼져 있을 때도 세모를 그린다.** 안 그리면 이 칸이 눌러지는
                      칸이라는 사실을 알 길이 없다 — 옆의 스물한 칸은 그냥 글자다.
                      대신 연하게 둔다. 🔴 **켜졌다는 사실을 이 색으로 알리지
                      않는다**: 색만으로 가르면 모니터에 따라 안 보이고, 22칼럼을
                      옆으로 밀어 보는 표라 이 머리글 자체가 화면 밖일 수 있다.
                      켜짐은 **표 위의 한 줄**이 말한다(showOrderIssuedSortNote).

                      aria-sort 는 단추가 아니라 `<th>` 에 붙는다 — 정렬은 칸의
                      성질이다. 읽어 주는 프로그램이 이 칸에 닿을 때 함께 말해 준다. */}
                  <th
                    className="px-3 py-2"
                    aria-sort={
                      orderIssuedSort === "asc"
                        ? "ascending"
                        : orderIssuedSort === "desc"
                          ? "descending"
                          : "none"
                    }
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setOrderIssuedSort(nextDomesticOrderOrderIssuedSort(orderIssuedSort))
                      }
                      title={ORDER_ISSUED_SORT_HINT}
                      className="flex items-center gap-1 whitespace-nowrap hover:text-zinc-900 dark:hover:text-zinc-50"
                    >
                      발주발행일
                      <span
                        aria-hidden="true"
                        className={`text-[10px] ${
                          orderIssuedSort === null ? "text-zinc-300 dark:text-zinc-600" : ""
                        }`}
                      >
                        {orderIssuedSort === "desc" ? "▼" : "▲"}
                      </span>
                    </button>
                  </th>
                  {/* 이 칸에도 머리말 설명이 붙는다 — 비어 있는 줄에는 연결된
                      수리 건의 고객 요청 납기일이 대신 보이고, 그 값에는 꼬리표가
                      붙는다는 사실을 칸에 닿았을 때 알 수 있어야 한다. 카드
                      이름표도 **같은 글자**를 title 로 받는다(CARD_FIELD_GROUPS
                      의 hint) — 납품일 칸이 쓰는 것과 같은 나눔이다. */}
                  <th className="px-3 py-2" title={DOMESTIC_ORDER_DUE_DATE_LINK_NOTE}>
                    납기요청일
                  </th>
                  <th className="px-3 py-2">인수번호</th>
                  <th className="px-3 py-2">형식</th>
                  <th className="px-3 py-2">L/N</th>
                  <th className="px-3 py-2">S/N</th>
                  <th className="px-3 py-2">고장내역</th>
                  <th className="px-3 py-2">견적발행일</th>
                  <th className="px-3 py-2">견적서번호</th>
                  <th className="px-3 py-2">현황</th>
                  {/* 🔴 이 두 칸에 머리말 설명이 붙는다 — 값이 **납기요청일 줄마다
                      하나**라는 것과, 아무 줄에도 안 적힌 건은 수리 건의 출하일을
                      빌려 그린다는 것(그래서 빈칸이 될 수 있다는 것)을 칸에 닿았을
                      때 알 수 있어야 한다. 🔴 표 위에 같은 글자를 늘 적어 두던 줄은
                      2026-11-18 에 걷어냈으므로, **그 설명이 남은 자리가 여기와
                      카드 이름표 · 편집 폼뿐이다.** 두 칸이 **같은 글자**를 쓰는
                      것은 같은 행의 두 값이기 때문이다. */}
                  <th className="px-3 py-2" title={DOMESTIC_ORDER_DELIVERED_DATE_NOTE}>
                    납품일
                  </th>
                  <th className="px-3 py-2" title={DOMESTIC_ORDER_DELIVERED_DATE_NOTE}>
                    납품자
                  </th>
                  <th className="px-3 py-2">세금계산서발행일</th>
                  <th className="px-3 py-2 text-right">금액(VAT별도)</th>
                  <th className="px-3 py-2">입금완료 여부</th>
                  <th className="px-3 py-2">일본 송금</th>
                  <th className="px-3 py-2">이력</th>
                  <th className="px-3 py-2">기타</th>
                </tr>
              </thead>
              {/* 고객사마다 <tbody> 를 하나씩 둔다. 한 표 안에 tbody 가 여럿인
                  것은 표준 그대로이고, 소제목 줄이 그 묶음에 속한다는 사실이
                  구조로 드러난다. */}
              {groups.map((group) => {
                // 묶음의 색은 그 묶음에 든 줄의 색이다 — 고객사 이름으로 묶었고
                // 이름은 고객사마다 유일하므로, 한 묶음의 줄들은 같은 색이다.
                // 소제목과 줄이 같은 색이라야 한 덩어리로 읽힌다(파일 헤더).
                const groupColorClass = customerRowColorClass(group.rows[0]?.customerRowColor);
                // 직접 고른 색이면 위 클래스가 읽을 색을 CSS 변수로 곁들인다.
                // 팔레트 색·없음이면 undefined 라 아무것도 붙지 않는다.
                const groupColorStyle = customerRowColorStyle(group.rows[0]?.customerRowColor);
                return (
                <tbody key={group.customerName ?? "__unassigned__"}>
                  {/* 색이 있으면 기본 회색 소제목 배경을 **대신한다.** 두 배경
                      클래스를 함께 두면 어느 쪽이 이길지는 클래스 이름의 순서가
                      아니라 만들어진 CSS 의 순서가 정하므로, 겹쳐 쓰지 않는다. */}
                  <tr
                    className={`border-y border-zinc-200 dark:border-zinc-800 ${
                      groupColorClass === ""
                        ? "bg-zinc-50 dark:bg-zinc-800/60"
                        : groupColorClass
                    }`}
                    style={groupColorStyle}
                  >
                    <th
                      colSpan={TABLE_COLUMN_COUNT}
                      // 이 머리글은 뒤따르는 줄 묶음 전체에 걸린다 — colgroup 이
                      // 아니라 rowgroup 이다. 화면 낭독기가 각 줄을 읽을 때
                      // 어느 고객사의 줄인지 함께 말해 준다.
                      scope="rowgroup"
                      className="px-3 py-1.5 text-left text-xs font-semibold whitespace-nowrap text-zinc-700 dark:text-zinc-200"
                    >
                      {/* 22칼럼짜리 표라 옆으로 밀어 보는 일이 많다. 소제목만
                          왼쪽에 붙여 두면 어느 고객사의 줄을 보고 있는지
                          스크롤 중에도 놓치지 않는다. */}
                      <span className="sticky left-0 inline-flex items-baseline gap-2">
                        {group.label}
                        <span className="font-normal text-zinc-500 dark:text-zinc-400">
                          {group.rows.length}건
                        </span>
                      </span>
                    </th>
                  </tr>
                  {group.rows.map((row) => {
                    const completed = isDomesticOrderCompleted(row);
                    /**
                     * 🔴 **이 줄에서 고치는 길을 그릴 것인가**(2026-11-19). 아래
                     * `canEdit` 자리를 전부 이것으로 바꾼 것이 그 조각이다 —
                     * **완료된 줄에서만** 「완료 시 수정」을 함께 묻고, 완료 안 된
                     * 줄에서는 `canEdit` 과 똑같은 답이라 한 픽셀도 안 바뀐다.
                     *
                     * 🔵 **[완료 처리]·[완료 해제]는 이 값으로 가르지 않는다** —
                     * 그 부품이 단추마다 따로 판정한다(CompletionToggle 머리말).
                     * 여기서 함께 감추면 완료된 줄의 승인 배지까지 사라진다.
                     * 🔵 **카드 쪽에도 같은 줄이 있다**(아래) — 한쪽만 고치면 좁은
                     * 화면에서만 단추가 남는다.
                     */
                    const rowCanEdit = canEditDomesticOrderWhenCompleted(row, editAccess);
                    // 완료가 아닌 줄에만 고객사 색이 붙는다 — 아래 세 갈래의
                    // 순서가 곧 "완료 회색이 이긴다"는 규칙이다(파일 헤더).
                    const rowColorClass = customerRowColorInteractiveClass(row.customerRowColor);
                    const rowColorStyle = customerRowColorStyle(row.customerRowColor);
                    return (
                      <tr
                        key={row.id}
                        // 🔴 **줄 아무 데나 눌러도 `줄 수정` 이 열리던 것을 걷었다**
                        // (2026-11-06 사용자 결정: 「줄을 클릭했을때 [줄 수정]창이 뜨는
                        // 기능을 없애줘. [줄 수정]은 [수정] 버튼을 눌렀을 때만」).
                        //
                        // 여는 길은 순번 칸의 진짜 <button> 하나다(EditRowButton) —
                        // 그것은 원래부터 있었고(키보드로 닿을 수 있는 유일한 길이라
                        // 두었다), 이제 **유일한** 길이 됐다. 완료 버튼도 같은 칸이다.
                        //
                        // 🔵 이 줄에는 이제 누르기 동작이 없다. 그래서 `cursor-pointer`
                        // 도 함께 뗐다 — 손 모양만 남으면 「눌러도 아무 일이 없는 줄」이
                        // 되고, 그것은 고장으로 읽힌다.
                        className={`border-b border-zinc-100 whitespace-nowrap last:border-0 dark:border-zinc-800 ${
                          // 완료된 줄은 회색이지만 **글자를 흐리게 하지 않는다** —
                          // 흐리게 하면 다룰 수 없는 줄로 읽힌다. hover 색도 그대로
                          // 둔다: 줄을 눌러 여는 길은 없어졌지만, 22칼럼을 옆으로
                          // 밀어 보는 표라 **지금 어느 줄을 보고 있는지** 짚어 주는
                          // 일은 여전히 필요하다.
                          completed
                            ? "bg-zinc-200 hover:bg-zinc-300 dark:bg-zinc-800 dark:hover:bg-zinc-700"
                            : rowColorClass === ""
                              ? "hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
                              : rowColorClass
                        }`}
                        // 완료된 줄은 고객사 색 클래스를 받지 않으므로 변수도 싣지 않는다.
                        style={completed ? undefined : rowColorStyle}
                      >
                        <td className="px-3 py-2">
                          <span className="flex items-center gap-2">
                            <span className="tabular-nums">{dash(row.displayOrder)}</span>
                            {completed && <DomesticOrderCompletedBadge placeKey="domesticOrderList" />}
                            {/* 🔴 읽기 전용이 된 까닭을 **단추가 있던 자리**에 적는다
                                (2026-11-19) — 그 부품 머리말에 전문이 있다. */}
                            {showDomesticOrderCompletedReadOnlyNote(row, editAccess) && (
                              <CompletedReadOnlyNote />
                            )}
                            {rowCanEdit && <EditRowButton row={row} onOpen={openRow} />}
                            {canEdit && (
                              <CompletionToggle
                                row={row}
                                access={editAccess}
                                approvedRowOrders={approvedUnitsOf(row.id)}
                                onError={setCompletionError}
                                onBlocked={setShipmentBlockedReason}
                                onApprovalBlocked={setApprovalBlockedReason}
                                onRequestRelease={setReleaseTarget}
                              />
                            )}
                          </span>
                        </td>
                        <td className="px-3 py-2">{dash(row.customerName)}</td>
                        {/* 여기부터 열두 칸(발주서번호 · PJT · 발주발행일 ·
                            고장내역 · 견적발행일 · 견적서번호 · 현황 · 납품자 ·
                            세금계산서발행일 · 일본 송금 · 이력 · 기타)은 **칸을
                            눌러 그 자리에서** 고친다(파일 헤더).
                            못 고치는 사람에게는 누를 것이 아예 없어야 하므로,
                            버튼을 그려 놓고 막지 않고 글자만 그린다 — 보이는
                            글자는 양쪽이 똑같다.

                            🔴 **2026-11-19 부터 그 판정이 줄마다 다르다**
                            (`canEdit` → `rowCanEdit`). 완료된 줄에서는 「완료 시
                            수정」이 있어야 눌리고, 없으면 위와 **똑같은 방식**으로
                            글자만 그린다 — 보이는 값은 한 글자도 안 줄어든다.

                            wrapping 은 그 칸이 지금 쓰고 있는 것을 그대로
                            넘긴다: 한 줄짜리 값과 날짜는 nowrap(`<tr>` 이 이미
                            그렇다), 현황·이력·기타는
                            whitespace-pre(noteCellContentClass 와 같은 값).
                            날짜 셋은 numeric 도 함께 넘긴다(`<td>` 의
                            tabular-nums 가 버튼 안까지 안 내려온다). 눌러서 고칠
                            수 있게 되었다는 이유로 표의 생김새가 바뀌면 안 된다. */}
                        <td className="px-3 py-2">
                          {rowCanEdit ? (
                            <DomesticOrderTextCell
                              row={row}
                              field="purchaseOrderNumber"
                              displayText={dash(row.purchaseOrderNumber)}
                              wrapping="whitespace-nowrap"
                            />
                          ) : (
                            dash(row.purchaseOrderNumber)
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {rowCanEdit ? (
                            <DomesticOrderTextCell
                              row={row}
                              field="projectName"
                              displayText={dash(row.projectName)}
                              wrapping="whitespace-nowrap"
                            />
                          ) : (
                            dash(row.projectName)
                          )}
                        </td>
                        {/* 발주일이 없는 줄은 "-" 대신 이유를 적는다 — 이 줄이
                            년도와 상관없이 늘 보이는 근거가 이 칸이다
                            (OrderIssuedDateContent).

                            ⚠️ 날짜 칸 셋은 numeric 을 함께 넘긴다. `<td>` 의
                            tabular-nums 는 버튼 안까지 안 내려오므로
                            (inline-edit-cell-button.ts), 넘기지 않으면 고칠 수
                            있는 사람의 화면에서만 날짜 자릿수가 어긋난다.

                            ⚠️ 이 칸을 고치면 **그 줄이 지금 고른 년도에서 사라질
                            수 있다.** 그 사실은 편집칸 아래 두 줄이 미리 말해
                            준다(도메인의 domesticOrderInlineEditYearNotice). */}
                        <td className="px-3 py-2 tabular-nums">
                          {rowCanEdit ? (
                            <DomesticOrderTextCell
                              row={row}
                              field="orderIssuedDate"
                              displayText={<OrderIssuedDateContent row={row} />}
                              wrapping="whitespace-nowrap"
                              numeric="tabular-nums"
                            />
                          ) : (
                            <OrderIssuedDateContent row={row} />
                          )}
                        </td>
                        {/* 날짜가 여럿이면 한 줄에 하나씩 전부 — 칼럼은 늘리지
                            않고 줄 높이만 늘어난다(DueDateCellContent).

                            고칠 수 있으면 그 줄들 자체가 버튼이고, 누르면 이
                            자리에 **날짜 목록 편집**이 열린다
                            (DomesticOrderDueDatesCell). 칸이 넓어지는 것은
                            편집하는 동안뿐이다. numeric 은 날짜 칸 셋과 같은
                            이유로 넘긴다(`<td>` 의 tabular-nums 가 버튼 안까지 안
                            내려온다). */}
                        <td className="px-3 py-2 tabular-nums">
                          {rowCanEdit ? (
                            <DomesticOrderDueDatesCell
                              row={row}
                              displayText={<DueDateCellContent row={row} />}
                              wrapping="whitespace-nowrap"
                              numeric="tabular-nums"
                              onRequestedDueDateNotLinked={setRequestedDueDateNotLinked}
                            />
                          ) : (
                            <DueDateCellContent row={row} />
                          )}
                          {/* 🔴 [납기일 확정]은 위 칸 **밖**이다(2026-11-25) — 고칠 수
                              있는 사람에게는 그 칸 자체가 `<button>` 이라 안에 단추를
                              넣으면 HTML 이 깨진다. 같은 `<td>` 안, 날짜 줄들 바로
                              아래가 사용자가 짚은 「납기 요청일 옆」이다.
                              🔵 못 고치는 세션에도 그린다 — 단추는 안 서고 「확정됨」
                              표만 남는다(그 부품 머리말의 그 선). */}
                          <DueDateRowConfirmToggles
                            row={row}
                            access={editAccess}
                            onError={setCompletionError}
                            onLinkNotice={setRequestedDueDateNotLinked}
                          />
                        </td>
                        {/* 연결이 없는 줄은 시트에 적혀 있던 글자를 그대로 보여 준다
                            (queries 의 displayIntakeNumber). 빈 줄로 두면 이어 붙일
                            단서가 화면에서 사라진다. */}
                        <td className="px-3 py-2 font-medium text-zinc-900 dark:text-zinc-50">
                          <IntakeNumberLink row={row} />
                        </td>
                        {/* 🔴 수리 건이 **안 붙은** 줄에서는 이 칸이 「기타건 상세」로
                            가는 링크다(2026-11-06 사용자 요구). 붙은 줄에서는 글자
                            그대로 — 그 줄은 바로 왼쪽 인수번호가 이미 수리 건으로
                            가는 링크라, 한 줄에 서로 다른 곳으로 가는 링크를 둘 두지
                            않는다. 가르는 일은 ModelNameLink 가 도메인에 묻는다.
                            🔵 **눌러 고치는 칸이 아니다** — 이 조각에서 편집을 더하지
                            않았다(옆 고장내역에는 있다). */}
                        <td className="px-3 py-2">
                          <ModelNameLink row={row} />
                        </td>
                        <td className="px-3 py-2">{dash(row.lotNumber)}</td>
                        <td className="px-3 py-2">{dash(row.serialNumber)}</td>
                        {/* ⚠️ 보여 주는 것은 **계산된 값**(reportedSymptom),
                            고쳐 보내는 것은 **원본 칸**(faultDescriptionText)
                            이다 — 열두 칸 중 둘이 다른 칸은 여기 하나뿐이고,
                            그 어긋남은 편집칸 아래 한 줄이 설명한다
                            (DomesticOrderTextCell 의 FaultDescriptionHint).
                            wrapping 이 nowrap 인 것은 이 칸의 표시 규칙이 아직
                            줄바꿈을 살리지 않기 때문이다(noteCellContentClass
                            의 '고장내역은 아직 켜지 않았다') — 지금 보이는
                            그대로다. */}
                        <td className="px-3 py-2">
                          {rowCanEdit ? (
                            <DomesticOrderTextCell
                              row={row}
                              field="faultDescriptionText"
                              displayText={dash(row.reportedSymptom)}
                              wrapping="whitespace-nowrap"
                            />
                          ) : (
                            dash(row.reportedSymptom)
                          )}
                        </td>
                        {/* 견적발행일 — 발주발행일과 달리 **년도 거르기와 아무
                            상관이 없다.** 고쳐도 줄이 사라지지 않으므로 그
                            안내도 붙지 않는다(도메인이 칸별로 정한다).
                            ⚠️ 이 칸과 다음 견적서번호 · 뒤의 금액은 **그리는
                            값**(display* — 연결된 견적서가 이긴다)과 **편집칸을
                            채우고 저장되는 원본 칸**(field)이 다르다(queries 의
                            mapDomesticOrderRow 머리말). 연결된 줄의 두 칸은
                            눌러도 열리지 않는다(domesticOrderInlineEditQuoteLock). */}
                        <td className="px-3 py-2 tabular-nums">
                          {rowCanEdit ? (
                            /* 🔵 기타건은 견적서가 여럿이라 **줄 목록을 통째로** 고친다
                               (2026-12-03) — 칸 하나짜리 DomesticOrderTextCell 로는 첫
                               줄밖에 못 고친다. 🔵 연결된 줄은 그 줄의 입력칸만 잠긴다
                               (전에는 이 칸이 아예 안 열렸다 — 그러면 같은 줄의 다른
                               견적서도 함께 못 고친다). */
                            <DomesticOrderQuoteLinesCell
                              row={row}
                              displayText={<QuoteLinesCellContent row={row} pick="quoteIssuedDate" />}
                              wrapping="whitespace-nowrap"
                              numeric="tabular-nums"
                            />
                          ) : (
                            <QuoteLinesCellContent row={row} pick="quoteIssuedDate" />
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {rowCanEdit ? (
                            /* 🔵 위 견적발행일 칸과 **같은 부품**이다 — 두 칸이 같은
                               줄 목록을 고치므로 어느 쪽을 눌러도 같은 편집이 열린다. */
                            <DomesticOrderQuoteLinesCell
                              row={row}
                              displayText={<QuoteLinesCellContent row={row} pick="quoteNumber" />}
                              wrapping="whitespace-nowrap"
                            />
                          ) : (
                            <QuoteLinesCellContent row={row} pick="quoteNumber" />
                          )}
                        </td>
                        {/* 사람이 줄바꿈을 섞어 적는 칸 — 적은 그대로 여러 줄로
                            그린다(noteCellContentClass). 고칠 수 있으면 그 글자
                            자체가 버튼이고, 버튼이 같은 값을 자기 것으로 다시
                            선언한다(상속을 믿지 않는 이유는 그 파일 주석). */}
                        <td className="px-3 py-2">
                          {rowCanEdit ? (
                            <DomesticOrderTextCell
                              row={row}
                              field="progressNote"
                              displayText={dash(row.progressNote)}
                              wrapping={noteCellContentClass}
                            />
                          ) : (
                            <div className={noteCellContentClass}>{dash(row.progressNote)}</div>
                          )}
                        </td>
                        {/* 🔴 납품일·납품자는 **납기요청일 행마다 하나씩**이다
                            (2026-11-08 — 파일 헤더의 그 묶음). 날짜가 여럿이어도
                            칼럼은 22개 그대로이고 그 줄의 높이만 늘어난다(줄은
                            부품이 block 짜리 <span> 으로 나눈다).

                            누르면 **두 칸 다 같은 편집칸**이 열린다 — 같은 행의 두
                            값이라, 따로 열면 한쪽을 저장하는 동안 다른 쪽이 낡은
                            값을 들고 있게 된다. numeric 은 날짜 칸 셋과 같은
                            이유로 넘긴다(`<td>` 의 tabular-nums 가 버튼 안까지
                            안 내려온다). */}
                        <td className="px-3 py-2 tabular-nums">
                          {rowCanEdit ? (
                            <DomesticOrderDeliveriesCell
                              row={row}
                              displayText={<DeliveredDateCellContent row={row} />}
                              wrapping="whitespace-nowrap"
                              numeric="tabular-nums"
                              onLinkNotice={setRequestedDueDateNotLinked}
                            />
                          ) : (
                            <DeliveredDateCellContent row={row} />
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {rowCanEdit ? (
                            <DomesticOrderDeliveriesCell
                              row={row}
                              displayText={<DeliveredByCellContent row={row} />}
                              wrapping="whitespace-nowrap"
                              onLinkNotice={setRequestedDueDateNotLinked}
                            />
                          ) : (
                            <DeliveredByCellContent row={row} />
                          )}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {rowCanEdit ? (
                            <DomesticOrderTextCell
                              row={row}
                              field="taxInvoiceDate"
                              displayText={dash(row.taxInvoiceDate)}
                              wrapping="whitespace-nowrap"
                              numeric="tabular-nums"
                            />
                          ) : (
                            dash(row.taxInvoiceDate)
                          )}
                        </td>
                        {/* 금액 — 연결된 견적서가 이긴 값을 그린다(위 견적발행일 주석). */}
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatAmount(row.displayAmountExcludingVat)}
                        </td>
                        <td className="px-3 py-2">{paymentLabel(row.paymentCompleted)}</td>
                        <td className="px-3 py-2">
                          {rowCanEdit ? (
                            <DomesticOrderTextCell
                              row={row}
                              field="japanRemittanceNote"
                              displayText={dash(row.japanRemittanceNote)}
                              wrapping="whitespace-nowrap"
                            />
                          ) : (
                            dash(row.japanRemittanceNote)
                          )}
                        </td>
                        {/* 현황과 같은 칸이다 — 사람이 친 줄바꿈만 살리고,
                            폭이 모자라도 접지 않는다. */}
                        <td className="px-3 py-2">
                          {rowCanEdit ? (
                            <DomesticOrderTextCell
                              row={row}
                              field="historyNote"
                              displayText={dash(row.historyNote)}
                              wrapping={noteCellContentClass}
                            />
                          ) : (
                            <div className={noteCellContentClass}>{dash(row.historyNote)}</div>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {rowCanEdit ? (
                            <DomesticOrderTextCell
                              row={row}
                              field="etcNote"
                              displayText={dash(row.etcNote)}
                              wrapping={noteCellContentClass}
                            />
                          ) : (
                            <div className={noteCellContentClass}>{dash(row.etcNote)}</div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                );
              })}
            </table>
          }
          cards={
            // 카드에서도 같은 묶음이 보여야 한다 — 표에서 보던 것과 다른 순서로
            // 읽히면 좁은 화면으로 옮긴 순간 다른 자료처럼 보인다.
            <div className="flex flex-col gap-5">
              {groups.map((group) => {
                // 표와 같은 규칙이다 — 좁은 화면이라고 색이 달라지면 같은 자료가
                // 다른 화면처럼 읽힌다(파일 헤더).
                const groupColorClass = customerRowColorClass(group.rows[0]?.customerRowColor);
                const groupColorStyle = customerRowColorStyle(group.rows[0]?.customerRowColor);
                return (
                <section key={group.customerName ?? "__unassigned__"} className="flex flex-col gap-2">
                  {/* 카드 보기의 소제목에는 원래 배경이 없다. 색이 있을 때만
                      배경을 주므로, 색을 안 쓰는 고객사의 화면은 이 변경 전과
                      완전히 같다. */}
                  <h2
                    className={`flex items-baseline gap-2 text-sm font-semibold text-zinc-800 dark:text-zinc-100 ${
                      groupColorClass === "" ? "" : `rounded-md px-2 py-1 ${groupColorClass}`
                    }`}
                    style={groupColorStyle}
                  >
                    {group.label}
                    <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">
                      {group.rows.length}건
                    </span>
                  </h2>
                  <div className={LIST_CARD_GRID}>
                    {group.rows.map((row) => {
                      const completed = isDomesticOrderCompleted(row);
                      /**
                       * 🔴 **표의 줄과 같은 판정이다**(2026-11-19) — 같은 도메인 함수를
                       * 같은 재료로 부른다. 🔴 한쪽만 고치면 **좁은 화면에서만 단추가
                       * 남는다**(이 저장소에서 반복된 함정이고, 그래서 시험이 표와 카드를
                       * 각각 잰다). 까닭의 전문은 표 쪽 같은 줄에 있다.
                       */
                      const rowCanEdit = canEditDomesticOrderWhenCompleted(row, editAccess);
                      // 표의 줄과 같은 세 갈래 — 완료 회색이 고객사 색을 이긴다.
                      // 카드에는 원래 hover 색이 없으므로 배경만 칠한다.
                      const rowColorClass = customerRowColorClass(row.customerRowColor);
                      const rowColorStyle = customerRowColorStyle(row.customerRowColor);
                      return (
                        <div
                          key={row.id}
                          // 🔴 표의 줄과 **같이** 걷었다(2026-11-06) — 카드를 아무 데나
                          // 눌러도 `줄 수정` 이 열리던 동작이다. 좁은 화면이라고 조작이
                          // 달라지면 같은 자료가 다른 화면처럼 읽힌다(아래 원칙 그대로).
                          // `cursor-pointer` 도 함께 뗐다: 누를 것이 없는데 손 모양만
                          // 남으면 고장으로 읽힌다.
                          className={`flex flex-col gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800 ${
                            completed
                              ? "bg-zinc-200 dark:bg-zinc-800"
                              : rowColorClass === ""
                                ? "bg-white dark:bg-zinc-900"
                                : rowColorClass
                          }`}
                          style={completed ? undefined : rowColorStyle}
                        >
                          {/* 표와 같은 원칙이다 — 인수번호는 수리 건으로 가는
                              링크, 폼을 여는 것은 순번 옆의 수정 버튼. 좁은
                              화면이라고 조작이 달라지면 같은 자료가 다른
                              화면처럼 읽힌다. */}
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="font-semibold text-zinc-900 dark:text-zinc-50">
                              <IntakeNumberLink row={row} />
                            </span>
                            <span className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                              순번 {dash(row.displayOrder)}
                              {completed && <DomesticOrderCompletedBadge placeKey="domesticOrderList" />}
                              {/* 🔴 표와 **같은 자리·같은 글자**다(2026-11-19) — 좁은
                                  화면에서만 까닭이 안 적히면 폰으로 보는 사람에게는
                                  단추가 그냥 사라진 것이 된다. */}
                              {showDomesticOrderCompletedReadOnlyNote(row, editAccess) && (
                                <CompletedReadOnlyNote />
                              )}
                              {rowCanEdit && <EditRowButton row={row} onOpen={openRow} />}
                              {canEdit && (
                                <CompletionToggle
                                  row={row}
                                  access={editAccess}
                                  approvedRowOrders={approvedUnitsOf(row.id)}
                                  onError={setCompletionError}
                                  onBlocked={setShipmentBlockedReason}
                                  onApprovalBlocked={setApprovalBlockedReason}
                                  onRequestRelease={setReleaseTarget}
                                />
                              )}
                            </span>
                          </div>
                          <p className="text-sm text-zinc-700 dark:text-zinc-300">
                            {dash(row.customerName)}
                          </p>
                          {CARD_FIELD_GROUPS.map((fieldGroup) => (
                            <div key={fieldGroup.label} className="flex flex-col gap-1">
                              <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-500">
                                {fieldGroup.label}
                              </p>
                              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm text-zinc-600 dark:text-zinc-400">
                                {fieldGroup.fields.map((field) => (
                                  <div key={field.label}>
                                    {/* 설명이 있는 칸은 표 머리말과 **같은
                                        글자**를 title 로 받는다(field.hint) —
                                        좁은 화면으로 옮겼다고 설명이 사라지면
                                        안 된다. */}
                                    <dt
                                      className="text-xs text-zinc-500 dark:text-zinc-500"
                                      title={field.hint}
                                    >
                                      {field.label}
                                    </dt>
                                    <dd
                                      className={
                                        field.multiline
                                          ? "break-words whitespace-pre-line"
                                          : "break-words"
                                      }
                                    >
                                      {/* 표에서 눌러 고치는 열두 칸은 카드에서도
                                          똑같이 눌러 고친다(파일 헤더). 못 고치는
                                          사람에게는 표와 마찬가지로 누를 것이
                                          없고, 보이는 글자는 양쪽이 똑같다.
                                          접는 방식은 바로 위 <dd> 가 쓰는 것과
                                          결과가 같은 값을 넘긴다(edit.wrapping).
                                          🔴 2026-11-19 에 셋 다 `canEdit` 에서
                                          `rowCanEdit` 으로 내려왔다 — 완료된 줄에서는
                                          「완료 시 수정」이 있어야 눌린다. 표의 같은
                                          칸들과 **한 글자도 다르지 않은** 판정이다. */}
                                      {rowCanEdit && field.dueDatesEdit ? (
                                        // 납기요청일 — 날짜 목록을 고친다(표와 같은 부품).
                                        <DomesticOrderDueDatesCell
                                          row={row}
                                          displayText={field.of(row)}
                                          wrapping={field.dueDatesEdit.wrapping}
                                          onRequestedDueDateNotLinked={setRequestedDueDateNotLinked}
                                        />
                                      ) : rowCanEdit && field.deliveriesEdit ? (
                                        // 납품일·납품자 — 회차별 납품을 고친다(표와 같은 부품).
                                        <DomesticOrderDeliveriesCell
                                          row={row}
                                          displayText={field.of(row)}
                                          wrapping={field.deliveriesEdit.wrapping}
                                          onLinkNotice={setRequestedDueDateNotLinked}
                                        />
                                      ) : rowCanEdit && field.edit ? (
                                        <DomesticOrderTextCell
                                          row={row}
                                          field={field.edit.field}
                                          displayText={field.of(row)}
                                          wrapping={field.edit.wrapping}
                                        />
                                      ) : (
                                        field.of(row)
                                      )}
                                      {/* 🔴 **[납기일 확정]이 카드에도 선다**(2026-11-25) —
                                          한쪽만 고치면 **좁은 화면에서만 단추가 사라진다**(이
                                          저장소에서 반복된 함정이라 시험이 표와 카드를 각각
                                          잰다). 🔴 위 갈래 **안**이 아니라 **옆**인 까닭 둘:
                                          그 갈래는 `rowCanEdit` 이 거짓이면 아예 안 도는데
                                          **확정 표는 권한과 상관없이 보여야** 하고, 그 자리에
                                          끼워 넣으면 납기요청일 칸이 `<button>` 인 쪽에서
                                          단추가 단추 안으로 들어간다. */}
                                      {field.dueDatesEdit && (
                                        <DueDateRowConfirmToggles
                                          row={row}
                                          access={editAccess}
                                          onError={setCompletionError}
                                          onLinkNotice={setRequestedDueDateNotLinked}
                                        />
                                      )}
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </section>
                );
              })}
            </div>
          }
        />
      )}
      </>
      )}

      {/* 공용 확인 창 셋(고객사·견적서·부품과 같은 창). native <dialog> 라 닫혀
          있는 동안은 display: none — flex 항목도 아니고 gap 도 만들지 않는다.
          열리면 최상위 층(top layer)에 뜨므로 표 높이 계산과 무관하다.

          보관 문구(retentionNote)는 넘기지 않는다 — 기본 문장(15일 뒤 자동 완전
          삭제)이 이 표에도 **사실이다**. 견적서만 자기 문장을 넘기는 것은 그쪽
          규칙이 달라서다.

          지울 수 없는 세션에는 창 자체를 그리지 않는다 — 그 세션의 화면은 이
          변경 전과 DOM 까지 같다. */}
      {canDelete && (
      <>
      <MasterDataDeleteDialog
        isOpen={trash.kind === "DELETE"}
        entityLabel="내자 정리 항목"
        names={trash.names}
        cascadeNote={
          <>
            납기요청일도 함께 휴지통에 들어가고, 복원하면 같이 돌아옵니다. 휴지통에 있는 동안에는
            주간보고 · 수리 건 상세 · 고객 안내 현황에서도 이 줄이 빠집니다.
          </>
        }
        reason={trash.reason}
        isSubmitting={trash.isSubmitting}
        submitError={trash.submitError}
        onReasonChange={trash.setReason}
        onConfirm={trash.submit}
        onCancel={trash.close}
      />

      <MasterDataRestoreDialog
        isOpen={trash.kind === "RESTORE"}
        entityLabel="내자 정리 항목"
        names={trash.names}
        restoreNote={
          <>복원하면 내자 정리 목록에 다시 나타나고, 주간보고 · 수리 건 상세 · 고객 안내 현황에도 다시 잡힙니다.</>
        }
        cascadeNote={<>함께 휴지통에 들어갔던 납기요청일도 같이 돌아옵니다.</>}
        isSubmitting={trash.isSubmitting}
        submitError={trash.submitError}
        onConfirm={trash.submit}
        onCancel={trash.close}
      />

      <MasterDataPermanentDeleteDialog
        isOpen={trash.kind === "PERMANENT_DELETE"}
        entityLabel="내자 정리 항목"
        names={trash.names}
        cascadeNote={
          <>
            이 줄의 납기요청일도 함께 지워지고, 세금계산서 · 입금 기록을 포함한 이 줄의 모든 값이
            데이터베이스에서 사라집니다.
          </>
        }
        reason={trash.reason}
        isSubmitting={trash.isSubmitting}
        submitError={trash.submitError}
        onReasonChange={trash.setReason}
        onConfirm={trash.submit}
        onCancel={trash.close}
      />
      </>
      )}
    </div>
  );
}
