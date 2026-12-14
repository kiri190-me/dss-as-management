import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "../client";
import {
  attachments,
  customerStatusOptions,
  customers,
  repairCaseCustomerStatus,
  repairCases,
} from "../schema";
import { Q_CODE_SHAPE } from "../../ocr/pass-slip-goods";
import {
  findPortalFormById,
  groupCustomersByPortalForm,
  sortPortalRowsByReceivedAt,
  type PortalFormCustomer,
} from "../../domain/customer-portal-forms";
import { foldWeeklyReportKind, type WeeklyReportKind } from "../../domain/weekly-report";
import { resolveRepairCaseRequestedDueDate } from "../../domain/requested-due-date-link";
import type { WorkflowType } from "../../domain/types";
import { listQuoteInfoForRepairCases } from "./domestic-orders";
import {
  dueDateBorrowerIds,
  loadDomesticOrderDueDatesByCaseId,
} from "./repair-case-domestic-order-due-dates";
import {
  joinQuoteNumbers,
  listArchiveQuoteNumbers,
  repairCaseQuoteNumbers,
} from "./repair-case-quote-numbers";
import { listRepairCasesByCustomerId } from "./repair-cases";
import { portalFormSettingsForCustomer } from "./customer-portal-form-settings";

/**
 * ============================================================================
 * 고객 안내 창구 — 조회
 * ============================================================================
 *
 * 담당자가 보는 「고객 안내 현황」 화면과, 그 화면이 내보내는 고객사 엑셀이 이
 * 파일을 읽는다. 🔴 **둘이 같은 함수를 쓴다**(listPortalItemsForForm). 각자
 * 조회를 가지면 담당자가 본 표와 저장된 파일이 갈리고, 그 어긋남은 아무도
 * 눈치채지 못한 채 굳는다.
 *
 * ── 단추의 근거는 「양식」이다 (2026-10-04) ──────────────────────────────
 * 전에는 **전용 주소가 발급된 고객사**가 화면 단추였다. 그 기능을 걷어내면서
 * 근거가 고객사 양식(domain/customer-portal-forms.ts)으로 옮겨 왔다 — 한 회사가
 * 여러 이름으로 등록돼 있어도 **한 표로 합쳐** 보인다.
 *
 * ── 밖으로 내보내는 길이 없다 (2026-10-04) ──────────────────────────────
 * 고객사에 발급하던 전용 주소와 5분 주기 동기화를 걷어냈다. 이 파일을 읽는
 * 곳은 사내 화면과 그 화면이 저장하는 고객사 엑셀뿐이다 — 이 줄이 바깥
 * 사이트로 나가는 길은 없다. 링크 목록·암호문 조회와 고객이 보낸 의뢰를 읽던
 * 조회도 함께 없앴다(표 자체는 그대로 둔다).
 *
 * ── 줄마다 종류(RFG · MB)를 함께 싣는다 (2026-10-07) ────────────────────
 * 화면의 `전체 / RFG / MB` 고르개가 읽는 값이다. 🔴 **판정은 주간보고와 같은
 * 함수**(domain/weekly-report.ts 의 foldWeeklyReportKind)를 그대로 부르고, 접을
 * 수 없는 줄은 null 이다 — 까닭은 아래 foldPortalKind 에 있다.
 *
 * ── 「납품 요청일」도 **빌려 그린다** (2026-11-26) ───────────────────────
 * 이 저장소에서 「고객 요청 납기일」은 2026-08-26 부터 **한 칸이 아니라 두 칸의
 * 판정**이다 — 그 건에 적힌 값이 먼저, 비면 연결된 내자 정리의 납기요청일 중
 * 가장 이른 하루(domain/requested-due-date-link.ts). 🔴 **이 조회만 그 판정을
 * 안 거치고 날것을 읽고 있었다.** 그래서 수리 건 상세에는 날짜가 보이는데
 * 고객사 표에는 `-` 인 건이 있었고, 그 빈칸이 고객사 엑셀로 나갔다(사용자 신고
 * 2026-11-26). 이제 다섯 자리가 같은 함수를 지난다.
 *
 * 🔴 **빌려 온 날짜도 고객사 엑셀에 나간다**(사용자 결정 2026-11-26). 「고객이 우리
 * 약속으로 읽는다」는 우려를 전달한 위에서 내린 결정이다 — 되돌리기 전에 이 문단을
 * 읽을 것.
 *
 * 🔴 **어디서 온 날짜인지는 어디에도 안 적는다**(같은 날 결정 — 「(내자) 표시는
 * 없어도 돼」). 화면에 꼬리표를 붙였다가 보고 빼신 것이라, 되살리기 전에 물을 것.
 * 그래서 **화면 표와 고객사 엑셀이 같은 글자**다.
 *
 * ── 양식마다의 켬/끔도 **줄에 실어 보낸다** (2026-12-14) ─────────────────
 * 쓰는 분 요청으로 「사내 목표 완료일을 비고에 함께 내보내는가」를 **양식별로** 켜고
 * 끌 수 있게 됐다. 🔴 그 값을 화면과 엑셀이 **각자 읽지 않고** 이 조회가 줄마다
 * 실어 보낸다(`showsInternalTargetDate`) — 바로 위 문단의 「화면 표와 고객사 엑셀이
 * 같은 글자」를 켬/끔까지 그대로 잇기 위해서다. 각자 읽으면 언젠가 한쪽만 고쳐진다.
 * ============================================================================
 */

/**
 * 고객에게 보여줄 한 줄. 화면과 스냅샷이 그대로 쓴다.
 *
 * 🔴 **이 줄 전체가 사내용이다.** 2026-10-04 에 바깥 사이트로 내보내던 길을
 * 걷어냈으므로, 이 타입에 칸이 늘어도 회사 밖으로 나가는 자리는 없다. 고객사에
 * 보내는 엑셀은 양식(domain/customer-portal-forms.ts)이 고른 열만 적는다 —
 * 칸을 늘릴 때 보아야 할 곳은 그 양식이다.
 */
export type CustomerPortalItem = {
  /**
   * 접수(CASE)인지 아직 접수 전 의뢰(REQUEST)인지.
   *
   * ⚠️ 2026-10-04 부터 이 파일이 내는 줄은 **전부 CASE 다** — 고객이 의뢰를 넣던
   * 길(전용 주소)이 없어졌다. 갈래를 하나로 좁히지 않고 그대로 둔다: 받아 둔
   * 지난 의뢰가 `customer_repair_requests` 표에 남아 있고, 화면 쪽 코드도 아직
   * 이 갈래로 줄을 가린다(PassSlipOcrPanel).
   */
  sourceKind: "CASE" | "REQUEST";
  sourceId: string;
  intakeNumber: string | null;
  modelName: string | null;
  lotNumber: string | null;
  serialNumber: string | null;
  receivedAt: string | null;
  /** 고객 안내 상태. 정하지 않았으면 null → 고객 화면에 `-`. */
  statusLabel: string | null;
  statusNote: string | null;
  /**
   * 🔴 **줄바꿈(`\n`)으로 이은 견적서 번호「들」이다 — 하나가 아니다**(2026-10-07).
   *
   * 한 건에 견적서가 여럿일 수 있어(가지 번호 `DSS 2026-100-1` · 개정본 `DSS 2026-104R1`)
   * 아래 `quoteNumbers` 가 본값이고, 이 칸은 그것을 이어 둔 것이다. 하나도 없으면 null.
   *
   * 🔴 **이 칸의 타입을 배열로 바꾸지 마라.** 엑셀 쪽이 시스템 칸 전부를
   * `{ [Field in PortalSystemField]: string | null }` 이라는 **매핑 타입**으로 읽는다
   * (domain/customer-portal-export.ts 의 PortalExportItem) — 이 칸 하나만 배열이 되면
   * 거기서 컴파일이 깨진다. 엑셀은 이 글자를 그대로 한 칸에 적고, 줄바꿈이 두 줄로 보이도록
   * 그 칸에 「자동 줄 바꿈」 서식을 켠다(xlsx/customer-portal-export-workbook.ts).
   *
   * 🔴 **`quoteNumbers` 와 따로 계산하지 않는다** — joinQuoteNumbers 한 자리에서
   * 나온다. 따로 구하면 언젠가 화면과 엑셀이 다른 번호를 보인다.
   */
  quoteNumber: string | null;
  /**
   * 그 건의 견적서 번호 **전부**. 없으면 빈 배열이다. 화면이 이것을 위아래 줄로 그린다
   * (CustomerPortalScreen).
   *
   * 🔴 **내자 정리에 적힌 번호가 있으면 그것 하나뿐이다**(사용자 지시 2026-10-07). 없을 때만
   * 공유폴더의 견적서 폴더 **안 파일 이름**에서 읽는다 — 까닭과 규칙은
   * storage/quote-archive-case-numbers.ts 머리말에 있다.
   */
  quoteNumbers: string[];
  quoteIssuedDate: string | null;
  /** 상태를 고칠 때 쓰는 낙관적 잠금 값. 행이 없으면 null. */
  statusVersion: number | null;
  /**
   * 이 건의 **종류** — `RFG` · `MB`, 접을 수 없으면 null.
   *
   * 화면의 `전체 / RFG / MB` 고르개 하나가 이 값을 읽는다
   * (CustomerPortalScreen). 🔴 **고객사에 나가는 값이 아니다** — 고객사 엑셀은
   * 양식이 고른 열만 적으므로(domain/customer-portal-forms.ts), 양식에 없는 이
   * 칸은 저장되는 파일에 들어가지 않는다.
   *
   * 🔴 판정은 여기서 하지 않고 **주간보고와 같은 함수**를 그대로 부른다
   * (아래 foldPortalKind). 두 화면이 같은 건을 다른 종류로 읽으면, 사람은 그
   * 차이를 기능의 차이로 읽는다.
   */
  kind: WeeklyReportKind | null;
  /**
   * 그 건의 **사내 목표 완료일** — `repair_cases.internal_target_shipment_date`.
   *
   * 🔴 **이름이 「출하일」인데 뜻은 「완료일」이다.** 2026-11-03 에 화면 이름만
   * 「사내 목표 완료일」로 바뀌었고 칸 이름은 일부러 그대로 두었다(마이그레이션이
   * 필요한데 얻는 것이 없다 — domain/types.ts 의 같은 칸 주석). 🔴 **그러니 여기서
   * 이름을 새로 짓지 않는다** — 같은 것이 시스템마다 다른 열쇠로 불리면 맞대 볼 수가
   * 없다.
   *
   * ⚠️ 위 customerRequestedDueDate 주석은 **그리는 자리가 없는 값을 줄마다 들려 보내지
   * 말라**고 적고 있다(`borrowed` 를 안 싣는 까닭). 2026-12-14 에 이 값을 처음 실을
   * 때는 **그리는 자리가 아직 없었고**, 알고 어기는 것이라 울타리로 DB 시험을 하나
   * 세워 두었다(queries/customer-portal-internal-target-date.integration.test.ts).
   * 🔴 **이제는 그리는 자리가 있다**(같은 날 다음 조각) — 아래 두 문단이 그 자리다.
   * 시험은 그대로 둔다: 매핑 한 줄이 빠지면 아무 오류 없이 **날짜만 조용히 사라지고**,
   * 「안 적힌 건이 흔한」 칸이라 사람 눈에는 그냥 빈 건으로 보인다.
   *
   * 🔴 **이 칸은 고객사 엑셀의 「열」이 아니다. 「비고 칸의 둘째 줄」이다**(2026-12-14).
   * 엑셀은 양식이 고른 열만 적는데(domain/customer-portal-forms.ts 의 PortalSystemField)
   * 이 칸은 그 목록에 없고 앞으로도 두지 않는다. 대신 현 진행 상황이 네 가지(수리 대기 ·
   * 수리 중 · 수리 완료 · 출하대기) 중 하나면 비고 칸에 `목표 완료일 : YYYY-MM-DD` 가
   * 한 줄 더 붙는다 — 판정과 문구는 domain/customer-portal-target-date-note.ts 한 곳이
   * 갖고, 🔴 **DB 의 비고(`repair_case_customer_status.note`)는 한 글자도 안 바뀐다**
   * (내보낼 때 합친다). 위 DB 시험의 ④ · ⑤ 가 그 둘을 함께 못 박는다.
   *
   * 🔵 **화면에도 같은 글자가 보인다** — 「고객 안내 현황」의 비고 입력칸 아래에 붙을
   * 줄이 그대로 뜬다(CustomerPortalScreen.tsx). 이 파일 머리말의 「화면 표와 고객사
   * 엑셀이 같은 글자」가 그래서 그대로 지켜진다.
   *
   * 🔴 **이웃 셋과 헷갈리지 마라.** `internal_target_inspection_completion_date` 는
   * 사내 목표 **검수** 완료일이고, `customer_requested_due_date` 는 고객이 요청한
   * 납기일(위 customerRequestedDueDate), `actual_shipment_date` 는 실제로 나간
   * 날이다. 셋 다 다른 칸이다.
   *
   * 🔵 **비어 있는 건이 흔하다** — 안 적힌 건이 많아 「사내 목표 완료일 미등록」 알림이
   * 따로 있을 정도다(domain/notifications.ts 의 needsInternalTargetShipmentDate).
   * null 을 빈 글자로 바꾸지 않는다: 「없음」과 「빈 글자」가 섞이면 받는 쪽이 가를 수
   * 없고, 비고에 적는 조각이 날짜 없는 건에 꼬리표만 붙이게 된다.
   *
   * 🔵 날짜는 drizzle `date()` 가 주는 `"YYYY-MM-DD"` 글자 **그대로**다 — 이 화면의
   * 다른 날짜 칸들과 같다(변환하지 않는다).
   */
  internalTargetShipmentDate: string | null;
  /**
   * 🔴 **이 줄이 속한 양식이 사내 목표 완료일을 비고에 함께 내보내는가**(2026-12-14).
   *
   * 쓰는 분이 「고객 안내 현황 창에서 **양식별로** 넣을지 뺄지 고르게 해 달라」고 해서
   * 생긴 스위치다. 값은 `customer_portal_form_settings` 에서 오고, 🔴 **행이 없으면
   * 켬**이다 — 그 규칙은 domain 한 곳이 갖는다
   * (domain/customer-portal-form-settings.ts 의 resolvePortalFormSettings).
   *
   * 🔴 **줄마다 같은 값이 실린다 — 일부러다.** 이 칸은 줄의 성질이 아니라 양식의
   * 설정이지만, 여기 실어야 **화면 표와 고객사 엑셀이 구조적으로 같은 값을 본다.**
   * 둘은 이 조회 하나를 함께 쓰는데(파일 머리말), 켬/끔만 각자 따로 읽게 두면 언젠가
   * 한쪽만 고쳐지고 그날 「화면에는 없는데 파일에는 나가는」 줄이 생긴다 —
   * 이 화면이 가장 피하려는 모양이다.
   *
   * 🔴 **보는 자리는 한 곳뿐이다**(domain/customer-portal-target-date-note.ts 의
   * portalTargetDateNoteLine). 화면도 엑셀도 이 칸을 제 손으로 가리지 않는다.
   *
   * 🔵 `knownQCodes` 와 같은 꼴이다 — 줄마다 같은 값이 실리는 칸이 이미 있다.
   */
  showsInternalTargetDate: boolean;

  // ───── 아래 여섯은 「고객사 양식」 표만 쓴다. ─────

  /**
   * End-User 이름. 고객사 엑셀의 「Site명」이 가리키는 것이 이것이다
   * (사용자 확인 2026-09-30).
   */
  endUserName: string | null;
  /** 발주발행일 — 엑셀의 「ICD PO 발행일」 · 「P.O 발행 일」. */
  orderIssuedDate: string | null;
  /**
   * JUSUNG 표의 「납품 요청일」에 **그릴 날짜.**
   *
   * 🔴 **`repair_cases.customer_requested_due_date` 날것이 아니다**(2026-11-26).
   * 이 건에 적힌 고객 요청 납기일이 먼저이고, 비어 있으면 연결된 내자 정리의
   * 납기요청일 중 가장 이른 하루를 **빌려 온다** — 고르는 일은 수리 건 상세 ·
   * 전체 A/S 현황 · 내 작업 · 종 알림 넷이 이미 쓰는 **그 함수 하나**가 한다
   * (domain/requested-due-date-link.ts 의 resolveRepairCaseRequestedDueDate).
   * 규칙을 여기 베껴 적지 않는다.
   *
   * ⚠️ 2026-11-26 까지 이 화면만 혼자 날것을 읽었다. 그래서 **수리 건 상세에는
   * 날짜가 보이는데 고객사 표에는 `-` 인** 건이 있었고, 그 빈칸이 그대로 고객사
   * 엑셀로 나갔다 — 사용자 신고 2026-11-26. 빌려 그리는 건이 몇인지는 운영에서
   * 이미 재어 두었다(2026-10-30 `npm run check:requested-due-date-sync`:
   * 「내자에만 적힘」 8건). 그쪽 설계는 그 8건을 두고 「화면에 보이는 날짜가 이미
   * 같다」고 적었는데, **이 화면은 거기 안 들어 있었다.**
   *
   * 🔴 **양쪽 어디에도 없으면 null 이다.** 오늘 날짜도, 사내 목표일도 메우지
   * 않는다 — 아무도 약속한 적 없는 날짜가 고객사 표에 적힌다.
   *
   * 🔴 **어디서 온 날짜인지는 싣지 않는다**(사용자 결정 2026-11-26 — 「(내자)
   * 표시는 없어도 돼」). 고르는 함수는 `borrowed` 를 함께 내놓지만 그 값을 여기
   * 담지 않는다 — 그리는 자리가 없는 값을 줄마다 들려 보내면 언젠가 누가 그것을
   * 조용히 보기 시작한다(queries/repair-case-domestic-order-due-dates.ts 머리말의
   * 같은 규율). 🔵 되살리는 것은 이 조회에서 한 줄이고, 재료는 DB 에 그대로 있다.
   *
   * 🔵 그래서 **화면 표와 고객사 엑셀이 같은 글자**다 — 표에만 붙는 꼬리표가 없다.
   */
  customerRequestedDueDate: string | null;
  /**
   * 그 고객사 양식에서 **사람이 줄마다 손으로 적은 값들**(키 → 글자).
   * 아직 아무것도 안 적었으면 빈 객체다. 어느 키가 뜻이 있는지는 양식이
   * 정한다(domain/customer-portal-forms.ts).
   */
  formValues: Record<string, string>;
  /**
   * 이 건에 **「통문증」 분류로 올라간 첨부**의 id 들. 없으면 빈 배열이다.
   *
   * 주성 양식 표의 [통문증에서 통문번호 읽기]가 이 id 로 사진을 받아 브라우저에서
   * 글자를 읽는다. 🔴 **사진도 주소도 여기 담지 않는다** — id 하나면 기존 첨부
   * 통로(api/attachments/{id}/download)가 권한을 다시 묻고 내준다.
   *
   * 🔴 **가장 나중에 올린 것이 앞**이다. 한 건에 통문증이 여러 장일 수 있는데
   * (다시 찍어 올리거나 반출·환입이 따로 있다), 사람이 마지막에 올린 것이 지금
   * 그 건의 통문증이다. 휴지통에 있는 것은 빠진다.
   */
  passSlipAttachmentIds: string[];
  /**
   * 🔴 **그 고객사에 이미 저장돼 있는 Q코드들.** 줄마다 같은 목록이 실린다
   * (한 벌을 만들어 모든 줄이 **같은 배열을 가리킨다** — 베껴 담지 않는다).
   *
   * 통문증에서 읽은 Q코드가 **글자 하나 틀린 채** 투표를 통과한 일이 측정에서
   * 140회 중 2회 있었다(`QDAC28594` → `QDAG28594`, 두 패스가 같은 실수를 했다).
   * 읽은 값이 이 목록에 있으면 초록, 없으면 「확인 필요(노랑)」로 보인다 —
   * 🔴 **값을 고치지도, 채우기를 거절하지도 않는다.** 목록이 얇은 처음에도
   * 기능이 서야 하고(개발 DB 는 건이 3개다), 목록이 쌓일수록 저절로 안전해진다.
   *
   * 🔴 **고객에게 나가는 값이 아니다** — 바로 위 다섯 칸과 같다. 고객사에 보내는
   * 엑셀은 양식이 고른 열만 적으므로(domain/customer-portal-forms.ts), 양식에
   * 없는 이 칸은 저장되는 파일에 들어가지 않는다.
   */
  knownQCodes: string[];
};

/**
 * 「Q코드」의 꼴 — 🔴 **읽는 쪽과 같은 하나를 쓴다**(lib/ocr/pass-slip-goods.ts).
 *
 * 여기서 칸 이름(`qCode`)으로 고르지 않고 **값의 꼴**로 고르는 까닭: 어느 키가
 * 무슨 뜻인지는 고객사 양식이 아는 일이고 이 조회가 아니다(바로 위 toStringMap
 * 주석과 같은 이유). 꼴로 고르면 양식에서 칸 이름이 바뀌어도 목록이 비지 않는다.
 */
function collectKnownQCodes(
  rows: { repairCaseId: string; formValues: unknown }[],
  caseIds: Set<string>
): string[] {
  const found = new Set<string>();
  for (const row of rows) {
    if (!caseIds.has(row.repairCaseId)) continue;
    for (const value of Object.values(toStringMap(row.formValues))) {
      const normalized = value.trim().toUpperCase();
      if (Q_CODE_SHAPE.test(normalized)) found.add(normalized);
    }
  }
  return [...found].sort();
}

/**
 * jsonb 에서 읽은 것을 「키 → 글자」로 눕힌다.
 *
 * jsonb 는 무엇이든 담을 수 있는 칸이라(배열 · 숫자 · 중첩 객체 · null) 읽는
 * 첫 자리에서 모양을 확정해 둔다. 여기서 확정하지 않으면 화면이 문자열인 줄
 * 알고 쓰다가 숫자를 만나 깨진다.
 *
 * 🔴 **어느 키가 뜻이 있는지는 여기서 판단하지 않는다.** 그것은 고객사 양식이
 * 아는 일이고(domain/customer-portal-forms.ts 의 readManualValues), 양식을
 * 아는 것은 이 조회가 아니라 화면이다. 여기서 한 벌 더 걸러 두면 양식이 바뀔
 * 때 두 곳을 고쳐야 한다.
 */
function toStringMap(value: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return result;
  }
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === "string") result[key] = raw;
  }
  return result;
}

/**
 * 접수 건의 **작업 종류** → 이 화면의 `RFG` · `MB`.
 *
 * 🔴 **규칙을 여기 다시 적지 않는다.** 주간보고가 쓰는 그 함수
 * (domain/weekly-report.ts 의 foldWeeklyReportKind)를 그대로 부른다 — 접는 규칙
 * (Total Controller 를 RFG 로 접는다)은 사용자가 정한 것이고, 대시보드의
 * 원그래프까지 같은 함수를 본다. 한 벌 더 적으면 언젠가 한쪽만 고쳐져 같은 건이
 * 화면마다 다른 종류가 된다.
 *
 * 🔴 **접을 수 없으면 null 이다.** DB 의 workflow_type enum 에는 도메인에서
 * 없앤 레거시 `MATCHER` 가 아직 남아 있어(db/workflow-type-column.ts 주석),
 * 타입이 말하는 것과 달리 그 값이 올라올 수 있다. 그때 표 조회는 undefined 가
 * 되는데, 그대로 화면에 보내면 RFG 도 MB 도 아닌 값을 쥐고 거르다가 줄이 소리
 * 없이 사라진다. null 로 받아 「종류를 알 수 없는 줄」로 다루고, 🔴 **화면은 그
 * 줄을 어느 보기에서도 감추지 않는다**(CustomerPortalScreen 의
 * filterPortalItemsByKind).
 */
function foldPortalKind(workflowType: WorkflowType): WeeklyReportKind | null {
  // 🔴 undefined 를 받을 수 있게 **일부러 넓혀** 담는다. 저 함수의 반환 타입은
  //    null 을 말하지 않지만 실제 표 조회는 빠질 수 있다(위 주석).
  const kind: WeeklyReportKind | undefined = foldWeeklyReportKind(workflowType);
  return kind ?? null;
}

/**
 * ============================================================================
 * 견적서 번호 — 내자 정리가 먼저, 없을 때만 공유폴더 (2026-10-07 사용자 지시)
 * ============================================================================
 * 🔴 **규칙과 요청 수명 캐시는 queries/repair-case-quote-numbers.ts 로 옮겼다**
 * (2026-10-07). 같은 날 주간보고 상세표도 줄마다 같은 번호를 보여 주게 되어, 두 화면이
 * **같은 함수**를 불러야 했기 때문이다 — 규칙을 베껴 적으면 언젠가 한쪽만 고쳐지고, 두
 * 화면이 서로 다른 견적서 번호를 보이면 사람은 어느 쪽도 믿지 않는다. 옮기면서 동작은
 * 한 글자도 바뀌지 않았다. 까닭과 규칙은 전부 그 파일 머리말에 있다.
 * ============================================================================
 */

/**
 * 접수 건들에 걸린 **「통문증」 첨부**를 건별로 모은다 — 건 id → 첨부 id 목록.
 *
 * 🔴 **가장 나중에 올린 것이 앞**이다. 올린 시각이 같은 행이 있을 수 있어
 * (한 번에 여러 장을 올리면 실제로 같아진다) id 를 둘째 기준으로 둔다 — 안 두면
 * 새로고침할 때마다 차례가 바뀌어 "어제는 잘 읽혔는데" 가 된다.
 *
 * 🔴 휴지통에 있는 것은 뺀다. 지운 통문증을 읽어 칸을 채우면, 사람이 "지웠다"고
 * 믿는 사진의 값이 표에 적힌다.
 *
 * 질의를 건마다 쏘지 않고 한 번에 읽는다. 한 고객사의 진행 중인 건이 수십 개라
 * 건마다 한 번이면 그만큼 왕복한다 — 이 파일의 다른 조회들과 같은 방식이다.
 */
async function listPassSlipAttachmentIds(
  repairCaseIds: string[]
): Promise<Map<string, string[]>> {
  const byCase = new Map<string, string[]>();
  if (repairCaseIds.length === 0) return byCase;

  const rows = await db
    .select({ id: attachments.id, repairCaseId: attachments.repairCaseId })
    .from(attachments)
    .where(
      and(
        inArray(attachments.repairCaseId, repairCaseIds),
        eq(attachments.category, "PASS_SLIP"),
        eq(attachments.isDeleted, false)
      )
    )
    .orderBy(desc(attachments.uploadedAt), desc(attachments.id));

  for (const row of rows) {
    // repairCaseId 는 NULL 을 허용하는 칸이다(접수를 영구 삭제하면 끊긴다).
    // inArray 로 걸렀으므로 여기 올 수 없지만, 타입이 말하는 대로 지키고 넘어간다.
    if (!row.repairCaseId) continue;
    const found = byCase.get(row.repairCaseId);
    if (found) found.push(row.id);
    else byCase.set(row.repairCaseId, [row.id]);
  }
  return byCase;
}

/**
 * 한 고객사의 목록.
 *
 * 🔴 **출하 완료 제외 · 상태 · 견적 · 통문증 첨부가 모두 이 한 함수를 지난다.**
 * 화면의 양식 표도 고객사 엑셀도 listPortalItemsForForm 을 지나 이것을 거쳐
 * 간다 — 조건을 한 군데에 모아 두지 않으면 같은 건이 화면마다 다르게 보인다.
 *
 * ■ 출하 완료를 직접 판정하지 않는다
 *
 * `listRepairCases()`가 이미 `resolveRepairStatusFromStep()`을 거쳐 상태를
 * 확정해 준다. 여기서 `actual_shipment_date`를 보거나 워크플로 단계를 직접
 * 읽으면 판정이 두 벌이 되고, 언젠가 한쪽만 고쳐져 **출하된 물건이 고객사에
 * 보내는 표에 남는다.**
 *
 * ■ 접수 전 의뢰 줄은 내지 않는다 (2026-10-04)
 *
 * 고객이 의뢰를 넣던 길(전용 주소)이 없어졌으므로 「접수 대기 중」 줄도 없다.
 * `customer_repair_requests` 표는 그대로 둔다 — 받아 둔 지난 자료다(사용자
 * 결정 2026-10-04: 표와 칸은 건드리지 않는다).
 */
export async function listPortalItemsForCustomer(
  customerId: string
): Promise<CustomerPortalItem[]> {
  // 조회를 새로 짜지 않는다. 이 저장소에 이미 고객사별 조회가 있고, 그것이
  // resolveRepairStatusFromStep 을 거쳐 상태를 확정해 준다. 여기서 8개 표
  // 조인을 한 벌 더 만들면 그 조인이 갈리는 날 화면마다 다른 값이 보인다.
  const allCases = await listRepairCasesByCustomerId(customerId);

  // 여기가 "출하 완료 제외"의 유일한 근거다.
  const cases = allCases.filter((row) => row.status !== "SHIPMENT_COMPLETED");

  const quoteInfo = await listQuoteInfoForRepairCases(cases.map((c) => c.id));

  const statusRows = await db
    .select({
      repairCaseId: repairCaseCustomerStatus.repairCaseId,
      label: customerStatusOptions.label,
      note: repairCaseCustomerStatus.note,
      formValues: repairCaseCustomerStatus.formValues,
      version: repairCaseCustomerStatus.version,
    })
    .from(repairCaseCustomerStatus)
    .leftJoin(
      customerStatusOptions,
      eq(repairCaseCustomerStatus.statusOptionId, customerStatusOptions.id)
    );

  const statusByCase = new Map(statusRows.map((row) => [row.repairCaseId, row]));

  const passSlipsByCase = await listPassSlipAttachmentIds(cases.map((c) => c.id));

  /**
   * 「납품 요청일」이 **빌려 올** 내자 납기요청일 — 따로 한 번 더 읽는다(2026-11-26).
   *
   * 🔴 **조인으로 끌어오지 않는다.** 한 건에 내자 줄이 여럿이고(분할 발주) 줄마다
   * 날짜가 또 여럿이라(분할 납품) 접수 건 조회에 붙이면 그 건이 날짜 수만큼
   * 복제된다 — 표에 같은 줄이 서너 번 선다. 공용 조각이 이미 그 모양을 피해
   * 두었으므로 그것을 그대로 부른다(queries/repair-case-domestic-order-due-dates.ts,
   * 전체 A/S 현황·종 알림 넷과 **같은 함수**다).
   *
   * 🔵 **빌릴 건만 묻는다**(dueDateBorrowerIds) — 자기 칸이 찬 건은 어차피 내자를
   * 보지 않는다. 빌릴 건이 하나도 없으면 질의가 아예 돌지 않는다.
   *
   * 🔴 `row.domesticOrderDueDates` 를 **읽지 마라 — 늘 비어 있다.** 위
   * listRepairCasesByCustomerId 가 매퍼에 빈 배열을 넘긴다(그 함수 주석: 고객사
   * 상세의 A/S 이력은 이 날짜도 「납기 지연」 배지도 안 그린다). 그 조회를 고치는
   * 대신 여기서 읽는 까닭은, 그 함수를 고치면 고객사 상세 쪽 isOverdue 까지 함께
   * 달라지기 때문이다 — 이 조각이 바꾸려는 것은 고객 안내 현황 하나다.
   */
  const dueDatesByCase = await loadDomesticOrderDueDatesByCaseId(dueDateBorrowerIds(cases));

  // 🔴 내자 정리에 번호가 **없는** 건들만 공유폴더를 본다(위 머리말). 훑기는 요청당 한 번이다.
  const archiveNumbers = await listArchiveQuoteNumbers(cases, quoteInfo);

  /**
   * 🔴 **출하 완료까지 포함한 그 고객사 전부**(`allCases`)에서 모은다 — 위에서
   * 걸러 낸 진행 중인 건만 보면 목록이 그만큼 얇아지는데, 지난 건에 적어 둔
   * Q코드야말로 「우리가 아는 값」이다. 다른 고객사의 값은 섞이지 않는다
   * (statusRows 는 표 전체를 읽으므로 **반드시 이 집합으로 거른다**).
   */
  const customerCaseIds = new Set(allCases.map((row) => row.id));
  const knownQCodes = collectKnownQCodes(statusRows, customerCaseIds);

  /**
   * 🔴 **이 고객사가 속한 양식의 켬/끔**(2026-12-14 스위치). 줄마다 같은 값이
   * 실린다 — 그 까닭은 `CustomerPortalItem.showsInternalTargetDate` 주석에 있다.
   *
   * 🔴 **여기서 양식을 가리지 않는다.** 어느 양식인지도, 행이 없으면 켬인지도 전부
   * 저쪽 한 곳이 답한다(queries/customer-portal-form-settings.ts →
   * domain 의 resolvePortalFormForCustomer · resolvePortalFormSettings).
   *
   * 🔵 **양식 단위로 한 번 읽지 않고 고객사 단위로 읽는다.** 이 함수가 양식을 모르고
   * (한 양식에 고객사가 여럿이라 묶는 일은 listPortalItemsForForm 이 한다), 켬/끔을
   * 인자로 받게 하면 이 함수의 서명이 바뀐다 — 그 호출 모양을 **글자 그대로** 못
   * 박아 둔 시험이 있고(components/customer-portal/customer-portal-form-view.test.ts),
   * 이웃 조각도 같은 까닭으로 인자 넘기기를 피했다(repair-case-quote-numbers.ts).
   * 질의 둘이 더 도는 값이지만 둘 다 한 줄짜리다.
   */
  const formSettings = await portalFormSettingsForCustomer(customerId);

  const caseItems: CustomerPortalItem[] = cases.map((row) => {
    const status = statusByCase.get(row.id);
    const quote = quoteInfo.get(row.id);
    // 🔴 **값 하나를 통째로** 넘긴다 — 번호와 발행일을 갈라 넘기면 서로 다른 줄의 값이
    //    짝지어질 수 있다(repairCaseQuoteNumbers 의 주석).
    const quoteNumbers = repairCaseQuoteNumbers(
      quote,
      archiveNumbers,
      row.lotNumber,
      row.serialNumber
    );
    // 🔴 「납품 요청일」 — 상세·목록·알림이 쓰는 **그 함수 하나**로 고른다(2026-11-26).
    //    이 건에 적힌 값이 먼저, 비면 내자에서 빌린다. 규칙은 저쪽에만 있다.
    const requestedDueDate = resolveRepairCaseRequestedDueDate({
      customerRequestedDueDate: row.customerRequestedDueDate,
      domesticOrderDueDates: dueDatesByCase.get(row.id) ?? [],
    });
    return {
      sourceKind: "CASE",
      sourceId: row.id,
      intakeNumber: row.intakeNumber,
      modelName: row.modelName,
      lotNumber: row.lotNumber,
      serialNumber: row.serialNumber,
      receivedAt: row.receivedAt,
      statusLabel: status?.label ?? null,
      statusNote: status?.note ?? null,
      // 🔴 두 칸이 **같은 값 하나**에서 나온다(joinQuoteNumbers 주석).
      quoteNumber: joinQuoteNumbers(quoteNumbers),
      quoteNumbers,
      quoteIssuedDate: quote?.quoteIssuedDate ?? null,
      statusVersion: status?.version ?? null,
      // 🔴 접수 건이 이미 싣고 온 작업 종류를 접을 뿐, 이 조회가 질의를 한 번 더
      //    쏘지 않는다 — listRepairCasesByCustomerId 가 workflowTypeCodeColumn()
      //    으로 읽어 둔 값이다(queries/repair-cases.ts).
      kind: foldPortalKind(row.workflowType),
      // 🔴 **조인을 더하지 않는다** — 접수 건 조회가 이미 싣고 온 칸이다
      //    (db/mappers/repair-case.ts 의 internalTargetShipmentDate). 여기서 한 번 더
      //    읽으면 같은 칸을 두 길로 읽게 되고, 언젠가 한쪽만 고쳐진다.
      // 🔴 **null 을 그대로 통과시킨다**(그 칸 주석) — 안 적힌 건이 흔하고, 빈 글자로
      //    바꾸면 받는 쪽이 「없음」과 「빈 글자」를 가를 수 없다.
      internalTargetShipmentDate: row.internalTargetShipmentDate,
      // 🔴 줄마다 같은 값이다(위 formSettings) — 양식의 설정이지 줄의 성질이 아니다.
      //    여기 실어야 화면 표와 고객사 엑셀이 **같은 값 하나**를 본다(그 칸 주석).
      showsInternalTargetDate: formSettings.showsInternalTargetDate,
      endUserName: row.endUserName,
      orderIssuedDate: quote?.orderIssuedDate ?? null,
      // 🔴 고른 **날짜만** 싣는다 — `requestedDueDate.borrowed` 는 그리는 자리가
      //    없어 담지 않는다(그 칸 주석, 사용자 결정 2026-11-26).
      customerRequestedDueDate: requestedDueDate.dueDate,
      formValues: toStringMap(status?.formValues),
      passSlipAttachmentIds: passSlipsByCase.get(row.id) ?? [],
      // 줄마다 **같은 배열**을 가리킨다(베껴 담지 않는다 — 건이 수십 개다).
      knownQCodes,
    };
  });

  return caseItems;
}

/** 화면 단추 하나 — 양식 하나와, 그 양식에 묶인 고객사 ids. */
export type CustomerPortalFormGroup = {
  formId: string;
  /** 🔴 하나가 아니다 — 같은 회사가 여러 이름으로 등록돼 있을 수 있다. */
  customerIds: string[];
};

/**
 * 「고객 안내 현황」에 단추로 설 양식들.
 *
 * 지워진 고객사는 세지 않는다 — 그 고객사의 건은 표에도 나오지 않아야 하고,
 * 그것만으로 단추가 서면 누를 때마다 빈 표가 나온다.
 *
 * 가르는 규칙(칸 먼저 · 비면 이름 · 여러 이름 합치기 · 빈 양식 빼기 · 차례)은
 * 전부 domain/customer-portal-forms.ts 의 groupCustomersByPortalForm 이 갖는다.
 * 여기서 한 벌 더 적으면 시험이 붙은 규칙과 실제로 도는 규칙이 갈린다.
 *
 * 🔴 **`portal_form_id` 를 반드시 함께 읽는다**(2026-10-17, C-2). 이 칸이 양식을
 * 정하는 첫째 근거다 — 안 실으면 판정이 이름으로만 돌아 2026-10-17 장애가 그대로
 * 돌아온다. 안 싣는 길은 tsc 가 막는다(PortalFormCustomer 의 주석).
 *
 * 🔴 **`select()` 로 통째로 읽지 않는다** — 이 저장소의 방식이고, 전체 조회는
 * 스키마에 칸이 늘 때마다 이 화면이 조용히 무거워진다.
 */
export async function listPortalFormGroups(): Promise<CustomerPortalFormGroup[]> {
  const rows = await db
    .select({
      id: customers.id,
      name: customers.name,
      portalFormId: customers.portalFormId,
    })
    .from(customers)
    .where(eq(customers.isDeleted, false))
    .orderBy(asc(customers.name));

  return groupCustomersByPortalForm(rows).map((group) => ({
    formId: group.form.id,
    customerIds: group.customerIds,
  }));
}

/**
 * 양식 하나의 표에 들어갈 줄 전부.
 *
 * 🔴 **그 양식에 묶인 고객사를 모두 모아 한 배열로 낸다** — `INVENIA` 와
 * `INVENIA Co.,Ltd` 처럼 같은 회사가 둘로 등록돼 있어도 한 표다.
 *
 * 🔴 차례는 **「반출일」 오름차순**(오래된 것이 위, 값이 없으면 맨 뒤)이다 —
 * 규칙과 그 까닭은 domain/customer-portal-forms.ts 의
 * sortPortalRowsByReceivedAt 에 있다. 합친 뒤에 한 번만 정렬한다.
 *
 * 🔴 **아는 Q코드 목록은 묶음 전체에서 모은다.** 이제 표가 회사 하나를 뜻하므로,
 * `JUSUNG` 에 적어 둔 Q코드를 `주성 엔지니어링` 줄에서도 「아는 값」으로 봐야
 * 한다 — 아니면 같은 회사인데 줄마다 색이 달라진다.
 */
export async function listPortalItemsForForm(
  formId: string
): Promise<CustomerPortalItem[]> {
  const form = findPortalFormById(formId);
  if (form === null) return [];

  const groups = await listPortalFormGroups();
  const group = groups.find((candidate) => candidate.formId === form.id);
  if (group === undefined) return [];

  const lists = await Promise.all(
    group.customerIds.map((customerId) => listPortalItemsForCustomer(customerId))
  );
  const items = lists.flat();

  // 한 벌을 만들어 **모든 줄이 같은 배열을 가리킨다**(베껴 담지 않는다).
  const knownQCodes = [...new Set(items.flatMap((item) => item.knownQCodes))].sort();
  const merged =
    group.customerIds.length > 1
      ? items.map((item) => ({ ...item, knownQCodes }))
      : items;

  return sortPortalRowsByReceivedAt(merged);
}

/**
 * 이 접수가 **어느 고객사 줄의 것인가** — 양식을 가리는 데 필요한 칸들만.
 *
 * 저장할 때 "이 줄에 적어도 되는 칸이 무엇인가"를 판정하려면 그 고객사 줄이
 * 필요한데, 🔴 그것을 **화면이 보낸 값으로 받으면 안 된다** — 보내는 쪽이 남의
 * 고객사 이름을 대면 그 양식의 칸을 이 접수에 적을 수 있게 된다. 서버가 접수에서
 * 거슬러 올라가 직접 읽는다.
 *
 * 🔴 **`portal_form_id` 도 똑같이 서버가 DB 에서 읽는다**(2026-10-17, 저장 길).
 * 칸이 판정의 첫째 근거가 되었으므로(domain 의 resolvePortalFormForCustomer),
 * 그 칸을 화면이 실어 보내게 두면 위 인가 경계가 **칸 쪽으로 그대로 뚫린다** —
 * 「나는 JUSUNG 양식이다」 한 줄로 남의 양식 칸을 이 접수에 적게 된다. 이름이든
 * 칸이든 **들어오는 것은 접수 id 하나뿐**이고 나머지는 전부 이 조회가 읽는다.
 *
 * ⚠️ 그래서 이름만 내던 getCustomerNameForRepairCase 가 **이 함수로 바뀌었다**
 * (2026-10-17). 이름만 돌려주면 저장 길이 칸을 볼 길이 없어, 칸만 채워진
 * 고객사(이름이 등록부에 없는)의 손 입력 칸이 **아무 오류 없이 안 들어갔다** —
 * 보는 길은 C-2 에서 이미 칸을 보고 표를 그리고 있었으므로, 사람에게는 「적었는데
 * 왜 안 들어가지」로만 보였다.
 *
 * 🔴 **판정은 여기서 하지 않는다.** 읽은 줄을 그대로 내고, 어느 양식인가는
 * domain 한 곳(resolvePortalFormForCustomer)이 정한다 — 여기서 한 벌 더 적으면
 * 보는 길과 저장 길의 우선순위가 갈린다.
 *
 * 지워진 고객사도 그대로 돌려준다. 접수는 남아 있고, 그 접수를 고치는 일이
 * 고객사가 지워졌다는 이유로 막힐 까닭이 없다(그래서 `is_deleted` 를 보지 않는다).
 */
export async function getPortalFormCustomerForRepairCase(
  repairCaseId: string
): Promise<PortalFormCustomer | null> {
  const [row] = await db
    .select({
      id: customers.id,
      name: customers.name,
      portalFormId: customers.portalFormId,
    })
    .from(repairCases)
    .innerJoin(customers, eq(repairCases.customerId, customers.id))
    .where(eq(repairCases.id, repairCaseId))
    .limit(1);
  return row ?? null;
}

/** 드롭다운에 뜨는 상태 목록. 비활성은 빠진다. */
export async function listActiveStatusOptions(): Promise<
  { id: string; label: string }[]
> {
  return db
    .select({ id: customerStatusOptions.id, label: customerStatusOptions.label })
    .from(customerStatusOptions)
    .where(eq(customerStatusOptions.isActive, true))
    .orderBy(asc(customerStatusOptions.displayOrder), asc(customerStatusOptions.label));
}

/** 설정 화면용 — 비활성까지 전부. */
export async function listAllStatusOptions(): Promise<
  { id: string; label: string; displayOrder: number; isActive: boolean }[]
> {
  return db
    .select({
      id: customerStatusOptions.id,
      label: customerStatusOptions.label,
      displayOrder: customerStatusOptions.displayOrder,
      isActive: customerStatusOptions.isActive,
    })
    .from(customerStatusOptions)
    .orderBy(asc(customerStatusOptions.displayOrder), asc(customerStatusOptions.label));
}