import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import { QUOTE_EXCEL_PREVIEW_FAILURE_MESSAGES } from "../../../../lib/server/services/quote-excel-preview";
import { QUOTE_EXCEL_PREVIEW_UNSAVED_URL } from "../../../../components/quotes/quote-print-excel-preview";

/**
 * ============================================================================
 * POST /api/quotes/preview-excel — 문지기 순서 · 이름 · 쓰기 없음 · 감사 없음을 **소스로** 지킨다 (견적서 ②c)
 * ============================================================================
 * 이 저장소는 라우트를 직접 부르지 않는다(세션이 필요하다). 대신 소스를 읽어 지킨다 —
 * parse-excel/route-source.test.ts 와 같은 장치다. 읽는 일 자체는
 * lib/server/services/quote-excel-preview.test.ts 가, 부르는 쪽은
 * components/quotes/quote-print-excel-preview.test.ts 가 값으로 본다.
 * ============================================================================
 */

const repoUrl = new URL("../../../../../", import.meta.url);
const ROUTE = "src/app/api/quotes/preview-excel/route.ts";
const route = readFileSync(new URL(ROUTE, repoUrl), "utf8").replace(/\r\n/g, "\n");
const postBody = route.slice(route.indexOf("export async function POST"));

function exportedNames(source: string): string[] {
  const names: string[] = [];
  for (const match of source.matchAll(
    /^export\s+(?:async\s+)?(?:function|const|let|var|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm
  )) {
    names.push(match[1]);
  }
  return names.sort();
}

function importSpecifiers(source: string): string[] {
  return [...source.matchAll(/^import\s[\s\S]*?\sfrom\s+"([^"]+)";/gm)].map((match) => match[1]).sort();
}

describe("저장 전 엑셀 미리보기 통로 — 소스로 지킨다", () => {
  test("🔴 화면이 부르는 주소와 같다 — 한쪽만 고치면 404 가 난다", () => {
    assert.equal(QUOTE_EXCEL_PREVIEW_UNSAVED_URL, "/api/quotes/preview-excel");
    assert.equal(ROUTE, `src/app${QUOTE_EXCEL_PREVIEW_UNSAVED_URL}/route.ts`);
  });

  test("🔴 Next 가 정한 이름만 export 한다 — POST · runtime · dynamic 뿐", () => {
    assert.deepEqual(exportedNames(route), ["POST", "dynamic", "runtime"]);
    assert.equal(/^export\s*(?:\{|default|\*)/m.test(route), false);
    assert.ok(route.includes('export const runtime = "nodejs";'));
    assert.ok(route.includes('export const dynamic = "force-dynamic";'));
  });

  test("🔴 견적서 id 가 없는 통로다 — 저장 전(아직 id 없음)에서 부른다", () => {
    assert.equal(ROUTE.includes("["), false);
    assert.match(route, /export async function POST\(request: NextRequest\): Promise<NextResponse>/);
    assert.equal(postBody.includes("params"), false);
  });

  test("🔴 순서: 출처 → 저장 모드 → 세션 → 살아 있는 계정 · 승인 → quotes WRITE → 종류 → 선언 길이 → 세며 읽기 → 격자 → JSON", () => {
    const marks = [
      "isTrustedOrigin(request)",
      'getAuthSource() !== "database"',
      "await readSession()",
      "resolveActingUserForSession(session)",
      'actingUser.approvalStatus !== "APPROVED"',
      'hasPermission(actingUser, "quotes", "WRITE")',
      "isQuoteKind(kind)",
      "declaredLength > MAX_ATTACHMENT_SIZE_BYTES",
      "readBodyWithinLimit(body, MAX_ATTACHMENT_SIZE_BYTES)",
      "buildQuoteExcelPreview(received.bytes, { kind })",
      "NextResponse.json(",
    ];
    let previous = -1;
    for (const mark of marks) {
      const at = postBody.indexOf(mark);
      assert.ok(at >= 0, `없다: ${mark}`);
      assert.ok(at > previous, `순서가 어긋났다: ${mark}`);
      previous = at;
    }
  });

  test("🔴 문턱은 quotes WRITE 하나 — ①a 읽기 통로와 같다", () => {
    assert.equal(postBody.match(/hasPermission\(/g)?.length, 1);
    assert.equal(postBody.includes('"READ"'), false);
    assert.equal(postBody.includes('"ADMIN"'), false);
  });

  test("🔴 쓰기 · 감사 · DB 가 없다 — 가져오는 것은 문지기 · 상한 · 종류 판정 · 서비스뿐", () => {
    assert.deepEqual(importSpecifiers(route), [
      "@/lib/auth/acting-user",
      "@/lib/auth/permission-resolver",
      "@/lib/auth/request-guards",
      "@/lib/auth/session",
      "@/lib/config/auth-source",
      "@/lib/domain/attachment-allowlist",
      "@/lib/server/services/quote-excel-preview",
      "@/lib/validation/quote-input",
      "next/server",
    ]);
    for (const forbidden of [
      "@/lib/db/",
      "@/lib/storage/",
      "mutations",
      "createAttachmentRecord",
      "getAttachmentStorage",
      "writeTemp",
      "saveToQuoteArchive",
      "resolveQuoteArchiveRoot",
      "auditLogs",
      "recordAudit",
      "recordQuoteExport",
      "node:fs",
      "node:path",
      "require(",
      "import(",
    ]) {
      assert.equal(route.includes(forbidden), false, `쓰기 · 감사 쪽 흔적: ${forbidden}`);
    }
  });

  test("상한 — 선언 길이로 먼저 자르고, 읽으면서 다시 센다(둘 다 413)", () => {
    assert.equal(postBody.match(/fail\(413, "FILE_TOO_LARGE"/g)?.length, 2);
    assert.ok(route.includes("if (total > maxBytes) {"));
    assert.ok(route.includes("await reader.cancel()"));
  });

  test("🔴 `?kind=` 가 아는 종류가 아니면 400 — 조용히 딴 탭을 그리지 않는다", () => {
    assert.ok(postBody.includes("request.nextUrl.searchParams.get(KIND_QUERY)"));
    assert.ok(postBody.includes('return fail(400, "INVALID_KIND"'));
    assert.ok(postBody.includes("buildQuoteExcelPreview(received.bytes, { kind })"));
    for (const guess of ['?? "DOMESTIC"', "?? undefined", "as QuoteKind"]) {
      assert.equal(route.includes(guess), false, `모르는 종류를 짐작으로 채운다: ${guess}`);
    }
  });

  test("실패 응답 — 서비스의 실패 코드마다 415 · 422, 모양은 { error, code }", () => {
    // 🔴 저장된 장의 통로(../[id]/excel-preview)의 표와 **같은 값**이다 — 화면이 두 길의
    //    실패를 같은 함수 하나로 읽는다(quote-print-excel-preview.ts 의 quoteExcelPreviewFailureOf).
    const expected: Record<string, number> = {
      XLS_LEGACY: 415,
      NOT_XLSX: 422,
      CONTENT_TOO_LARGE: 422,
      SHEET_UNREADABLE: 422,
      SHEET_TOO_LARGE: 422,
    };
    assert.deepEqual(Object.keys(QUOTE_EXCEL_PREVIEW_FAILURE_MESSAGES).sort(), Object.keys(expected).sort());
    for (const [code, status] of Object.entries(expected)) {
      assert.ok(route.includes(`  ${code}: ${status},`), `${code} → ${status}`);
    }
    assert.ok(route.includes("NextResponse.json({ error: message, code }, { status })"));
    assert.ok(postBody.includes("fail(STATUS_BY_PREVIEW_FAILURE[result.code], result.code, result.message)"));
  });

  test("성공 — 200 { grid, warnings } · 캐시하지 않는다 · 전역 보안 헤더와 같은 이름을 달지 않는다", () => {
    assert.ok(postBody.includes("{ grid: result.grid, warnings: result.warnings }"));
    assert.ok(postBody.includes("status: 200"));
    assert.ok(postBody.includes('"Cache-Control": "no-store"'));
    for (const globalHeader of [
      "X-Frame-Options",
      "Content-Security-Policy",
      "X-Content-Type-Options",
      "Referrer-Policy",
      "Permissions-Policy",
      "Strict-Transport-Security",
    ]) {
      assert.equal(route.includes(`"${globalHeader}"`), false, `전역 헤더와 같은 이름: ${globalHeader}`);
    }
  });

  test("로그에 파일의 값을 싣지 않는다 — console 은 한 번, 오류 이름만", () => {
    const calls = route.match(/console\.\w+\(/g) ?? [];
    assert.deepEqual(calls, ["console.error("]);
    const line = route.split("\n").find((candidate) => candidate.includes("console.error(")) ?? "";
    assert.ok(line.includes("errorNameOf(error)"), line);
    for (const leak of ["received", "result", "String(error)", ".message"]) {
      assert.equal(line.includes(leak), false, `로그에 ${leak}: ${line}`);
    }
  });

  test("머리말에 읽기 전용 · 감사 없음 · 통로를 하나 더 둔 까닭이 적혀 있다", () => {
    assert.ok(route.includes("감사를 남기지 않는다"));
    assert.ok(route.includes("왜 ①a 에 싣지 않고 통로를 하나 더 두는가"));
    assert.ok(route.includes("파일을 **어디에도 두지 않는다**"));
  });
});
