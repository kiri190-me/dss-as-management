import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { quoteSupplyAmountOf } from "@/lib/domain/quote-list";
import {
  QUOTE_RETIRED_SLOT_UPLOAD_MESSAGE,
  isQuoteAttachmentUploadAllowed,
} from "@/lib/domain/attachment-category";
import { isLegacyXlsFileName } from "./quote-excel-parse";
import {
  QUOTE_ATTACHMENT_SLOTS,
  QUOTE_EXCEL_LEGACY_XLS_NOTICE,
  checkQuoteAttachmentFile,
  countQuoteLinesForExcelOnly,
  createdWithAttachmentFailuresText,
  describeQuoteAttachmentFile,
  describeQuoteLineCounts,
  excelOnlyMissingExcelNotice,
  excelOnlyPrintAttachments,
  formatQuoteAttachmentUploadedAt,
  hasQuoteLines,
  isQuoteExcelAttachedOrQueued,
  legacyXlsQuoteExcelNotice,
  pendingQuoteAttachmentQueue,
  planExcelOnlyToggle,
  quoteAttachmentDeleteText,
  quoteAttachmentDownloadUrl,
  quoteAttachmentSlotsCountText,
  quoteAttachmentSlotsToShow,
  quoteAttachmentUploadedText,
  quoteAttachmentUploadProgressText,
  quoteAttachmentUploadUrl,
  quoteAttachmentViewUrl,
  quoteExcelSlotFileName,
  quoteListAmountNote,
  quoteListFileBadges,
  resolveQuoteSlotFile,
  resolveQuoteSlots,
  signedPdfForPreview,
  withPendingQuoteAttachment,
  type QuoteAttachmentSlotFileView,
} from "./quote-attachment-files";

/**
 * ============================================================================
 * 견적서 파일 · 엑셀 전용 — 화면의 순수 도우미 (2026-09-15 Q3)
 * ============================================================================
 * 칸 정의 · 사전 검사 · 주소 · 칸 상태(서버 칸 + 방금 한 일) · 새 견적서의 대기 파일 ·
 * 엑셀 전용 켜기/끄기와 줄 복원 · 합계 · 목록 표시 판정 · 미리보기 분기의 재료.
 * ============================================================================
 */

const MB = 1024 * 1024;

const repoUrl = new URL("../../../", import.meta.url);
const read = (relativePath: string) =>
  readFileSync(new URL(relativePath, repoUrl), "utf8").replace(/\r\n/g, "\n");

describe("칸 정의", () => {
  /** 칸에 무엇이든 붙어 있다는 것만 뜻하는 파일 하나 — 어느 칸에 넣든 값은 보지 않는다. */
  const SHOWN_FILE: QuoteAttachmentSlotFileView = {
    id: "att-1",
    originalFileName: "붙어 있는 것.pdf",
    fileSize: 1024,
    uploadedAt: "2026-12-14T01:00:00.000Z",
    uploadedByName: "홍길동",
  };

  test("칸은 둘이고 차례는 결재 PDF → 수기 엑셀이다", () => {
    assert.deepEqual(
      QUOTE_ATTACHMENT_SLOTS.map((slot) => [slot.category, slot.label]),
      [
        ["SIGNED_QUOTE_PDF", "결재 견적서 PDF"],
        ["QUOTE_EXCEL", "수기 견적서 엑셀"],
      ]
    );
  });

  test("파일 고르기 칸의 accept 는 분류 허용목록의 확장자와 그 MIME 이다", () => {
    const [pdf, excel] = QUOTE_ATTACHMENT_SLOTS;
    assert.equal(pdf.accept, ".pdf,application/pdf");
    assert.equal(
      excel.accept,
      ".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
    );
  });

  test("🔴 새 탭에서 페이지 안으로 보는 것은 PDF 칸뿐이다 — 엑셀은 내려받기만", () => {
    assert.deepEqual(
      QUOTE_ATTACHMENT_SLOTS.map((slot) => slot.viewableInBrowser),
      [true, false]
    );
  });

  /**
   * ==========================================================================
   * 🔴 **새로 올릴 수 있는 칸은 엑셀 하나다** (2026-12-14 사용자 결정)
   * ==========================================================================
   * 「[결재 견적서 pdf] 칸을 없애줘. 수기 견적서 엑셀만 넣을 꺼야.」 그런데 운영에는 그
   * 분류의 파일이 2장 붙어 있다 — 그래서 **있을 수 있는 칸**(QUOTE_ATTACHMENT_SLOTS)은
   * 둘 그대로 두고, **새로 올릴 수 있는 칸**만 갈랐다. 둘을 한 목록으로 되돌리면 그 2장이
   * 아무 화면에도 뜨지 않거나(칸 조회가 못 읽는다) 다시 올릴 수 있게 된다.
   * ==========================================================================
   */
  test("🔴 올릴 수 있는 칸은 엑셀 하나 — 결재 PDF 는 거둔 칸이다", () => {
    assert.deepEqual(
      QUOTE_ATTACHMENT_SLOTS.map((slot) => [slot.category, slot.uploadable]),
      [
        ["SIGNED_QUOTE_PDF", false],
        ["QUOTE_EXCEL", true],
      ]
    );
    // 판정은 올리기 통로와 **같은 함수** 하나다 — 여기 따로 적으면 두 자리가 갈린다.
    assert.equal(isQuoteAttachmentUploadAllowed("SIGNED_QUOTE_PDF"), false);
    assert.equal(isQuoteAttachmentUploadAllowed("QUOTE_EXCEL"), true);
  });

  test("🔴 세울 칸 — 엑셀은 늘, 결재 PDF 는 **붙어 있을 때만**", () => {
    const file = SHOWN_FILE;
    // 비어 있는 장 — 칸이 하나뿐이다(새로 올릴 자리가 화면에 없다).
    assert.deepEqual(
      quoteAttachmentSlotsToShow({ SIGNED_QUOTE_PDF: null, QUOTE_EXCEL: null }).map((slot) => slot.category),
      ["QUOTE_EXCEL"]
    );
    assert.deepEqual(quoteAttachmentSlotsToShow({}).map((slot) => slot.category), ["QUOTE_EXCEL"]);
    // 붙어 있는 장(운영의 2장) — 칸이 서고 차례도 그대로다.
    assert.deepEqual(
      quoteAttachmentSlotsToShow({ SIGNED_QUOTE_PDF: file, QUOTE_EXCEL: null }).map((slot) => slot.category),
      ["SIGNED_QUOTE_PDF", "QUOTE_EXCEL"]
    );
    assert.deepEqual(
      quoteAttachmentSlotsToShow({ SIGNED_QUOTE_PDF: file, QUOTE_EXCEL: file }).map((slot) => slot.category),
      ["SIGNED_QUOTE_PDF", "QUOTE_EXCEL"]
    );
  });

  test("머리말 오른쪽의 한 줄은 **선 칸만** 센다", () => {
    const file = SHOWN_FILE;
    assert.equal(
      quoteAttachmentSlotsCountText(quoteAttachmentSlotsToShow({ SIGNED_QUOTE_PDF: file, QUOTE_EXCEL: file })),
      "결재 PDF 1개 · 수기 엑셀 1개"
    );
    assert.equal(quoteAttachmentSlotsCountText(quoteAttachmentSlotsToShow({})), "수기 엑셀 1개");
  });
});

describe("사전 검사 — 거둔 칸 · 확장자 · 빈 파일 · 20MB", () => {
  /**
   * 🔴 2026-12-14 — **결재 PDF 칸은 형식을 따지기 전에 거절한다.** 그 칸은 새로 올릴 수
   * 없으므로(사용자 결정) 멀쩡한 `.pdf` 도 들어갈 수 없다. 그 전에는 여기서 `.pdf` 에 null 을
   * 돌려줬다 — 그 시험이 지키던 것(형식 판정)은 아래 엑셀 칸이 그대로 지킨다.
   */
  test("🔴 결재 PDF 칸은 **무엇을 골라도** 거둔 칸 문장으로 거절한다 — .pdf 도", () => {
    for (const name of ["결재본.pdf", "결재본.PDF", "결재본.xlsx", "결재본", "결재본.pdf.exe"]) {
      assert.equal(
        checkQuoteAttachmentFile({ name, size: 10 }, "SIGNED_QUOTE_PDF"),
        QUOTE_RETIRED_SLOT_UPLOAD_MESSAGE,
        name
      );
    }
    // 크기가 멀쩡해도 · 20MB 를 넘어도 같은 까닭이다(형식 · 크기보다 앞이다).
    assert.equal(
      checkQuoteAttachmentFile({ name: "결재본.pdf", size: 21 * MB }, "SIGNED_QUOTE_PDF"),
      QUOTE_RETIRED_SLOT_UPLOAD_MESSAGE
    );
  });

  test("🔴 거절 문장은 올리기 통로의 400 과 같은 것 하나다 — 화면과 서버가 같은 말을 한다", () => {
    const route = read("src/app/api/quotes/[id]/attachments/route.ts");
    assert.ok(route.includes("QUOTE_RETIRED_SLOT_UPLOAD_MESSAGE"), "통로가 그 문장을 쓰지 않는다");
    assert.ok(route.includes('fail(400, "CATEGORY_UPLOAD_RETIRED", QUOTE_RETIRED_SLOT_UPLOAD_MESSAGE)'), route);
    // 🔵 문장이 말해야 하는 셋 — 왜 막혔나 · 대신 무엇을 쓰나 · 붙어 있는 것은 어떻게 되나.
    assert.ok(QUOTE_RETIRED_SLOT_UPLOAD_MESSAGE.includes("새로 올릴 수 없습니다"), QUOTE_RETIRED_SLOT_UPLOAD_MESSAGE);
    assert.ok(QUOTE_RETIRED_SLOT_UPLOAD_MESSAGE.includes("수기 견적서 엑셀만"), QUOTE_RETIRED_SLOT_UPLOAD_MESSAGE);
    assert.ok(QUOTE_RETIRED_SLOT_UPLOAD_MESSAGE.includes("지우기만 됩니다"), QUOTE_RETIRED_SLOT_UPLOAD_MESSAGE);
  });

  test("수기 엑셀 칸은 xlsx · xls 만 받는다", () => {
    assert.equal(checkQuoteAttachmentFile({ name: "견적.xlsx", size: 10 }, "QUOTE_EXCEL"), null);
    assert.equal(checkQuoteAttachmentFile({ name: "견적.xls", size: 10 }, "QUOTE_EXCEL"), null);
    for (const name of ["견적.pdf", "견적.csv", "견적.xlsm"]) {
      assert.equal(
        checkQuoteAttachmentFile({ name, size: 10 }, "QUOTE_EXCEL"),
        "수기 견적서는 엑셀(xlsx · xls)로만 올릴 수 있습니다",
        name
      );
    }
  });

  test("🔴 형식 까닭은 올리기 통로의 415 문구와 같은 말이다 — 한쪽만 바뀌면 여기서 걸린다", () => {
    const route = read("src/app/api/quotes/[id]/attachments/route.ts");
    assert.ok(route.includes('SIGNED_QUOTE_PDF: "결재 견적서는 PDF 로만 올릴 수 있습니다"'));
    assert.ok(route.includes('QUOTE_EXCEL: "수기 견적서는 엑셀(xlsx · xls)로만 올릴 수 있습니다"'));
  });

  test("빈 파일과 20MB 초과는 보내기 전에 막는다 — 20MB 꼭 맞으면 통과", () => {
    // 🔴 재는 칸을 2026-12-14 에 엑셀로 옮겼다 — 결재 PDF 칸은 그보다 앞에서 거절되므로
    //    빈 파일 · 크기 판정이 그 칸에서는 드러나지 않는다(바로 위 시험).
    assert.equal(checkQuoteAttachmentFile({ name: "a.xlsx", size: 0 }, "QUOTE_EXCEL"), "빈 파일은 올릴 수 없습니다");
    assert.equal(checkQuoteAttachmentFile({ name: "a.xlsx", size: 20 * MB }, "QUOTE_EXCEL"), null);
    assert.equal(
      checkQuoteAttachmentFile({ name: "a.xlsx", size: 20 * MB + 1 }, "QUOTE_EXCEL"),
      "20MB를 넘습니다 (20.0MB)"
    );
    assert.equal(checkQuoteAttachmentFile({ name: "a.xlsx", size: 31.5 * MB }, "QUOTE_EXCEL"), "20MB를 넘습니다 (31.5MB)");
  });

  test("형식이 먼저다 — 틀린 형식의 빈 파일은 형식 까닭으로 막힌다", () => {
    assert.equal(
      checkQuoteAttachmentFile({ name: "a.txt", size: 0 }, "QUOTE_EXCEL"),
      "수기 견적서는 엑셀(xlsx · xls)로만 올릴 수 있습니다"
    );
    // 🔴 그보다 앞서는 것이 거둔 칸이다 — 같은 파일도 결재 PDF 칸에서는 다른 까닭으로 막힌다.
    assert.equal(
      checkQuoteAttachmentFile({ name: "a.txt", size: 0 }, "SIGNED_QUOTE_PDF"),
      QUOTE_RETIRED_SLOT_UPLOAD_MESSAGE
    );
  });
});

describe("주소", () => {
  test("올리기 — 이름 · 칸은 쿼리 문자열이고 한글 이름도 그대로 돌아온다", () => {
    const url = new URL(quoteAttachmentUploadUrl("q-1", "QUOTE_EXCEL", "견적 #1&2.xlsx"), "http://x");
    assert.equal(url.pathname, "/api/quotes/q-1/attachments");
    assert.equal(url.searchParams.get("fileName"), "견적 #1&2.xlsx");
    assert.equal(url.searchParams.get("category"), "QUOTE_EXCEL");
  });

  test("보기는 view=full(페이지 안), 내려받기는 view 없이(첨부 · 감사)", () => {
    assert.equal(quoteAttachmentViewUrl("a-1"), "/api/attachments/a-1/download?view=full");
    assert.equal(quoteAttachmentDownloadUrl("a-1"), "/api/attachments/a-1/download");
  });
});

const SERVER_FILE = {
  id: "server-1",
  originalFileName: "결재.pdf",
  fileSize: 2048,
  uploadedAt: "2026-09-15T01:00:00.000Z",
  uploadedByName: "홍길동",
};

const JUST_UPLOADED: QuoteAttachmentSlotFileView = {
  id: "new-1",
  originalFileName: "새 결재.pdf",
  fileSize: 4096,
  uploadedAt: "2026-09-15T02:00:00.000Z",
  uploadedByName: null,
};

describe("칸 상태 — 서버 칸 + 방금 한 일", () => {
  test("방금 한 일이 없으면 서버 칸 그대로(없으면 빈 칸)", () => {
    assert.deepEqual(resolveQuoteSlotFile(SERVER_FILE, undefined), SERVER_FILE);
    assert.equal(resolveQuoteSlotFile(null, undefined), null);
    assert.equal(resolveQuoteSlotFile(undefined, undefined), null);
  });

  test("방금 올렸는데 서버가 아직 옛 파일을 주면 방금 올린 것을 그린다", () => {
    assert.deepEqual(resolveQuoteSlotFile(SERVER_FILE, { kind: "uploaded", file: JUST_UPLOADED }), JUST_UPLOADED);
    assert.deepEqual(resolveQuoteSlotFile(null, { kind: "uploaded", file: JUST_UPLOADED }), JUST_UPLOADED);
  });

  test("서버가 같은 파일을 주면 서버 것 — 올린 사람 이름이 채워진다", () => {
    const caughtUp = { ...JUST_UPLOADED, uploadedByName: "김담당" };
    assert.deepEqual(resolveQuoteSlotFile(caughtUp, { kind: "uploaded", file: JUST_UPLOADED }), caughtUp);
  });

  test("그 사이 다른 사람이 더 나중에 올렸으면 서버 것이 이긴다", () => {
    const newer = { ...SERVER_FILE, id: "server-2", uploadedAt: "2026-09-15T03:00:00.000Z" };
    assert.deepEqual(resolveQuoteSlotFile(newer, { kind: "uploaded", file: JUST_UPLOADED }), newer);
  });

  test("방금 지웠으면 서버가 아직 그 파일을 줘도 빈 칸, 다른 파일이면 그 파일", () => {
    assert.equal(resolveQuoteSlotFile(SERVER_FILE, { kind: "deleted", attachmentId: "server-1" }), null);
    const other = { ...SERVER_FILE, id: "server-9" };
    assert.deepEqual(resolveQuoteSlotFile(other, { kind: "deleted", attachmentId: "server-1" }), other);
    assert.equal(resolveQuoteSlotFile(null, { kind: "deleted", attachmentId: "server-1" }), null);
  });

  test("두 칸을 한 번에 — 새 견적서(서버 칸 없음)도 방금 올린 것으로 그린다", () => {
    assert.deepEqual(resolveQuoteSlots(null, {}), { SIGNED_QUOTE_PDF: null, QUOTE_EXCEL: null });
    assert.deepEqual(resolveQuoteSlots(null, { QUOTE_EXCEL: { kind: "uploaded", file: JUST_UPLOADED } }), {
      SIGNED_QUOTE_PDF: null,
      QUOTE_EXCEL: JUST_UPLOADED,
    });
    assert.deepEqual(
      resolveQuoteSlots({ SIGNED_QUOTE_PDF: SERVER_FILE, QUOTE_EXCEL: null }, {}),
      { SIGNED_QUOTE_PDF: SERVER_FILE, QUOTE_EXCEL: null }
    );
  });
});

describe("칸의 둘째 줄", () => {
  test("올린 때는 KST 로 — 자정을 넘기면 날짜가 넘어간다", () => {
    assert.equal(formatQuoteAttachmentUploadedAt("2026-09-15T05:03:00.000Z"), "2026-09-15 14:03");
    assert.equal(formatQuoteAttachmentUploadedAt("2026-09-15T15:30:00.000Z"), "2026-09-16 00:30");
    assert.equal(formatQuoteAttachmentUploadedAt("아무 글자"), "아무 글자");
  });

  test("크기 · 올린 때 · 올린 사람 — 방금 올려 이름을 모르면 「방금 올림」", () => {
    assert.equal(describeQuoteAttachmentFile({ ...SERVER_FILE }), "2.0 KB · 2026-09-15 10:00 · 홍길동");
    assert.equal(describeQuoteAttachmentFile(JUST_UPLOADED), "4.0 KB · 2026-09-15 11:00 · 방금 올림");
  });
});

describe("새 견적서의 대기 파일", () => {
  test("칸마다 하나 — 다시 고르면 바뀌고, 빼면 사라진다. 원본은 건드리지 않는다", () => {
    const empty = {};
    const one = withPendingQuoteAttachment<string>(empty, "QUOTE_EXCEL", "a.xlsx");
    assert.deepEqual(empty, {});
    assert.deepEqual(one, { QUOTE_EXCEL: "a.xlsx" });
    const replaced = withPendingQuoteAttachment(one, "QUOTE_EXCEL", "b.xlsx");
    assert.deepEqual(replaced, { QUOTE_EXCEL: "b.xlsx" });
    assert.deepEqual(withPendingQuoteAttachment(replaced, "QUOTE_EXCEL", null), {});
  });

  /**
   * 🔴 2026-12-14 — **거둔 칸은 들고 있어도 올리지 않는다.** 그 전에는 「올릴 차례는 고른
   * 순서가 아니라 칸 차례(결재 PDF → 엑셀)다」를 여기서 쟀는데, 결재 PDF 는 이제 고를 수
   * 없어 차례에 설 일이 없다. 차례 자체는 그대로 QUOTE_ATTACHMENT_SLOT_CATEGORIES 를 돈다
   * (그 목록은 손대지 않았다 — 위 「칸 정의」).
   *
   * 들고 있는 결재 PDF 를 일부러 넣어 보는 까닭: 길을 막기 **전에** 열어 둔 화면이 남아
   * 있을 수 있다. 그것을 보내면 통로가 400 으로 거절하고, 그 거절은 [저장] 직후의 「파일을
   * 못 올렸습니다」로 보여 사람이 **저장이 잘못된 줄** 안다 — 견적서는 멀쩡히 저장된 뒤다.
   */
  test("🔴 거둔 칸은 들고 있어도 올릴 차례에 서지 않는다 — 엑셀만 올라간다", () => {
    let pending = withPendingQuoteAttachment<string>({}, "QUOTE_EXCEL", "a.xlsx");
    pending = withPendingQuoteAttachment(pending, "SIGNED_QUOTE_PDF", "b.pdf");
    // 🔵 표본이 비어서 통과하는 것이 아니다 — 들고 있는 것은 분명히 둘이다.
    assert.deepEqual(Object.keys(pending).sort(), ["QUOTE_EXCEL", "SIGNED_QUOTE_PDF"]);
    assert.deepEqual(pendingQuoteAttachmentQueue(pending), [{ category: "QUOTE_EXCEL", file: "a.xlsx" }]);
    // 거둔 칸 하나만 들고 있으면 올릴 것이 없다(보내 봐야 거절당한다).
    assert.deepEqual(pendingQuoteAttachmentQueue(withPendingQuoteAttachment<string>({}, "SIGNED_QUOTE_PDF", "b.pdf")), []);
    assert.deepEqual(pendingQuoteAttachmentQueue({}), []);
  });
});

describe("문구", () => {
  test("🔴 새 견적서 저장 뒤 실패 — 견적서는 등록됐다고, 무엇을 왜 못 올렸는지와 다시 올리는 길", () => {
    const text = createdWithAttachmentFailuresText(2, [
      { category: "QUOTE_EXCEL", fileName: "견적.xlsx", reason: "파일이 20MB를 넘습니다." },
    ]);
    assert.ok(text.startsWith("견적서는 등록됐습니다."), text);
    assert.ok(text.includes("파일 2개 중 1개를 올리지 못했습니다"), text);
    assert.ok(text.includes("수기 견적서 엑셀(견적.xlsx): 파일이 20MB를 넘습니다 · ") === false, text);
    assert.ok(text.includes("수기 견적서 엑셀(견적.xlsx): 파일이 20MB를 넘습니다."), "끝 마침표가 겹쳤다: " + text);
    assert.ok(text.includes("[다시 올리기]"), text);
  });

  test("진행 · 올린 뒤 · 바꾼 뒤", () => {
    assert.equal(quoteAttachmentUploadProgressText(1, 2), "파일 올리는 중 1/2…");
    assert.equal(quoteAttachmentUploadedText("SIGNED_QUOTE_PDF", false), "「결재 견적서 PDF」 파일을 올렸습니다.");
    assert.ok(quoteAttachmentUploadedText("QUOTE_EXCEL", true).includes("옛 파일은 첨부 휴지통으로"));
  });

  test("🔴 지우기 확인 — 첨부 휴지통으로 간다고, [저장]과 따로 바로 반영된다고 말한다", () => {
    const text = quoteAttachmentDeleteText("QUOTE_EXCEL");
    assert.equal(text.title, "「수기 견적서 엑셀」 파일을 지우시겠습니까?");
    assert.ok(text.body.includes("첨부 휴지통으로 옮깁니다"), text.body);
    assert.ok(text.body.includes("바로 반영"), text.body);
  });
});

describe("엑셀 전용 — 줄 세기", () => {
  test("저장이 거르는 빈 줄은 세지 않는다 — 서버가 세는 그대로", () => {
    const counts = countQuoteLinesForExcelOnly({
      items: [
        { partNameText: "", unitPrice: "" },
        { partNameText: "커넥터", unitPrice: "" },
        { partNameText: "  ", unitPrice: "1000" },
      ],
      workScopeTexts: ["외관검사", "   ", ""],
      repairTaskCount: 2,
    });
    assert.deepEqual(counts, { items: 2, workScopeLines: 1, repairTasks: 2 });
    assert.equal(hasQuoteLines(counts), true);
    assert.equal(describeQuoteLineCounts(counts), "부품 2줄 · 작업 내역 1줄 · 수리 작업 2건");
  });

  test("빈 첫 줄 하나뿐인 새 견적서는 줄이 없다", () => {
    const counts = countQuoteLinesForExcelOnly({
      items: [{ partNameText: "", unitPrice: "" }],
      workScopeTexts: [],
      repairTaskCount: 0,
    });
    assert.equal(hasQuoteLines(counts), false);
    assert.equal(describeQuoteLineCounts({ items: 0, workScopeLines: 3, repairTasks: 0 }), "작업 내역 3줄");
  });
});

describe("엑셀 전용 — 켜기 · 끄기와 줄 복원", () => {
  const CURRENT = { lines: ["부품 A", "외관검사"] };
  const CLEARED = { lines: [] as string[] };
  const WITH_LINES = { items: 1, workScopeLines: 1, repairTasks: 0 };
  const NO_LINES = { items: 0, workScopeLines: 0, repairTasks: 0 };

  test("🔴 줄이 있는데 아직 묻지 않았으면 켜지 않고 묻는다 — 줄 수를 들고", () => {
    const plan = planExcelOnlyToggle({
      turnOn: true,
      counts: WITH_LINES,
      confirmedClear: false,
      current: CURRENT,
      cleared: CLEARED,
      stash: null,
    });
    assert.deepEqual(plan, { kind: "ASK_TO_CLEAR", counts: WITH_LINES });
  });

  test("비우기를 고르면 켜고, 지금 줄은 넣어 두고 빈 묶음으로 바꾼다", () => {
    const plan = planExcelOnlyToggle({
      turnOn: true,
      counts: WITH_LINES,
      confirmedClear: true,
      current: CURRENT,
      cleared: CLEARED,
      stash: null,
    });
    assert.deepEqual(plan, { kind: "APPLY", isExcelOnly: true, lines: CLEARED, stash: CURRENT });
  });

  test("줄이 없으면 묻지 않고 켠다 — 그래도 지금 묶음은 넣어 둔다(손댐 표시를 돌려놓으려고)", () => {
    const plan = planExcelOnlyToggle({
      turnOn: true,
      counts: NO_LINES,
      confirmedClear: false,
      current: CURRENT,
      cleared: CLEARED,
      stash: null,
    });
    assert.deepEqual(plan, { kind: "APPLY", isExcelOnly: true, lines: CLEARED, stash: CURRENT });
  });

  test("🔴 끄면 넣어 둔 줄이 그대로 돌아온다 — 켜고 끄면 처음과 같은 묶음", () => {
    const on = planExcelOnlyToggle({
      turnOn: true,
      counts: WITH_LINES,
      confirmedClear: true,
      current: CURRENT,
      cleared: CLEARED,
      stash: null,
    });
    assert.equal(on.kind, "APPLY");
    const off = planExcelOnlyToggle({
      turnOn: false,
      counts: NO_LINES,
      confirmedClear: false,
      current: CLEARED,
      cleared: CLEARED,
      stash: on.kind === "APPLY" ? on.stash : null,
    });
    assert.deepEqual(off, { kind: "APPLY", isExcelOnly: false, lines: CURRENT, stash: null });
    assert.equal(off.kind === "APPLY" ? off.lines : null, CURRENT, "넣어 둔 바로 그 묶음이어야 한다");
  });

  test("처음부터 엑셀 전용이던 장을 끄면 줄은 그대로다(넣어 둔 것이 없다)", () => {
    const plan = planExcelOnlyToggle({
      turnOn: false,
      counts: NO_LINES,
      confirmedClear: false,
      current: CLEARED,
      cleared: CLEARED,
      stash: null,
    });
    assert.deepEqual(plan, { kind: "APPLY", isExcelOnly: false, lines: null, stash: null });
  });
});

describe("엑셀 전용 — 엑셀이 없다는 안내", () => {
  test("수정 화면: 엑셀 칸이 비었으면 안내한다 — 못 올리고 들고만 있는 파일은 세지 않는다", () => {
    const attached = isQuoteExcelAttachedOrQueued({ isNewQuote: false, excelSlot: null, hasPendingExcel: true });
    assert.equal(attached, false);
    const notice = excelOnlyMissingExcelNotice({ isExcelOnly: true, excelAttachedOrQueued: attached });
    assert.ok(notice?.startsWith("수기 견적서 엑셀을 붙여 주세요"), String(notice));
    assert.ok(notice?.includes("저장은 됩니다"), String(notice));
  });

  test("새 견적서: 엑셀을 골라 두었으면 [저장] 뒤에 올라가므로 안내하지 않는다", () => {
    const attached = isQuoteExcelAttachedOrQueued({ isNewQuote: true, excelSlot: null, hasPendingExcel: true });
    assert.equal(attached, true);
    assert.equal(excelOnlyMissingExcelNotice({ isExcelOnly: true, excelAttachedOrQueued: attached }), null);
  });

  test("엑셀 칸이 차 있거나 엑셀 전용이 아니면 안내가 없다", () => {
    assert.equal(
      isQuoteExcelAttachedOrQueued({ isNewQuote: false, excelSlot: JUST_UPLOADED, hasPendingExcel: false }),
      true
    );
    assert.equal(excelOnlyMissingExcelNotice({ isExcelOnly: false, excelAttachedOrQueued: false }), null);
  });
});

describe("옛 .xls 알림 (2026-12-12) — 막지 않고 미리 알린다", () => {
  const XLS = "DSS 2026-077 수기.xls";

  test("🔵 무엇을 재는가 — 안 되는 것 **둘**과 「올라가기는 한다」가 한 문장에 다 있다", () => {
    const text = QUOTE_EXCEL_LEGACY_XLS_NOTICE;
    assert.ok(text.includes("PDF 변환"), text);
    // 🔴 쓰는 분의 말은 PDF 하나였지만 금액 자동 읽기도 안 된다 — 둘 다 적어야 정직하다.
    assert.ok(text.includes("금액 자동 읽기"), text);
    assert.ok(text.includes(".xlsx"), text);
    // 🔴 이 말이 빠지면 사람은 올리기가 막힌 줄 알고 멀쩡히 붙은 파일을 지운다.
    assert.ok(text.includes("올라가기는 하므로"), text);
    assert.ok(text.includes("지우지 않아도 됩니다"), text);
  });

  test("🔴 끝이 정확히 .xls 인 것만 — .xlsx 는 한 글자도 달라지지 않는다", () => {
    assert.equal(legacyXlsQuoteExcelNotice(XLS), QUOTE_EXCEL_LEGACY_XLS_NOTICE);
    assert.equal(legacyXlsQuoteExcelNotice("DSS 2026-077 수기.XLS"), QUOTE_EXCEL_LEGACY_XLS_NOTICE);
    assert.equal(legacyXlsQuoteExcelNotice("옛것.xlsx.xls"), QUOTE_EXCEL_LEGACY_XLS_NOTICE);
    for (const name of ["DSS 2026-077 수기.xlsx", "견적.XLSX", "견적.xlsm", "견적.xls.xlsx", "견적", "견적.pdf"]) {
      assert.equal(legacyXlsQuoteExcelNotice(name), null, name);
    }
    assert.equal(legacyXlsQuoteExcelNotice(null), null);
  });

  test("🔴 **거절이 아니다** — 같은 이름이 사전 검사는 그대로 통과한다", () => {
    assert.equal(checkQuoteAttachmentFile({ name: XLS, size: 10 }, "QUOTE_EXCEL"), null);
    assert.equal(checkQuoteAttachmentFile({ name: XLS, size: 20 * MB }, "QUOTE_EXCEL"), null);
    assert.notEqual(legacyXlsQuoteExcelNotice(XLS), null);
    // 서버 거절 문구도 그대로다 — 허용목록은 xlsx · xls 둘이다(위 「사전 검사」 시험).
    assert.equal(
      checkQuoteAttachmentFile({ name: "견적.csv", size: 10 }, "QUOTE_EXCEL"),
      "수기 견적서는 엑셀(xlsx · xls)로만 올릴 수 있습니다"
    );
  });

  test("🔴 읽기 클라이언트의 판정과 **같은 답**이다 — 갈리면 「알림은 뜨는데 칸은 채워진다」", () => {
    for (const name of [
      XLS,
      "DSS 2026-077 수기.XLS",
      "DSS 2026-077 수기.xlsx",
      "견적.XLSX",
      "옛것.xlsx.xls",
      "견적.xls.xlsx",
      "견적.xlsm",
      "견적",
      " 띄어쓴 이름.xls ",
    ]) {
      assert.equal(legacyXlsQuoteExcelNotice(name) !== null, isLegacyXlsFileName(name), name);
    }
    /**
     * 🔵 **딱 하나 갈리는 자리** — 이름 전체가 `.xls` 인 파일. 확장자를 뽑는 쪽은 점 앞이
     * 비어 있어 null 로 돌려보내고(normalizeFileExtension), 읽기 클라이언트의 정규식은
     * 참이라고 한다. 그 파일은 **칸에 들어오지 못하므로** 알림이 볼 일도 없다 — 사전 검사가
     * 먼저 거절한다. 그 사실을 여기서 못 박아 둔다(갈림이 드러나는 유일한 길을 막는 것이다).
     */
    assert.equal(legacyXlsQuoteExcelNotice(".xls"), null);
    assert.equal(isLegacyXlsFileName(".xls"), true);
    assert.equal(
      checkQuoteAttachmentFile({ name: ".xls", size: 10 }, "QUOTE_EXCEL"),
      "수기 견적서는 엑셀(xlsx · xls)로만 올릴 수 있습니다"
    );
  });

  test("🔴 칸이 들고 있는 이름 — 방금 고른 것 → 들고 있는 것 → 붙어 있는 것", () => {
    // 아무것도 없으면 null — 빈 칸에는 알릴 것이 없다.
    assert.equal(
      quoteExcelSlotFileName({ justPickedName: null, pendingName: null, attachedName: null }),
      null
    );
    // 다시 연 장: 붙어 있는 파일이 말한다(PDF 변환은 [저장] 때 실패하므로 그때도 까닭이 보여야 한다).
    assert.equal(
      quoteExcelSlotFileName({ justPickedName: null, pendingName: null, attachedName: XLS }),
      XLS
    );
    // 새 견적서: 들고 있는 것이 붙어 있는 것보다 앞선다.
    assert.equal(
      quoteExcelSlotFileName({ justPickedName: null, pendingName: "든것.xls", attachedName: "붙은것.xlsx" }),
      "든것.xls"
    );
    /**
     * 🔴 **바꾸는 그 몇 초** — 수정 화면에서 `.xls` 를 `.xlsx` 로 바꾸면 올리기가 끝나기
     * 전까지 칸에는 옛 `.xls` 가 그대로 있다. 방금 고른 것을 먼저 보지 않으면 하필 우리가
     * 시킨 그 일을 하는 순간에 옛 알림이 그대로 선다.
     */
    const name = quoteExcelSlotFileName({
      justPickedName: "새로 저장한 것.xlsx",
      pendingName: null,
      attachedName: XLS,
    });
    assert.equal(name, "새로 저장한 것.xlsx");
    assert.equal(legacyXlsQuoteExcelNotice(name), null);
  });
});

describe("합계 — 편집 화면이 넘기는 모양으로 quoteSupplyAmountOf 를 부른다", () => {
  const items = [{ quantity: Number("2") || 0, unitPrice: "12000" }];

  test("엑셀 전용이면 손으로 적은 공급가액 — 부품 줄 · 작업비는 보지 않는다", () => {
    assert.equal(quoteSupplyAmountOf({ isExcelOnly: true, manualSupplyAmount: "1500000", items, workCost: "300000" }), 1500000);
  });

  test("🔴 엑셀 전용인데 공급가액 칸이 비었으면 null(「—」) — 0 으로 접지 않는다", () => {
    assert.equal(quoteSupplyAmountOf({ isExcelOnly: true, manualSupplyAmount: "", items, workCost: "0" }), null);
    assert.equal(quoteSupplyAmountOf({ isExcelOnly: true, manualSupplyAmount: "0", items, workCost: "0" }), 0);
  });

  test("🔴 일반 견적서는 칸에 글자가 남아 있어도 부품 줄 합 + 작업비 — 예전 그대로", () => {
    assert.equal(quoteSupplyAmountOf({ isExcelOnly: false, manualSupplyAmount: "999", items, workCost: "300000" }), 324000);
  });
});

describe("목록 표시", () => {
  test("일반 견적서에 결재 PDF 가 없으면 아무것도 붙지 않는다(지금 그대로)", () => {
    assert.deepEqual(quoteListFileBadges({ isExcelOnly: false, hasSignedPdf: false, hasExcel: false }), []);
    // 일반 견적서에 엑셀이 붙어 있는 것은 따로 표시하지 않는다(받기는 앱 양식이다).
    assert.deepEqual(quoteListFileBadges({ isExcelOnly: false, hasSignedPdf: false, hasExcel: true }), []);
  });

  test("결재 PDF 가 있으면 「결재 PDF」", () => {
    assert.deepEqual(
      quoteListFileBadges({ isExcelOnly: false, hasSignedPdf: true, hasExcel: false }).map((badge) => badge.key),
      ["SIGNED_PDF"]
    );
  });

  test("🔴 엑셀 전용인데 엑셀이 없으면 「엑셀 전용」과 경고 「엑셀 없음」", () => {
    const badges = quoteListFileBadges({ isExcelOnly: true, hasSignedPdf: false, hasExcel: false });
    assert.deepEqual(
      badges.map((badge) => [badge.key, badge.label, badge.tone]),
      [
        ["EXCEL_ONLY", "엑셀 전용", "info"],
        ["EXCEL_MISSING", "엑셀 없음", "warning"],
      ]
    );
    // 🔴 없어진 [견적서 받기]를 가리키지 않는다(2026-10-06) — 사실은 「파일이 없다」다.
    assert.ok(badges[1].title.includes("이 장에는 견적서 파일이 없습니다"), badges[1].title);
    for (const badge of badges) assert.ok(!badge.title.includes("견적서 받기"), badge.title);
  });

  test("엑셀 전용에 엑셀 · 결재 PDF 가 다 있으면 경고 없이 둘", () => {
    assert.deepEqual(
      quoteListFileBadges({ isExcelOnly: true, hasSignedPdf: true, hasExcel: true }).map((badge) => badge.key),
      ["EXCEL_ONLY", "SIGNED_PDF"]
    );
  });

  test("금액 옆 괄호 — 엑셀 전용은 「0품목」이 아니라 손으로 적은 금액이라고", () => {
    assert.equal(quoteListAmountNote({ isExcelOnly: false, itemCount: 3 }), "3품목");
    assert.equal(quoteListAmountNote({ isExcelOnly: true, itemCount: 0 }), "수기 공급가액");
  });
});

describe("미리보기의 재료", () => {
  test("인쇄 화면 — 결재 PDF 칸의 파일과 엑셀이 붙어 있는가", () => {
    assert.deepEqual(excelOnlyPrintAttachments({ SIGNED_QUOTE_PDF: SERVER_FILE, QUOTE_EXCEL: null }), {
      signedPdf: { id: "server-1", originalFileName: "결재.pdf" },
      hasExcel: false,
    });
    assert.deepEqual(excelOnlyPrintAttachments({ SIGNED_QUOTE_PDF: null, QUOTE_EXCEL: SERVER_FILE }), {
      signedPdf: null,
      hasExcel: true,
    });
  });

  test("편집 화면의 겹쳐 뜬 미리보기 — 칸에 붙어 있는 것, 비었으면 null", () => {
    assert.deepEqual(signedPdfForPreview(JUST_UPLOADED), { id: "new-1", originalFileName: "새 결재.pdf" });
    assert.equal(signedPdfForPreview(null), null);
  });

  /**
   * 🔴 2026-12-14 — 결재 견적서 PDF 칸이 **거둔 칸**이 되면서 「들고 있는 PDF(pending)」라는
   * 재료가 사라졌다. 그 전에는 새 견적서가 골라 둔 PDF 를 미리보기에 넘겨 「[저장]하면
   * 올라갑니다」라고 말했는데, 이제는 저장해도 올라가지 않는다(통로가 400 으로 거절한다 —
   * 바로 위 '거둔 칸' 묶음).
   *
   * 재는 법은 **쓰임새**다 — 타입에서 갈래를 빼도 화면이 들고 있는 파일을 어떻게든 넘기면
   * 같은 거짓말이 되살아나므로, 넘기는 쪽(QuoteAttachmentsSection)이 **칸만 본다**는 것을
   * 글자로 붙잡는다. 미리보기 화면에 그 문장이 없다는 것은
   * quote-print-excel-only.test.tsx 가 그려 본다.
   */
  test("🔴 결재 PDF 는 **올라간 것만** 미리보기로 간다 — 들고 있는 파일은 재료가 아니다", () => {
    const section = read("src/components/quotes/QuoteAttachmentsSection.tsx");
    assert.ok(section.includes("signedPdfForPreview(slots.SIGNED_QUOTE_PDF)"), section.slice(0, 200));
    // 🔵 `[^)]` 는 줄바꿈도 먹는다 — 여러 줄로 적은 객체 인자도 걸린다(/s 는 이 tsconfig 에서 못 쓴다).
    assert.ok(!/signedPdfForPreview\([^)]*pending/.test(section), "들고 있는 파일을 미리보기에 넘긴다");
  });
});
