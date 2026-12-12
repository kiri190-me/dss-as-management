import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { QUOTE_EXCEL_MISSING_MESSAGE, decideQuoteDownloadSource } from "@/app/api/quotes/[id]/xlsx/download-source";
import { QuoteAttachmentRejectedError, createAttachmentRecord } from "@/lib/db/mutations/attachments";
import { recordQuoteExport } from "@/lib/db/mutations/quote-exports";
import { listLiveQuoteAttachments } from "@/lib/db/queries/attachments";
import { getQuoteForEdit, type QuoteEditData } from "@/lib/db/queries/quotes";
import { MAX_ATTACHMENT_SIZE_BYTES, canonicalMimeTypeForExtension } from "@/lib/domain/attachment-allowlist";
import { liveQuoteAttachmentInSlot } from "@/lib/domain/attachment-category";
import { decideAttachmentDownload } from "@/lib/domain/attachment-download-policy";
import { AttachmentPathError, buildQuoteAttachmentStoredPath } from "@/lib/domain/attachment-path";
import { quoteArchiveFileName, type QuoteArchiveNamingInput } from "@/lib/domain/quote-archive-naming";
import {
  QUOTE_DOCUMENT_UNSUPPORTED_MESSAGE,
  canRenderQuoteDocument,
} from "@/lib/domain/quote-document-support";
import { buildQuoteFileName, type QuoteFileExtension } from "@/lib/domain/quote-file-name";
import type {
  QuoteIssueArchiveResult,
  QuoteIssueAttachmentResult,
  QuoteIssueResult,
} from "@/lib/domain/quote-issue-result";
import { getAttachmentStorage } from "@/lib/storage/local-fs-adapter";
import { resolveQuoteArchiveRoot, saveToQuoteArchive } from "@/lib/storage/quote-archive";
import { QuoteTemplateError } from "@/lib/storage/quote-template";
import { AttachmentTooLargeError, type StorageAdapter } from "@/lib/storage/storage-adapter";
import { isValidQuoteId, type QuoteKind } from "@/lib/validation/quote-input";
import { parseWorkbookSheets, setActiveSheet } from "@/lib/xlsx/active-sheet";
import {
  HANDWRITTEN_QUOTE_READ_LIMITS,
  readHandwrittenQuoteWorkbook,
} from "@/lib/xlsx/handwritten-quote-reader";
import { WORKBOOK_PART } from "@/lib/xlsx/workbook-parts";
import { ZipArchive } from "@/lib/xlsx/zip-reader";
import { renderQuoteWorkbook } from "./quote-workbook";

/**
 * ============================================================================
 * 수정 권한자의 [견적서 받기] — 만들고 · 공유폴더에 꽂고 · 첨부 칸에 올리고 · 돌려준다
 * ============================================================================
 * POST /api/quotes/{id}/issue 가 부르는 중심 함수다(2026-09-15 사용자 결정 1~4).
 * 결재 PDF 를 올린 뒤의 공유폴더 복사(archiveSignedQuotePdf)도 여기 있다.
 *
 * 🔴 2026-10-06 — **[저장]에 딸려 나가는 길**(archiveQuoteDocumentOnSave)이 하나 더 붙었다.
 * 같은 ①②③ 도우미를 그대로 쓰고 ④(바이트 돌려주기)와 감사만 하지 않는다. 그 함수의
 * 머리말이 아래쪽에 따로 있다. 🔴 **이 통로(issueQuoteFile)의 동작은 그대로다.**
 *
 * ── 권한은 보지 않는다 ──────────────────────────────────────────────────
 * quotes WRITE · 출처 · 세션은 라우트가 이미 봤다. 이 함수는 자료의 규칙만 본다 — 휴지통
 * 견적서는 없는 것이고(getQuoteForEdit 가 null), 첨부 칸의 휴지통 판정은 행을 넣는
 * mutation 이 견적서 행을 잠근 트랜잭션에서 다시 한다.
 *
 * ── 일반 견적서 ─────────────────────────────────────────────────────────
 *  1) 채우기 — GET 과 **같은 함수**(quote-workbook.ts). 같은 입력이면 같은 바이트다(zip 의
 *     시각을 고정한다 — xlsx/zip-writer.ts).
 *  2) 공유폴더 저장(루트가 있으면) — 같은 바이트의 파일이 이미 있으면 새로 쓰지 않는다
 *     (storage/quote-archive.ts 의 「내용이 같으면 새로 쓰지 않는다」).
 *  3) 「수기 견적서 엑셀」 칸 — 칸의 지금 파일이 새 바이트와 **같은 sha256** 이면 올리지 않는다
 *     (unchanged). 다르면 올리기 통로와 같은 차례로 올린다: writeTemp → commit →
 *     createAttachmentRecord(칸 교체 · FILE_UPLOAD 감사, 한 트랜잭션). 원래 이름은 공유폴더에
 *     쓴 파일의 이름이다(꺼졌거나 실패했으면 번호 없는 이름 규칙 값).
 *  4) 감사(EXCEL_EXPORT) — GET 과 같은 자리 · 같은 값. 그다음에 바이트를 돌려준다.
 *
 * ── 엑셀 전용 견적서 ────────────────────────────────────────────────────
 * 붙인 엑셀이 곧 문서다 — GET 과 같은 고르기(download-source.ts)와 같은 검사 판정
 * (decideAttachmentDownload)을 거쳐 저장소에서 읽고, 공유폴더에 **복사만** 한다(붙인 파일의
 * 확장자 그대로). 칸은 건드리지 않는다(skipped).
 *
 * 🔴 2026-12-13 — 그 **공유폴더 사본만** 그 견적서 종류의 탭을 활성으로 세워서 꽂는다
 * (withQuoteKindSheetActive). **돌려주는 바이트는 붙인 파일 그대로**다(그 자리의 머리말).
 *
 * ── 공유폴더 · 첨부가 실패해도 내려받기는 된다 ─────────────────────────────
 * 둘 다 결과로만 알린다(사용자 결정 4). 이 함수가 실패로 끝나는 것은 GET 이 실패하는
 * 자리(견적서 없음 · 양식 · 붙인 엑셀 없음 · 검사 · 저장소 경로)뿐이다.
 *
 * ── 로그 ────────────────────────────────────────────────────────────────
 * 오류 객체를 통째로 넘기지 않는다 — fs · DB 오류의 message 에는 경로 · 입력값이 섞인다.
 * 견적서 id · 단계 · 오류 코드 · 짧은 사유만 남긴다.
 * ============================================================================
 */

/** 앱 양식을 채운 파일의 형식 — GET 받기 통로의 Content-Type 과 같은 값이다. */
const XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const QUOTE_NOT_FOUND_MESSAGE = "해당 견적서를 찾을 수 없습니다.";
const RENDER_FAILED_MESSAGE = "견적서를 만들지 못했습니다. 관리자에게 문의해 주세요.";
const STORED_PATH_INVALID_MESSAGE = "파일 경로를 확인할 수 없습니다. 관리자에게 문의해 주세요.";
const STORED_FILE_MISSING_MESSAGE = "저장된 파일을 찾을 수 없습니다. 관리자에게 문의해 주세요.";

const SLOT_TOO_LARGE_REASON = "견적서 파일이 20MB를 넘어 첨부 칸에 올리지 못했습니다.";
const SLOT_STORAGE_FAILED_REASON = "첨부 칸에 올릴 파일을 저장하지 못했습니다.";
const SLOT_RECORD_FAILED_REASON = "첨부 기록을 저장하지 못해 첨부 칸에 올리지 못했습니다.";

const SIGNED_PDF_QUOTE_MISSING_REASON = "견적서를 찾을 수 없어 결재 PDF 를 공유폴더에 복사하지 못했습니다.";
const SIGNED_PDF_READ_FAILED_REASON = "결재 PDF 를 읽지 못해 공유폴더에 복사하지 못했습니다.";

/** 실패 — 라우트가 GET 과 같은 코드 · 응답 코드로 바꾼다. */
export type QuoteIssueFailureCode =
  /** 견적서가 없다 · 휴지통이다 · 붙인 엑셀의 실물이 없다. */
  | "NOT_FOUND"
  /** 엑셀 전용 견적서인데 붙인 엑셀이 없다. */
  | "EXCEL_NOT_ATTACHED"
  /**
   * 🔴 앱 양식이 아직 없는 종류다 — 케이블 견적서(2026-09-16). GET 받기 통로와 **같은
   * 판정 · 같은 문장**이고, 라우트가 501 로 바꾼다(domain/quote-document-support.ts).
   */
  | "KIND_NOT_SUPPORTED"
  /** 붙인 엑셀이 악성코드 검사에 막혔다. */
  | "SCAN_BLOCKED"
  /** 원본 양식을 읽지 못했다. */
  | "TEMPLATE_UNAVAILABLE"
  /** 양식을 채우지 못했다. */
  | "RENDER_FAILED"
  /** 붙인 엑셀의 저장 경로가 저장 루트를 벗어난다. */
  | "STORAGE_FAILED";

export type IssueQuoteFileInput = {
  quoteId: string;
  actorUserId: string;
  /** 공유폴더 루트(resolveQuoteArchiveRoot). null 이면 저장이 꺼져 있다. 시험은 임시 폴더를 준다. */
  archiveRoot: string | null;
  /** 첨부 저장소(getAttachmentStorage). 시험은 임시 폴더의 어댑터를 준다. */
  storage: StorageAdapter;
};

export type IssueQuoteFileOutcome =
  | {
      ok: true;
      bytes: Buffer;
      /** 내려받는 파일 이름 — 기존 이름 규칙(buildQuoteFileName) 그대로. */
      fileName: string;
      contentType: string;
      result: QuoteIssueResult;
    }
  | { ok: false; code: QuoteIssueFailureCode; message: string };

export async function issueQuoteFile(input: IssueQuoteFileInput): Promise<IssueQuoteFileOutcome> {
  // 형식이 틀린 id 로 DB 를 때리지 않는다(라우트도 먼저 거른다).
  if (!isValidQuoteId(input.quoteId)) return fail("NOT_FOUND", QUOTE_NOT_FOUND_MESSAGE);

  // 지워진 장은 없는 것이다 — 휴지통 견적서를 주소만으로 공유폴더에 꽂을 수 없다.
  const quote = await getQuoteForEdit(input.quoteId);
  if (!quote) return fail("NOT_FOUND", QUOTE_NOT_FOUND_MESSAGE);

  /**
   * 🔴 앱 양식이 아직 없는 종류(케이블)는 **여기서 멈춘다** — GET 받기 통로와 같은 판정
   * 하나를 본다(domain/quote-document-support.ts). 이 통로는 만든 파일을 **공유폴더와
   * 첨부 칸에 남기므로**, 잘못된 문서가 나가면 사람의 서류함에까지 들어간다.
   * 엑셀 전용 장은 앱 양식을 쓰지 않아 지나간다(종류와 무관하다).
   */
  if (!canRenderQuoteDocument(quote)) {
    return fail("KIND_NOT_SUPPORTED", QUOTE_DOCUMENT_UNSUPPORTED_MESSAGE);
  }

  return quote.isExcelOnly ? issueAttachedExcel(quote, input) : issueRenderedWorkbook(quote, input);
}

/** 일반 견적서 — 채우기 → 공유폴더 → 첨부 칸 → 감사 → 바이트. */
async function issueRenderedWorkbook(quote: QuoteEditData, input: IssueQuoteFileInput): Promise<IssueQuoteFileOutcome> {
  let workbook: Buffer;
  try {
    workbook = await renderQuoteWorkbook(quote);
  } catch (err) {
    if (err instanceof QuoteTemplateError) return fail("TEMPLATE_UNAVAILABLE", err.message);
    // GET 과 같은 기록 — 값 자체는 담지 않는다(품명 · 신고증상에 고객사 사정이 섞인다).
    console.error("[quote-issue] 견적서를 만들지 못했다", {
      quoteId: quote.id,
      error: err instanceof Error ? err.message : String(err),
    });
    return fail("RENDER_FAILED", RENDER_FAILED_MESSAGE);
  }

  const naming = archiveNamingOf(quote);
  const archive = await copyToArchive({
    quoteId: quote.id,
    archiveRoot: input.archiveRoot,
    quoteDate: quote.quoteDate,
    naming,
    bytes: workbook,
    target: { fileKind: "QUOTE_FILE", extension: "xlsx" },
  });

  const attachment = await placeInExcelSlot({
    quoteId: quote.id,
    actorUserId: input.actorUserId,
    storage: input.storage,
    bytes: workbook,
    originalFileName: slotFileName(archive, naming, quote),
  });

  // 감사 — 파일을 돌려주기 전에 남긴다(GET 과 같은 자리 · 같은 값).
  await recordQuoteExport({ quoteId: quote.id, quoteNumber: quote.quoteNumber, actorUserId: input.actorUserId });

  return {
    ok: true,
    bytes: workbook,
    fileName: buildQuoteFileName({ quoteNumber: quote.quoteNumber, customerName: quote.customerNameText }),
    contentType: XLSX_CONTENT_TYPE,
    result: { archive, attachment },
  };
}

/** 엑셀 전용 견적서 — 붙인 엑셀을 읽어 공유폴더에 복사만 하고 돌려준다. 칸은 건드리지 않는다. */
async function issueAttachedExcel(quote: QuoteEditData, input: IssueQuoteFileInput): Promise<IssueQuoteFileOutcome> {
  const source = decideQuoteDownloadSource(quote, await listLiveQuoteAttachments(quote.id));
  if (source.kind !== "ATTACHED_EXCEL") {
    // 엑셀 전용 장이라 앱 양식(TEMPLATE)으로 떨어질 일은 없다 — 남는 것은 「붙인 엑셀 없음」이다.
    return fail("EXCEL_NOT_ATTACHED", QUOTE_EXCEL_MISSING_MESSAGE);
  }
  const { attachment, extension } = source;

  // GET 과 같은 판정 — 여기까지 온 파일은 주인이 살아 있는 견적서의 살아 있는 파일이라
  // 막는 것은 검사 상태뿐이다.
  const decision = decideAttachmentDownload({
    repairCaseId: null,
    productModelId: null,
    quoteId: quote.id,
    isDeleted: attachment.isDeleted,
    quoteInTrash: false,
    malwareScanStatus: attachment.malwareScanStatus,
  });
  if (!decision.allowed) return fail("SCAN_BLOCKED", decision.message);

  let bytes: Buffer;
  try {
    // 저장 루트 밖을 가리키는 경로는 어댑터가 AttachmentPathError 로 거절한다.
    bytes = await readAllBytes(await input.storage.read(attachment.storedPath));
  } catch (error) {
    if (error instanceof AttachmentPathError) {
      console.error("[quote-issue] 붙인 엑셀의 stored_path 가 저장 루트를 벗어난다", {
        quoteId: quote.id,
        attachmentId: attachment.id,
      });
      return fail("STORAGE_FAILED", STORED_PATH_INVALID_MESSAGE);
    }
    console.error("[quote-issue] 붙인 엑셀을 읽지 못했다", {
      quoteId: quote.id,
      attachmentId: attachment.id,
      code: errorCodeOf(error),
    });
    return fail("NOT_FOUND", STORED_FILE_MISSING_MESSAGE);
  }

  /**
   * 🔴 **여기서 두 길이 갈린다** (2026-12-13) — 폴더로 가는 사본과 사람에게 내려가는 바이트는
   * 2026-12-12 까지 **같은 변수 하나**였다. 갈라야 했던 까닭:
   *
   *  · **폴더의 그 한 장은 PDF 의 원본**이다. 도우미는 활성 시트 하나만 내보내므로, 저장이
   *    세워 둔 탭(위 archiveAttachedExcelOnSave)을 **받기 한 번이 원본 그대로 덮어쓰면**
   *    그 뒤로 엉뚱한 장이 고객에게 나간다. 같은 이름이라 덮어쓰는 것이 정상이다
   *    (2026-10-06) — 그러니 덮어쓰는 바이트 쪽을 맞춰야 한다.
   *  · 🔴 **내려주는 바이트는 손대지 않는다** — 「받은 파일을 그대로 돌려준다」는 이 통로의
   *    불변식이고 시험이 저장소 실물로 못 박는다. 사람이 받는 것은 **올린 그 파일**이다.
   */
  const archive = await copyToArchive({
    quoteId: quote.id,
    archiveRoot: input.archiveRoot,
    quoteDate: quote.quoteDate,
    naming: archiveNamingOf(quote),
    bytes: withQuoteKindSheetActive({ quoteId: quote.id, bytes, extension, kind: quote.kind }),
    target: { fileKind: "QUOTE_FILE", extension },
  });

  await recordQuoteExport({ quoteId: quote.id, quoteNumber: quote.quoteNumber, actorUserId: input.actorUserId });

  return {
    ok: true,
    bytes,
    // 이름 규칙은 그대로, 확장자만 붙인 파일의 것(xlsx · xls) — GET 과 같다.
    fileName: buildQuoteFileName({ quoteNumber: quote.quoteNumber, customerName: quote.customerNameText, extension }),
    // 올릴 때 확장자에서 서버가 고른 정본 MIME 이다(GET 과 같다).
    contentType: attachment.mimeType,
    result: { archive, attachment: { status: "skipped" } },
  };
}

/**
 * 결재 PDF 한 장을 공유폴더의 그 견적서 폴더에 `… - 有印.pdf` 로 복사한다. 올리기 통로가
 * 기록을 만든 **뒤에** 부른다. 루트가 null 이면 disabled. **던지지 않는다** — 올리기 응답의
 * 코드 · 기존 칸을 바꾸지 않기 위해서다.
 */
export async function archiveSignedQuotePdf(input: {
  quoteId: string;
  storedPath: string;
  archiveRoot: string | null;
  storage: StorageAdapter;
}): Promise<QuoteIssueArchiveResult> {
  if (input.archiveRoot === null) return { status: "disabled" };

  try {
    const quote = isValidQuoteId(input.quoteId) ? await getQuoteForEdit(input.quoteId) : null;
    if (!quote) {
      console.error("[quote-issue] 결재 PDF 를 복사할 견적서가 없다", { quoteId: input.quoteId });
      return { status: "failed", reason: SIGNED_PDF_QUOTE_MISSING_REASON };
    }
    const bytes = await readAllBytes(await input.storage.read(input.storedPath));
    return await copyToArchive({
      quoteId: quote.id,
      archiveRoot: input.archiveRoot,
      quoteDate: quote.quoteDate,
      naming: archiveNamingOf(quote),
      bytes,
      target: { fileKind: "SIGNED_PDF" },
    });
  } catch (error) {
    console.error("[quote-issue] 결재 PDF 를 공유폴더에 복사하지 못했다", {
      quoteId: input.quoteId,
      code: errorCodeOf(error),
    });
    return { status: "failed", reason: SIGNED_PDF_READ_FAILED_REASON };
  }
}

// ─────────────────────────────────────────── 저장에 딸린 견적서 엑셀 (2026-10-06)

/**
 * ============================================================================
 * 🔴 견적서를 [저장]하면 그것만으로 견적서 엑셀이 공유폴더에 들어간다 (2026-10-06)
 * ============================================================================
 * 전에는 사람이 [견적서 받기]를 눌러야 서류함에 파일이 꽂혔다. 그래서 적고 저장만 한 건은
 * 폴더만 서 있고 안이 비어 있었다. 이제 **저장이 그 일을 함께 한다.**
 *
 * 🔴 **[견적서 받기](issueQuoteFile)는 한 글자도 바뀌지 않았다.** 이 함수는 그 통로의
 * ①채우기 · ②공유폴더 · ③첨부 칸을 **같은 도우미로 그대로** 지나간다(renderQuoteWorkbook ·
 * copyToArchive · placeInExcelSlot). 다른 것은 셋뿐이다:
 *
 *  · 🔴 **바이트를 돌려주지 않는다** — 저장은 화면 이동이라 받을 곳이 없다(받기의 ④).
 *  · 🔴 **감사(EXCEL_EXPORT)를 남기지 않는다.** 그 기록의 뜻은 「사람이 견적서 파일을 받아
 *    갔다」이고, 저장은 받아 간 것이 아니다. 저장마다 남기면 그 표가 저장 횟수로 가득 차
 *    「누가 이 견적서를 받아 갔나」를 더 이상 답할 수 없게 된다. 저장에 딸려 첨부 칸이
 *    바뀌면 그것은 createAttachmentRecord 가 남기는 FILE_UPLOAD 감사로 이미 보인다.
 *  · 🔴 **실패해도 던지지 않는다** — 값으로만 돌려준다. 공유폴더가 늦거나 꺼져 있다고 사람이
 *    적은 견적서가 되돌아가면 안 된다(부르는 쪽인 server/actions/quotes.ts 의 규율).
 *
 * ── 🔴 엑셀 전용 장은 **붙인 엑셀을 그대로 꽂는다** (2026-12-11) ──────────
 * 2026-12-10 까지 이 자리는 `skipped` 로 끝났고, 까닭은 「붙인 엑셀이 그 장의 문서이고 앱이
 * 만들지 않는다」였다. 🔴 그런데 **만들지 않는 것과 꽂지 않는 것은 다른 말**이다 — 사람의
 * 서류함(견적서 폴더)에는 그 엑셀이 있어야 하고, 그것이 있어야 저장 뒤의 **엑셀 → PDF**
 * 변환이 바꿀 원본을 찾는다(components/quotes/quote-save-pdf-convert.ts 가 그 폴더에서
 * 이름 규칙이 정한 `.xlsx` 를 찾아 도우미 주소를 연다). 사용자 요구 2026-12-11:
 * 「수기 견적서를 넣고 저장을 누르면 그 엑셀을 토대로 PDF 가 만들어지도록」.
 *
 * 그래서 [견적서 받기]의 엑셀 전용 갈래(issueAttachedExcel)와 **같은 차례**로 간다 —
 * 아래 archiveAttachedExcelOnSave. 🔴 **첨부 칸은 건드리지 않는다**(그 칸의 파일이 바로
 * 지금 꽂는 그 파일이다). 🔴 **같은 내용이면 올리지 않는다**는 공유폴더 저장 모듈이 이미
 * 하고 있다(storage/quote-archive.ts 의 「내용이 같으면 새로 쓰지 않는다」 — `unchanged`).
 *
 * ── 🔴 조용히 건너뛰는 장 ───────────────────────────────────────────────
 *  · 엑셀 전용인데 **붙인 엑셀이 없다** — 아직 안 올렸을 뿐이다(EXCEL_NOT_ATTACHED).
 *  · `canRenderQuoteDocument` 가 false — 앱 양식이 아직 없는 종류. **오류가 아니다**
 *    (「지금은 적고 저장해 둘 수 있다」가 그 상태의 정상이다 — quote-document-support.ts).
 *
 * ── 로그 ────────────────────────────────────────────────────────────────
 * 견적서 id + 단계 + 오류 코드만. 파일 이름 · 폴더 이름 · 경로 · 오류 message 는 적지 않는다.
 * ============================================================================
 */

export type QuoteSaveArchiveResult =
  /** 할 일이 없었다 — **오류가 아니다.** */
  | {
      status: "skipped";
      reason:
        | "EXCEL_NOT_ATTACHED"
        | "KIND_NOT_SUPPORTED"
        /**
         * 🔴 **앱 양식 장에 붙은 수기 엑셀이다**(2026-12-11) — 올리기 길(archiveUploadedQuoteExcel)
         * 에서만 난다. 그 장의 「수기 견적서 엑셀」 칸은 참고용이지 그 장의 문서가 아니고,
         * 그 장의 문서는 앱이 **같은 이름으로** 만들어 넣는다(겹치면 덮어쓴다 — QUOTE_FILE 은
         * 이름 줄기가 같으면 덮어쓰는 규칙이다). 울타리의 까닭은 그 함수 머리말에 있다.
         */
        | "NOT_EXCEL_ONLY";
    }
  /**
   * 공유폴더까지 갔다. 각각의 결과는 안에 있다(공유폴더가 `disabled` · `failed` 일 수 있다).
   * 🔴 엑셀 전용 장은 첨부 칸을 건드리지 않으므로 `attachment` 가 늘 `skipped` 다.
   */
  | { status: "done"; archive: QuoteIssueArchiveResult; attachment: QuoteIssueAttachmentResult }
  /**
   * 엑셀을 만들지 못했다 · 붙인 엑셀을 쓸 수 없다 · 견적서가 사라졌다 · 예상 밖.
   * 🔴 견적서 저장 자체는 그대로다.
   */
  | {
      status: "failed";
      reason:
        | "QUOTE_MISSING"
        | "TEMPLATE_UNAVAILABLE"
        | "RENDER_FAILED"
        /** 붙인 엑셀이 악성코드 검사에 막혔다 — 받기 통로의 SCAN_BLOCKED 와 같은 판정이다. */
        | "EXCEL_SCAN_BLOCKED"
        /** 붙인 엑셀의 실물을 읽지 못했다(경로가 저장 루트 밖 · 파일이 없다). */
        | "EXCEL_READ_FAILED"
        | "UNEXPECTED";
    };

export type ArchiveQuoteDocumentOnSaveInput = {
  quoteId: string;
  actorUserId: string;
  /**
   * 공유폴더 루트. 🔴 주지 않으면(`undefined`) 설정에서 읽는다 — 비어 있으면 공유폴더 쪽은
   * `disabled` 로 끝나고 **디스크를 한 번도 보지 않는다**. 시험은 임시 폴더를 준다.
   */
  archiveRoot?: string | null;
  /** 첨부 저장소. 주지 않으면 설정에서 연다(시험은 임시 폴더의 어댑터를 준다). */
  storage?: StorageAdapter;
};

/**
 * 저장이 끝난 견적서의 엑셀을 만들어 공유폴더와 「수기 견적서 엑셀」 칸에 남긴다.
 * **던지지 않는다** — 모든 끝이 위 세 가지 값 가운데 하나다.
 */
export async function archiveQuoteDocumentOnSave(
  input: ArchiveQuoteDocumentOnSaveInput
): Promise<QuoteSaveArchiveResult> {
  try {
    // 형식이 틀린 id 로 DB 를 때리지 않는다(받기 통로와 같은 관문).
    const quote = isValidQuoteId(input.quoteId) ? await getQuoteForEdit(input.quoteId) : null;
    if (!quote) {
      // 방금 저장한 장이라 일어나지 않아야 한다 — 그 사이 휴지통으로 갔을 때뿐이다.
      console.error("[quote-issue] 저장에 딸린 견적서 엑셀 — 견적서를 다시 읽지 못했다", { quoteId: input.quoteId });
      return { status: "failed", reason: "QUOTE_MISSING" };
    }
    // 🔴 붙인 엑셀이 그 장의 문서다 — 앱이 만들지 않고 **붙인 것을 그대로 꽂는다**(위 머리말).
    //    종류보다 먼저 본다: canRenderQuoteDocument 는 엑셀 전용이면 종류와 무관하게 참이다.
    if (quote.isExcelOnly) return await archiveAttachedExcelOnSave(quote, input);
    if (!canRenderQuoteDocument(quote)) return { status: "skipped", reason: "KIND_NOT_SUPPORTED" };

    let workbook: Buffer;
    try {
      workbook = await renderQuoteWorkbook(quote);
    } catch (err) {
      // 🔴 오류의 message 를 적지 않는다 — 품명 · 신고증상 · 양식 경로가 섞인다.
      console.error("[quote-issue] 저장에 딸린 견적서 엑셀을 만들지 못했다", {
        quoteId: quote.id,
        code: errorCodeOf(err),
      });
      return { status: "failed", reason: err instanceof QuoteTemplateError ? "TEMPLATE_UNAVAILABLE" : "RENDER_FAILED" };
    }

    const naming = archiveNamingOf(quote);
    const archive = await copyToArchive({
      quoteId: quote.id,
      // 🔴 설정이 비면 null — copyToArchive 가 디스크를 보기 전에 disabled 로 끝낸다.
      archiveRoot: input.archiveRoot === undefined ? resolveQuoteArchiveRoot() : input.archiveRoot,
      quoteDate: quote.quoteDate,
      naming,
      bytes: workbook,
      target: { fileKind: "QUOTE_FILE", extension: "xlsx" },
    });

    const attachment = await placeInExcelSlot({
      quoteId: quote.id,
      actorUserId: input.actorUserId,
      storage: input.storage ?? getAttachmentStorage(),
      bytes: workbook,
      originalFileName: slotFileName(archive, naming, quote),
    });

    return { status: "done", archive, attachment };
  } catch (error) {
    // 저장소 설정이 비었다 · 조회가 터졌다 — 여기까지 올라온 것은 전부 값으로 바꿔 돌려준다.
    console.error("[quote-issue] 저장에 딸린 견적서 엑셀에서 예상치 못한 오류", {
      quoteId: input.quoteId,
      code: errorCodeOf(error),
    });
    return { status: "failed", reason: "UNEXPECTED" };
  }
}

/**
 * ============================================================================
 * 🔴 엑셀 전용 견적서의 [저장] — **붙인 수기 엑셀**을 견적서 폴더에 꽂는다 (2026-12-11)
 * ============================================================================
 * [견적서 받기]의 엑셀 전용 갈래(issueAttachedExcel)와 **같은 차례 · 같은 도우미**다 —
 * 같은 고르기(download-source.ts) · 같은 검사 판정(decideAttachmentDownload) · 같은 읽기 ·
 * 같은 copyToArchive. 다른 것은 셋뿐이고, 셋 다 바로 위 archiveQuoteDocumentOnSave 와 같은
 * 까닭이다: **바이트를 돌려주지 않고**, **감사(EXCEL_EXPORT)를 남기지 않고**, **던지지 않는다.**
 *
 * 🔴 **2026-12-12 에 넷째가 생겼다** — 꽂는 사본은 **그 견적서 종류의 탭을 활성으로 세워서**
 * 넣는다(아래 withQuoteKindSheetActive). 도우미가 활성 시트 하나만 PDF 로 내보내기 때문이다.
 * 🔵 **2026-12-13 에 받기도 같아졌다**(issueAttachedExcel) — 그쪽도 **폴더로 가는 사본만**
 * 세운다. 거기서 **내려주는 바이트는 여전히 붙인 파일 그대로**이고(그 통로가 지고 있는
 * 불변식), 그래서 그 함수는 두 길을 **다른 변수로 갈라 두었다**. 꽂는 사본에 관한 한 이제
 * 저장 · 올리기 · 받기 셋이 같은 바이트를 낸다 — 어느 길로 꽂혀도 같은 탭이 PDF 가 된다.
 *
 * ── 🔴 첨부 칸은 건드리지 않는다 ────────────────────────────────────────
 * 여기서 꽂는 바이트는 **그 칸에 들어 있는 바로 그 파일**이다. 칸에 되올리면 제 파일로
 * 제 칸을 밀어내 첨부 휴지통만 쌓인다(앱 양식 길의 placeInExcelSlot 은 앱이 **새로 만든**
 * 바이트를 넣는 자리라 성질이 다르다). 그래서 `attachment` 는 늘 `skipped` 다 — 받기 쪽
 * 엑셀 전용 갈래가 내는 값과 같은 글자다.
 *
 * ── 🔴 「같은 내용이면 올리지 않는다」는 **저장 모듈이 이미 한다** ───────
 * 사용자 요구 2026-12-11: 「수기 엑셀의 경우 이미 견적서 폴더에 저장되어 있는 경우가 있으니까
 * 같은 내용의 엑셀이라면 엑셀은 폴더에 저장 안해도 돼.」 그 판정을 여기서 새로 짓지 않는다 —
 * storage/quote-archive.ts 의 findSameContentFile 이 **이번 이름의 후보들**(`이름`,
 * `이름 (2)` …)을 보고 크기가 같을 때만 내용을 읽어 맞춘 뒤, 같으면 `unchanged` 로 **디스크를
 * 한 자도 쓰지 않고** 그 파일의 자리를 돌려준다. 🔵 잣대는 sha256 이 아니라 **바이트 전체
 * 비교**다(Buffer.equals) — 같은 물음에 더 센 답이라 새 잣대를 들이지 않았다.
 *
 * ── 🔴 공유폴더가 꺼져 있으면 붙인 파일을 **읽지도 않는다** ─────────────
 * 이 길은 첨부 칸을 건드리지 않으므로, 공유폴더가 없으면 할 일이 하나도 없다. 앱 양식 길은
 * 칸에 올려야 해서 끝까지 가지만 여기는 아니다 — 저장할 때마다 최대 20MB 를 공연히 읽지
 * 않는다.
 *
 * ── 로그 ────────────────────────────────────────────────────────────────
 * 견적서 id · 첨부 id · 오류 코드만. 파일 이름 · 폴더 이름 · 경로 · 오류 message 는 적지 않는다.
 * ============================================================================
 */
async function archiveAttachedExcelOnSave(
  quote: QuoteEditData,
  input: ArchiveQuoteDocumentOnSaveInput
): Promise<QuoteSaveArchiveResult> {
  // 🔴 설정이 비면 디스크(공유폴더도 첨부 저장소도)를 한 번도 보지 않는다.
  const archiveRoot = input.archiveRoot === undefined ? resolveQuoteArchiveRoot() : input.archiveRoot;
  if (archiveRoot === null) {
    return { status: "done", archive: { status: "disabled" }, attachment: { status: "skipped" } };
  }

  // 받기와 같은 고르기 — 휴지통이 아닌, 칸에 지금 붙어 있는 그 엑셀이다.
  const source = decideQuoteDownloadSource(quote, await listLiveQuoteAttachments(quote.id));
  if (source.kind !== "ATTACHED_EXCEL") {
    // 아직 안 올렸을 뿐이다 — 저장은 끝났고 사람이 나중에 올리면 그때 꽂힌다.
    return { status: "skipped", reason: "EXCEL_NOT_ATTACHED" };
  }
  const { attachment, extension } = source;

  // 받기와 같은 판정 — 여기까지 온 파일은 살아 있는 견적서의 살아 있는 파일이라 막는 것은
  // 검사 상태뿐이다. 🔴 막힌 파일을 사람의 서류함에 꽂지 않는다.
  const decision = decideAttachmentDownload({
    repairCaseId: null,
    productModelId: null,
    quoteId: quote.id,
    isDeleted: attachment.isDeleted,
    quoteInTrash: false,
    malwareScanStatus: attachment.malwareScanStatus,
  });
  if (!decision.allowed) {
    console.error("[quote-issue] 저장에 딸린 수기 엑셀 — 검사에 막혀 공유폴더에 꽂지 않았다", {
      quoteId: quote.id,
      attachmentId: attachment.id,
    });
    return { status: "failed", reason: "EXCEL_SCAN_BLOCKED" };
  }

  let bytes: Buffer;
  try {
    // 저장 루트 밖을 가리키는 경로는 어댑터가 AttachmentPathError 로 거절한다.
    bytes = await readAllBytes(await (input.storage ?? getAttachmentStorage()).read(attachment.storedPath));
  } catch (error) {
    console.error("[quote-issue] 저장에 딸린 수기 엑셀을 읽지 못했다", {
      quoteId: quote.id,
      attachmentId: attachment.id,
      code: errorCodeOf(error),
    });
    return { status: "failed", reason: "EXCEL_READ_FAILED" };
  }

  const archive = await copyToArchive({
    quoteId: quote.id,
    archiveRoot,
    quoteDate: quote.quoteDate,
    naming: archiveNamingOf(quote),
    // 🔴 **꽂는 사본만** 그 종류의 탭을 활성으로 세운다(아래 머리말). 첨부 칸의 파일은
    //    받은 그대로의 증거라 한 바이트도 건드리지 않는다 — 이 길은 저장소에 쓰지 않는다.
    bytes: withQuoteKindSheetActive({ quoteId: quote.id, bytes, extension, kind: quote.kind }),
    // 확장자는 붙인 파일의 것 그대로다(xlsx · xls) — 받기 쪽과 같다.
    target: { fileKind: "QUOTE_FILE", extension },
  });

  return { status: "done", archive, attachment: { status: "skipped" } };
}

/**
 * ============================================================================
 * 🔴 수기 엑셀을 **올리는 그 순간** 견적서 폴더에도 꽂는다 (2026-12-11)
 * ============================================================================
 * 바로 위 archiveAttachedExcelOnSave 를 **올리기 통로**(api/quotes/[id]/attachments)가
 * 부를 수 있게 하는 얇은 겉면이다. 몸통은 한 줄도 베끼지 않았다 — 같은 고르기 · 같은 검사
 * 판정 · 같은 copyToArchive 를 그대로 지난다.
 *
 * ── 왜 [저장] 하나로는 모자랐나 ─────────────────────────────────────────
 * **새 견적서**를 만들며 엑셀을 붙이는 길은 차례가 이렇다(화면 쪽 QuoteEditForm):
 *
 *   [저장] → createQuote → archiveQuoteDocumentOnSave   ← 🔴 이때는 첨부가 아직 없다
 *          → 들고 있던 파일 올리기(이 통로)              ← 수기 엑셀은 여기서 비로소 생긴다
 *          → 저장 뒤 엑셀 → PDF 변환
 *
 * 새 견적서 화면은 고른 파일을 **들고 있다가 견적서를 만든 뒤에** 올린다(견적서 id 가
 * 있어야 붙일 수 있다). 그래서 저장에 딸린 꽂기는 `EXCEL_NOT_ATTACHED` 로 끝나고, 이어지는
 * 변환은 폴더에서 바꿀 원본을 찾지 못해 끝난다 — 쓰는 분이 말한 「수기 견적서를 넣고 저장」이
 * 바로 그 길이라 첫 저장에서 아무것도 생기지 않았다. 올리기가 제 손으로 꽂으면 그 구멍이
 * 메워진다(두 번째 저장부터 되던 것이 첫 번째부터 된다).
 *
 * ── 🔴 엑셀 전용 장에서만 꽂는다 — 울타리가 **두 겹**이다 ───────────────
 * 앱 양식 장(`isExcelOnly === false`)에도 「수기 견적서 엑셀」 칸이 있지만 그 칸의 파일은
 * **참고용**이고 그 장의 문서가 아니다. 그 장의 문서는 앱이 만들어 **같은 이름으로** 폴더에
 * 넣으므로, 거기에 사람이 붙인 파일을 꽂으면 앱이 만든 엑셀을 덮어쓴다(저장 모듈은
 * `QUOTE_FILE` 이면 이름 줄기가 같을 때 덮어쓴다, 2026-10-06).
 *
 * 🔵 **실측(2026-12-11)**: 아래 `isExcelOnly` 한 줄을 지워도 오늘은 덮어쓰이지 않는다 —
 * archiveAttachedExcelOnSave 가 쓰는 고르기(download-source.ts)가 앱 양식 장에 `TEMPLATE`
 * 을 내서 `EXCEL_NOT_ATTACHED` 로 끝난다. 그래도 이 줄을 둔다: 그 안쪽 판정은 **「받기가
 * 무엇을 내려줄까」**를 정하는 규칙이라 이 금지의 근거가 아니다. 그 규칙이 「앱 양식 장도
 * 붙인 엑셀을 내려준다」로 바뀌는 날, 이 줄이 없으면 **아무 신호 없이** 사람의 서류함에서
 * 앱이 만든 엑셀이 덮이기 시작한다.
 *
 * ── 🔴 올리기를 막지 않는다 ─────────────────────────────────────────────
 * **던지지 않는다.** 공유폴더가 꺼졌거나 · 늦거나 · 쓰기가 막혀도 사람이 올린 파일은 이미
 * 시스템에 남았고 그 201 을 되돌리지 않는다(결재 PDF 쪽 archiveSignedQuotePdf 와 같은
 * 태도). 그래서 바깥 catch 가 있고, 부르는 쪽은 이 값을 보고 흐름을 바꾸지 않는다.
 *
 * ── 로그 ────────────────────────────────────────────────────────────────
 * 견적서 id · 오류 코드만. 파일 이름 · 폴더 이름 · 경로 · 오류 message 는 적지 않는다
 * (폴더 이름에 공급처와 S/N 이 들어 있다).
 * ============================================================================
 */
export async function archiveUploadedQuoteExcel(
  input: ArchiveQuoteDocumentOnSaveInput
): Promise<QuoteSaveArchiveResult> {
  try {
    // 형식이 틀린 id 로 DB 를 때리지 않는다(받기 · 저장 통로와 같은 관문).
    const quote = isValidQuoteId(input.quoteId) ? await getQuoteForEdit(input.quoteId) : null;
    if (!quote) {
      // 방금 첨부를 붙인 장이라 일어나지 않아야 한다 — 그 사이 휴지통으로 갔을 때뿐이다.
      console.error("[quote-issue] 방금 올린 수기 엑셀 — 견적서를 다시 읽지 못했다", { quoteId: input.quoteId });
      return { status: "failed", reason: "QUOTE_MISSING" };
    }
    // 🔴 울타리(위 머리말) — 앱 양식 장의 참고용 엑셀을 서류함에 꽂지 않는다.
    if (!quote.isExcelOnly) return { status: "skipped", reason: "NOT_EXCEL_ONLY" };
    return await archiveAttachedExcelOnSave(quote, input);
  } catch (error) {
    // 조회가 터졌다 · 저장소 설정이 비었다 — 여기까지 올라온 것은 전부 값으로 바꿔 돌려준다.
    console.error("[quote-issue] 방금 올린 수기 엑셀에서 예상치 못한 오류", {
      quoteId: input.quoteId,
      code: errorCodeOf(error),
    });
    return { status: "failed", reason: "UNEXPECTED" };
  }
}

// ─────────────────────────────────── 꽂기 직전 — 그 종류의 탭을 활성으로 (2026-12-12)

/**
 * ============================================================================
 * 🔴 수기 엑셀은 **그 견적서 종류의 탭을 활성으로 세워** 꽂는다 (2026-12-12)
 * ============================================================================
 * PC 의 도우미는 통합문서에서 **활성 시트 하나만** PDF 로 내보낸다(server/
 * quote-folder-helper.ts 의 `$book.ActiveSheet.ExportAsFixedFormat`). 앱이 만든 엑셀은
 * 서버가 그 양식의 시트를 세워서 보내는데(services/quote-workbook.ts 의 setActiveSheet),
 * **사람이 붙인 수기 엑셀에는 그 처리가 없었다** — 사람이 마지막으로 저장할 때 보던 탭이
 * 그대로 활성이라, 내자 · OH 가 한 파일에 든 견적서를 내자로 발행해도 OH 장이 PDF 로
 * 나갔다(사용자 신고 2026-12-11, 셋 가운데 「어느 탭을 쓸지 고르게 한다」를 고르셨다).
 *
 * ── 🔴 「사람이 고른 탭」은 어디에 적혀 있나 — **견적서 종류**다 ────────────
 * 화면에는 탭을 직접 고르는 자리가 없다. [새 견적서] 팝업에서 엑셀을 올리면 **종류
 * 라디오**를 고르고(한 종류만 든 파일이면 맞춰 준다), 폼을 채울 탭은 **그 종류로**
 * 정해진다(components/quotes/new-quote-excel-sheets.ts 의 quoteExcelSheetIndexForKind).
 * 그 탭 차례는 폼으로 건너가 **첫 읽기 한 번에만** 쓰이고 어디에도 저장되지 않지만,
 * 고른 **종류는 quotes.kind 로 남는다.** 그래서 꽂을 때 그 종류로 다시 고른다 —
 * 🔵 **새 칸(스키마)이 필요 없고**, 화면이 읽은 탭과 PDF 가 되는 탭이 같아진다.
 *
 * 🔵 **2026-12-13 — 수정 화면도 같은 규칙으로 읽는다.** 그 전까지는 저장된 견적서를 열어
 * 칸에 직접 붙이면 폼이 시트를 지정하지 않아 **읽개가 혼자 고른 탭**(대개 그 파일의 활성
 * 탭)의 값이 들어왔다 — 꽂는 사본은 여기서 종류대로 세우니 **폼의 금액과 PDF 의 금액이
 * 갈렸다.** 이제 폼도 quoteExcelSheetIndexForKind 로 고른 탭을 `?sheet=` 로 지정해 읽는다.
 *
 * 종류를 가르는 잣대는 **읽개가 내주는 것 하나**다(xlsx/handwritten-quote-reader.ts 의
 * `fields.kind`). 시트 → 종류 표를 여기 베껴 적지 않는다 — 두 벌이 되면 양식이 느는 날
 * 한쪽만 고쳐지고, 그때 **틀린 장이 고객에게 나간다.**
 *
 * ── 손대지 않는 자리 넷 ─────────────────────────────────────────────────
 *  · **.xls** — ZIP 이 아니라 열 수 없다(읽개도 XLS_LEGACY 로 돌려준다). 그 길은 애초에
 *    PDF 변환이 안 된다(2026-12-12 결정) — 지나가기만 한다.
 *  · **탭이 하나뿐인 통합문서** — 고를 것이 없다. 🔴 그래도 세우면 zip 을 다시 써서
 *    **바이트가 달라진다**(bookViews · sheetViews 가 없던 한 장짜리에서 실측 2026-12-12).
 *  · **그 종류의 시트가 없는 파일** — 매쳐만 든 파일 · 케이블 장 · 읽개가 알아보지 못한
 *    파일. 🔴 짐작해서 첫 탭을 세우지 않는다(첫 탭이 표지인 엑셀에서 틀린다).
 *  · **세우지 못했다** — 깨진 파일 · 어긋난 시트 이름. 🔴 **던지지 않는다**: 저장도 꽂기도
 *    그대로 끝나야 하므로 파일에 적힌 활성 탭 그대로 꽂는다.
 *
 * ── 「같은 내용이면 안 쓴다」와 부딪히지 않는다 ──────────────────────────
 * 공유폴더 쪽 비교(storage/quote-archive.ts 의 findSameContentFile)는 **세운 뒤의
 * 바이트**로 한다 — copyToArchive 에 넘기는 값이 이 함수의 결과이기 때문이다.
 * setActiveSheet 은 같은 입력이면 같은 바이트이고 한 번 더 걸어도 달라지지 않으므로
 * (xlsx/active-sheet.ts), 두 번째 저장부터는 지금까지처럼 `unchanged` 다.
 * 🔴 이 변경이 들어간 뒤 **첫 저장 한 번만** 폴더의 그 한 장을 다시 쓴다(수정 시각이 그때
 * 한 번 움직인다).
 * ============================================================================
 */
function withQuoteKindSheetActive(params: {
  quoteId: string;
  bytes: Buffer;
  extension: QuoteFileExtension;
  kind: QuoteKind;
}): Buffer {
  const { bytes } = params;
  // .xls 는 열지도 않는다 — 읽개를 부르기 전에 끊어, 그 길에서는 아무 일도 일어나지 않는다.
  if (params.extension !== "xlsx") return bytes;
  try {
    const sheetName = handwrittenSheetNameForKind(bytes, params.kind);
    if (sheetName === null) return bytes;
    return setActiveSheet(bytes, sheetName);
  } catch (error) {
    // 🔴 저장을 막지 않는다. 로그에는 견적서 id 와 짧은 표지만 — 파일 이름 · 경로는 적지 않는다.
    console.error("[quote-issue] 수기 엑셀의 활성 탭을 세우지 못했다 — 파일에 적힌 그대로 꽂는다", {
      quoteId: params.quoteId,
      code: errorCodeOf(error),
    });
    return bytes;
  }
}

/**
 * 그 종류의 견적서가 적힌 **탭 이름**. 고를 수 없으면 null 이고, 그때는 손대지 않는다.
 * 읽개는 내용 때문에 던지지 않으므로(값으로 돌려준다) 여기서 걸러지는 것은 전부
 * 「고를 수 없다」는 뜻이다.
 *
 * 🔵 차례는 **탭 순서**다 — 화면 쪽 quoteExcelSheetIndexForKind 와 같은 차례라, 같은
 * 종류의 시트가 둘이어도 둘이 같은 탭을 고른다.
 */
function handwrittenSheetNameForKind(bytes: Buffer, kind: QuoteKind): string | null {
  const read = readHandwrittenQuoteWorkbook(bytes);
  if (!read.ok) return null;
  // 🔴 탭이 하나뿐이면 고를 것이 없다(머리말). 읽개가 상한 안에서 한 번 푼 뒤라 이 재읽기도
  //    그 크기를 넘지 않는다 — 읽개 머리말 '안전'의 같은 근거다.
  if (countWorkbookTabs(bytes) < 2) return null;
  for (const sheet of read.sheets) {
    // 이미 읽은 시트는 다시 읽지 않는다 — 읽개는 부를 때마다 통합문서를 처음부터 푼다.
    const one =
      sheet.index === read.sheetIndex ? read : readHandwrittenQuoteWorkbook(bytes, { sheetIndex: sheet.index });
    if (one.ok && one.fields.kind === kind) return one.sheetName;
  }
  return null;
}

/** 통합문서의 **탭 수** — 알아본 견적서 시트가 아니라 전부다. 읽지 못하면 0(손대지 않는다). */
function countWorkbookTabs(bytes: Buffer): number {
  const xml = ZipArchive.fromBuffer(bytes).readTextOrNull(WORKBOOK_PART, HANDWRITTEN_QUOTE_READ_LIMITS.maxPartBytes);
  return xml === null ? 0 : parseWorkbookSheets(xml).length;
}

// ─────────────────────────────────────────────────── 공유폴더

type ArchiveTarget = { fileKind: "QUOTE_FILE"; extension: QuoteFileExtension } | { fileKind: "SIGNED_PDF" };

/** 공유폴더에 한 파일. 루트가 없으면 disabled. 저장 모듈이 던지지 않으므로 이 함수도 던지지 않는다. */
async function copyToArchive(params: {
  quoteId: string;
  archiveRoot: string | null;
  quoteDate: string;
  naming: QuoteArchiveNamingInput;
  bytes: Uint8Array;
  target: ArchiveTarget;
}): Promise<QuoteIssueArchiveResult> {
  if (params.archiveRoot === null) return { status: "disabled" };

  const saved = await saveToQuoteArchive({
    root: params.archiveRoot,
    quoteDate: params.quoteDate,
    naming: params.naming,
    bytes: params.bytes,
    ...params.target,
  });
  if (saved.status === "failed") {
    // 사유는 저장 모듈이 경로 없이 만든 짧은 문장이다.
    console.error("[quote-issue] 공유폴더에 저장하지 못했다", {
      quoteId: params.quoteId,
      fileKind: params.target.fileKind,
      reason: saved.reason,
    });
  }
  return saved;
}

function archiveNamingOf(quote: QuoteEditData): QuoteArchiveNamingInput {
  return {
    quoteNumber: quote.quoteNumber,
    kind: quote.kind,
    customerName: quote.customerNameText,
    modelName: quote.modelNameText,
    lotNumber: quote.lotNumberText,
    serialNumber: quote.serialNumberText,
    // 🔴 폴더 · 파일 이름의 **꼬리**다(2026-10-06). 빠뜨리면 견적서를 만들 때 선 폴더는
    //    증상으로 끝나는데 받은 파일만 「수리 견적서」로 끝나 줄기가 둘로 갈라진다.
    faultDescription: quote.faultDescriptionText,
  };
}

/**
 * 첨부 칸에 적을 원래 이름 — 공유폴더에 쓴(또는 같은 내용이 이미 있던) 파일의 이름.
 * 공유폴더가 꺼졌거나 실패했으면 번호 없는 이름 규칙 값이다. 이름 규칙이 이름을 만들지
 * 못하는 입력(발행번호가 빈 장 — 검증이 막는다)이면 내려받는 파일 이름으로 대신한다.
 */
function slotFileName(archive: QuoteIssueArchiveResult, naming: QuoteArchiveNamingInput, quote: QuoteEditData): string {
  if (archive.status === "saved" || archive.status === "unchanged") {
    const name = archive.relativePath.split("/").pop();
    if (name) return name;
  }
  try {
    return quoteArchiveFileName(naming, { extension: "xlsx" });
  } catch {
    return buildQuoteFileName({ quoteNumber: quote.quoteNumber, customerName: quote.customerNameText });
  }
}

// ─────────────────────────────────────────────────── 첨부 칸

/**
 * 「수기 견적서 엑셀」 칸에 새 바이트를 올린다 — 올리기 통로와 같은 차례(writeTemp → commit →
 * createAttachmentRecord). 칸의 지금 파일이 같은 sha256 이면 올리지 않는다. **던지지 않는다.**
 */
async function placeInExcelSlot(params: {
  quoteId: string;
  actorUserId: string;
  storage: StorageAdapter;
  bytes: Buffer;
  originalFileName: string;
}): Promise<QuoteIssueAttachmentResult> {
  const { quoteId, storage, bytes } = params;

  if (await excelSlotHoldsSameBytes(quoteId, storage, bytes)) return { status: "unchanged" };

  // ── 임시 자리로 흘려보낸다(상한은 올리기 통로와 같다) ──
  let written;
  try {
    written = await storage.writeTemp(streamOf(bytes), { maxBytes: MAX_ATTACHMENT_SIZE_BYTES });
  } catch (error) {
    // 임시 파일은 writeTemp 가 던지기 전에 이미 지웠다.
    logSlotFailure(quoteId, "writeTemp", error);
    return {
      status: "failed",
      reason: error instanceof AttachmentTooLargeError ? SLOT_TOO_LARGE_REASON : SLOT_STORAGE_FAILED_REASON,
    };
  }

  const attachmentId = randomUUID().toLowerCase();
  const storedPath = buildQuoteAttachmentStoredPath({ quoteId, attachmentId, extension: "xlsx" });

  // ── 최종 자리로 (DB 보다 먼저 — 올리기 통로의 ⚠️ 와 같은 까닭) ──
  try {
    await storage.commit(written.tempPath, storedPath);
  } catch (error) {
    await storage.discard(written.tempPath).catch(() => undefined);
    logSlotFailure(quoteId, "commit", error);
    return { status: "failed", reason: SLOT_STORAGE_FAILED_REASON };
  }

  // ── 그다음 DB (견적서 행 잠금 → 판정 · 칸 교체 → 행 + FILE_UPLOAD 감사, 한 트랜잭션) ──
  try {
    const created = await createAttachmentRecord({
      id: attachmentId,
      owner: { kind: "QUOTE", quoteId },
      category: "QUOTE_EXCEL",
      originalFileName: params.originalFileName,
      storedPath,
      mimeType: canonicalMimeTypeForExtension("xlsx") ?? "application/octet-stream",
      fileSize: written.size,
      checksumSha256: written.sha256,
      description: null,
      uploadedBy: params.actorUserId,
    });
    return { status: "replaced", displacedCount: created.displacedAttachmentIds.length };
  } catch (error) {
    // 기록을 만들지 못했으면 방금 놓은 파일은 주인이 없다 — 치워 본다(올리기 통로와 같다).
    await storage.delete(storedPath).catch(() => undefined);
    logSlotFailure(quoteId, "record", error);
    // 잠근 트랜잭션의 판정(견적서가 그 사이 휴지통으로 갔다 등) — 고정 문장이라 그대로 싣는다.
    if (error instanceof QuoteAttachmentRejectedError) return { status: "failed", reason: error.message };
    return { status: "failed", reason: SLOT_RECORD_FAILED_REASON };
  }
}

/**
 * 칸의 지금 파일이 새 바이트와 같은가(sha256). 크기가 다르면 읽지 않는다. 칸 조회
 * (listLiveQuoteAttachments)는 체크섬을 싣지 않으므로 저장소에서 읽어 셈한다 — 조회를
 * 고치는 일은 db 쪽 몫이라 이 조각에서 하지 않았다.
 *
 * 비교하지 못하면(조회 · 읽기 실패) 「다르다」로 친다 — 올리는 쪽으로 틀린다. 칸 교체는 옛
 * 파일을 첨부 휴지통으로 보낼 뿐 잃지 않는다.
 */
async function excelSlotHoldsSameBytes(quoteId: string, storage: StorageAdapter, bytes: Buffer): Promise<boolean> {
  try {
    const current = liveQuoteAttachmentInSlot(await listLiveQuoteAttachments(quoteId), "QUOTE_EXCEL");
    if (!current || current.fileSize !== bytes.byteLength) return false;
    const existing = await readAllBytes(await storage.read(current.storedPath));
    return sha256Hex(existing) === sha256Hex(bytes);
  } catch {
    return false;
  }
}

function logSlotFailure(quoteId: string, step: "writeTemp" | "commit" | "record", error: unknown): void {
  console.error("[quote-issue] 첨부 칸에 올리지 못했다", { quoteId, step, code: errorCodeOf(error) });
}

// ─────────────────────────────────────────────────── 작은 도구

function fail(code: QuoteIssueFailureCode, message: string): IssueQuoteFileOutcome {
  return { ok: false, code, message };
}

function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

/** 저장소 스트림을 끝까지 읽는다. 첨부는 상한(20MB)이 있어 메모리에 담아도 된다. */
async function readAllBytes(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks);
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** 로그에 남길 짧은 표지 — fs 오류 코드 · 오류 이름. message(경로 · 입력값이 섞인다)는 쓰지 않는다. */
function errorCodeOf(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") return code;
    if (error instanceof Error) return error.name;
  }
  return typeof error;
}
