import "server-only";

import { and, asc, desc, eq, inArray, type SQL } from "drizzle-orm";
import { db } from "../client";
import {
  attachments,
  customers,
  products,
  quoteApprovals,
  quoteItems,
  quoteRepairTasks,
  quoteWorkScopeLines,
  quotes,
  repairCases,
} from "../schema";
import {
  approvedQuoteIdsForCurrentContent,
  buildQuoteSummaryLine,
  isQuoteAmountItemLine,
  quoteSupplyAmountOf,
  type QuoteAmountLine,
  type QuoteItemKind,
} from "@/lib/domain/quote-list";
import {
  toQuoteDomesticCarryover,
  type QuoteDomesticCarryover,
} from "@/lib/domain/quote-domestic-carryover";
import type { WorkflowKind } from "@/lib/domain/workflow-kind";
import {
  isQuoteKind,
  type QuoteKind,
  type QuoteWorkScopeSection,
  type StoredQuoteKind,
} from "@/lib/validation/quote-input";

/**
 * ============================================================================
 * 견적서 목록 — 읽는 쪽
 * ============================================================================
 * 이 파일에는 **쓰기 함수가 없다.** 견적서를 만들고 고치는 일은 트랜잭션과
 * 낙관적 잠금이 필요해 mutations/quotes.ts 가 맡는다(이 저장소의 queries/
 * mutations 구분). 3단계는 목록까지다.
 *
 * ── 조인이 거의 없다 ────────────────────────────────────────────────────
 * 내자 정리 목록은 고객사·제품·수리 건을 전부 조인해서 "이 행의 값이 먼저,
 * 없으면 수리 건의 값" 규칙을 편다. 견적서는 그럴 것이 없다 — 발행 시점에
 * 값이 통째로 복사돼 들어오는 **스냅샷**이기 때문이다(schema/quotes.ts 의
 * '이 표의 값은 스냅샷이다'). 목록 여섯 칸이 전부 quotes 한 표에 있다.
 *
 * repair_cases 를 왼쪽 조인하는 것은 **인수번호 하나** 때문이다. 그 값은
 * 스냅샷이 아니라 "지금 이 견적서가 어느 접수 건에 걸려 있는가"라는 현재의
 * 연결이라, 화면에서 눌러 접수 건으로 건너가는 링크가 된다. 연결이 없거나
 * 접수 건이 영구 삭제된 장은 quotes.intake_number_text 에 남은 글자를 쓴다.
 * ============================================================================
 */

export type QuoteListItem = {
  id: string;
  /**
   * 🔴 **DB 가 내주는 값을 그대로 받는다**(StoredQuoteKind — QuoteKind 가 아니다).
   * 목록은 있는 것을 보여 주는 자리라, 앱이 아직 다루지 못하는 종류(CABLE)를
   * 만나도 **둘 중 하나로 접지 않는다.** 접으면 케이블 견적서가 「내자 견적서」라는
   * 딱지를 달고 목록에 앉는다. 두 이름을 왜 갈랐는지는 validation/quote-input.ts 의
   * STORED_QUOTE_KINDS 머리말에 있다.
   */
  kind: StoredQuoteKind;
  /** 수정 폼이 저장할 때 되돌려 보낼 값. 목록에 그리지는 않는다. */
  version: number;
  quoteNumber: string;
  quoteDate: string;
  customerName: string;
  modelName: string | null;
  lotNumber: string | null;
  serialNumber: string | null;
  faultDescription: string | null;
  subject: string;
  /**
   * 접수 건으로 건너가는 링크. 연결이 없으면 null 이고, 그때는
   * intakeNumberText 만 글자로 남는다.
   */
  repairCaseId: string | null;
  intakeNumber: string | null;
  /** 목록 한 줄(quote-list.ts). 서버에서 만들어 내려보낸다 — 검색이 붙어도 같은 문자열을 본다. */
  summaryLine: string;
  /**
   * 공급가(부가세 별도). 일반 견적서는 부품 줄 합 + 작업비, **엑셀 전용 견적서는 손으로
   * 적은 공급가액**이다(domain/quote-list.ts 의 quoteSupplyAmountOf — 2026-09-15 Q2).
   *
   * `null` 은 「금액을 알 수 없다」— 엑셀 전용인데 공급가액이 비어 있는 장이다. 🔴 **2026-12-11
   * 부터 정상 경로로 생긴다**: 그전에는 검증이 그 칸을 필수로 받아 생기지 않았는데 그날 필수를
   * 걷었다(validation/quote-input.ts 의 「엑셀 전용 견적서의 규칙」 2번 — 앱이 엑셀에서 금액을
   * 늘 읽어 낼 수 있는 것이 아니다). 화면은 「—」로 그린다. 0 으로 접지 않는다 — 0 은
   * 「무상 견적」이라는 실제 값이다.
   */
  supplyAmount: number | null;
  itemCount: number;
  /** 엑셀 전용 견적서인가(2026-09-15 Q2) — 품목 없이 손으로 만든 엑셀이 곧 보낸 문서다. */
  isExcelOnly: boolean;
  /**
   * 결재 PDF 칸 · 수기 엑셀 칸에 지금 파일이 붙어 있는가(휴지통 것은 세지 않는다). 엑셀 전용
   * 견적서인데 엑셀이 없으면 받기가 404 로 끝나므로 화면이 그 사실을 미리 알린다 — 저장
   * 때는 강제할 수 없다(새 견적서는 저장한 **뒤에** 파일을 올린다).
   */
  hasSignedPdf: boolean;
  hasExcel: boolean;
  /**
   * 🔴 **「지금 이 내용 그대로 결재 승인됐는가」**(2026-10-08 사용자 요구) — 참인 줄에만
   * 목록이 체크(✔️)를 그린다. 공용 화면의 같은 이름 칸으로 그대로 넘어간다
   * (@dss/core/ui/quotes/quote-list-rows.ts — 그쪽에서는 **선택**이라 값을 싣지 않는
   * PO/내자 목록은 지금 그대로다).
   *
   * 🔴 **`APPROVED` 에만 참이다.** 승인을 받은 **뒤에 견적서가 바뀐** 장
   * (`APPROVED_OUTDATED`)은 거짓이고, 결재 중 · 반려 · 올린 적 없음도 모두 거짓이다.
   * 판정은 domain/quote-list.ts 의 approvedQuoteIdsForCurrentContent 가 하고, 그것이
   * 다시 domain/quote-approval-rules.ts 의 resolveQuoteApprovalState 를 쓴다 — 이
   * 파일에 규칙을 베껴 적지 않는다.
   */
  isApprovedForCurrentContent: boolean;
  /**
   * 🔴 **마지막으로 저장된 때**(`quotes.updated_at`) — ISO 8601 글자다(2026-12-14
   * 개선요청: 「수정시간(저장 기준)으로도 관리가 되도록」). 목록이 발행일자 아래에
   * 그리고, 그 칸으로 줄을 세울 수 있다.
   *
   * 🔴 **글자로 내려보낸다 — Date 를 그대로 싣지 않는다.** 이 줄은 서버에서 만들어
   * 클라이언트 화면(`"use client"`)으로 건너가고, 세우는 쪽도 글자를 그대로 비교한다
   * (@dss/core/ui/quotes/quote-list-sort.ts). 바로 아래 휴지통 줄의 `deletedAt` 이
   * 같은 자리에서 같은 방식(`toISOString()`)을 쓴다.
   *
   * 🔴 **공용 화면 쪽에서는 선택이다**(@dss/core/ui/quotes/quote-list-rows.ts 의 같은
   * 이름 칸) — PO/내자의 조회는 아직 이 값을 싣지 않고, 싣기 전까지 그 목록은 지금
   * 그대로여야 한다. **이름과 모양을 바꾸지 마라**: 저쪽이 채우는 날 같은 이름 같은
   * 모양이어야 두 사이트가 같은 것을 가리킨다. `isApprovedForCurrentContent` 가 같은
   * 결로 갈라져 있다(여기선 필수, 공용에선 선택).
   *
   * 🔵 **내용이 한 글자도 안 바뀐 저장은 이 값을 올리지 않는다** — mutations/quotes.ts
   * 가 `UNCHANGED` 로 끝나면 UPDATE 자체를 하지 않기 때문이다. 쓰는 분이 말한
   * 「저장 기준」과 맞는 동작이다.
   */
  updatedAt: string;
};

/**
 * 목록. **부품 줄을 N+1 로 읽지 않는다** — 견적서 하나마다 한 번씩 읽으면 스무
 * 장짜리 목록에 스물한 번의 왕복이 생기고, 그 값은 장수만큼 그대로 늘어난다.
 * 내자 정리의 납기 요청일이 같은 이유로 같은 방식을 쓴다.
 *
 * 정렬은 **발행일자 내림차순 → 만든 시각 내림차순**이다. 최근에 낸 견적서를
 * 먼저 보는 것이 이 화면을 여는 목적이고, 같은 날 여러 장을 낸 경우가 실제로
 * 있어서(재견적) 그때 순서가 매번 달라지지 않도록 두 번째 기준을 둔다.
 * 견적서번호로 정렬하지 않는 것은 그것이 사람이 손으로 적는 값이라
 * 문자열 정렬이 발행 순서와 어긋날 수 있기 때문이다.
 */
export async function listQuotes(): Promise<QuoteListItem[]> {
  return selectQuoteList();
}

/** 접수 건 id 는 UUID 다. 다른 글자가 그대로 조회에 들어가면 Postgres 가 22P02 로
 *  던져 화면이 오류 페이지가 된다(queries/attachments.ts 와 같은 방어). */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * **이 접수 건**에 붙은 견적서. 수리 건 상세의 「견적서」 탭이 쓴다.
 *
 * 🔴 위 목록과 **같은 함수 몸통을 쓴다.** 조건 하나만 다르고 select·join·정렬·
 * 매핑이 전부 같아야 하기 때문이다 — 두 벌로 적어 두면 한쪽만 고쳐지는 날이
 * 오고, 그때 사람은 PO/내자 목록과 이 탭에서 **같은 견적서의 다른 금액**을 보게
 * 된다. 그 차이는 한참 뒤에 드러난다.
 *
 * 지운 장은 여기에도 나오지 않는다(`is_deleted = false`) — 휴지통은 PO/내자
 * 목록 화면에만 있다.
 */
export async function listQuotesForRepairCase(repairCaseId: string): Promise<QuoteListItem[]> {
  if (!UUID_PATTERN.test(repairCaseId)) return [];
  return selectQuoteList(eq(quotes.repairCaseId, repairCaseId));
}

/**
 * **이 내자 줄에 연결된 견적서.** 기타건 상세의 「견적서」 탭이 쓴다(2026-11-06).
 *
 * 받는 것은 내자 줄의 `quote_id` 다 — 한 줄이 가리키는 견적서는 많아야 한 장이라
 * 결과는 **0 또는 1 줄**이다. 그런데도 **목록 모양**으로 돌려주는 까닭은 그 탭이
 * 수리 건 탭과 **같은 공용 목록 화면**을 그리기 때문이다(QuoteListSlots). 한 장짜리
 * 전용 조회를 따로 만들면 금액 · 요약 줄 · 파일 딱지를 거기서 다시 짜게 되고, 그것이
 * 바로 「같은 견적서의 다른 금액」이 생기는 길이다.
 *
 * 🔴 **휴지통에 든 장은 빈 목록이다**(`is_deleted = false` — 위 둘과 같다). 연결은
 * 남아 있어도 보여 줄 장이 없다는 뜻이고, 그때 그 탭은 **내자 줄에 손으로 적힌
 * 견적서번호로 공유폴더만 찾는 갈래**로 간다(그 줄의 displayQuoteNumber 가 이미 손
 * 번호로 되돌아와 있다 — queries/domestic-orders.ts 의 매퍼).
 */
export async function listQuotesForDomesticOrder(quoteId: string | null): Promise<QuoteListItem[]> {
  if (quoteId === null || !UUID_PATTERN.test(quoteId)) return [];
  return selectQuoteList(eq(quotes.id, quoteId));
}

/**
 * 내자 줄이 가리키는 견적서 **여럿**(2026-12-02).
 *
 * 🔵 기타건은 한 줄에 견적서를 여러 장 단다 — 첫 줄은 내자 줄의 `quote_id` 이고
 * 둘째 줄부터는 딸린 표(domestic_order_quotes)의 `quote_id` 다.
 *
 * 🔴 **휴지통에 있는 장은 빠진다**(selectQuoteList 가 `is_deleted = false` 로
 * 좁힌다) — 바로 위 단수 함수와 같은 규칙이다. 빠진 줄은 「번호만 있는 줄」로
 * 떨어져 공유폴더만 찾는다.
 *
 * 🔵 **차례는 넘긴 순서가 아니다** — selectQuoteList 의 정렬을 그대로 따른다.
 * 화면이 쓰는 목록 한 벌이라 여기서 다른 차례를 만들면 같은 장이 탭마다 다른
 * 자리에 선다.
 */
export async function listQuotesForDomesticOrderQuoteIds(
  quoteIds: readonly (string | null)[]
): Promise<QuoteListItem[]> {
  // 🔴 중복을 턴다 — 첫 줄과 둘째 줄이 같은 견적서를 가리키면 목록에 두 번 선다.
  const ids = [...new Set(quoteIds.filter((id): id is string => id !== null && UUID_PATTERN.test(id)))];
  // 빈 배열을 inArray 에 넘기면 뜻 없는 SQL 이 된다.
  if (ids.length === 0) return [];
  return selectQuoteList(inArray(quotes.id, ids));
}

/**
 * 위 셋의 공통 몸통. `narrow` 는 `is_deleted = false` 에 **더해지는** 조건이다 —
 * 대신하지 않는다. 지운 장을 되살리는 통로가 이 함수를 통해 열리면 안 된다.
 */
async function selectQuoteList(narrow?: SQL): Promise<QuoteListItem[]> {
  const rows = await db
    .select({
      id: quotes.id,
      version: quotes.version,
      quoteNumber: quotes.quoteNumber,
      kind: quotes.kind,
      quoteDate: quotes.quoteDate,
      customerNameText: quotes.customerNameText,
      modelNameText: quotes.modelNameText,
      lotNumberText: quotes.lotNumberText,
      serialNumberText: quotes.serialNumberText,
      faultDescriptionText: quotes.faultDescriptionText,
      subject: quotes.subject,
      workCost: quotes.workCost,
      // 엑셀 전용 견적서의 금액은 품목이 아니라 손으로 적은 공급가액이다(2026-09-15 Q2).
      isExcelOnly: quotes.isExcelOnly,
      manualSupplyAmount: quotes.manualSupplyAmount,
      repairCaseId: quotes.repairCaseId,
      // 연결이 살아 있으면 진짜 인수번호, 아니면 이 표에 남은 글자.
      linkedIntakeNumber: repairCases.intakeNumber,
      intakeNumberText: quotes.intakeNumberText,
      createdAt: quotes.createdAt,
      // 목록이 발행일자 아래에 그리고, 그 칸으로 줄을 세운다(2026-12-14). 🔴 **정렬은
      // 화면이 한다** — 아래 orderBy 는 한 글자도 바뀌지 않았다(처음 그리는 차례는
      // 지금까지와 같은 발행일자 내림차순이어야 한다).
      updatedAt: quotes.updatedAt,
    })
    .from(quotes)
    .leftJoin(repairCases, eq(repairCases.id, quotes.repairCaseId))
    .where(narrow ? and(eq(quotes.isDeleted, false), narrow) : eq(quotes.isDeleted, false))
    .orderBy(desc(quotes.quoteDate), desc(quotes.createdAt));

  const quoteIds = rows.map((row) => row.id);
  const itemsByQuoteId = await loadItemsByQuoteId(quoteIds);
  // 결재 PDF · 엑셀이 붙어 있는가 — 부품 줄과 같이 **질의 한 번으로**(N+1 없음).
  const attachmentFlagsByQuoteId = await loadAttachmentFlagsByQuoteId(quoteIds);
  // 지금 내용 그대로 승인된 장 — 이것도 **질의 한 번**이다(2026-10-08).
  const approvedQuoteIds = await loadApprovedQuoteIds(rows);

  return rows.map((row) => {
    const items = itemsByQuoteId.get(row.id) ?? [];
    const attachmentFlags = attachmentFlagsByQuoteId.get(row.id);
    return {
      isExcelOnly: row.isExcelOnly,
      hasSignedPdf: attachmentFlags?.hasSignedPdf ?? false,
      hasExcel: attachmentFlags?.hasExcel ?? false,
      isApprovedForCurrentContent: approvedQuoteIds.has(row.id),
      id: row.id,
      kind: row.kind,
      version: row.version,
      quoteNumber: row.quoteNumber,
      quoteDate: row.quoteDate,
      customerName: row.customerNameText,
      modelName: row.modelNameText,
      lotNumber: row.lotNumberText,
      serialNumber: row.serialNumberText,
      faultDescription: row.faultDescriptionText,
      subject: row.subject,
      repairCaseId: row.repairCaseId,
      intakeNumber: row.linkedIntakeNumber ?? row.intakeNumberText,
      // 🔴 글자로 내려보낸다(위 타입의 그 주석) — 휴지통 줄의 deletedAt 과 같은 방식이다.
      //    `not null` 인 칸이라 null 갈래가 없다(schema/quotes.ts 의 updatedAt).
      updatedAt: row.updatedAt.toISOString(),
      summaryLine: buildQuoteSummaryLine({
        quoteNumber: row.quoteNumber,
        customerName: row.customerNameText,
        modelName: row.modelNameText,
        lotNumber: row.lotNumberText,
        serialNumber: row.serialNumberText,
        faultDescription: row.faultDescriptionText,
      }),
      // 서버가 금액을 셈하는 단 한 곳(domain/quote-list.ts) — 엑셀 전용 장은 손으로 적은
      // 공급가액이고, 그 값이 비어 있으면 null(화면이 「—」로 그린다).
      supplyAmount: quoteSupplyAmountOf({
        isExcelOnly: row.isExcelOnly,
        manualSupplyAmount: row.manualSupplyAmount,
        items,
        workCost: row.workCost,
      }),
      // 화면이 「n품목」으로 그리는 값이라 **품목 줄만 센다** — 설명 줄은 품목이
      // 아니다. 합계와 같은 잣대를 쓴다(domain/quote-list.ts 의 isQuoteAmountItemLine).
      itemCount: items.filter(isQuoteAmountItemLine).length,
    };
  });
}

/**
 * 지금 내용 그대로 승인된 장의 id 들 — 🔴 **질의 한 번으로**(2026-10-08).
 *
 * 🔴 **줄마다 묻지 않는다.** 한 장을 묻는 길은 이미 있지만
 * (queries/quote-approvals.ts 의 getQuoteApprovalProgress), 그것을 목록에서 줄마다
 * 부르면 스무 장짜리 목록에 스무 번의 왕복이 생긴다. 부품 줄 · 첨부 칸이 같은 이유로
 * 같은 모양을 쓴다. 그래서 **그 장들의 결재 행을 한 뭉치로 읽고**, 「가장 최근 행이
 * 무엇이며 그것이 지금 판에 대한 것인가」는 순수 함수가 가린다
 * (domain/quote-list.ts 의 approvedQuoteIdsForCurrentContent).
 *
 * `requested_at` 내림차순으로 읽는 것은 한 장을 묻는 그 조회와 **같은 답**이 나오게
 * 하기 위해서다(그쪽은 같은 정렬에 limit 1 이다).
 *
 * 판 번호는 이미 읽어 둔 목록 줄의 것을 그대로 쓴다 — 다시 읽지 않는다.
 */
async function loadApprovedQuoteIds(
  quoteRows: readonly { id: string; version: number }[]
): Promise<Set<string>> {
  if (quoteRows.length === 0) return new Set();

  const approvals = await db
    .select({
      quoteId: quoteApprovals.quoteId,
      status: quoteApprovals.status,
      quoteVersionAtRequest: quoteApprovals.quoteVersionAtRequest,
      requestedAt: quoteApprovals.requestedAt,
    })
    .from(quoteApprovals)
    .where(inArray(quoteApprovals.quoteId, quoteRows.map((row) => row.id)))
    .orderBy(desc(quoteApprovals.requestedAt));

  return approvedQuoteIdsForCurrentContent(approvals, quoteRows);
}

type QuoteAttachmentFlags = { hasSignedPdf: boolean; hasExcel: boolean };

/**
 * 여러 장의 결재 PDF · 엑셀 칸이 차 있는가를 **질의 한 번으로** 걷어 온다(2026-09-15 Q2).
 * 부품 줄(loadItemsByQuoteId)과 같은 까닭이다 — 장마다 한 번씩 물으면 목록 장수만큼
 * 왕복이 는다.
 *
 * 휴지통의 첨부는 세지 않는다(`is_deleted = false` — 부분 인덱스
 * attachments_quote_id_not_deleted_idx 를 타는 모양). 칸 교체로 밀려난 옛 파일은 휴지통에
 * 있으므로 여기서 빠진다.
 */
async function loadAttachmentFlagsByQuoteId(quoteIds: string[]): Promise<Map<string, QuoteAttachmentFlags>> {
  const flags = new Map<string, QuoteAttachmentFlags>();
  if (quoteIds.length === 0) return flags;

  const rows = await db
    .select({ quoteId: attachments.quoteId, category: attachments.category })
    .from(attachments)
    .where(and(inArray(attachments.quoteId, quoteIds), eq(attachments.isDeleted, false)));

  for (const row of rows) {
    if (row.quoteId === null) continue;
    const current = flags.get(row.quoteId) ?? { hasSignedPdf: false, hasExcel: false };
    if (row.category === "SIGNED_QUOTE_PDF") current.hasSignedPdf = true;
    if (row.category === "QUOTE_EXCEL") current.hasExcel = true;
    flags.set(row.quoteId, current);
  }
  return flags;
}

export type DeletedQuoteRow = {
  id: string;
  version: number;
  quoteNumber: string;
  quoteDate: string;
  summaryLine: string;
  subject: string;
  deletedAt: string | null;
  deleteReason: string | null;
};

/**
 * 휴지통. 지운 시각 내림차순 — 방금 지운 것을 되살리려고 여는 화면이다.
 *
 * 부품 줄은 읽지 않는다. 휴지통은 "무엇을 지웠는가"를 알아보고 되살리는 자리라
 * 금액까지 필요하지 않고, 목록 한 줄이면 어느 견적서인지 가려진다.
 */
export async function listDeletedQuotes(): Promise<DeletedQuoteRow[]> {
  const rows = await db
    .select({
      id: quotes.id,
      version: quotes.version,
      quoteNumber: quotes.quoteNumber,
      quoteDate: quotes.quoteDate,
      customerNameText: quotes.customerNameText,
      modelNameText: quotes.modelNameText,
      lotNumberText: quotes.lotNumberText,
      serialNumberText: quotes.serialNumberText,
      faultDescriptionText: quotes.faultDescriptionText,
      subject: quotes.subject,
      deletedAt: quotes.deletedAt,
      deleteReason: quotes.deleteReason,
    })
    .from(quotes)
    .where(eq(quotes.isDeleted, true))
    .orderBy(desc(quotes.deletedAt));

  return rows.map((row) => ({
    id: row.id,
    version: row.version,
    quoteNumber: row.quoteNumber,
    quoteDate: row.quoteDate,
    subject: row.subject,
    summaryLine: buildQuoteSummaryLine({
      quoteNumber: row.quoteNumber,
      customerName: row.customerNameText,
      modelName: row.modelNameText,
      lotNumber: row.lotNumberText,
      serialNumber: row.serialNumberText,
      faultDescription: row.faultDescriptionText,
    }),
    deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
    deleteReason: row.deleteReason,
  }));
}

/**
 * 여러 장의 부품 줄을 **질의 한 번으로** 걷어 와 장마다 묶는다. 위 '목록' 주석 참조.
 *
 * 🔴 **`kind` 를 함께 싣는다**(2026-09-16). 설명 줄은 합계에 들어가지 않는데,
 * 그 판단을 여기서 하지 않는 것은 **품목 줄이 무엇인가를 한 곳에서만 정하기**
 * 위해서다(domain/quote-list.ts 의 isQuoteAmountItemLine). 여기서 미리 걸러 버리면
 * 같은 규칙이 두 벌이 되고, 한쪽만 고쳐지는 날 목록의 금액과 줄 수가 서로 다른
 * 기준을 말하게 된다.
 */
async function loadItemsByQuoteId(quoteIds: string[]): Promise<Map<string, QuoteAmountLine[]>> {
  const grouped = new Map<string, QuoteAmountLine[]>();
  // inArray 에 빈 배열을 넘기면 뜻 없는 SQL 이 만들어진다. 읽을 장이 없으면
  // 질의 자체를 하지 않는 것이 맞다.
  if (quoteIds.length === 0) return grouped;

  const rows = await db
    .select({
      quoteId: quoteItems.quoteId,
      kind: quoteItems.kind,
      quantity: quoteItems.quantity,
      unitPrice: quoteItems.unitPrice,
    })
    .from(quoteItems)
    .where(inArray(quoteItems.quoteId, quoteIds))
    .orderBy(asc(quoteItems.lineNo));

  for (const row of rows) {
    const bucket = grouped.get(row.quoteId);
    const item: QuoteAmountLine = {
      kind: row.kind,
      quantity: row.quantity,
      unitPrice: row.unitPrice,
    };
    if (bucket) bucket.push(item);
    else grouped.set(row.quoteId, [item]);
  }
  return grouped;
}

/*
 * 견적서번호 중복 확인은 여기 없다 — mutations/quotes.ts 가 **트랜잭션 안에서**
 * 본다. 조회 함수로 빼 두면 확인과 저장 사이가 벌어져, 그 틈에 남이 같은 번호를
 * 쓰면 "화면은 괜찮다고 했는데 저장이 실패하는" 상태가 된다. 최종 판정은 어차피
 * 부분 unique 인덱스다(schema/quotes.ts).
 *
 * 공급처 드롭다운 목록도 새로 만들지 않는다. queries/domestic-orders.ts 의
 * listCustomerOptions 가 이미 같은 일을 한다.
 */

export type QuoteEditData = {
  id: string;
  version: number;
  quoteNumber: string;
  /**
   * 🔴 **앱이 다루는 종류만 온다**(QuoteKind — 목록의 StoredQuoteKind 와 다르다).
   * 아직 그릴 줄 모르는 종류는 **아예 오지 않는다** — 아래 getQuoteForEdit 의
   * 관문이 null 로 답한다. 2026-09-16 에 CABLE 이 그 목록에 들어와 케이블
   * 견적서도 이 관문을 지난다(validation/quote-input.ts 의 QUOTE_KINDS).
   */
  kind: QuoteKind;
  quoteDate: string;
  repairCaseId: string | null;
  intakeNumberText: string | null;
  customerId: string | null;
  customerNameText: string;
  modelNameText: string | null;
  lotNumberText: string | null;
  serialNumberText: string | null;
  faultDescriptionText: string | null;
  subject: string;
  validity: string | null;
  delivery: string | null;
  payment: string | null;
  /**
   * 특이사항 — 케이블 견적서 양식 10번(2026-09-16 — schema/quotes.ts 의 remarks).
   * 수정 화면이 케이블 견적서에서만 그리고, 그대로 다시 편다(왕복). 내자 · OH 는
   * 늘 null 이다 — 그 두 양식에 이 항목이 없다.
   */
  remarks: string | null;
  workCost: string;
  /**
   * 위 workCost 를 만든 근거. **다시 열었을 때 금액만 남고 무엇을 골랐는지
   * 사라지지 않게** 함께 싣는다(schema/quotes.ts 의 labor_* 주석).
   *
   * 이 기능이 생기기 전에 만든 견적서는 셋 다 비어 있다 — 그때는 작업을 고르는
   * 방법 자체가 없었다. 화면은 그 상태를 "아직 고른 적 없음"으로 그린다.
   */
  laborEquipmentKind: WorkflowKind | null;
  laborBaseCost: string | null;
  /**
   * 통전작업을 빼고 청구한 장인가, 그리고 **그때 실제로 뺀 금액**.
   *
   * 🔴 **다시 셈하지 않는다.** 저장된 이 두 값이 곧 근거다 — 통전 공수시간이나
   * 시간당 단가가 나중에 바뀌어도 이미 보낸 견적서는 그대로여야 한다
   * (schema/quotes.ts 의 그 항목).
   *
   * 옛 견적서는 `false` · `null` 이다. 그때는 제외할 방법 자체가 없었다.
   */
  powerTestExcluded: boolean;
  laborPowerTestDeduction: string | null;
  /**
   * 「① 조사작업」을 문서에서 빼는가 — 조사 칸을 손대서 비운 채 저장한 장이다
   * (schema/quotes.ts 의 그 항목). **다시 셈하지 않는다** — 옛 견적서의 빈 조사 칸과
   * 가르는 것이 이 저장된 결정뿐이다. 옛 견적서는 `false` 다.
   */
  investigationExcluded: boolean;
  /**
   * 출하 검사를 빼고 청구한 장인가(2026-12-10 — schema/quotes.ts 의 그 항목).
   *
   * 수정 화면이 체크 상자로 켜고 끄며, 이 값으로 다시 편다(왕복). **뺀 금액을 담는 짝
   * 칸은 없다** — 조사·서류와 같다(domain/quote-labor-cost.ts 머리말).
   *
   * 🔴 **문서는 이 칸을 읽지 않는다** — 견적서의 구역은 조사 · 수리 · 통전 셋뿐이라
   * 출하 검사는 적히는 자리가 없다. 금액만 빠진다. 옛 견적서는 `false` 지만, 그 판의
   * 마이그레이션이 `investigation_excluded = true` 인 장만 함께 켰다.
   */
  outgoingInspectionExcluded: boolean;
  /**
   * 서류작업을 빼고 청구한 장인가(2026-09-16 — schema/quotes.ts 의 그 항목).
   *
   * 수정 화면이 체크 상자로 켜고 끄며, 이 값으로 다시 편다(왕복). **뺀 금액을 담는 짝
   * 칸은 없다** — 조사와 같다(domain/quote-labor-cost.ts 머리말).
   *
   * 🔴 **문서는 이 칸을 읽지 않는다** — 견적서의 구역은 조사 · 수리 · 통전 셋뿐이라
   * 서류작업은 적히는 자리가 없다. 금액만 빠진다. 옛 견적서는 `false` 다.
   */
  documentExcluded: boolean;
  /**
   * 엑셀 전용 견적서인가 · 손으로 적은 공급가액(2026-09-15 Q2 — schema/quotes.ts). 엑셀
   * 전용 장은 품목이 없고, 받기(/api/quotes/{id}/xlsx)가 앱 양식 대신 붙인 엑셀을 내려준다.
   * 옛 견적서는 `false` · `null` 이다.
   */
  isExcelOnly: boolean;
  manualSupplyAmount: string | null;
  repairTasks: {
    /** 카탈로그의 그 줄. 지워졌으면 null 일 수 있다(참고용). */
    taskId: string | null;
    taskNameText: string;
    hours: number;
    /** 그때의 시간당 작업비. 지금 값으로 다시 셈하지 않는다. */
    hourlyRate: string;
  }[];
  /**
   * 견적서에 적히는 작업 내역(조사/수리/통전). 묶음 안의 차례대로 온다.
   *
   * 이 기능이 생기기 전에 만든 견적서는 빈 배열이다 — 그때는 적을 방법이
   * 없었다. 화면은 그때 양식의 기본 목록으로 채워 준다.
   */
  workScopeLines: { section: QuoteWorkScopeSection; text: string }[];
  /**
   * 🔴 **금액이 있는 품목 줄만 온다** — **문서로 나가는 쪽**이 읽는 목록이다
   * (미리보기 QuotePrintView · xlsx 생성기 services/quote-workbook.ts). 그 둘은
   * 수량 · 단가가 반드시 있다는 것에 기대어 셈하므로, 설명 줄이 섞이면 0원짜리
   * 품목이 문서에 찍히거나 합계가 어긋난다. 그래서 수량 · 단가가 **여기서는 비지
   * 않는다** — DB 칸이 nullable 이 된 것(0101)은 설명 줄 하나 때문이고, 품목 줄에는
   * 언제나 있다(CHECK quote_items_item_line_amounts_required).
   *
   * 🔴 규격(part_spec_text)도 여기 없다 — 내자 · OH 양식에는 규격 칸이 없다.
   * **고치는 화면은 이 목록이 아니라 아래 itemLines 를 편다.**
   */
  items: {
    partId: string | null;
    partNameText: string;
    isOverhaulPart: boolean;
    quantity: number;
    unitPrice: string;
  }[];
  /**
   * ==========================================================================
   * 🔴 품목 표 **전체** — 설명 줄까지, 적힌 차례 그대로 (2026-09-16 케이블 ③)
   * ==========================================================================
   * **고치는 화면(QuoteEditForm)이 이것으로 표를 다시 편다.** 위 items 와 같은
   * 줄들을 담지만 셋이 다르다:
   *
   *   · 설명 줄(kind = "NOTE")이 **빠지지 않는다.** 빠지면 케이블 견적서를 다시
   *     열었을 때 설명 줄이 사라지고, 저장하는 순간 영영 없어진다.
   *   · **규격**을 싣는다 — 케이블 양식의 셋째 칸이다.
   *   · 그래서 수량 · 단가가 **null 일 수 있다**(설명 줄).
   *   · 🔴 **작성자만 보는 칸이 하나 더 있다**(2026-10-16 — 아래 QuoteEditItemLine 의
   *     `inventoryPartNo`). 그래서 이 목록의 형은 문서 쪽이 받는 형보다 **넓다** —
   *     인쇄 · 엑셀은 QuotePrintableItemLine 으로 받아 그 칸을 못 본다.
   *
   * 차례가 곧 뜻이다 — 설명 줄이 어느 품목 묶음 **위에** 붙는지가 그 줄의 내용이다.
   * 그래서 종류로 나누지 않고 line_no 순서 그대로 한 목록으로 준다.
   *
   * 🔴 위 items 와 **두 벌이 아니다**: 문서로 나가는 쪽(양식 셋을 채우는 코드)과
   * 고치는 쪽이 필요로 하는 모양이 서로 다르고, 한쪽으로 합치면 문서 쪽이 설명
   * 줄을 만난다. 둘 다 같은 조회 결과(itemRows) 하나에서 갈라 나온다.
   */
  itemLines: QuoteEditItemLine[];
};

/**
 * ============================================================================
 * 품목 표 한 줄 중 **문서로 나가도 되는 칸만** (2026-10-16)
 * ============================================================================
 * 위 itemLines 의 줄에서 **작성자만 보는 칸을 뺀** 모양이다. 인쇄 화면(QuotePrintView)과
 * 엑셀(server/services/quote-workbook.ts)이 **이 형으로 받는다** — 그래서 그 둘은 뺀 칸을
 * 읽을 수조차 없고, 실수로 옮겨 적는 일이 **컴파일에서 막힌다.**
 *
 * 🔴 두 형을 하나로 합치지 않는다. 합치는 순간 「누가 무엇을 봐도 되는가」가 **아무 데도
 *    적혀 있지 않은 규칙**이 되고, 지키는 것은 「지금 아무도 안 읽는다」뿐이다.
 * ============================================================================
 */
export type QuotePrintableItemLine = {
  partId: string | null;
  kind: QuoteItemKind;
  partNameText: string;
  partSpecText: string | null;
  isOverhaulPart: boolean;
  quantity: number | null;
  unitPrice: string | null;
};

/**
 * 고치는 화면이 받는 한 줄 — 위 문서용 칸들에 **작성자만 보는 칸 하나**가 더 붙는다.
 *
 * 🔴 `inventoryPartNo` 는 그 줄을 **어느 재고 관리 부품에서 집어 왔는가**다
 * (quote_items.inventory_part_no). 수정 화면이 이 값으로 줄의 기억을 되살려,
 * 다시 열어도 작성자용 상세가 보이고 품명을 손봐도 단가가 살아남게 한다
 * (규칙은 수정 화면 곁의 `quoteRestoredPickedPart` 한 곳에 있다).
 *
 * 🔴 **null 이 정상이다** — 손으로 적은 줄 · 설명 줄 · 이 칸이 생기기 전에 저장된 줄이
 *    전부 null 이고, null 은 「집어 넣은 적이 없다」는 뜻이다.
 * 🔴 **문서로 나가지 않는다.** 견적서는 고객사로 나가는 종이이고 이 번호는 우리 쪽 열쇠다.
 *    나가는 쪽은 바로 위 QuotePrintableItemLine 으로 받아 이 칸을 아예 못 본다.
 */
export type QuoteEditItemLine = QuotePrintableItemLine & {
  inventoryPartNo: number | null;
};

/**
 * 수정 폼이 여는 한 장. **version 을 반드시 함께 싣는다** — 저장할 때 되돌려
 * 보낼 낙관적 잠금 토큰이고, 폼을 열 때 따로 한 번 더 읽으면 그 사이의 변경을
 * 놓친다.
 *
 * 지워진 장은 null 이다. 목록에 없는 것을 주소로 열 수 있으면 휴지통이 뜻을
 * 잃는다(mutations 의 '지워진 장은 고칠 수 없다'와 같은 판단).
 */
export async function getQuoteForEdit(id: string): Promise<QuoteEditData | null> {
  const [row] = await db
    .select({
      id: quotes.id,
      version: quotes.version,
      quoteNumber: quotes.quoteNumber,
      kind: quotes.kind,
      quoteDate: quotes.quoteDate,
      repairCaseId: quotes.repairCaseId,
      intakeNumberText: quotes.intakeNumberText,
      customerId: quotes.customerId,
      customerNameText: quotes.customerNameText,
      modelNameText: quotes.modelNameText,
      lotNumberText: quotes.lotNumberText,
      serialNumberText: quotes.serialNumberText,
      faultDescriptionText: quotes.faultDescriptionText,
      subject: quotes.subject,
      validity: quotes.validity,
      delivery: quotes.delivery,
      payment: quotes.payment,
      remarks: quotes.remarks,
      workCost: quotes.workCost,
      laborEquipmentKind: quotes.laborEquipmentKind,
      laborBaseCost: quotes.laborBaseCost,
      powerTestExcluded: quotes.powerTestExcluded,
      laborPowerTestDeduction: quotes.laborPowerTestDeduction,
      investigationExcluded: quotes.investigationExcluded,
      outgoingInspectionExcluded: quotes.outgoingInspectionExcluded,
      documentExcluded: quotes.documentExcluded,
      isExcelOnly: quotes.isExcelOnly,
      manualSupplyAmount: quotes.manualSupplyAmount,
    })
    .from(quotes)
    .where(and(eq(quotes.id, id), eq(quotes.isDeleted, false)))
    .limit(1);

  if (!row) return null;

  /**
   * 🔴 **아직 다루지 못하는 종류는 열지 않는다**(2026-09-16).
   *
   * 그 값을 아는 종류로 접으면 **다른 종류의 양식으로 문서가 나간다** — 그 편이 못
   * 여는 것보다 나쁘다. 그래서 목록(있는 그대로 보여 준다)과 달리 여기서는 **없는
   * 장으로 답한다.**
   *
   * 판정을 isQuoteKind 에 맡긴 것은 일부러다 — 「앱이 다루는 종류」 목록이 한
   * 곳(QUOTE_KINDS)뿐이라, 거기에 종류가 들어오는 순간 이 관문도 함께 열린다.
   * CABLE 은 2026-09-16 에 그렇게 열렸다(케이블 ③ — 화면이 그 종류를 그릴 줄 알게 됐다).
   */
  if (!isQuoteKind(row.kind)) return null;
  const kind = row.kind;

  const itemRows = await db
    .select({
      partId: quoteItems.partId,
      partNameText: quoteItems.partNameText,
      partSpecText: quoteItems.partSpecText,
      isOverhaulPart: quoteItems.isOverhaulPart,
      kind: quoteItems.kind,
      quantity: quoteItems.quantity,
      unitPrice: quoteItems.unitPrice,
      /**
       * 🔴 **칸을 하나씩 적는다** — `select()` 로 표를 통째로 긁지 않는다. 이 조회가
       * 내주는 값은 문서로도 흘러가므로, 표에 칸이 느는 날 **아무도 모르게 따라 나가는**
       * 자리가 되면 안 된다(mutations/attachment-purge.ts 의 같은 항목).
       */
      inventoryPartNo: quoteItems.inventoryPartNo,
    })
    .from(quoteItems)
    .where(eq(quoteItems.quoteId, id))
    .orderBy(asc(quoteItems.lineNo));

  /**
   * 한 조회에서 **두 모양**이 갈라져 나온다(위 QuoteEditData 의 items · itemLines).
   *
   *  · items     문서로 나가는 쪽이 읽는다 — **품목 줄만**, 수량 · 단가가 반드시 있다.
   *  · itemLines 고치는 화면이 읽는다 — **설명 줄까지 차례 그대로**, 규격도 함께.
   *
   * 🔴 **갈라지는 자리가 여기다.** 재고 관리의 부품 번호는 **아래 itemLines 쪽에만** 적는다 —
   *    위 items 는 인쇄 화면과 엑셀 넷이 읽는 목록이고, 그 번호는 우리 쪽 열쇠라 고객사가
   *    받는 종이에 닿을 길이 있으면 안 된다(위 QuoteEditItemLine 의 그 항목).
   */
  const items = itemRows.filter(isQuoteAmountItemLine).map((item) => ({
    partId: item.partId,
    partNameText: item.partNameText,
    isOverhaulPart: item.isOverhaulPart,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
  }));
  const itemLines = itemRows.map((item) => ({
    partId: item.partId,
    kind: item.kind,
    partNameText: item.partNameText,
    partSpecText: item.partSpecText,
    isOverhaulPart: item.isOverhaulPart,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    inventoryPartNo: item.inventoryPartNo,
  }));

  // 고른 수리 작업. **그때 값의 사본**이라 카탈로그를 조인하지 않는다 —
  // 조인하면 단가가 오른 뒤 옛 견적서의 근거가 소리 없이 바뀐다.
  const repairTasks = await db
    .select({
      taskId: quoteRepairTasks.taskId,
      taskNameText: quoteRepairTasks.taskNameText,
      hours: quoteRepairTasks.hours,
      hourlyRate: quoteRepairTasks.hourlyRate,
    })
    .from(quoteRepairTasks)
    .where(eq(quoteRepairTasks.quoteId, id))
    .orderBy(asc(quoteRepairTasks.lineNo));

  // 작업 내역. 묶음 안의 차례대로 — 문서에 적히는 순서 그대로다.
  const workScopeLines = await db
    .select({ section: quoteWorkScopeLines.section, text: quoteWorkScopeLines.text })
    .from(quoteWorkScopeLines)
    .where(eq(quoteWorkScopeLines.quoteId, id))
    .orderBy(asc(quoteWorkScopeLines.section), asc(quoteWorkScopeLines.lineNo));

  // kind 를 따로 싣는 것은 위 관문이 좁혀 둔 값을 쓰기 위해서다 — `...row` 는
  // DB 가 내주는 넓은 값(CABLE 포함)을 그대로 펴 놓는다.
  return { ...row, kind, items, itemLines, repairTasks, workScopeLines };
}

/**
 * 인수번호 하나로 견적서 상단을 채울 값 — 🔴 **A/S DB 가 아는 것이 여기까지다**.
 *
 * 2026-10-16 까지는 이 타입에 **출고된 부품**과 **O/H 템플릿 부품**이 함께 들어 있었다.
 * 그 둘은 2026-10 조각 10~12 에서 **재고 관리로 옮겨갔고**, A/S 의 재고 표에는 더 이상
 * 아무것도 쌓이지 않는다 — 그대로 두면 「이 건에 나간 부품이 없다」는 거짓말이 된다.
 * 지금은 `lib/server/quote-intake-lookup.ts` 가 이 값에 저쪽에서 받아 온 두 목록을
 * 붙여 화면으로 올린다(그 파일 머리말).
 */
export type QuoteIntakeCase = {
  repairCaseId: string;
  intakeNumber: string;
  customerId: string | null;
  customerName: string | null;
  modelName: string | null;
  /** L/N — 목록·양식 모두에서 S/N 과 헷갈리기 쉬운 자리다(domain/quote-list.ts). */
  lotNumber: string | null;
  serialNumber: string | null;
  faultDescription: string | null;
  /**
   * 제품 **개체**의 id. 🔴 **화면으로 내려보내는 값이 아니다** — 재고 관리에 O/H 템플릿을
   * 물을 열쇠(제품 **모델** id)를 얻는 데만 쓰고, 서버 쪽에서 떼어 낸다. 개체가 안 붙은
   * 건이 있다(mock 에서 온 건 · 모델명만 적힌 건) — 그때는 null 이고 오류가 아니다.
   */
  productId: string | null;
};

/**
 * 인수번호 하나로 접수 건을 찾는다.
 *
 * 못 찾으면 null 이다. 아직 접수되지 않은 건으로 먼저 견적을 내는 일이 있어서
 * **오류가 아니다**(server/actions/quotes.ts 의 같은 항목).
 *
 * ── 지워진 접수 건도 찾는다 ─────────────────────────────────────────────
 * is_deleted 로 좁히지 않는다. 휴지통에 있는 건이라도 그 건으로 이미 견적을
 * 냈거나 내야 할 수 있고, 여기서 막으면 사람은 같은 값을 손으로 다시 적게 된다.
 * 보이지 않는 자료를 새로 만들어 주는 것이 아니라 **이미 시스템에 있는 값을
 * 옮겨 적어 주는 일**이라, 읽기 권한이 있는 사람에게 숨길 이유가 없다.
 *
 * ── 🔴 여기서 바깥 시스템을 부르지 않는다 ───────────────────────────────
 * 이 파일은 DB 질의 모듈이다. 재고 관리를 부르는 일은 `lib/server/quote-intake-lookup.ts`
 * 가 하고, 이 함수는 그 모듈이 쓰는 **한 조각**으로 남는다 — 섞으면 파일의 성격이
 * 무너지고, 시험이 DB 를 세워 재는 방식과도 맞지 않는다.
 */
export async function lookupIntakeForQuote(intakeNumber: string): Promise<QuoteIntakeCase | null> {
  const [row] = await db
    .select({
      repairCaseId: repairCases.id,
      intakeNumber: repairCases.intakeNumber,
      customerId: repairCases.customerId,
      customerName: customers.name,
      modelName: products.modelName,
      lotNumber: products.lotNumber,
      serialNumber: products.serialNumber,
      faultDescription: repairCases.reportedSymptom,
      productId: repairCases.productId,
    })
    .from(repairCases)
    .leftJoin(customers, eq(customers.id, repairCases.customerId))
    .leftJoin(products, eq(products.id, repairCases.productId))
    .where(eq(repairCases.intakeNumber, intakeNumber))
    .limit(1);

  return row ?? null;
}

/**
 * 이 수리 건의 **가장 최근 내자(DOMESTIC) 견적서** 한 장과 그 부품 줄.
 *
 * O/H 견적서를 쓸 때 그 줄들을 물려받으려고 읽는다(2026-12-04 사용자 요청 —
 * 까닭 전문은 domain/quote-domestic-carryover.ts 머리말).
 *
 * 🔴 **한 장만 읽는다**(2026-12-04 사용자 결정). 한 건에 내자가 여럿인 경우가
 * 실제로 있고(개발 DB 에 세 장짜리 건이 있다), 전부 합치면 같은 부품이 장마다
 * 다른 금액으로 여러 줄 뜬다 — 어느 값으로 청구할지 사람이 알 수 없게 된다.
 *
 * 🔴 차례는 **이 파일의 다른 「최근」과 같은 자**다 — `quote_date` 내림, 같으면
 * `created_at` 내림(목록·드롭다운이 쓰는 그 정렬). 자를 따로 두면 사람이 목록에서
 * 맨 위로 본 장과 여기서 물려받는 장이 **다른 날**이 온다.
 *
 * 🔵 **치운 견적서는 안 읽는다.** 휴지통에 넣은 장의 금액을 물려받으면 지운 뜻이
 * 화면에서 되살아난다. (인수번호로 접수 건을 찾을 때 지워진 건까지 보는 것과는
 * 다른 판단이다 — 그쪽은 「그 건으로 이미 견적을 냈다」는 사실을 살리는 일이고,
 * 이쪽은 **버린 값을 다시 쓰는** 일이다.)
 *
 * 못 찾으면 null 이다 — 내자 견적서를 아직 안 쓴 건이 정상이라 오류가 아니다.
 */
export async function findLatestDomesticQuoteForCarryover(
  repairCaseId: string
): Promise<QuoteDomesticCarryover | null> {
  const [quote] = await db
    .select({
      id: quotes.id,
      quoteNumber: quotes.quoteNumber,
      quoteDate: quotes.quoteDate,
    })
    .from(quotes)
    .where(
      and(
        eq(quotes.repairCaseId, repairCaseId),
        eq(quotes.kind, "DOMESTIC"),
        eq(quotes.isDeleted, false)
      )
    )
    .orderBy(desc(quotes.quoteDate), desc(quotes.createdAt))
    .limit(1);
  if (!quote) return null;

  /**
   * 🔴 **칸을 하나씩 적는다** — 이 값은 견적서 폼을 거쳐 문서로도 흘러가므로,
   * 표에 칸이 느는 날 아무도 모르게 따라 나가는 자리가 되면 안 된다(바로 위
   * getQuoteForEdit 의 같은 항목).
   */
  const rows = await db
    .select({
      lineNo: quoteItems.lineNo,
      kind: quoteItems.kind,
      partNameText: quoteItems.partNameText,
      quantity: quoteItems.quantity,
      unitPrice: quoteItems.unitPrice,
      inventoryPartNo: quoteItems.inventoryPartNo,
    })
    .from(quoteItems)
    .where(eq(quoteItems.quoteId, quote.id))
    .orderBy(asc(quoteItems.lineNo));

  return toQuoteDomesticCarryover(
    { quoteId: quote.id, quoteNumber: quote.quoteNumber, quoteDate: quote.quoteDate },
    rows
  );
}

/**
 * 내자 정리 폼의 견적서 드롭다운. 살아 있는 견적서만, 최근 발행순으로.
 *
 * 목록 한 줄을 그대로 준다 — 사람이 고를 때 보는 것이 `DSS 2026-077 ICD
 * CFK300FH-IC2 …` 이고, 번호만 보여 주면 같은 모델의 여러 장 중 어느 것인지
 * 가릴 수 없다(domain/quote-list.ts).
 *
 * `repairCaseId` 는 글자로 그리는 값이 아니다 — 폼이 **지금 고른 수리 건의
 * 견적서만** 후보로 남기는 데 쓴다(domain/quote-link-options.ts). NULL 이면
 * 수리 건이 붙지 않은 견적서라 어느 건의 후보에도 뜨지 않는다.
 */
export async function listQuoteOptions(): Promise<
  {
    id: string;
    summaryLine: string;
    quoteDate: string;
    repairCaseId: string | null;
    /**
     * 🔵 **기타건에서만 쓴다**(2026-12-02). 수리 건이 없는 줄은 "어느 건의
     * 견적서인가"를 물을 기준이 없어 후보가 늘 비어 있었다 — 거기서 고객사로
     * 좁힌다(domain/quote-link-options.ts).
     * 🔴 **이름 글자가 아니라 id 다.** customer_name_text 로 맞추면 거래처 이름을
     * 바꾼 날 조용히 어긋나고, 아무도 신고하지 않는다.
     * 🔵 null 일 수 있다 — 마스터에 없는 거래처로 발행한 장이 있다(그 표의 칸 주석).
     */
    customerId: string | null;
  }[]
> {
  const rows = await db
    .select({
      id: quotes.id,
      repairCaseId: quotes.repairCaseId,
      customerId: quotes.customerId,
      quoteNumber: quotes.quoteNumber,
      quoteDate: quotes.quoteDate,
      customerNameText: quotes.customerNameText,
      modelNameText: quotes.modelNameText,
      lotNumberText: quotes.lotNumberText,
      serialNumberText: quotes.serialNumberText,
      faultDescriptionText: quotes.faultDescriptionText,
    })
    .from(quotes)
    .where(eq(quotes.isDeleted, false))
    .orderBy(desc(quotes.quoteDate), desc(quotes.createdAt));

  return rows.map((row) => ({
    id: row.id,
    quoteDate: row.quoteDate,
    repairCaseId: row.repairCaseId,
    customerId: row.customerId,
    summaryLine: buildQuoteSummaryLine({
      quoteNumber: row.quoteNumber,
      customerName: row.customerNameText,
      modelName: row.modelNameText,
      lotNumber: row.lotNumberText,
      serialNumber: row.serialNumberText,
      faultDescription: row.faultDescriptionText,
    }),
  }));
}
