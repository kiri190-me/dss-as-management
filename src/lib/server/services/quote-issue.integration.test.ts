import "../../../../scripts/load-env";

import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { and, eq, inArray, like } from "drizzle-orm";

import { db, pgClient } from "../../db/connection";
import { attachments, auditLogs, domesticOrders, quotes, users } from "../../db/schema";
import { QUOTE_ATTACHMENT_REPLACED_REASON, createAttachmentRecord } from "../../db/mutations/attachments";
import { createQuote, updateQuote } from "../../db/mutations/quotes";
import { softDeleteQuote } from "../../db/mutations/quote-trash";
import { getQuoteForEdit } from "../../db/queries/quotes";
import { QUOTE_EXCEL_MISSING_MESSAGE } from "@/app/api/quotes/[id]/xlsx/download-source";
// 🔴 **화면 쪽 규칙을 그대로 가져다 쓴다**(2026-12-12 — 아래 '꽂는 사본의 활성 탭' 묶음).
// 폼이 읽을 탭을 고르는 함수와 서버가 활성으로 세우는 탭을 **맞대기 위해서**다. 순수 규칙
// 모듈이라 DOM · fetch 를 만지지 않는다(그 파일 머리말).
import { quoteExcelSheetIndexForKind } from "@/components/quotes/new-quote-excel-sheets";
import { PERMISSION_LEVELS, findPermissionArea } from "@/lib/auth/permission-areas";
import { MAX_ATTACHMENT_SIZE_BYTES, canonicalMimeTypeForExtension } from "@/lib/domain/attachment-allowlist";
import { buildQuoteAttachmentStoredPath } from "@/lib/domain/attachment-path";
import {
  numberedQuoteArchiveName,
  quoteArchiveFileName,
  quoteArchiveFolderName,
  quoteArchiveSignedPdfFileName,
  quoteArchiveYearFolderName,
  type QuoteArchiveNamingInput,
} from "@/lib/domain/quote-archive-naming";
// 🔴 quote-document-support 를 여기서 부르지 않는다 — 표가 내줄 수 있는 세 종류가
// 모두 열려 있어 이 층에서는 그 거절을 만들 수 없다(아래 케이블 묶음 머리말).
// 판정과 거절 문장은 domain/quote-document-support.test.ts 가 지킨다.
import { buildQuoteFileName } from "@/lib/domain/quote-file-name";
import { QUOTE_ISSUE_RESULT_HEADER } from "@/lib/domain/quote-issue-result";
import { createLocalFileSystemStorageAdapter } from "@/lib/storage/local-fs-adapter";
import type { StorageAdapter } from "@/lib/storage/storage-adapter";
import type { QuoteFields, QuoteKind } from "@/lib/validation/quote-input";
import { parseWorkbookSheets, readActiveTabIndex, setActiveSheet } from "@/lib/xlsx/active-sheet";
import { readHandwrittenQuoteWorkbook } from "@/lib/xlsx/handwritten-quote-reader";
import { MATCHER_QUOTE_SHEET_NAME } from "@/lib/xlsx/matcher-quote-template";
import { OH_QUOTE_SHEET_NAME } from "@/lib/xlsx/oh-quote-template";
import { QUOTE_SHEET_NAME } from "@/lib/xlsx/quote-template";
import { WORKBOOK_PART, WORKBOOK_RELS_PART } from "@/lib/xlsx/workbook-parts";
import { ZipArchive } from "@/lib/xlsx/zip-reader";
import { writeZip, type ZipEntryInput } from "@/lib/xlsx/zip-writer";
import {
  archiveQuoteDocumentOnSave,
  archiveSignedQuotePdf,
  archiveUploadedQuoteExcel,
  issueQuoteFile,
  type IssueQuoteFileOutcome,
} from "./quote-issue";
import { renderQuoteWorkbook } from "./quote-workbook";

/**
 * ============================================================================
 * 수정 권한자의 [견적서 받기] · 결재 PDF 복사 — 시험 DB 에서 중심 함수를 그대로 부른다 (B1b)
 * ============================================================================
 * 이 저장소의 관례대로 라우트를 직접 부르지 않는다 — 라우트가 부르는 함수(issueQuoteFile ·
 * archiveSignedQuotePdf)를 부른다. 라우트의 문지기 순서 · 권한 · 헤더 이름은 맨 아래 묶음이
 * **소스를 읽어** 지킨다(service-report-authorization.test.ts 와 같은 장치).
 *
 * 🔴 실제 공유폴더 · 실제 첨부 저장소에 닿지 않는다. 공유폴더 루트와 첨부 저장소는 전부
 * OS 임시 폴더(mkdtemp)이고 끝나면 지운다. 부르는 쪽이 루트를 직접 넘기므로
 * resolveQuoteArchiveRoot()(QUOTE_ARCHIVE_DIR)는 한 번도 부르지 않는다.
 *
 * 채우기는 **실제 양식 파일**로 한다 — test:db 도 .env.local 의 양식 경로를 읽는다
 * (scripts/load-env.ts). 양식 경로가 없는 환경(NAS · CI)에서는 채우기가 필요한 시험만
 * 건너뛴다(xlsx 양식 시험들과 같은 규칙).
 *
 * ── 격리 규약 ────────────────────────────────────────────────────────────
 * 발행번호는 `QI-TEST-{토큰}-` 로 시작한다(실행마다 다른 토큰). after() 는 이 스위트의
 * 견적서에 붙은 첨부 → 견적서 쪽 감사 로그((엔티티, 대상 id) 쌍) → 견적서(접두어) 순으로
 * 지운다. 첨부의 감사 로그는 지우지 않는다 — 첨부 시험들과 같은 규칙이다. 공급처 · 모델은
 * 가짜 이름이다(저장소가 공개다).
 * ============================================================================
 */

const RUN = randomUUID().slice(0, 8);
const QUOTE_NUMBER_PREFIX = `QI-TEST-${RUN}-`;
const QUOTE_DATE = "2096-05-10";
const YEAR_FOLDER = quoteArchiveYearFolderName(2096);
const XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const templatesReady = Boolean(process.env.QUOTE_TEMPLATE_PATH?.trim() && process.env.OH_QUOTE_TEMPLATE_PATH?.trim());
const skipRender = templatesReady ? false : "QUOTE_TEMPLATE_PATH · OH_QUOTE_TEMPLATE_PATH 가 설정되지 않았습니다";

/**
 * 🔴 케이블 양식은 **다른 파일이라 다른 열쇠를 쓴다**(`CABLE_QUOTE_TEMPLATE_PATH` —
 * xlsx/cable-quote-template.ts 가 그 값을 읽는다). 위 skipRender 에 묶으면 내자 · OH
 * 양식만 있는 환경에서 케이블 채우기가 TEMPLATE_UNAVAILABLE 로 터진다.
 */
const skipCableRender = process.env.CABLE_QUOTE_TEMPLATE_PATH?.trim()
  ? false
  : "CABLE_QUOTE_TEMPLATE_PATH 가 설정되지 않았습니다";

const repoUrl = new URL("../../../../", import.meta.url);
const readSource = (relativePath: string) =>
  readFileSync(new URL(relativePath, repoUrl), "utf8").replace(/\r\n/g, "\n");

let actorUserId: string;
let storageRoot: string;
let storage: StorageAdapter;
const tempRoots: string[] = [];
const touchedQuoteIds: string[] = [];

type QuoteRef = { id: string; version: number };

function quoteFields(suffix: string, overrides: Partial<QuoteFields> = {}): QuoteFields {
  return {
    quoteNumber: `${QUOTE_NUMBER_PREFIX}${suffix}`,
    kind: "DOMESTIC",
    quoteDate: QUOTE_DATE,
    repairCaseId: null,
    intakeNumberText: null,
    customerId: null,
    customerNameText: "시험 공급처",
    // 「새 고객사로 등록」을 누르지 않은 장(2026-11-06) — 고객사를 만들지 않는다.
    newCustomerName: null,
    modelNameText: "MODEL-T1",
    lotNumberText: null,
    serialNumberText: null,
    faultDescriptionText: null,
    subject: "시험 견적",
    validity: null,
    delivery: null,
    payment: null,
    // 특이사항 — 케이블 견적서 양식 10번(2026-09-16). 내자 · OH 는 늘 비어 있다.
    remarks: null,
    workCost: "120000.00",
    laborEquipmentKind: null,
    laborBaseCost: null,
    investigationExcluded: false,
    // 출하 검사 제외(2026-12-10). 기본은 "빼지 않음" — 옛 견적서와 같은 상태다.
    outgoingInspectionExcluded: false,
    powerTestExcluded: false,
    laborPowerTestDeduction: null,
    documentExcluded: false,
    isExcelOnly: false,
    manualSupplyAmount: null,
    repairTasks: [],
    workScopeLines: [],
    items: [{ partId: null, isOverhaulPart: false, partNameText: "냉각 팬", quantity: 2, unitPrice: "45000.00" }],
    ...overrides,
  };
}

function excelOnlyFields(suffix: string): QuoteFields {
  return quoteFields(suffix, { isExcelOnly: true, manualSupplyAmount: "3456789.50", items: [], workCost: "0" });
}

function namingOf(fields: QuoteFields): QuoteArchiveNamingInput {
  return {
    quoteNumber: fields.quoteNumber,
    kind: fields.kind,
    customerName: fields.customerNameText,
    modelName: fields.modelNameText,
    lotNumber: fields.lotNumberText,
    serialNumber: fields.serialNumberText,
    // 🔴 폴더 · 파일 이름의 **꼬리**다(2026-10-06) — 받기 쪽 archiveNamingOf 와 같은 재료여야
    //    기대하는 이름이 어긋나지 않는다. 이 파일의 보기는 늘 null 이라 꼬리는 「수리 견적서」다.
    faultDescription: fields.faultDescriptionText,
  };
}

async function createTestQuote(fields: QuoteFields): Promise<QuoteRef> {
  const result = await createQuote({ fields, actorUserId });
  assert.equal(result.ok, true, `setup create quote failed: ${JSON.stringify(result)}`);
  if (!result.ok) throw new Error("unreachable");
  touchedQuoteIds.push(result.id);
  return { id: result.id, version: result.version };
}

async function makeTempRoot(prefix: string): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), prefix));
  tempRoots.push(root);
  return root;
}

function issue(quoteId: string, archiveRoot: string | null, storageOverride: StorageAdapter = storage) {
  return issueQuoteFile({ quoteId, actorUserId, archiveRoot, storage: storageOverride });
}

function expectIssued(outcome: IssueQuoteFileOutcome): Extract<IssueQuoteFileOutcome, { ok: true }> {
  assert.equal(outcome.ok, true, outcome.ok ? "" : `${outcome.code}: ${outcome.message}`);
  if (!outcome.ok) throw new Error("unreachable");
  return outcome;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

async function readStored(storedPath: string): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  const reader = (await storage.read(storedPath)).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks);
}

function absoluteIn(root: string, relativePath: string): string {
  return path.join(root, ...relativePath.split("/"));
}

async function filesIn(root: string, relativeDirectory: string): Promise<string[]> {
  try {
    return (await readdir(absoluteIn(root, relativeDirectory))).sort();
  } catch {
    return [];
  }
}

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

async function quoteAttachmentRows(quoteId: string) {
  return db
    .select({
      id: attachments.id,
      category: attachments.category,
      isDeleted: attachments.isDeleted,
      deleteReason: attachments.deleteReason,
      originalFileName: attachments.originalFileName,
      storedPath: attachments.storedPath,
      mimeType: attachments.mimeType,
      fileSize: attachments.fileSize,
      checksumSha256: attachments.checksumSha256,
      uploadedBy: attachments.uploadedBy,
    })
    .from(attachments)
    .where(eq(attachments.quoteId, quoteId));
}

async function liveExcel(quoteId: string) {
  return (await quoteAttachmentRows(quoteId)).filter((row) => row.category === "QUOTE_EXCEL" && !row.isDeleted);
}

async function exportAuditCount(quoteId: string): Promise<number> {
  const rows = await db
    .select({ actorUserId: auditLogs.actorUserId })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.targetEntity, "quotes"),
        eq(auditLogs.targetRecordId, quoteId),
        eq(auditLogs.actionType, "EXCEL_EXPORT")
      )
    );
  for (const row of rows) assert.equal(row.actorUserId, actorUserId);
  return rows.length;
}

/** 저장소에 실물을 놓고(선택) 견적서 칸에 기록한다 — 올리기 통로와 같은 차례. */
async function attachStoredFile(
  quoteId: string,
  category: "QUOTE_EXCEL" | "SIGNED_QUOTE_PDF",
  content: Uint8Array,
  extension: "xlsx" | "xls" | "pdf",
  options: { placeFile?: boolean } = {}
): Promise<{ id: string; storedPath: string }> {
  const id = randomUUID().toLowerCase();
  const storedPath = buildQuoteAttachmentStoredPath({ quoteId, attachmentId: id, extension });
  if (options.placeFile !== false) {
    const written = await storage.writeTemp(streamOf(content), { maxBytes: MAX_ATTACHMENT_SIZE_BYTES });
    await storage.commit(written.tempPath, storedPath);
  }
  await createAttachmentRecord({
    id,
    owner: { kind: "QUOTE", quoteId },
    category,
    originalFileName: `손으로 만든 파일.${extension}`,
    storedPath,
    mimeType: canonicalMimeTypeForExtension(extension) ?? "application/octet-stream",
    fileSize: content.byteLength,
    checksumSha256: sha256(content),
    description: null,
    uploadedBy: actorUserId,
  });
  // 올린 차례(uploaded_at)로 칸의 파일을 고른다 — 같은 순간에 찍히지 않게 한 틈을 둔다.
  await new Promise((resolve) => setTimeout(resolve, 5));
  return { id, storedPath };
}

/** console.error 를 잠시 붙잡는다 — 로그에 경로 · 입력값이 새지 않는지 본다. */
async function captureConsoleError<T>(run: () => Promise<T>): Promise<{ value: T; logged: string }> {
  const original = console.error;
  const calls: unknown[][] = [];
  console.error = (...args: unknown[]) => {
    calls.push(args);
  };
  try {
    const value = await run();
    return { value, logged: JSON.stringify(calls) };
  } finally {
    console.error = original;
  }
}

before(async () => {
  const [anyone] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.approvalStatus, "APPROVED"), eq(users.isDeleted, false)))
    .limit(1);
  // 행위자는 uploaded_by · 감사 로그의 actor 로만 쓰인다. 역할 판정은 라우트의 몫이다.
  assert.ok(anyone, "expected at least one approved user in the test DB");
  actorUserId = anyone.id;

  storageRoot = await makeTempRoot("dss-qi-store-");
  storage = createLocalFileSystemStorageAdapter(storageRoot);
});

after(async () => {
  if (touchedQuoteIds.length > 0) {
    // 칸 교체로 휴지통에 간 것까지 — 이 스위트 견적서의 첨부 전부.
    await db.delete(attachments).where(inArray(attachments.quoteId, touchedQuoteIds));
    await db
      .delete(auditLogs)
      .where(and(eq(auditLogs.targetEntity, "quotes"), inArray(auditLogs.targetRecordId, touchedQuoteIds)));
    /**
     * 🔴 **케이블 장을 만들면 내자 정리에 줄이 하나 선다**(2026-11-06 —
     * db/mutations/quote-domestic-order-line.ts). 이 스위트는 기타 견적서를 두 장
     * 만들므로 그 줄도 함께 걷는다.
     *
     * 🔴 **quotes 를 지우기 전이다.** `domestic_orders.quote_id` 는 ON DELETE SET
     * NULL 이라, 견적서를 먼저 지우면 연결이 끊긴 줄만 시험 DB 에 남고 그다음부터는
     * 이 번호로도 저 id 로도 찾을 수 없다.
     */
    await db.delete(domesticOrders).where(inArray(domesticOrders.quoteId, touchedQuoteIds));
  }
  await db.delete(quotes).where(like(quotes.quoteNumber, `${QUOTE_NUMBER_PREFIX}%`));
  for (const root of tempRoots) {
    await rm(root, { recursive: true, force: true });
  }
  await pgClient.end({ timeout: 5 });
});

// ─────────────────────────────────────────────────── 전제 — 같은 입력이면 같은 바이트

describe("전제 — 같은 견적서를 두 번 채우면 같은 바이트다(추가 결정 4)", { skip: skipRender }, () => {
  test("일반 · OH 견적서 모두 — 따로 읽은 두 조회로 두 번 채워도 한 바이트도 다르지 않다", async () => {
    for (const fields of [
      quoteFields("SAME-BYTES"),
      quoteFields("SAME-BYTES-OH", {
        kind: "OVERHAUL",
        items: [
          { partId: null, isOverhaulPart: false, partNameText: "냉각 팬", quantity: 1, unitPrice: "45000.00" },
          { partId: null, isOverhaulPart: true, partNameText: "베어링 세트", quantity: 1, unitPrice: "88000.00" },
        ],
      }),
    ]) {
      const quote = await createTestQuote(fields);
      const firstRead = await getQuoteForEdit(quote.id);
      const secondRead = await getQuoteForEdit(quote.id);
      assert.ok(firstRead && secondRead);
      const first = await renderQuoteWorkbook(firstRead);
      await new Promise((resolve) => setTimeout(resolve, 1100)); // 초가 바뀐 뒤에 한 번 더
      const second = await renderQuoteWorkbook(secondRead);
      assert.ok(first.byteLength > 0);
      assert.equal(sha256(first), sha256(second), `${fields.kind}: 두 번 채운 바이트가 다르다`);
    }
  });
});

// ─────────────────────────────────────────────────── 일반 견적서

describe("일반 견적서 — 채우기 → 공유폴더 → 첨부 칸 → 감사", { skip: skipRender }, () => {
  test("공유폴더 파일 + QUOTE_EXCEL 첨부(원래 이름 = 공유폴더 파일 이름) — 돌려준 바이트 = 공유폴더 = 첨부", async () => {
    const fields = quoteFields("REGULAR");
    const quote = await createTestQuote(fields);
    const archiveRoot = await makeTempRoot("dss-qi-arc-");
    const naming = namingOf(fields);
    const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
    const fileName = quoteArchiveFileName(naming, { extension: "xlsx" });

    const issued = expectIssued(await issue(quote.id, archiveRoot));

    assert.deepEqual(issued.result, {
      archive: { status: "saved", relativePath: `${folder}/${fileName}`, multipleFolderMatches: false },
      attachment: { status: "replaced", displacedCount: 0 },
    });
    assert.equal(issued.contentType, XLSX_CONTENT_TYPE);
    assert.equal(
      issued.fileName,
      buildQuoteFileName({ quoteNumber: fields.quoteNumber, customerName: fields.customerNameText }),
      "내려받는 파일 이름은 기존 규칙 그대로"
    );

    // 🔴 GET 과 같은 함수로 채운 바이트다.
    const edit = await getQuoteForEdit(quote.id);
    assert.ok(edit);
    assert.ok(issued.bytes.equals(await renderQuoteWorkbook(edit)), "GET 의 채우기와 다른 바이트");

    const archived = await readFile(absoluteIn(archiveRoot, `${folder}/${fileName}`));
    assert.ok(issued.bytes.equals(archived), "공유폴더 파일이 돌려준 바이트와 다르다");

    const [row, ...rest] = await liveExcel(quote.id);
    assert.equal(rest.length, 0);
    assert.equal(row.originalFileName, fileName, "원래 이름은 공유폴더에 쓴 파일 이름");
    assert.equal(row.mimeType, canonicalMimeTypeForExtension("xlsx"));
    assert.equal(row.fileSize, issued.bytes.byteLength);
    assert.equal(row.checksumSha256, sha256(issued.bytes));
    assert.equal(row.uploadedBy, actorUserId);
    assert.equal(row.storedPath, `quotes/${quote.id}/${row.id}.xlsx`);
    assert.ok(issued.bytes.equals(await readStored(row.storedPath)), "첨부 파일이 돌려준 바이트와 다르다");

    assert.equal(await exportAuditCount(quote.id), 1, "EXCEL_EXPORT 감사가 남는다");
  });

  test("🔴 두 번 받기 — 공유폴더 파일 하나 · 첨부 교체 없음(휴지통이 늘지 않음) · 둘 다 unchanged", async () => {
    const fields = quoteFields("TWICE");
    const quote = await createTestQuote(fields);
    const archiveRoot = await makeTempRoot("dss-qi-arc-");
    const naming = namingOf(fields);
    const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
    const fileName = quoteArchiveFileName(naming, { extension: "xlsx" });

    const first = expectIssued(await issue(quote.id, archiveRoot));
    const [firstRow] = await liveExcel(quote.id);
    const second = expectIssued(await issue(quote.id, archiveRoot));

    assert.deepEqual(second.result, {
      archive: { status: "unchanged", relativePath: `${folder}/${fileName}`, multipleFolderMatches: false },
      attachment: { status: "unchanged" },
    });
    assert.ok(second.bytes.equals(first.bytes));
    assert.deepEqual(await filesIn(archiveRoot, folder), [fileName], "공유폴더 파일은 하나");

    const rows = await quoteAttachmentRows(quote.id);
    assert.equal(rows.length, 1, "첨부 행이 늘지 않는다");
    assert.equal(rows.filter((row) => row.isDeleted).length, 0, "휴지통이 늘지 않는다");
    assert.equal(rows[0].id, firstRow.id, "칸의 파일은 처음 올린 그것");

    assert.equal(await exportAuditCount(quote.id), 2, "내려받기는 두 번이라 감사도 두 줄");
  });

  test("🔴 내용을 바꿔 받기 — 공유폴더는 **그 한 장을 덮어쓴다**(2026-10-06) · replaced 1 · 옛 첨부는 휴지통", async () => {
    const fields = quoteFields("CHANGED");
    const quote = await createTestQuote(fields);
    const archiveRoot = await makeTempRoot("dss-qi-arc-");
    const naming = namingOf(fields);
    const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
    const fileName = quoteArchiveFileName(naming, { extension: "xlsx" });

    const first = expectIssued(await issue(quote.id, archiveRoot));
    const [oldRow] = await liveExcel(quote.id);

    const updated = await updateQuote({
      id: quote.id,
      expectedVersion: quote.version,
      fields: quoteFields("CHANGED", { workCost: "150000.00" }),
      actorUserId,
    });
    assert.equal(updated.ok, true, JSON.stringify(updated));

    const second = expectIssued(await issue(quote.id, archiveRoot));
    assert.equal(second.bytes.equals(first.bytes), false, "내용을 바꿨으니 바이트가 달라야 한다");
    // 🔴 전에는 ` (2)` 가 생겼다. 이제는 이름 줄기가 같은 그 한 장을 덮어쓴다 —
    //    견적서 엑셀(QUOTE_FILE)은 앱이 다시 만들 수 있고, 사람이 보고 싶은 것은 마지막 판이다.
    //    🔴 결재본(SIGNED_PDF)은 그대로 번호를 붙여 비켜 간다(아래 「결재 PDF 복사」 묶음).
    assert.deepEqual(second.result, {
      archive: { status: "saved", relativePath: `${folder}/${fileName}`, multipleFolderMatches: false },
      attachment: { status: "replaced", displacedCount: 1 },
    });
    assert.deepEqual(await filesIn(archiveRoot, folder), [fileName], "🔴 공유폴더 파일은 여전히 한 장");
    assert.ok((await readFile(absoluteIn(archiveRoot, `${folder}/${fileName}`))).equals(second.bytes), "마지막 판이 남는다");

    const rows = await quoteAttachmentRows(quote.id);
    const old = rows.find((row) => row.id === oldRow.id);
    assert.equal(old?.isDeleted, true, "옛 첨부는 첨부 휴지통으로");
    assert.equal(old?.deleteReason, QUOTE_ATTACHMENT_REPLACED_REASON);
    const [live, ...more] = await liveExcel(quote.id);
    assert.equal(more.length, 0);
    assert.equal(live.originalFileName, fileName);
    assert.ok(second.bytes.equals(await readStored(live.storedPath)));

    // 바꾼 내용 그대로 한 번 더 — 같은 바이트라 아예 쓰지 않고(unchanged) 칸도 그대로다.
    const third = expectIssued(await issue(quote.id, archiveRoot));
    assert.deepEqual(third.result, {
      archive: { status: "unchanged", relativePath: `${folder}/${fileName}`, multipleFolderMatches: false },
      attachment: { status: "unchanged" },
    });
    assert.equal((await quoteAttachmentRows(quote.id)).length, 2);
    assert.deepEqual(await filesIn(archiveRoot, folder), [fileName]);
  });

  test("OH 견적서 — 공유폴더 · 첨부 이름에 `(OH포함)`", async () => {
    const fields = quoteFields("OH", {
      kind: "OVERHAUL",
      items: [{ partId: null, isOverhaulPart: true, partNameText: "베어링 세트", quantity: 1, unitPrice: "88000.00" }],
    });
    const quote = await createTestQuote(fields);
    const archiveRoot = await makeTempRoot("dss-qi-arc-");

    const issued = expectIssued(await issue(quote.id, archiveRoot));

    assert.equal(issued.result.archive.status, "saved");
    const relativePath = issued.result.archive.status === "saved" ? issued.result.archive.relativePath : "";
    assert.ok(relativePath.endsWith("수리 견적서(OH포함).xlsx"), relativePath);
    const [row] = await liveExcel(quote.id);
    assert.ok(row.originalFileName.includes("(OH포함)"), row.originalFileName);
  });

  test("공유폴더가 꺼져 있으면(null) disabled — 첨부 · 바이트는 그대로, 원래 이름은 번호 없는 이름 규칙 값", async () => {
    const fields = quoteFields("DISABLED");
    const quote = await createTestQuote(fields);

    const issued = expectIssued(await issue(quote.id, null));

    assert.deepEqual(issued.result, { archive: { status: "disabled" }, attachment: { status: "replaced", displacedCount: 0 } });
    const [row] = await liveExcel(quote.id);
    assert.equal(row.originalFileName, quoteArchiveFileName(namingOf(fields), { extension: "xlsx" }));
    assert.ok(issued.bytes.equals(await readStored(row.storedPath)));
    assert.equal(await exportAuditCount(quote.id), 1);
  });

  test("루트가 없는 경로면 failed — 첨부 · 바이트는 그대로, 루트가 생기지 않고 사유에 경로가 없다", async () => {
    const fields = quoteFields("NO-ROOT");
    const quote = await createTestQuote(fields);
    const parent = await makeTempRoot("dss-qi-arc-");
    const missingRoot = path.join(parent, "연결-안-된-공유폴더");

    const { value: outcome, logged } = await captureConsoleError(() => issue(quote.id, missingRoot));
    const issued = expectIssued(outcome);

    assert.equal(issued.result.archive.status, "failed");
    const reason = issued.result.archive.status === "failed" ? issued.result.archive.reason : "";
    assert.ok(reason.length > 0);
    assert.ok(!reason.includes(parent) && !/[\\/]/.test(reason), `사유에 경로가 섞였다: ${reason}`);
    assert.ok(!logged.includes(path.basename(parent)), "로그에 경로가 섞였다");
    assert.equal(await exists(missingRoot), false, "루트가 생겼다");
    assert.deepEqual(issued.result.attachment, { status: "replaced", displacedCount: 0 });
    const [row] = await liveExcel(quote.id);
    assert.equal(row.originalFileName, quoteArchiveFileName(namingOf(fields), { extension: "xlsx" }));
    assert.ok(issued.bytes.equals(await readStored(row.storedPath)));
    assert.equal(await exportAuditCount(quote.id), 1);
  });

  test("🔴 첨부 칸이 실패해도 내려받기 · 공유폴더 · 감사는 그대로 — 사유 · 로그에 경로 · 오류 문장이 없다", async () => {
    const fields = quoteFields("SLOT-FAIL");
    const quote = await createTestQuote(fields);
    const archiveRoot = await makeTempRoot("dss-qi-arc-");
    const secret = "C:/비밀-경로/uploads/.tmp-uploads/x.part";
    // 임시 쓰기만 깨진 저장소 — 나머지는 시험 저장소에 그대로 맡긴다(클래스라 펼치기로는 메서드가 안 온다).
    const brokenStorage: StorageAdapter = {
      writeTemp: async () => {
        throw Object.assign(new Error(`디스크 오류 ${secret}`), { code: "EIO" });
      },
      commit: (tempPath, relPath) => storage.commit(tempPath, relPath),
      stash: (relPath) => storage.stash(relPath),
      discard: (tempPath) => storage.discard(tempPath),
      read: (relPath) => storage.read(relPath),
      delete: (relPath) => storage.delete(relPath),
      exists: (relPath) => storage.exists(relPath),
      sweepTemp: (olderThanMs) => storage.sweepTemp(olderThanMs),
    };

    const { value: outcome, logged } = await captureConsoleError(() => issue(quote.id, archiveRoot, brokenStorage));
    const issued = expectIssued(outcome);

    assert.equal(issued.result.attachment.status, "failed");
    const reason = issued.result.attachment.status === "failed" ? issued.result.attachment.reason : "";
    assert.ok(!reason.includes("비밀") && !reason.includes("디스크 오류"), reason);
    assert.ok(!logged.includes("비밀"), `로그에 오류 문장(경로)이 섞였다: ${logged}`);
    assert.ok(logged.includes("EIO"), "로그에는 오류 코드가 남는다");
    assert.ok(logged.includes(quote.id), "로그에는 견적서 id 가 남는다");
    assert.equal(issued.result.archive.status, "saved");
    assert.equal((await quoteAttachmentRows(quote.id)).length, 0, "첨부 행이 생기지 않았다");
    assert.ok(issued.bytes.byteLength > 0);
    assert.equal(await exportAuditCount(quote.id), 1);
  });
});

// ─────────────────────────────────────────────────── 엑셀 전용 견적서

describe("엑셀 전용 견적서 — 붙인 엑셀을 공유폴더에 복사만", () => {
  test("붙인 엑셀이 없으면 EXCEL_NOT_ATTACHED(404 뜻) — 공유폴더 · 감사 없음", async () => {
    const quote = await createTestQuote(excelOnlyFields("EXCEL-MISSING"));
    const archiveRoot = await makeTempRoot("dss-qi-arc-");

    const outcome = await issue(quote.id, archiveRoot);

    assert.deepEqual(outcome, { ok: false, code: "EXCEL_NOT_ATTACHED", message: QUOTE_EXCEL_MISSING_MESSAGE });
    assert.deepEqual(await readdir(archiveRoot), []);
    assert.equal(await exportAuditCount(quote.id), 0);
  });

  test("붙인 파일과 같은 바이트 · 확장자(xls) — 첨부 개수 그대로 · skipped, 두 번째는 unchanged", async () => {
    const fields = excelOnlyFields("EXCEL-ONLY");
    const quote = await createTestQuote(fields);
    const archiveRoot = await makeTempRoot("dss-qi-arc-");
    const content = new Uint8Array(Buffer.from("손으로 만든 xls 견적서 바이트", "utf8"));
    await attachStoredFile(quote.id, "SIGNED_QUOTE_PDF", new Uint8Array(Buffer.from("%PDF 결재본")), "pdf");
    await attachStoredFile(quote.id, "QUOTE_EXCEL", content, "xls");
    const before = await quoteAttachmentRows(quote.id);

    const issued = expectIssued(await issue(quote.id, archiveRoot));

    const naming = namingOf(fields);
    const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
    const fileName = quoteArchiveFileName(naming, { extension: "xls" });
    assert.deepEqual(issued.result, {
      archive: { status: "saved", relativePath: `${folder}/${fileName}`, multipleFolderMatches: false },
      attachment: { status: "skipped" },
    });
    assert.ok(issued.bytes.equals(content), "돌려준 바이트는 붙인 파일 그대로");
    assert.ok((await readFile(absoluteIn(archiveRoot, `${folder}/${fileName}`))).equals(content));
    assert.equal(issued.contentType, canonicalMimeTypeForExtension("xls"));
    assert.equal(
      issued.fileName,
      buildQuoteFileName({ quoteNumber: fields.quoteNumber, customerName: fields.customerNameText, extension: "xls" })
    );
    assert.deepEqual(
      (await quoteAttachmentRows(quote.id)).map((row) => [row.id, row.isDeleted]).sort(),
      before.map((row) => [row.id, row.isDeleted]).sort(),
      "칸은 건드리지 않는다"
    );
    assert.equal(await exportAuditCount(quote.id), 1);

    const again = expectIssued(await issue(quote.id, archiveRoot));
    assert.deepEqual(again.result, {
      archive: { status: "unchanged", relativePath: `${folder}/${fileName}`, multipleFolderMatches: false },
      attachment: { status: "skipped" },
    });
    assert.deepEqual(await filesIn(archiveRoot, folder), [fileName]);
  });

  test("검사에 막힌 엑셀이면 SCAN_BLOCKED(403 뜻) · 실물이 없으면 NOT_FOUND — 둘 다 공유폴더 · 감사 없음", async () => {
    const blocked = await createTestQuote(excelOnlyFields("EXCEL-BLOCKED"));
    const file = await attachStoredFile(blocked.id, "QUOTE_EXCEL", new Uint8Array(Buffer.from("막힌 파일")), "xlsx");
    // 이 스위트가 만든 행만 손으로 바꾼다.
    await db.update(attachments).set({ malwareScanStatus: "INFECTED" }).where(eq(attachments.id, file.id));
    const archiveRoot = await makeTempRoot("dss-qi-arc-");

    const blockedOutcome = await issue(blocked.id, archiveRoot);
    assert.equal(blockedOutcome.ok === false && blockedOutcome.code, "SCAN_BLOCKED");

    const missing = await createTestQuote(excelOnlyFields("EXCEL-NO-FILE"));
    await attachStoredFile(missing.id, "QUOTE_EXCEL", new Uint8Array(Buffer.from("놓지 않은 파일")), "xlsx", { placeFile: false });
    const { value: missingOutcome } = await captureConsoleError(() => issue(missing.id, archiveRoot));
    assert.equal(missingOutcome.ok === false && missingOutcome.code, "NOT_FOUND");

    assert.deepEqual(await readdir(archiveRoot), []);
    assert.equal(await exportAuditCount(blocked.id), 0);
    assert.equal(await exportAuditCount(missing.id), 0);
  });
});

// ─────────────────────────────────────────────────── 없는 견적서 · 휴지통

describe("없는 견적서 · 휴지통 견적서 — NOT_FOUND(404 뜻), 아무것도 쓰지 않는다", () => {
  test("휴지통 견적서", async () => {
    const quote = await createTestQuote(quoteFields("TRASHED"));
    const trashed = await softDeleteQuote({ quoteId: quote.id, expectedVersion: quote.version, actorUserId, reason: "시험" });
    assert.equal(trashed.ok, true, JSON.stringify(trashed));
    const archiveRoot = await makeTempRoot("dss-qi-arc-");

    const outcome = await issue(quote.id, archiveRoot);

    assert.equal(outcome.ok === false && outcome.code, "NOT_FOUND");
    assert.deepEqual(await readdir(archiveRoot), []);
    assert.equal((await quoteAttachmentRows(quote.id)).length, 0);
    assert.equal(await exportAuditCount(quote.id), 0);
  });

  test("없는 id · 형식이 틀린 id", async () => {
    for (const quoteId of [randomUUID().toLowerCase(), "not-a-uuid", ""]) {
      const outcome = await issue(quoteId, null);
      assert.equal(outcome.ok === false && outcome.code, "NOT_FOUND", quoteId);
    }
  });
});

// ─────────────────────────────────────────────────── 케이블 견적서

/**
 * ============================================================================
 * 케이블 견적서 — **제 양식으로 발행된다** (2026-09-17 케이블 ④)
 * ============================================================================
 * 🔴 **이 묶음은 원래 「케이블은 거절된다」를 지키고 있었다**(2026-09-16 케이블 ③).
 * 그때는 케이블 양식이 없어서, 이 통로로 케이블 장을 흘려보내면 거절이 아니라
 * **내자 양식에 케이블 값이 채워진 문서**가 만들어져 공유폴더와 첨부 칸에 남았다.
 * 그래서 채우기 전에 멈췄다(domain/quote-document-support.ts 의 canRenderQuoteDocument).
 *
 * 케이블 ④(`b91ae46`)에서 **케이블 양식과 채우개가 붙어 그 문이 열렸다** —
 * APP_TEMPLATE_KINDS 에 `"CABLE"` 이 들어갔다. 그날 test:db 를 돌리지 않아 이 묶음이
 * 낡은 채로 묻혀 있었고(2026-09-18 발견), **코드가 아니라 이 시험이 낡은 것**이다.
 *
 * ── 🔴 거절을 검사하던 자리는 왜 여기서 사라졌나 ────────────────────────
 * 표의 `quote_kind` 가 내줄 수 있는 종류가 셋(DOMESTIC · OVERHAUL · CABLE)인데
 * **셋이 다 열려 있다.** 그래서 이 층에서는 KIND_NOT_SUPPORTED 를 만들 방법이
 * 아예 없다 — 억지로 만들려면 표에 없는 종류를 손으로 꽂아야 하고, 그것은 실제로
 * 일어날 수 없는 상태를 시험하는 것이다.
 *
 * **그 자물쇠는 사라지지 않았고, 있어야 할 층에서 지켜진다** —
 * domain/quote-document-support.test.ts 가 (ㄱ) 목록에 없는 종류를 넣어 거절하는지,
 * (ㄴ) 막는 다섯 자리가 실제로 그 판정을 부르는지를 본다. 넷째 종류가 생기는 날
 * 그 시험이 먼저 소리를 낸다.
 *
 * ── 그래서 지금 여기서 보는 것 ──────────────────────────────────────────
 * 뒤집힌 쪽이다: 케이블 장도 **공유폴더 · 첨부 칸 · 감사 셋에 제대로 남는가.**
 * 그 셋은 원래 이 묶음이 「하나도 남지 않는다」로 지키던 바로 그 셋이고, 케이블
 * 채우기(services/quote-workbook.ts 의 케이블 갈래)가 이 통로를 끝까지 지나는지를
 * 보는 자리는 저장소에서 여기뿐이다.
 * 그리고 **엑셀 전용 케이블 장**은 앱 양식을 쓰지 않는다는 것도 그대로 본다.
 * ============================================================================
 */
describe("케이블 견적서 — 제 양식으로 발행되고 세 곳에 남는다", () => {
  test(
    "🔴 채우기 → 공유폴더 → 첨부 칸 → 감사 — 케이블 장도 끝까지 지나간다",
    { skip: skipCableRender },
    async () => {
      const fields = quoteFields("CABLE", {
        kind: "CABLE",
        items: [
          {
            partId: null,
            isOverhaulPart: false,
            kind: "ITEM",
            partNameText: "20kW RFG 부속케이블",
            partSpecText: "5C-FB 3M",
            quantity: 2,
            unitPrice: "10000.00",
          },
        ],
      });
      const quote = await createTestQuote(fields);
      const archiveRoot = await makeTempRoot("dss-qi-cable-");
      const naming = namingOf(fields);
      const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
      // 🔴 케이블은 이름에 아무 표시도 붙이지 않는다(OH 의 `(OH포함)` 과 다르다) —
      // 이름 규칙은 domain/quote-archive-naming.ts 한 곳이므로 여기서 글자로 적지
      // 않고 그 함수에 물어본다.
      const fileName = quoteArchiveFileName(naming, { extension: "xlsx" });

      const issued = expectIssued(await issue(quote.id, archiveRoot));

      assert.deepEqual(issued.result, {
        archive: { status: "saved", relativePath: `${folder}/${fileName}`, multipleFolderMatches: false },
        attachment: { status: "replaced", displacedCount: 0 },
      });
      assert.equal(issued.contentType, XLSX_CONTENT_TYPE);

      // 🔴 **내자 양식이 아니라 케이블 양식으로 채워졌다** — GET 받기와 같은 함수의
      // 바이트와 맞대어 본다. 종류를 잘못 고르면 여기서 갈린다.
      const edit = await getQuoteForEdit(quote.id);
      assert.ok(edit);
      assert.ok(issued.bytes.equals(await renderQuoteWorkbook(edit)), "GET 의 채우기와 다른 바이트");

      // ① 공유폴더에 남는다.
      const archived = await readFile(absoluteIn(archiveRoot, `${folder}/${fileName}`));
      assert.ok(issued.bytes.equals(archived), "공유폴더 파일이 돌려준 바이트와 다르다");

      // ② 첨부 칸에 올라간다.
      const [row, ...rest] = await liveExcel(quote.id);
      assert.equal(rest.length, 0);
      assert.equal(row.originalFileName, fileName, "원래 이름은 공유폴더에 쓴 파일 이름");
      assert.equal(row.mimeType, canonicalMimeTypeForExtension("xlsx"));
      assert.equal(row.checksumSha256, sha256(issued.bytes));
      assert.ok(issued.bytes.equals(await readStored(row.storedPath)), "첨부 파일이 돌려준 바이트와 다르다");

      // ③ 감사에 남는다 — 직인 찍힌 문서가 나갔다는 사실이다.
      assert.equal(await exportAuditCount(quote.id), 1, "EXCEL_EXPORT 감사가 남는다");
    }
  );

  test("🔴 엑셀 전용 케이블 장은 붙인 엑셀 그대로 나간다 — 앱 양식을 쓰지 않는다", async () => {
    const quote = await createTestQuote(
      quoteFields("CABLE-EXCEL", { kind: "CABLE", isExcelOnly: true, manualSupplyAmount: "40000.00", items: [], workCost: "0" })
    );
    const content = new Uint8Array(Buffer.from("손으로 만든 케이블 견적서 엑셀", "utf8"));
    await attachStoredFile(quote.id, "QUOTE_EXCEL", content, "xlsx");
    const archiveRoot = await makeTempRoot("dss-qi-cable-x-");

    const outcome = await issue(quote.id, archiveRoot);

    // 🔴 위 시험과 **같은 종류인데 다른 바이트**가 나온다 — 엑셀 전용 장은 앱
    // 양식을 채우지 않고 사람이 붙인 엑셀을 그대로 흘려보내기 때문이다. 그래서
    // 이 시험만은 양식 파일이 없어도 돈다(skip 이 붙지 않은 까닭).
    const issued = expectIssued(outcome);
    assert.equal(sha256(new Uint8Array(issued.bytes)), sha256(content));
  });
});

// ───────────────────────────────── 저장에 딸린 견적서 엑셀 (archiveQuoteDocumentOnSave)

/*
 * ============================================================================
 * 🔴 [저장]하면 그것만으로 견적서 엑셀이 공유폴더에 들어간다 (2026-10-06)
 * ============================================================================
 * 서버 액션(server/actions/quotes.ts)은 세션 · 권한이 있어야 부를 수 있어 여기서는 그
 * 액션이 부르는 함수를 그대로 부른다 — 끼운 자리(트랜잭션 바깥 · 실패해도 저장은 그대로)는
 * lib/server/actions/quote-save-archive-source.test.ts 가 원본 글자로 지킨다.
 *
 * 🔴 **공유폴더 루트를 늘 손으로 넘긴다**(임시 폴더 또는 null). 인자를 빼면 함수가
 * QUOTE_ARCHIVE_DIR 을 읽어 **실제 사내 공유폴더**에 쓰게 된다 — 아래 onSave 가 그 인자를
 * 필수로 받아 그 길을 막는다.
 * ============================================================================
 */

/** 🔴 archiveRoot 는 필수다 — `undefined` 를 넘기면 설정(실제 공유폴더)을 읽는다. */
function onSave(quoteId: string, archiveRoot: string | null, storageOverride: StorageAdapter = storage) {
  return archiveQuoteDocumentOnSave({ quoteId, actorUserId, archiveRoot, storage: storageOverride });
}

/**
 * 읽기 횟수를 세는 저장소 — 같은 어댑터에 그대로 위임한다. 🔴 `{ ...storage }` 로 베끼지
 * 않는다: 어댑터가 클래스라 메서드가 `this` 를 잃는다.
 */
function readCountingStorage(inner: StorageAdapter): { adapter: StorageAdapter; reads: () => number } {
  let reads = 0;
  const adapter: StorageAdapter = {
    writeTemp: (stream, options) => inner.writeTemp(stream, options),
    commit: (tempPath, relPath) => inner.commit(tempPath, relPath),
    stash: (relPath) => inner.stash(relPath),
    discard: (tempPath) => inner.discard(tempPath),
    read: (relPath) => {
      reads += 1;
      return inner.read(relPath);
    },
    delete: (relPath) => inner.delete(relPath),
    exists: (relPath) => inner.exists(relPath),
    sweepTemp: (olderThanMs) => inner.sweepTemp(olderThanMs),
  };
  return { adapter, reads: () => reads };
}

describe("저장에 딸린 견적서 엑셀 — 공유폴더 + 첨부 칸, 감사는 남기지 않는다", () => {
  test(
    "🔴 ④ 저장하면 공유폴더에 파일이 생기고 첨부 칸에도 올라간다 — EXCEL_EXPORT 감사는 0",
    { skip: skipRender },
    async () => {
      const fields = quoteFields("SAVE-NEW");
      const quote = await createTestQuote(fields);
      const archiveRoot = await makeTempRoot("dss-qi-save-");
      const naming = namingOf(fields);
      const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
      const fileName = quoteArchiveFileName(naming, { extension: "xlsx" });

      const result = await onSave(quote.id, archiveRoot);

      assert.deepEqual(result, {
        status: "done",
        archive: { status: "saved", relativePath: `${folder}/${fileName}`, multipleFolderMatches: false },
        attachment: { status: "replaced", displacedCount: 0 },
      });

      // 받기와 **같은 바이트**다 — 같은 채우기 함수를 지난다.
      const edit = await getQuoteForEdit(quote.id);
      assert.ok(edit);
      const expected = await renderQuoteWorkbook(edit);
      assert.ok((await readFile(absoluteIn(archiveRoot, `${folder}/${fileName}`))).equals(expected));

      const [row, ...rest] = await liveExcel(quote.id);
      assert.equal(rest.length, 0);
      assert.equal(row.originalFileName, fileName, "원래 이름은 공유폴더에 쓴 파일 이름");
      assert.ok(expected.equals(await readStored(row.storedPath)));

      // 🔴 「받아 갔다」가 아니므로 EXCEL_EXPORT 는 남기지 않는다(받기만 남긴다).
      assert.equal(await exportAuditCount(quote.id), 0, "🔴 저장이 받기 감사를 남겼다");
    }
  );

  test(
    "🔴 ⑤ 고쳐 저장해도 공유폴더 파일은 한 장이다 — 쌓이지 않고 마지막 판이 남는다",
    { skip: skipRender },
    async () => {
      const fields = quoteFields("SAVE-EDIT");
      const quote = await createTestQuote(fields);
      const archiveRoot = await makeTempRoot("dss-qi-save-");
      const naming = namingOf(fields);
      const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
      const fileName = quoteArchiveFileName(naming, { extension: "xlsx" });

      const first = await onSave(quote.id, archiveRoot);
      assert.equal(first.status, "done");

      // 세 번 고쳐 저장한다 — 값이 바뀌므로 바이트도 매번 달라진다.
      let version = quote.version;
      for (const cost of ["150000.00", "160000.00", "170000.00"]) {
        const updated = await updateQuote({
          id: quote.id,
          expectedVersion: version,
          fields: quoteFields("SAVE-EDIT", { workCost: cost }),
          actorUserId,
        });
        assert.equal(updated.ok, true, JSON.stringify(updated));
        if (!updated.ok) throw new Error("unreachable");
        version = updated.version;

        const result = await onSave(quote.id, archiveRoot);
        assert.equal(result.status, "done", JSON.stringify(result));
        if (result.status !== "done") throw new Error("unreachable");
        assert.deepEqual(result.archive, {
          status: "saved",
          relativePath: `${folder}/${fileName}`,
          multipleFolderMatches: false,
        });
      }

      // 🔴 네 번 저장했는데 파일은 한 장이다.
      assert.deepEqual(await filesIn(archiveRoot, folder), [fileName]);
      const edit = await getQuoteForEdit(quote.id);
      assert.ok(edit);
      assert.ok(
        (await readFile(absoluteIn(archiveRoot, `${folder}/${fileName}`))).equals(await renderQuoteWorkbook(edit)),
        "마지막 판이 남지 않았다"
      );
      assert.equal(await exportAuditCount(quote.id), 0);

      // 값을 바꾸지 않고 한 번 더 — 같은 바이트라 아예 쓰지 않는다.
      const again = await onSave(quote.id, archiveRoot);
      assert.equal(again.status, "done");
      if (again.status !== "done") throw new Error("unreachable");
      assert.equal(again.archive.status, "unchanged");
      assert.equal(again.attachment.status, "unchanged");
      assert.deepEqual(await filesIn(archiveRoot, folder), [fileName]);
    }
  );

  /*
   * ==========================================================================
   * 🔴 ⑥ 엑셀 전용 장 — **붙인 수기 엑셀**이 견적서 폴더에 들어간다 (2026-12-11)
   * ==========================================================================
   * 2026-12-10 까지 ⑥ 은 「조용히 건너뛴다 — 아무것도 쓰지 않는다」였다. **그 시험을 지운
   * 것이 아니라 뒤집었다**(사용자 요구 2026-12-11): 「수기 견적서를 넣고 저장을 누르면 그
   * 엑셀을 토대로 PDF 가 만들어지도록」. 서류함에 그 엑셀이 있어야 저장 뒤의 변환이 바꿀
   * 원본을 찾는다(components/quotes/quote-save-pdf-convert.ts).
   *
   * 🔴 **첨부 칸은 여전히 건드리지 않는다** — 꽂는 바이트가 바로 그 칸의 파일이다.
   * ==========================================================================
   */
  test("🔴 ⑥ 엑셀 전용 견적서 — 붙인 수기 엑셀이 폴더에 들어가고 첨부 칸은 그대로다", async () => {
    const fields = excelOnlyFields("SAVE-EXCEL");
    const quote = await createTestQuote(fields);
    const content = new Uint8Array(Buffer.from("사람이 붙인 엑셀", "utf8"));
    await attachStoredFile(quote.id, "QUOTE_EXCEL", content, "xlsx");
    const before = await quoteAttachmentRows(quote.id);
    const archiveRoot = await makeTempRoot("dss-qi-save-");
    const naming = namingOf(fields);
    const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
    const fileName = quoteArchiveFileName(naming, { extension: "xlsx" });

    const result = await onSave(quote.id, archiveRoot);

    assert.deepEqual(result, {
      status: "done",
      archive: { status: "saved", relativePath: `${folder}/${fileName}`, multipleFolderMatches: false },
      attachment: { status: "skipped" },
    });
    // 🔴 꽂힌 것은 **붙인 파일 그대로**다 — 앱이 무엇을 만들어 넣지 않는다.
    assert.ok((await readFile(absoluteIn(archiveRoot, `${folder}/${fileName}`))).equals(Buffer.from(content)));
    // 🔴 이름은 **저장 뒤 PDF 변환 통로가 찾는 그 이름**이다(같은 함수 · 같은 확장자) —
    //    어긋나면 변환이 `no-source` 로 끝나 PDF 가 영영 안 생긴다.
    assert.deepEqual(await filesIn(archiveRoot, folder), [fileName]);
    assert.ok(fileName.endsWith(".xlsx"), fileName);

    assert.deepEqual(
      (await quoteAttachmentRows(quote.id)).map((row) => [row.id, row.isDeleted]).sort(),
      before.map((row) => [row.id, row.isDeleted]).sort(),
      "🔴 사람이 붙인 엑셀이 밀려났다"
    );
    assert.equal(await exportAuditCount(quote.id), 0, "🔴 저장이 받기 감사를 남겼다");
  });

  test("🔴 ⑥-1 같은 내용이면 두 번째 저장은 **쓰지 않는다** — 사용자 요구 그대로", async () => {
    const fields = excelOnlyFields("SAVE-EXCEL-SAME");
    const quote = await createTestQuote(fields);
    const content = new Uint8Array(Buffer.from("두 번 저장해도 같은 수기 엑셀", "utf8"));
    await attachStoredFile(quote.id, "QUOTE_EXCEL", content, "xlsx");
    const archiveRoot = await makeTempRoot("dss-qi-save-");
    const naming = namingOf(fields);
    const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
    const fileName = quoteArchiveFileName(naming, { extension: "xlsx" });
    const target = absoluteIn(archiveRoot, `${folder}/${fileName}`);

    const first = await onSave(quote.id, archiveRoot);
    assert.equal(first.status, "done", JSON.stringify(first));
    if (first.status !== "done") throw new Error("unreachable");
    assert.equal(first.archive.status, "saved");
    // 🔵 무엇을 재는지 — 첫 저장이 **실제로 파일을 만들었다.**
    const stamp = (await stat(target)).mtimeMs;

    // 수정 시각의 눈금이 거칠 수 있어 한 틈을 둔다 — 「안 썼다」를 시각으로도 재기 위해서다.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const again = await onSave(quote.id, archiveRoot);

    assert.deepEqual(again, {
      status: "done",
      archive: { status: "unchanged", relativePath: `${folder}/${fileName}`, multipleFolderMatches: false },
      attachment: { status: "skipped" },
    });
    // 🔴 ` (2)` 가 생기지 않았고, 그 한 장도 **건드리지 않았다.**
    assert.deepEqual(await filesIn(archiveRoot, folder), [fileName]);
    assert.equal((await stat(target)).mtimeMs, stamp, "🔴 같은 내용인데 다시 썼다");
  });

  test("🔴 ⑥-2 붙인 엑셀을 바꾸면 그 한 장을 덮어쓴다 — ` (2)` 가 쌓이지 않는다", async () => {
    const fields = excelOnlyFields("SAVE-EXCEL-EDIT");
    const quote = await createTestQuote(fields);
    const archiveRoot = await makeTempRoot("dss-qi-save-");
    const naming = namingOf(fields);
    const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
    const fileName = quoteArchiveFileName(naming, { extension: "xlsx" });

    await attachStoredFile(quote.id, "QUOTE_EXCEL", new Uint8Array(Buffer.from("첫 판")), "xlsx");
    assert.equal((await onSave(quote.id, archiveRoot)).status, "done");

    // 칸을 새 파일로 바꾼다(올리기 통로와 같은 차례) — 저장은 **마지막 판**을 꽂아야 한다.
    const second = new Uint8Array(Buffer.from("고쳐서 다시 붙인 판"));
    await attachStoredFile(quote.id, "QUOTE_EXCEL", second, "xlsx");

    const result = await onSave(quote.id, archiveRoot);

    assert.equal(result.status, "done", JSON.stringify(result));
    if (result.status !== "done") throw new Error("unreachable");
    assert.equal(result.archive.status, "saved");
    assert.deepEqual(await filesIn(archiveRoot, folder), [fileName], "🔴 번호 붙은 사본이 쌓였다");
    assert.ok(
      (await readFile(absoluteIn(archiveRoot, `${folder}/${fileName}`))).equals(Buffer.from(second)),
      "마지막 판이 남지 않았다"
    );
  });

  test("🔴 ⑥-3 아직 안 올린 장은 skipped — 오류가 아니고 아무것도 쓰지 않는다", async () => {
    const quote = await createTestQuote(excelOnlyFields("SAVE-EXCEL-NONE"));
    const archiveRoot = await makeTempRoot("dss-qi-save-");

    const result = await onSave(quote.id, archiveRoot);

    assert.deepEqual(result, { status: "skipped", reason: "EXCEL_NOT_ATTACHED" });
    assert.deepEqual(await readdir(archiveRoot), [], "🔴 공유폴더에 무엇인가를 썼다");
    assert.equal(await exportAuditCount(quote.id), 0);
  });

  test("🔴 ⑥-4 검사에 막힌 엑셀은 서류함에 꽂지 않는다 — EXCEL_SCAN_BLOCKED", async () => {
    const quote = await createTestQuote(excelOnlyFields("SAVE-EXCEL-BLOCKED"));
    const file = await attachStoredFile(quote.id, "QUOTE_EXCEL", new Uint8Array(Buffer.from("막힌 파일")), "xlsx");
    // 이 스위트가 만든 행만 손으로 바꾼다(받기 쪽 SCAN_BLOCKED 시험과 같은 방법).
    await db.update(attachments).set({ malwareScanStatus: "INFECTED" }).where(eq(attachments.id, file.id));
    const archiveRoot = await makeTempRoot("dss-qi-save-");

    const { value: result, logged } = await captureConsoleError(() => onSave(quote.id, archiveRoot));

    assert.deepEqual(result, { status: "failed", reason: "EXCEL_SCAN_BLOCKED" });
    assert.deepEqual(await readdir(archiveRoot), [], "🔴 막힌 파일이 서류함에 들어갔다");
    assert.equal(logged.includes(archiveRoot), false, "로그에 경로가 들어갔다");
    assert.equal(await exportAuditCount(quote.id), 0);
  });

  test("🔴 ⑥-5 실물이 없으면 EXCEL_READ_FAILED — 폴더는 비어 있고 던지지 않는다", async () => {
    const quote = await createTestQuote(excelOnlyFields("SAVE-EXCEL-NOFILE"));
    await attachStoredFile(quote.id, "QUOTE_EXCEL", new Uint8Array(Buffer.from("놓지 않은 파일")), "xlsx", {
      placeFile: false,
    });
    const archiveRoot = await makeTempRoot("dss-qi-save-");

    const { value: result } = await captureConsoleError(() => onSave(quote.id, archiveRoot));

    assert.deepEqual(result, { status: "failed", reason: "EXCEL_READ_FAILED" });
    assert.deepEqual(await readdir(archiveRoot), []);
  });

  test("🔴 ⑥-6 공유폴더가 꺼져 있으면 disabled — 붙인 파일을 **읽지도 않는다**", async () => {
    const quote = await createTestQuote(excelOnlyFields("SAVE-EXCEL-OFF"));
    await attachStoredFile(quote.id, "QUOTE_EXCEL", new Uint8Array(Buffer.from("읽히면 안 되는 파일")), "xlsx");
    const watched = readCountingStorage(storage);

    const result = await onSave(quote.id, null, watched.adapter);

    assert.deepEqual(result, {
      status: "done",
      archive: { status: "disabled" },
      attachment: { status: "skipped" },
    });
    assert.equal(watched.reads(), 0, "🔴 꺼져 있는데 최대 20MB 를 읽었다");
    assert.equal(await exportAuditCount(quote.id), 0);
  });

  test("🔵 읽기를 세는 저장소가 실제로 센다 — ⑥-6 이 공짜로 통과하지 않는지", async () => {
    const quote = await createTestQuote(excelOnlyFields("SAVE-EXCEL-COUNT"));
    await attachStoredFile(quote.id, "QUOTE_EXCEL", new Uint8Array(Buffer.from("한 번은 읽힌다")), "xlsx");
    const archiveRoot = await makeTempRoot("dss-qi-save-");
    const watched = readCountingStorage(storage);

    const result = await onSave(quote.id, archiveRoot, watched.adapter);

    assert.equal(result.status, "done", JSON.stringify(result));
    assert.equal(watched.reads(), 1, "같은 저장소로 켜고 쟀을 때는 한 번 읽는다");
  });

  test(
    "🔴 ⑦ 공유폴더 저장이 실패해도 던지지 않는다 — 값으로만 알리고 첨부 칸은 그대로 올라간다",
    { skip: skipRender },
    async () => {
      const quote = await createTestQuote(quoteFields("SAVE-ARCFAIL"));
      const parent = await makeTempRoot("dss-qi-save-");
      // 연결이 빠진 공유폴더 — 루트가 없으면 만들지 않고 실패한다.
      const missingRoot = path.join(parent, "연결-안-된-공유폴더");

      const { value: result, logged } = await captureConsoleError(() => onSave(quote.id, missingRoot));

      assert.equal(result.status, "done", JSON.stringify(result));
      if (result.status !== "done") throw new Error("unreachable");
      assert.equal(result.archive.status, "failed");
      // 사유에 경로가 섞이지 않는다.
      if (result.archive.status === "failed") {
        assert.equal(result.archive.reason.includes(missingRoot), false);
        assert.equal(/[\\/]/.test(result.archive.reason), false);
      }
      assert.equal(logged.includes(parent), false, "로그에 경로가 들어갔다");
      assert.equal(await exists(missingRoot), false, "🔴 루트를 만들었다");

      // 🔴 공유폴더가 실패해도 첨부 칸에는 올라간다 — 저장 자체는 어디서도 되돌아가지 않는다.
      assert.equal(result.attachment.status, "replaced");
      assert.equal((await liveExcel(quote.id)).length, 1);
    }
  );

  test(
    "🔴 ⑧ 공유폴더 설정이 꺼져 있으면 disabled — 디스크를 아예 안 본다",
    { skip: skipRender },
    async () => {
      const quote = await createTestQuote(quoteFields("SAVE-OFF"));
      const archiveRoot = await makeTempRoot("dss-qi-save-");

      const result = await onSave(quote.id, null);

      assert.equal(result.status, "done", JSON.stringify(result));
      if (result.status !== "done") throw new Error("unreachable");
      assert.deepEqual(result.archive, { status: "disabled" });
      assert.deepEqual(await readdir(archiveRoot), [], "꺼졌는데 무엇인가를 썼다");
      // 칸에는 그대로 올라간다 — 앱 쪽 사본은 공유폴더 설정과 무관하다.
      assert.equal(result.attachment.status, "replaced");
      assert.equal(await exportAuditCount(quote.id), 0);
    }
  );

  test("휴지통으로 간 견적서면 QUOTE_MISSING — 아무것도 쓰지 않는다", async () => {
    const quote = await createTestQuote(quoteFields("SAVE-GONE"));
    const trashed = await softDeleteQuote({ quoteId: quote.id, expectedVersion: quote.version, actorUserId, reason: "시험" });
    assert.equal(trashed.ok, true, JSON.stringify(trashed));
    const archiveRoot = await makeTempRoot("dss-qi-save-");

    const { value: result } = await captureConsoleError(() => onSave(quote.id, archiveRoot));

    assert.deepEqual(result, { status: "failed", reason: "QUOTE_MISSING" });
    assert.deepEqual(await readdir(archiveRoot), []);
    assert.equal((await quoteAttachmentRows(quote.id)).length, 0);
  });

  test("id 모양이 틀리면 DB 를 때리지 않고 QUOTE_MISSING", async () => {
    const archiveRoot = await makeTempRoot("dss-qi-save-");
    const { value: result } = await captureConsoleError(() => onSave("not-a-uuid", archiveRoot));
    assert.deepEqual(result, { status: "failed", reason: "QUOTE_MISSING" });
    assert.deepEqual(await readdir(archiveRoot), []);
  });
});

// ─────────────────────────────── 올리는 그 순간 꽂기 (2026-12-11)

/*
 * ============================================================================
 * 🔴 수기 엑셀을 **올리는 그 순간** 견적서 폴더에도 꽂는다 — archiveUploadedQuoteExcel
 * ============================================================================
 * 바로 위 묶음(저장에 딸린 길)이 메우지 못하는 구멍 하나를 메운다. **새 견적서**를 만들며
 * 엑셀을 붙이면 차례가 [저장] → (첨부 올리기) → (PDF 변환)이라, 저장에 딸린 꽂기는 그때
 * 첨부가 없어 `EXCEL_NOT_ATTACHED` 로 끝난다. 쓰는 분이 말한 「수기 견적서를 넣고 저장」이
 * 바로 그 길이라 **첫 저장에 아무것도 생기지 않았다**(두 번째 저장부터 되던 것).
 *
 * 여기서 재는 것은 넷이다:
 *  · 🔴 엑셀 전용 장이면 올린 그 바이트가 **변환이 찾는 그 이름**으로 폴더에 들어간다
 *  · 🔴 **앱 양식 장에는 한 자도 쓰지 않는다** — 그 칸의 엑셀은 참고용이고, 그 장의 문서는
 *    앱이 같은 이름으로 만들어 넣는다(가짜 앱 엑셀을 미리 놓고 **건드렸는지** 본다)
 *  · 🔴 올리기가 꽂은 뒤 [저장]이 또 꽂아도 **디스크는 안 쓴다**(unchanged · 수정 시각 그대로)
 *  · 🔴 어떤 끝에서도 **던지지 않는다** — 올리기 통로의 201 을 되돌리지 않기 위해서다
 * ============================================================================
 */

/** 올리기 통로가 기록을 만든 **뒤에** 부르는 그 함수 — 루트는 늘 임시 폴더다. */
function onUpload(quoteId: string, archiveRoot: string | null, storageOverride: StorageAdapter = storage) {
  return archiveUploadedQuoteExcel({ quoteId, actorUserId, archiveRoot, storage: storageOverride });
}

describe("올리는 그 순간 — archiveUploadedQuoteExcel", () => {
  test("🔴 엑셀 전용 장 — 올린 그 엑셀이 변환이 찾는 이름으로 폴더에 들어가고 칸은 그대로다", async () => {
    const fields = excelOnlyFields("UP-EXCEL");
    const quote = await createTestQuote(fields);
    const content = new Uint8Array(Buffer.from("새 견적서에 붙여 올린 엑셀", "utf8"));
    await attachStoredFile(quote.id, "QUOTE_EXCEL", content, "xlsx");
    const before = await quoteAttachmentRows(quote.id);
    const archiveRoot = await makeTempRoot("dss-qi-up-");
    const naming = namingOf(fields);
    const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
    const fileName = quoteArchiveFileName(naming, { extension: "xlsx" });

    const result = await onUpload(quote.id, archiveRoot);

    assert.deepEqual(result, {
      status: "done",
      archive: { status: "saved", relativePath: `${folder}/${fileName}`, multipleFolderMatches: false },
      attachment: { status: "skipped" },
    });
    // 🔴 꽂힌 것은 **올린 파일 그대로**이고, 이름은 저장 뒤 PDF 변환 통로가 찾는 그 이름이다.
    assert.deepEqual(await filesIn(archiveRoot, folder), [fileName]);
    assert.ok((await readFile(absoluteIn(archiveRoot, `${folder}/${fileName}`))).equals(Buffer.from(content)));
    assert.ok(fileName.endsWith(".xlsx"), fileName);
    // 🔴 첨부 칸은 건드리지 않는다 — 꽂은 바이트가 바로 그 칸의 파일이다.
    assert.deepEqual(
      (await quoteAttachmentRows(quote.id)).map((row) => [row.id, row.isDeleted]).sort(),
      before.map((row) => [row.id, row.isDeleted]).sort(),
      "🔴 사람이 올린 엑셀이 밀려났다"
    );
    assert.equal(await exportAuditCount(quote.id), 0, "🔴 올리기가 받기 감사를 남겼다");
  });

  test("🔴 앱 양식 장에는 한 자도 쓰지 않는다 — 앱이 만든 엑셀을 덮어쓰지 않는다", async () => {
    const fields = quoteFields("UP-APPFORM"); // isExcelOnly: false — 앱 양식 장이다
    const quote = await createTestQuote(fields);
    await attachStoredFile(quote.id, "QUOTE_EXCEL", new Uint8Array(Buffer.from("참고용으로 붙인 엑셀")), "xlsx");
    // 🔵 무엇을 재는지 — 그 장에 **엑셀이 실제로 붙어 있다.** 비어 있으면 어느 울타리든 통과한다.
    assert.equal((await liveExcel(quote.id)).length, 1, "표본이 비었다 — 붙인 엑셀이 없다");

    const archiveRoot = await makeTempRoot("dss-qi-up-");
    const naming = namingOf(fields);
    const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
    const fileName = quoteArchiveFileName(naming, { extension: "xlsx" });
    /**
     * 앱이 만들어 놓은 견적서 엑셀 자리에 가짜를 놓는다. 🔵 **실측(2026-12-11)**: 울타리
     * (archiveUploadedQuoteExcel 의 `isExcelOnly`)를 지워도 이 파일은 덮이지 않았다 —
     * 안쪽 고르기(download-source.ts)가 앱 양식 장에 `TEMPLATE` 을 내서 그 전에 멈춘다.
     * 그래서 아래 **값(NOT_EXCEL_ONLY)이 바깥 울타리를 지키고**, 이 바이트 · 수정 시각
     * 단언은 **두 겹이 다 무너지는 날**을 지키는 뒷막이다(QUOTE_FILE 은 이름 줄기가 같으면
     * 덮어쓴다 — 2026-10-06).
     */
    const appMade = Buffer.from("앱이 만든 견적서 엑셀", "utf8");
    const target = absoluteIn(archiveRoot, `${folder}/${fileName}`);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, appMade);
    const stamp = (await stat(target)).mtimeMs;
    await new Promise((resolve) => setTimeout(resolve, 20));

    const result = await onUpload(quote.id, archiveRoot);

    assert.deepEqual(result, { status: "skipped", reason: "NOT_EXCEL_ONLY" });
    assert.deepEqual(await filesIn(archiveRoot, folder), [fileName], "🔴 번호 붙은 사본이 생겼다");
    assert.ok((await readFile(target)).equals(appMade), "🔴 앱이 만든 엑셀을 덮어썼다");
    assert.equal((await stat(target)).mtimeMs, stamp, "🔴 앱이 만든 엑셀을 건드렸다");
  });

  test("🔴 올리기가 꽂은 뒤 [저장]이 또 꽂아도 디스크는 안 쓴다 — unchanged · 수정 시각 그대로", async () => {
    const fields = excelOnlyFields("UP-TWICE");
    const quote = await createTestQuote(fields);
    const content = new Uint8Array(Buffer.from("올리고 바로 저장해도 한 장", "utf8"));
    await attachStoredFile(quote.id, "QUOTE_EXCEL", content, "xlsx");
    const archiveRoot = await makeTempRoot("dss-qi-up-");
    const naming = namingOf(fields);
    const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
    const fileName = quoteArchiveFileName(naming, { extension: "xlsx" });
    const target = absoluteIn(archiveRoot, `${folder}/${fileName}`);

    const uploaded = await onUpload(quote.id, archiveRoot);
    assert.equal(uploaded.status, "done", JSON.stringify(uploaded));
    if (uploaded.status !== "done") throw new Error("unreachable");
    // 🔵 무엇을 재는지 — 올리기가 **실제로 파일을 만들었다.**
    assert.equal(uploaded.archive.status, "saved");
    const stamp = (await stat(target)).mtimeMs;

    // 수정 시각의 눈금이 거칠 수 있어 한 틈을 둔다 — 「안 썼다」를 시각으로도 재기 위해서다.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const saved = await onSave(quote.id, archiveRoot);

    assert.deepEqual(saved, {
      status: "done",
      archive: { status: "unchanged", relativePath: `${folder}/${fileName}`, multipleFolderMatches: false },
      attachment: { status: "skipped" },
    });
    assert.deepEqual(await filesIn(archiveRoot, folder), [fileName], "🔴 ` (2)` 가 쌓였다");
    assert.equal((await stat(target)).mtimeMs, stamp, "🔴 같은 내용인데 다시 썼다");
  });

  test("칸이 비어 있으면 skipped · 공유폴더가 꺼져 있으면 disabled(읽지도 않는다)", async () => {
    const empty = await createTestQuote(excelOnlyFields("UP-NONE"));
    const archiveRoot = await makeTempRoot("dss-qi-up-");
    assert.deepEqual(await onUpload(empty.id, archiveRoot), { status: "skipped", reason: "EXCEL_NOT_ATTACHED" });
    assert.deepEqual(await readdir(archiveRoot), [], "🔴 공유폴더에 무엇인가를 썼다");

    const off = await createTestQuote(excelOnlyFields("UP-OFF"));
    await attachStoredFile(off.id, "QUOTE_EXCEL", new Uint8Array(Buffer.from("읽히면 안 되는 파일")), "xlsx");
    const watched = readCountingStorage(storage);

    assert.deepEqual(await onUpload(off.id, null, watched.adapter), {
      status: "done",
      archive: { status: "disabled" },
      attachment: { status: "skipped" },
    });
    assert.equal(watched.reads(), 0, "🔴 꺼져 있는데 최대 20MB 를 읽었다");
  });

  test("🔴 던지지 않는다 — 없는 견적서 · 틀린 id · 실물 없는 첨부 전부 값으로", async () => {
    const archiveRoot = await makeTempRoot("dss-qi-up-");

    const { value: gone, logged } = await captureConsoleError(() => onUpload(randomUUID().toLowerCase(), archiveRoot));
    assert.deepEqual(gone, { status: "failed", reason: "QUOTE_MISSING" });
    assert.equal(logged.includes(archiveRoot), false, "로그에 경로가 들어갔다");

    const { value: badId } = await captureConsoleError(() => onUpload("not-a-uuid", archiveRoot));
    assert.deepEqual(badId, { status: "failed", reason: "QUOTE_MISSING" });

    const quote = await createTestQuote(excelOnlyFields("UP-NOFILE"));
    await attachStoredFile(quote.id, "QUOTE_EXCEL", new Uint8Array(Buffer.from("놓지 않은 파일")), "xlsx", {
      placeFile: false,
    });
    const { value: noFile } = await captureConsoleError(() => onUpload(quote.id, archiveRoot));
    assert.deepEqual(noFile, { status: "failed", reason: "EXCEL_READ_FAILED" });

    assert.deepEqual(await readdir(archiveRoot), [], "🔴 실패한 길이 폴더에 무엇인가를 남겼다");
  });
});

// ───────────────────────────── 꽂는 사본의 활성 탭 (2026-12-12)

/*
 * ============================================================================
 * 🔴 시트가 여럿인 수기 엑셀 — **그 견적서 종류의 탭**이 활성으로 꽂힌다
 * ============================================================================
 * 도우미는 통합문서에서 **활성 시트 하나만** PDF 로 내보낸다(server/quote-folder-helper.ts
 * 의 `$book.ActiveSheet.ExportAsFixedFormat`). 그래서 내자 · OH 가 한 파일에 든 수기
 * 견적서를 내자로 발행해도, 사람이 마지막으로 보던 탭이 OH 였으면 **OH 장이 PDF 로
 * 나갔다**(사용자 신고 2026-12-11).
 *
 * 🔴 **「사람이 고른 탭」은 `quotes.kind` 다.** 화면에는 탭을 직접 고르는 자리가 없고,
 * [새 견적서] 팝업의 **종류 라디오**가 폼을 채울 탭을 정한다(components/quotes/
 * new-quote-excel-sheets.ts). 그 탭 차례는 폼으로 건너가 첫 읽기 한 번에만 쓰이고 어디에도
 * 저장되지 않지만, 고른 **종류는 남는다** — 그래서 꽂을 때 그 종류로 다시 고른다.
 *
 * 여기서 재는 것 아홉:
 *  ⓐ 내자 장 — 「내자견적서」가 활성으로 꽂힌다(파일은 OH 가 활성이었다)
 *  ⓑ OH 장 — **같은 파일인데** 「OH견적서」가 꽂힌다(종류를 따라간다)
 *  ⓒ 그 종류의 시트가 없으면(매쳐만 든 파일 · 케이블 장) **한 바이트도 안 바뀐다**
 *  ⓓ 탭이 하나뿐이면 **한 바이트도 안 바뀐다**
 *  ⓔ 🔴 사람이 붙인 **첨부의 실물**은 그대로다 — 바뀌는 것은 폴더의 사본뿐이다
 *  ⓕ `.xls` 는 그 길에서 아무 일도 하지 않는다 · 두 번째 저장은 그대로 `unchanged`
 *  ⓖ 🔴 **[견적서 받기]도 같다**(2026-12-13) — 폴더의 사본은 그 종류의 탭 그대로이고,
 *     **내려주는 바이트는 붙인 파일 그대로**다(두 길이 다른 바이트를 쓴다)
 *  ⓗ 저장 없이 받기만 해도 폴더에는 그 종류의 탭이 꽂힌다
 *  ⓘ 🔴 **화면이 읽는 값**도 그 종류의 탭에서 온다 — 탭마다 다른 금액으로 잰다
 *
 * 🔵 ⓐ·ⓑ·ⓖ·ⓗ·ⓘ 는 **화면 쪽 규칙 함수를 그대로 불러** 맞댄다(quoteExcelSheetIndexForKind) —
 * 화면이 읽은 탭과 PDF 가 되는 탭이 갈리면 **화면의 금액과 문서의 금액이 다른 장**이 된다.
 * ============================================================================
 */

const MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";

/**
 * 탭 이름만 갖춘 수기 통합문서. 읽개는 양식 머리글이 없으면 **탭 이름으로** 알아본다
 * (recognizedBy: "name" — handwritten-quote-reader.ts 머리말), 그래서 칸을 채우지 않아도
 * 「무엇이 들어 있나」는 사람이 올리는 파일과 같은 모양이 된다.
 *
 * 🔴 `activeTab` 을 주지 않으면 `<bookViews>` 도 `<sheetViews>` 도 **없는** 파일이다 —
 * 그런 파일은 활성 탭을 세우면 바이트가 반드시 달라지므로, ⓓ 가 공짜로 통과하지 않는다.
 *
 * 🔵 `amounts` 는 **탭마다 다른 공급가액**을 넣는다(2026-12-13 — 아래 ⓖ). 요약 금액 칸
 * `D14` 다(xlsx/quote-template.ts · oh-quote-template.ts 의 `cells.amount` — 두 양식이 같은
 * 칸이다). 「공급가」 이름표 줄이 없는 파일이라 읽개도 그 칸으로 떨어진다. 🔴 **발행번호
 * (D11)는 비워 둔다** — 채우면 읽개의 「혼자 고르기」가 활성 탭이 아니라 그 칸으로 갈린다
 * (handwritten-quote-reader.ts 의 chooseSheet). 지금 재려는 것은 **활성 탭으로 떨어지는 길**이다.
 */
function handwrittenWorkbook(
  names: readonly string[],
  options: { activeTab?: number; amounts?: Readonly<Record<number, number>> } = {}
): Buffer {
  const sheetTags = names
    .map((name, index) => `<sheet name="${name}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`)
    .join("");
  const relTags = names
    .map(
      (_name, index) =>
        `<Relationship Id="rId${index + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`
    )
    .join("");
  const bookViews =
    options.activeTab === undefined
      ? ""
      : `<bookViews><workbookView activeTab="${options.activeTab}"/></bookViews>`;
  const entries: ZipEntryInput[] = [
    {
      name: WORKBOOK_PART,
      data: Buffer.from(
        `<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><workbookPr/>${bookViews}<sheets>${sheetTags}</sheets></workbook>`,
        "utf8"
      ),
    },
    {
      name: WORKBOOK_RELS_PART,
      data: Buffer.from(`<Relationships xmlns="${PKG_REL_NS}">${relTags}</Relationships>`, "utf8"),
    },
    ...names.map((_name, index) => {
      const amount = options.amounts?.[index];
      const amountRow = amount === undefined ? "" : `<row r="14"><c r="D14"><v>${amount}</v></c></row>`;
      return {
        name: `xl/worksheets/sheet${index + 1}.xml`,
        data: Buffer.from(
          `<worksheet xmlns="${MAIN_NS}">${
            options.activeTab === index ? '<sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews>' : ""
          }<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>수기</t></is></c></row>${amountRow}</sheetData></worksheet>`,
          "utf8"
        ),
      };
    }),
  ];
  return writeZip(entries);
}

/** 그 통합문서에서 지금 활성인 탭의 이름 — 도우미가 PDF 로 내보낼 그 시트다. */
function activeTabNameOf(bytes: Uint8Array): string | null {
  const xml = ZipArchive.fromBuffer(Buffer.from(bytes)).readText(WORKBOOK_PART);
  return parseWorkbookSheets(xml)[readActiveTabIndex(xml)]?.name ?? null;
}

/** 화면(폼)이 그 종류로 읽을 탭의 이름 — 읽개의 목록에 화면 쪽 규칙을 그대로 건다. */
function sheetNameTheScreenReads(bytes: Uint8Array, kind: QuoteKind): string | null {
  const read = readHandwrittenQuoteWorkbook(bytes);
  if (!read.ok) return null;
  const index = quoteExcelSheetIndexForKind(read.sheets, kind);
  return index === null ? null : (read.sheets.find((sheet) => sheet.index === index)?.name ?? null);
}

/** 그 견적서 폴더에 꽂힌 한 장을 읽는다 — 이름은 PDF 변환 통로가 찾는 그 이름이다. */
async function archivedQuoteFile(archiveRoot: string, fields: QuoteFields): Promise<Buffer> {
  const naming = namingOf(fields);
  const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
  const fileName = quoteArchiveFileName(naming, { extension: "xlsx" });
  assert.deepEqual(await filesIn(archiveRoot, folder), [fileName]);
  return readFile(absoluteIn(archiveRoot, `${folder}/${fileName}`));
}

describe("꽂는 사본의 활성 탭 — 그 종류의 시트가 PDF 가 된다", () => {
  test("🔴 ⓐ 내자 장 — 파일은 OH 가 활성인데 「내자견적서」가 활성으로 꽂힌다 · 첨부는 그대로", async () => {
    const fields = excelOnlyFields("TAB-DOMESTIC");
    const quote = await createTestQuote(fields);
    // 내자 · OH · 메모 세 탭, 사람이 마지막으로 보던 탭은 OH 다.
    const content = handwrittenWorkbook([QUOTE_SHEET_NAME, OH_QUOTE_SHEET_NAME, "Sheet1"], { activeTab: 1 });
    const file = await attachStoredFile(quote.id, "QUOTE_EXCEL", new Uint8Array(content), "xlsx");
    const before = await quoteAttachmentRows(quote.id);
    const archiveRoot = await makeTempRoot("dss-qi-tab-");

    // 🔵 무엇을 재는지 — 붙인 파일은 **틀린 탭이 활성**이고, 화면은 내자 탭을 읽는다.
    assert.equal(activeTabNameOf(content), OH_QUOTE_SHEET_NAME, "표본이 비었다 — 붙인 파일이 이미 내자 탭이다");
    assert.equal(sheetNameTheScreenReads(content, "DOMESTIC"), QUOTE_SHEET_NAME);

    const result = await onSave(quote.id, archiveRoot);

    assert.equal(result.status, "done", JSON.stringify(result));
    const archived = await archivedQuoteFile(archiveRoot, fields);
    assert.equal(activeTabNameOf(archived), QUOTE_SHEET_NAME, "🔴 엉뚱한 탭이 PDF 가 된다");
    // 🔴 화면이 읽은 탭과 **같은 탭**이다 — 갈리면 금액이 다른 장이 나간다.
    assert.equal(activeTabNameOf(archived), sheetNameTheScreenReads(content, "DOMESTIC"));
    // 활성 탭 말고는 손대지 않는다 — 그 한 가지만 바꾼 바이트와 똑같다.
    assert.ok(archived.equals(setActiveSheet(content, QUOTE_SHEET_NAME)), "활성 탭 말고 다른 것이 바뀌었다");
    assert.equal(archived.equals(content), false, "🔵 바뀐 것이 없다 — 이 시험이 아무것도 재지 않았다");

    // 🔴 ⓔ 사람이 붙인 첨부의 실물은 **받은 그대로**다(바뀌는 것은 폴더의 사본뿐이다).
    assert.ok((await readStored(file.storedPath)).equals(content), "🔴 원본 첨부를 덮어썼다");
    assert.equal(activeTabNameOf(await readStored(file.storedPath)), OH_QUOTE_SHEET_NAME);
    // 🔴 칸도 그대로다 — 세운 바이트를 칸에 **되올리면** 제 파일로 제 칸을 밀어낸다.
    assert.deepEqual(
      (await quoteAttachmentRows(quote.id)).map((row) => [row.id, row.isDeleted]).sort(),
      before.map((row) => [row.id, row.isDeleted]).sort(),
      "🔴 사람이 붙인 엑셀이 밀려났다"
    );
  });

  test("🔴 ⓑ OH 장 — 같은 파일인데 「OH견적서」가 활성으로 꽂힌다(종류를 따라간다)", async () => {
    const fields = quoteFields("TAB-OH", {
      kind: "OVERHAUL",
      isExcelOnly: true,
      manualSupplyAmount: "1234567.00",
      items: [],
      workCost: "0",
    });
    const quote = await createTestQuote(fields);
    // 🔴 ⓐ 와 **같은 탭 구성**인데 이번에는 내자가 활성이다 — 바뀐 것은 견적서 종류뿐이다.
    const content = handwrittenWorkbook([QUOTE_SHEET_NAME, OH_QUOTE_SHEET_NAME, "Sheet1"], { activeTab: 0 });
    await attachStoredFile(quote.id, "QUOTE_EXCEL", new Uint8Array(content), "xlsx");
    const archiveRoot = await makeTempRoot("dss-qi-tab-");

    assert.equal(activeTabNameOf(content), QUOTE_SHEET_NAME, "표본이 비었다 — 붙인 파일이 이미 OH 탭이다");

    assert.equal((await onSave(quote.id, archiveRoot)).status, "done");

    const archived = await archivedQuoteFile(archiveRoot, fields);
    assert.equal(activeTabNameOf(archived), OH_QUOTE_SHEET_NAME);
    assert.equal(activeTabNameOf(archived), sheetNameTheScreenReads(content, "OVERHAUL"));
  });

  test("🔴 ⓒ 그 종류의 시트가 없으면 한 바이트도 안 바뀐다 — 매쳐만 든 파일 · 케이블 장", async () => {
    // 매쳐 양식은 「OH작업」 이름표를 읽지 못하면 종류가 정해지지 않는다(읽개의 MATCHER).
    const matcherFields = excelOnlyFields("TAB-MATCHER");
    const matcherQuote = await createTestQuote(matcherFields);
    const matcher = handwrittenWorkbook([MATCHER_QUOTE_SHEET_NAME, "Sheet1"], { activeTab: 1 });
    await attachStoredFile(matcherQuote.id, "QUOTE_EXCEL", new Uint8Array(matcher), "xlsx");
    const matcherRoot = await makeTempRoot("dss-qi-tab-");

    // 🔵 무엇을 재는지 — 화면도 그 종류의 탭을 고르지 못한다(짐작해 세우면 안 되는 파일이다).
    assert.equal(sheetNameTheScreenReads(matcher, "DOMESTIC"), null);

    assert.equal((await onSave(matcherQuote.id, matcherRoot)).status, "done");
    assert.ok((await archivedQuoteFile(matcherRoot, matcherFields)).equals(matcher), "🔴 짐작해서 탭을 세웠다");

    // 케이블 장 — 그 종류의 시트는 어느 수기 양식에도 없다.
    const cableFields = quoteFields("TAB-CABLE", {
      kind: "CABLE",
      isExcelOnly: true,
      manualSupplyAmount: "40000.00",
      items: [],
      workCost: "0",
    });
    const cableQuote = await createTestQuote(cableFields);
    const duplex = handwrittenWorkbook([QUOTE_SHEET_NAME, OH_QUOTE_SHEET_NAME], { activeTab: 1 });
    await attachStoredFile(cableQuote.id, "QUOTE_EXCEL", new Uint8Array(duplex), "xlsx");
    const cableRoot = await makeTempRoot("dss-qi-tab-");

    assert.equal(sheetNameTheScreenReads(duplex, "CABLE"), null);

    assert.equal((await onSave(cableQuote.id, cableRoot)).status, "done");
    assert.ok((await archivedQuoteFile(cableRoot, cableFields)).equals(duplex), "🔴 케이블 장에서 탭을 세웠다");
  });

  test("🔴 ⓓ 탭이 하나뿐이면 한 바이트도 안 바뀐다 — 고를 것이 없다", async () => {
    const fields = excelOnlyFields("TAB-SINGLE");
    const quote = await createTestQuote(fields);
    const single = handwrittenWorkbook([QUOTE_SHEET_NAME]);
    await attachStoredFile(quote.id, "QUOTE_EXCEL", new Uint8Array(single), "xlsx");
    const archiveRoot = await makeTempRoot("dss-qi-tab-");

    /*
     * 🔵 무엇을 재는지 — 이 파일은 **세우면 바이트가 반드시 달라진다**(`<bookViews>` ·
     * `<sheetViews>` 가 없어 setActiveSheet 이 만들어 넣는다). 그래서 아래 단언이 공짜로
     * 통과하지 않는다. 🔴 종류가 맞는 시트도 들어 있다 — 「못 골라서 안 바뀐 것」이 아니다.
     */
    assert.equal(setActiveSheet(single, QUOTE_SHEET_NAME).equals(single), false);
    assert.equal(sheetNameTheScreenReads(single, "DOMESTIC"), QUOTE_SHEET_NAME);

    assert.equal((await onSave(quote.id, archiveRoot)).status, "done");

    assert.ok((await archivedQuoteFile(archiveRoot, fields)).equals(single), "🔴 한 장짜리를 건드렸다");
  });

  test("🔴 ⓕ `.xls` 는 지나간다 · 두 번째 저장은 그대로 unchanged · 올리기 길도 같다", async () => {
    // 옛 엑셀(.xls)은 ZIP 이 아니라 열 수 없다 — 그 길에서는 아무 일도 하지 않는다.
    const xlsFields = quoteFields("TAB-XLS", {
      isExcelOnly: true,
      manualSupplyAmount: "1000.00",
      items: [],
      workCost: "0",
    });
    const xlsQuote = await createTestQuote(xlsFields);
    // 🔵 바이트는 **ZIP(xlsx)인데 확장자만 xls** 다 — 확장자 한 가지로 끊는지 재기 위해서다.
    const zipBytes = handwrittenWorkbook([QUOTE_SHEET_NAME, OH_QUOTE_SHEET_NAME], { activeTab: 1 });
    await attachStoredFile(xlsQuote.id, "QUOTE_EXCEL", new Uint8Array(zipBytes), "xls");
    const xlsRoot = await makeTempRoot("dss-qi-tab-");

    assert.equal((await onSave(xlsQuote.id, xlsRoot)).status, "done");
    const xlsNaming = namingOf(xlsFields);
    const xlsFolder = `${YEAR_FOLDER}/${quoteArchiveFolderName(xlsNaming)}`;
    const xlsName = quoteArchiveFileName(xlsNaming, { extension: "xls" });
    assert.deepEqual(await filesIn(xlsRoot, xlsFolder), [xlsName]);
    assert.ok(
      (await readFile(absoluteIn(xlsRoot, `${xlsFolder}/${xlsName}`))).equals(zipBytes),
      "🔴 .xls 길에서 바이트를 건드렸다"
    );

    // 올리기 길 → 저장 길 — 세운 뒤의 바이트로 견주므로 두 번째는 디스크를 쓰지 않는다.
    const fields = excelOnlyFields("TAB-TWICE");
    const quote = await createTestQuote(fields);
    const content = handwrittenWorkbook([QUOTE_SHEET_NAME, OH_QUOTE_SHEET_NAME], { activeTab: 1 });
    await attachStoredFile(quote.id, "QUOTE_EXCEL", new Uint8Array(content), "xlsx");
    const archiveRoot = await makeTempRoot("dss-qi-tab-");
    const naming = namingOf(fields);
    const target = absoluteIn(
      archiveRoot,
      `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}/${quoteArchiveFileName(naming, { extension: "xlsx" })}`
    );

    const uploaded = await onUpload(quote.id, archiveRoot);
    assert.equal(uploaded.status, "done", JSON.stringify(uploaded));
    if (uploaded.status !== "done") throw new Error("unreachable");
    assert.equal(uploaded.archive.status, "saved");
    // 🔴 올리는 그 순간에도 같은 탭이 세워진다 — 새 견적서는 이 길로 처음 꽂힌다.
    assert.equal(activeTabNameOf(await archivedQuoteFile(archiveRoot, fields)), QUOTE_SHEET_NAME);
    const stamp = (await stat(target)).mtimeMs;

    // 수정 시각의 눈금이 거칠 수 있어 한 틈을 둔다 — 「안 썼다」를 시각으로도 재기 위해서다.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const saved = await onSave(quote.id, archiveRoot);

    assert.equal(saved.status, "done", JSON.stringify(saved));
    if (saved.status !== "done") throw new Error("unreachable");
    assert.equal(saved.archive.status, "unchanged", "🔴 저장할 때마다 다른 바이트가 나온다");
    assert.equal((await stat(target)).mtimeMs, stamp, "🔴 같은 내용인데 다시 썼다");
  });

  /**
   * 🔴 **2026-12-13 — [견적서 받기]가 폴더의 사본을 되돌리고 있었다.**
   * 받기는 폴더에 **같은 이름으로** 꽂으므로(2026-10-06 부터 덮어쓴다), 세우지 않은 원본
   * 바이트를 그대로 꽂으면 저장이 세워 둔 탭이 **원본의 활성 탭으로 되돌아간다.** 다음
   * 저장에 복구되지만 그 사이에 폴더에서 열면 옛 동작이고, 그동안 변환이 돌면 **엉뚱한
   * 장이 PDF 가 된다.** 🔴 그러면서도 **내려주는 바이트는 붙인 파일 그대로**여야 한다 —
   * 그 불변식은 이 통로가 처음부터 지고 있다(위 「붙인 파일과 같은 바이트」 묶음).
   */
  test("🔴 ⓖ [견적서 받기] — 폴더의 사본은 그 종류의 탭 그대로 · 내려받는 바이트는 붙인 파일 그대로", async () => {
    const fields = excelOnlyFields("TAB-ISSUE");
    const quote = await createTestQuote(fields);
    const content = handwrittenWorkbook([QUOTE_SHEET_NAME, OH_QUOTE_SHEET_NAME, "Sheet1"], { activeTab: 1 });
    await attachStoredFile(quote.id, "QUOTE_EXCEL", new Uint8Array(content), "xlsx");
    const archiveRoot = await makeTempRoot("dss-qi-tab-");
    const naming = namingOf(fields);
    const target = absoluteIn(
      archiveRoot,
      `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}/${quoteArchiveFileName(naming, { extension: "xlsx" })}`
    );

    // 🔵 무엇을 재는지 — 붙인 파일은 **OH 가 활성**이고 이 장은 **내자**다.
    assert.equal(activeTabNameOf(content), OH_QUOTE_SHEET_NAME, "표본이 비었다 — 붙인 파일이 이미 내자 탭이다");
    assert.equal(sheetNameTheScreenReads(content, "DOMESTIC"), QUOTE_SHEET_NAME);

    // ① 저장이 먼저 꽂아 둔다 — 폴더의 그 한 장이 PDF 의 원본이다.
    assert.equal((await onSave(quote.id, archiveRoot)).status, "done");
    assert.equal(activeTabNameOf(await archivedQuoteFile(archiveRoot, fields)), QUOTE_SHEET_NAME);
    const stamp = (await stat(target)).mtimeMs;
    await new Promise((resolve) => setTimeout(resolve, 20));

    // ② [견적서 받기] — 같은 이름이라 폴더의 그 한 장을 덮어쓰는 길이다.
    const issued = expectIssued(await issue(quote.id, archiveRoot));

    assert.ok(issued.bytes.equals(content), "🔴 사람에게 내려주는 바이트를 건드렸다");
    const archived = await archivedQuoteFile(archiveRoot, fields);
    assert.equal(activeTabNameOf(archived), QUOTE_SHEET_NAME, "🔴 받기가 폴더의 사본을 원본으로 되돌렸다");
    assert.equal(activeTabNameOf(archived), sheetNameTheScreenReads(content, "DOMESTIC"));
    assert.ok(archived.equals(setActiveSheet(content, QUOTE_SHEET_NAME)), "활성 탭 말고 다른 것이 바뀌었다");
    // 🔵 두 길이 **서로 다른 바이트**다 — 같으면 위 두 단언 가운데 하나는 아무것도 안 잰 것이다.
    assert.equal(issued.bytes.equals(archived), false, "🔵 내려준 바이트와 꽂힌 사본이 같다 — 표본이 비었다");
    // 저장이 꽂아 둔 것과 같은 바이트라 디스크를 다시 쓰지도 않는다.
    assert.equal(issued.result.archive.status, "unchanged", JSON.stringify(issued.result));
    assert.equal((await stat(target)).mtimeMs, stamp, "🔴 같은 내용인데 다시 썼다");
  });

  test("🔴 ⓗ 저장 없이 받기만 해도 폴더에는 그 종류의 탭이 꽂힌다 — 그 한 장이 변환의 원본이다", async () => {
    const fields = quoteFields("TAB-ISSUE-OH", {
      kind: "OVERHAUL",
      isExcelOnly: true,
      manualSupplyAmount: "2220000.00",
      items: [],
      workCost: "0",
    });
    const quote = await createTestQuote(fields);
    // 🔴 이번에는 **내자가 활성**인 파일을 OH 장에 붙인다 — 종류를 따라가는지 보기 위해서다.
    const content = handwrittenWorkbook([QUOTE_SHEET_NAME, OH_QUOTE_SHEET_NAME], { activeTab: 0 });
    await attachStoredFile(quote.id, "QUOTE_EXCEL", new Uint8Array(content), "xlsx");
    const archiveRoot = await makeTempRoot("dss-qi-tab-");

    assert.equal(activeTabNameOf(content), QUOTE_SHEET_NAME, "표본이 비었다 — 붙인 파일이 이미 OH 탭이다");

    const issued = expectIssued(await issue(quote.id, archiveRoot));

    assert.equal(issued.result.archive.status, "saved", JSON.stringify(issued.result));
    const archived = await archivedQuoteFile(archiveRoot, fields);
    assert.equal(activeTabNameOf(archived), OH_QUOTE_SHEET_NAME);
    assert.equal(activeTabNameOf(archived), sheetNameTheScreenReads(content, "OVERHAUL"));
    assert.ok(issued.bytes.equals(content), "🔴 사람에게 내려주는 바이트를 건드렸다");
  });

  /**
   * ==========================================================================
   * 🔴 ⓘ **화면이 읽는 값**도 그 종류의 탭에서 온다 (2026-12-13)
   * ==========================================================================
   * 꽂는 사본의 탭만 맞추면 반쪽이다 — 수정 화면에서 칸에 엑셀을 직접 붙이면 폼은 시트를
   * 지정하지 않고 읽어, **읽개가 혼자 고른 탭**(여기서는 활성 탭)의 금액이 들어왔다.
   * 🔴 그래서 **사람이 보는 금액과 고객이 받는 금액이 달랐다.**
   *
   * 폼이 고르는 탭은 quoteExcelSheetIndexForKind 하나로 정해지고(components/quotes/
   * new-quote-excel-sheets.ts), 그 차례를 읽기 통로에 `?sheet=` 로 준다. 여기서는 **읽개를
   * 그 두 가지 방식으로 불러 금액이 실제로 갈리는지**를 값으로 본다.
   * ==========================================================================
   */
  test("🔴 ⓘ 활성 탭이 OH 인 파일을 내자 장에 붙이면 **내자 탭의 금액**이 폼으로 간다", () => {
    const content = handwrittenWorkbook([QUOTE_SHEET_NAME, OH_QUOTE_SHEET_NAME], {
      activeTab: 1,
      amounts: { 0: 1110000, 1: 2220000 },
    });

    // ① 시트를 지정하지 않은 읽기 — 2026-12-13 전까지 수정 화면이 하던 그대로다.
    const free = readHandwrittenQuoteWorkbook(content);
    assert.equal(free.ok, true);
    if (!free.ok) throw new Error("unreachable");
    assert.equal(free.sheetName, OH_QUOTE_SHEET_NAME, "🔵 표본이 비었다 — 지정 없이도 내자를 읽는다");
    assert.equal(free.fields.manualSupplyAmount, "2220000");

    // ② 폼이 그 장의 종류로 고른 탭을 지정해 읽는다.
    const index = quoteExcelSheetIndexForKind(free.sheets, "DOMESTIC");
    assert.equal(index, 0);
    const picked = readHandwrittenQuoteWorkbook(content, { sheetIndex: index ?? undefined });
    assert.equal(picked.ok, true);
    if (!picked.ok) throw new Error("unreachable");
    assert.equal(picked.sheetName, QUOTE_SHEET_NAME);
    assert.equal(picked.fields.manualSupplyAmount, "1110000", "🔴 폼에 OH 탭의 금액이 들어간다");

    // 🔴 그 금액은 **꽂히는 사본의 활성 탭과 같은 장**의 것이다 — 둘이 갈리면 금액이 어긋난다.
    assert.equal(activeTabNameOf(setActiveSheet(content, QUOTE_SHEET_NAME)), picked.sheetName);
  });
});

// ─────────────────────────────────────────────────── 결재 PDF 복사

describe("결재 PDF 복사 — archiveSignedQuotePdf", () => {
  test("같은 견적서 폴더에 `… - 有印.pdf` · 같은 PDF 두 번이면 파일 하나 · 다른 PDF 면 ` (2)`", async () => {
    const fields = quoteFields("SIGNED");
    const quote = await createTestQuote(fields);
    const archiveRoot = await makeTempRoot("dss-qi-arc-");
    const naming = namingOf(fields);
    const folder = `${YEAR_FOLDER}/${quoteArchiveFolderName(naming)}`;
    const pdfName = quoteArchiveSignedPdfFileName(naming);
    const pdfBytes = new Uint8Array(Buffer.from("%PDF-1.4 결재 견적서 시험"));
    const pdf = await attachStoredFile(quote.id, "SIGNED_QUOTE_PDF", pdfBytes, "pdf");

    const first = await archiveSignedQuotePdf({ quoteId: quote.id, storedPath: pdf.storedPath, archiveRoot, storage });
    assert.deepEqual(first, { status: "saved", relativePath: `${folder}/${pdfName}`, multipleFolderMatches: false });
    assert.ok(pdfName.endsWith(" - 有印.pdf"), pdfName);
    assert.ok((await readFile(absoluteIn(archiveRoot, `${folder}/${pdfName}`))).equals(pdfBytes));

    const again = await archiveSignedQuotePdf({ quoteId: quote.id, storedPath: pdf.storedPath, archiveRoot, storage });
    assert.deepEqual(again, { status: "unchanged", relativePath: `${folder}/${pdfName}`, multipleFolderMatches: false });
    assert.deepEqual(await filesIn(archiveRoot, folder), [pdfName], "같은 PDF 두 번 → 공유폴더 파일 하나");

    const otherPdf = await attachStoredFile(quote.id, "SIGNED_QUOTE_PDF", new Uint8Array(Buffer.from("%PDF-1.4 다시 받은 결재본")), "pdf");
    const other = await archiveSignedQuotePdf({ quoteId: quote.id, storedPath: otherPdf.storedPath, archiveRoot, storage });
    assert.deepEqual(other, {
      status: "saved",
      relativePath: `${folder}/${numberedQuoteArchiveName(pdfName, 2)}`,
      multipleFolderMatches: false,
    });

    if (templatesReady) {
      // 받은 견적서도 같은 폴더로 간다.
      const issued = expectIssued(await issue(quote.id, archiveRoot));
      assert.equal(issued.result.archive.status, "saved");
      const relativePath = issued.result.archive.status === "saved" ? issued.result.archive.relativePath : "";
      assert.ok(relativePath.startsWith(`${folder}/`), relativePath);
      assert.equal((await filesIn(archiveRoot, YEAR_FOLDER)).length, 1, "견적서 폴더는 하나");
    }
  });

  test("null 루트면 disabled · 실물이 없거나 견적서가 없으면 failed — 던지지 않는다", async () => {
    const quote = await createTestQuote(quoteFields("SIGNED-EDGE"));
    const pdf = await attachStoredFile(quote.id, "SIGNED_QUOTE_PDF", new Uint8Array(Buffer.from("%PDF 없는 실물")), "pdf", {
      placeFile: false,
    });
    const archiveRoot = await makeTempRoot("dss-qi-arc-");

    assert.deepEqual(
      await archiveSignedQuotePdf({ quoteId: quote.id, storedPath: pdf.storedPath, archiveRoot: null, storage }),
      { status: "disabled" }
    );

    const { value: noFile } = await captureConsoleError(() =>
      archiveSignedQuotePdf({ quoteId: quote.id, storedPath: pdf.storedPath, archiveRoot, storage })
    );
    assert.equal(noFile.status, "failed");

    const { value: noQuote } = await captureConsoleError(() =>
      archiveSignedQuotePdf({ quoteId: randomUUID().toLowerCase(), storedPath: pdf.storedPath, archiveRoot, storage })
    );
    assert.equal(noQuote.status, "failed");
    assert.deepEqual(await readdir(archiveRoot), []);
  });
});

// ─────────────────────────────────────────────────── 라우트 — 소스로 지킨다

describe("라우트 — 문지기 순서 · 권한 · 이름 · 헤더를 소스로 지킨다", () => {
  const ISSUE_ROUTE = "src/app/api/quotes/[id]/issue/route.ts";
  const GET_ROUTE = "src/app/api/quotes/[id]/xlsx/route.ts";
  const UPLOAD_ROUTE = "src/app/api/quotes/[id]/attachments/route.ts";
  const GLOBAL_HEADERS = [
    "X-Frame-Options",
    "Content-Security-Policy",
    "X-Content-Type-Options",
    "Referrer-Policy",
    "Permissions-Policy",
    "Strict-Transport-Security",
  ];

  function exportedNames(source: string): string[] {
    const names: string[] = [];
    for (const match of source.matchAll(
      /^export\s+(?:async\s+)?(?:function|const|let|var|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm
    )) {
      names.push(match[1]);
    }
    return names.sort();
  }

  test("🔴 [견적서 받기] 통로는 Next 가 정한 이름만 export 한다 — POST 뿐, GET 은 없다", () => {
    const route = readSource(ISSUE_ROUTE);
    assert.deepEqual(exportedNames(route), ["POST", "dynamic", "runtime"]);
    assert.equal(/^export\s*(?:\{|default|\*)/m.test(route), false);
  });

  test("🔴 순서: 출처 → 저장 모드 → 세션 → 살아 있는 계정 · 승인 → quotes WRITE → id → 중심 함수", () => {
    const route = readSource(ISSUE_ROUTE);
    const body = route.slice(route.indexOf("export async function POST"));
    const marks = [
      "isTrustedOrigin(request)",
      'getAuthSource() !== "database"',
      "await readSession()",
      "resolveActingUserForSession(session)",
      'actingUser.approvalStatus !== "APPROVED"',
      'hasPermission(actingUser, "quotes", "WRITE")',
      "isValidQuoteId(id)",
      "getAttachmentStorage()",
      "issueQuoteFile({",
      "resolveQuoteArchiveRoot()",
    ];
    let previous = -1;
    for (const mark of marks) {
      const at = body.indexOf(mark);
      assert.ok(at >= 0, `없다: ${mark}`);
      assert.ok(at > previous, `순서가 어긋났다: ${mark}`);
      previous = at;
    }
    assert.equal(body.includes('"READ"'), false, "🔴 보기 권한(READ)으로 들어오는 길이 없어야 한다");
  });

  test("quotes 영역은 설정 화면에 있고 WRITE 를 고를 수 있다 — 아무도 못 들어오는 통로가 아니다", () => {
    const area = findPermissionArea("quotes");
    assert.ok(area, "설정 화면에 없는 영역");
    assert.ok(
      PERMISSION_LEVELS.indexOf(area.maxMeaningfulLevel) >= PERMISSION_LEVELS.indexOf("WRITE"),
      `상한이 ${area.maxMeaningfulLevel}`
    );
  });

  test("결과 헤더는 새 이름이고 전역 보안 헤더의 이름을 라우트가 붙이지 않는다", () => {
    const route = readSource(ISSUE_ROUTE);
    assert.ok(route.includes("[QUOTE_ISSUE_RESULT_HEADER]: encodeQuoteIssueResult(outcome.result)"));
    assert.ok(route.includes('"Cache-Control": "no-store, must-revalidate"'));
    for (const name of GLOBAL_HEADERS) {
      assert.equal(route.includes(`"${name}"`), false, `전역 헤더와 같은 이름: ${name}`);
    }
    const nextConfig = readSource("next.config.ts");
    assert.equal(nextConfig.toLowerCase().includes(QUOTE_ISSUE_RESULT_HEADER.toLowerCase()), false);
  });

  test("🔴 GET 받기는 그대로 — READ 권한 · 같은 채우기 함수, 부작용(공유폴더 · 첨부)이 없다", () => {
    const route = readSource(GET_ROUTE);
    assert.ok(route.includes('hasPermission(actingUser, "quotes", "READ")'));
    assert.ok(route.includes("workbook = await renderQuoteWorkbook(quote);"));
    for (const sideEffect of ["saveToQuoteArchive", "createAttachmentRecord", "issueQuoteFile", "archiveSignedQuotePdf"]) {
      assert.equal(route.includes(sideEffect), false, `GET 에 부작용이 섞였다: ${sideEffect}`);
    }
    // 채우기는 한 곳 — GET 이 양식 채우개를 따로 부르지 않는다.
    for (const filler of ["fillQuoteWorkbook(", "fillOhQuoteWorkbook(", "fillMatcherQuoteWorkbook("]) {
      assert.equal(route.includes(filler), false, filler);
    }
    assert.deepEqual(exportedNames(route), ["GET", "dynamic", "runtime"]);
  });

  test("올리기 통로 — 결재 PDF 복사는 기록이 성공한 뒤, 결재 PDF 칸일 때만 · 응답 코드는 201 그대로", () => {
    const route = readSource(UPLOAD_ROUTE);
    const recordAt = route.indexOf("created = await createAttachmentRecord({");
    const archiveAt = route.indexOf("archiveSignedQuotePdf({");
    assert.ok(recordAt >= 0 && archiveAt > recordAt, "복사가 기록보다 앞이다");
    const between = route.slice(recordAt, archiveAt);
    assert.ok(between.includes('category === "SIGNED_QUOTE_PDF"'), "결재 PDF 칸일 때만 불러야 한다");
    assert.ok(route.slice(archiveAt).includes("{ status: 201 }"));
    assert.ok(route.includes("displacedAttachmentIds: created.displacedAttachmentIds,"), "기존 칸은 그대로");
  });

  /**
   * 🔴 2026-12-11 — 올리기 통로가 **수기 엑셀도** 꽂는다(엑셀 전용 장에서만). 동작은 위
   * 「올리는 그 순간」 묶음이 시험 DB 에서 파일을 세어 본다. 여기서 지키는 것은 **끼운
   * 자리**다 — 기록 뒤인가 · 칸을 가리는가 · 🔴 **꽂기가 실패해도 올리기는 성공하는가** ·
   * 🔴 **응답에 폴더 경로가 한 글자도 안 들어가는가**(폴더 이름에 공급처와 S/N 이 있다).
   */
  test("올리기 통로 — 수기 엑셀 꽂기는 기록 뒤 · QUOTE_EXCEL 칸일 때만 · 올리기를 막지 않는다", () => {
    // 🔴 주석을 걷고 잰다 — 머리말이 까닭을 설명하느라 적은 낱말(relativePath …)이 아니라
    //    **코드**를 봐야 한다. 걷지 않으면 아래 「경로가 없다」가 주석 한 줄에 걸려 운다.
    const code = readSource(UPLOAD_ROUTE)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    const recordAt = code.indexOf("created = await createAttachmentRecord({");
    const excelAt = code.indexOf("await archiveUploadedQuoteExcel({");
    assert.ok(recordAt >= 0, "기록하는 자리가 없다");
    assert.ok(excelAt > recordAt, "🔴 꽂기가 기록보다 앞이다 — 칸에 안 붙은 파일을 서류함에 꽂는다");
    assert.ok(
      code.slice(recordAt, excelAt).includes('if (category === "QUOTE_EXCEL") {'),
      "🔴 칸을 가리지 않는다 — 결재 PDF 까지 엑셀 길로 간다"
    );

    // 🔴 그 줄 뒤로 거절이 없다 — 공유폴더가 꺼졌거나 실패해도 사람이 올린 파일은 남는다.
    const tail = code.slice(excelAt);
    assert.equal(tail.includes("fail("), false, "🔴 공유폴더 때문에 올리기를 거절한다");
    assert.equal(tail.split("return ").length - 1, 1, "그 뒤의 끝이 하나가 아니다");
    assert.ok(tail.includes("return NextResponse.json("), "끝이 201 응답이 아니다");
    assert.ok(tail.includes("{ status: 201 }"), "응답 코드가 바뀌었다");

    // 🔴 결과를 값으로 받지 않는다 → 응답에 실릴 길이 없다. 경로라는 낱말 자체가 코드에 없다.
    assert.equal(/=\s*await archiveUploadedQuoteExcel\(/.test(code), false, "🔴 꽂기 결과를 어딘가에 싣는다");
    assert.equal(code.includes("relativePath"), false, "🔴 응답 · 로그에 공유폴더 경로가 섞인다");
    assert.ok(code.includes("      archive,\n    },"), "응답의 공유폴더 칸이 바뀌었다");

    // 🔴 결재 PDF 쪽은 한 글자도 건드리지 않았다 — 갈래의 모양 그대로.
    assert.ok(
      code.includes('category === "SIGNED_QUOTE_PDF"\n      ? await archiveSignedQuotePdf({'),
      "🔴 결재 PDF 갈래가 바뀌었다"
    );
  });
});
