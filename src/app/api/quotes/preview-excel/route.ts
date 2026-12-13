import { NextResponse, type NextRequest } from "next/server";

import { resolveActingUserForSession } from "@/lib/auth/acting-user";
import { hasPermission } from "@/lib/auth/permission-resolver";
import { isTrustedOrigin } from "@/lib/auth/request-guards";
import { readSession } from "@/lib/auth/session";
import { getAuthSource } from "@/lib/config/auth-source";
import { MAX_ATTACHMENT_SIZE_BYTES } from "@/lib/domain/attachment-allowlist";
import {
  buildQuoteExcelPreview,
  type QuoteExcelPreviewFailureCode,
  type QuoteExcelPreviewResult,
} from "@/lib/server/services/quote-excel-preview";
import { isQuoteKind } from "@/lib/validation/quote-input";

/**
 * ============================================================================
 * POST /api/quotes/preview-excel — 아직 붙이지 않은 수기 엑셀을 인쇄 모양의 격자로 (견적서 ②c)
 * ============================================================================
 * **저장 전 견적서**의 미리보기가 부른다. 본문은 .xlsx 파일 바이트 그대로이고(multipart 를
 * 쓰지 않는 까닭은 ①a parse-excel 과 같다), 응답은 저장된 장의 미리보기 통로
 * (GET /api/quotes/{id}/excel-preview)와 **같은 모양**인 `{ grid, warnings }` 다. 읽는 일은
 * 전부 services/quote-excel-preview.ts 가 하고, 이 파일은 문지기와 응답 모양만 맡는다.
 *
 * ── 🔴 왜 ①a 에 싣지 않고 통로를 하나 더 두는가 (2026-12-13) ────────────────
 * 「저장 전에도 미리보기」를 다는 길은 둘이었다:
 *
 *  ⓐ ①a(parse-excel)의 응답에 격자를 함께 싣는다(`?grid=1` 같은 선택 인자).
 *  ⓑ 격자만 내주는 통로를 따로 둔다 — **이쪽을 골랐다.**
 *
 * ⓐ 는 **한 통로가 두 모양의 응답**을 내게 된다. ①a 는 폼에 값을 채우는 통로이고 파일
 * 하나마다 **최대 두 번** 돈다(QuoteEditForm 의 readQuoteKindSheet — 종류의 탭으로 다시
 * 읽는다). 격자는 수백 KB ~ 수 MB 라 늘 실으면 그 두 번에 매번 따라붙고, 선택 인자로 두면
 * 응답을 읽는 쪽(quote-excel-parse.ts)이 「격자가 있을 수도 없을 수도」를 들고 다닌다.
 * 그리고 미리보기는 **사람이 [미리보기 · PDF] 를 누를 때만** 필요하다 — 파일을 고를 때마다
 * 격자를 만들 까닭이 없다.
 *
 * ⓑ 의 비용은 **같은 파일을 두 번 올리는 것**(폼 채우기 한 번, 미리보기 한 번)이다. 사람이
 * 단추를 누른 그 순간에만 한 번 더 오르고, 파일은 첨부 상한(20MB) 안이다. 두 통로의 응답
 * 모양이 각각 하나라 읽는 쪽도 갈라지지 않는다.
 *
 * ── 🔴 읽기 전용이다 — ①a 와 같다 ───────────────────────────────────────
 * 파일을 **어디에도 두지 않는다** — 첨부 저장소 · 임시 폴더 · 공유폴더 · DB 어느 곳에도
 * 쓰지 않고, 메모리에서 읽고 버린다. **감사를 남기지 않는다** — 사람이 이미 손에 가진
 * 파일을 그려 보일 뿐이라 기록할 변경이 없다(저장된 장의 미리보기 통로와 같은 판단).
 * DB 를 읽지도 않는다: 견적서 id 가 없고, 이 통로가 아는 것은 바이트와 견적서 종류뿐이다.
 *
 * ── 왜 WRITE 인가 ───────────────────────────────────────────────────────
 * ①a 와 같은 문턱이다. 이 그림은 견적서 편집 폼 안에서만 뜨고, 폼을 저장할 수 있는 사람만
 * 부를 이유가 있다. 서버에서 믿을 수 없는 파일을 푸는 일이라 문턱을 낮추지 않는다.
 * 🔴 저장된 장의 미리보기(READ)보다 좁은 것이 맞다 — 거기서는 같은 파일을 첨부 받기 통로로
 * 이미 받을 수 있지만, 여기 들어오는 파일은 **아직 그 견적서의 것이 아니다.**
 *
 * ── 어느 탭을 그리나 — `?kind=` ────────────────────────────────────────
 * 폼이 지금 고른 **견적서 종류**를 싣는다. 서비스가 그 종류의 탭을 그린다(머리말 '종류의 탭')
 * — 폼이 값을 읽는 탭 · [저장]이 PDF 로 내보낼 탭과 같은 규칙 하나다. 🔴 값이 아는 종류가
 * 아니면 **400 으로 거절한다**: 여기서 undefined 로 떨구면 사람이 고른 것과 상관없는 탭을
 * 조용히 그리게 된다(①a 가 `?sheet=` 를 다루는 태도와 같다).
 *
 * ── 응답 ────────────────────────────────────────────────────────────────
 *  · 200 `{ grid, warnings }` · `Cache-Control: no-store`(고객 견적서의 내용이다).
 *  · 실패 `{ error, code }` — 400 종류 없음 · 빈 본문 / 413 너무 큼 / 415 옛 .xls /
 *    422 xlsx 아님 · 내용이 너무 큼 · 시트를 못 읽음. 실패 응답과 로그에 파일의 값을 싣지 않는다.
 * ============================================================================
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type FailureCode =
  | "UNTRUSTED_ORIGIN"
  | "DATABASE_MODE_REQUIRED"
  | "UNAUTHENTICATED"
  | "ACCOUNT_NOT_APPROVED"
  | "FORBIDDEN"
  | "INVALID_KIND"
  | "EMPTY_BODY"
  | "FILE_TOO_LARGE"
  | "BODY_READ_FAILED"
  | "PREVIEW_FAILED"
  | QuoteExcelPreviewFailureCode;

/**
 * 서비스의 실패 → 응답 코드. 코드가 하나 늘면 컴파일러가 여기를 채우라고 짚는다.
 * 🔴 저장된 장의 통로(../[id]/excel-preview/route.ts)의 같은 표와 **값이 같아야 한다** —
 * 화면은 두 통로의 실패를 같은 함수 하나로 읽는다(quote-print-excel-preview.ts).
 */
const STATUS_BY_PREVIEW_FAILURE: Record<QuoteExcelPreviewFailureCode, number> = {
  XLS_LEGACY: 415,
  NOT_XLSX: 422,
  CONTENT_TOO_LARGE: 422,
  SHEET_UNREADABLE: 422,
  SHEET_TOO_LARGE: 422,
};

/** `?kind=` — 그릴 견적서 종류. 아는 종류가 아니면 400(머리말 '어느 탭을 그리나'). */
const KIND_QUERY = "kind";

const FILE_TOO_LARGE_MESSAGE = "파일이 20MB를 넘어 미리보기를 그리지 않았습니다.";

function fail(status: number, code: FailureCode, message: string): NextResponse {
  return NextResponse.json({ error: message, code }, { status });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  // ── 1) 요청 출처 — 다른 사이트가 사용자 몰래 파일을 밀어 넣는 요청을 막는다 ──
  if (!isTrustedOrigin(request)) {
    return fail(403, "UNTRUSTED_ORIGIN", "요청 출처를 확인할 수 없습니다.");
  }

  // ── 2) 저장 모드 — 견적서는 데이터베이스 저장 모드에서만 있는 화면이다 ──────
  if (getAuthSource() !== "database") {
    return fail(403, "DATABASE_MODE_REQUIRED", "데이터베이스 저장 모드가 아닙니다.");
  }

  // ── 3) 세션 · 살아 있는 계정 · 승인 ──────────────────────────────────
  const session = await readSession();
  if (!session) {
    return fail(401, "UNAUTHENTICATED", "로그인이 필요합니다.");
  }
  // 세션에 박힌 값이 아니라 살아 있는 계정을 다시 읽는다 — 토큰이 발급된 뒤 계정이
  // 정지 · 삭제 · 강등됐을 수 있다.
  const actingUser = await resolveActingUserForSession(session);
  if (!actingUser) {
    return fail(401, "UNAUTHENTICATED", "사용자 정보를 확인할 수 없습니다.");
  }
  if (actingUser.approvalStatus !== "APPROVED") {
    return fail(403, "ACCOUNT_NOT_APPROVED", "승인 대기 중인 계정은 파일을 읽을 수 없습니다.");
  }

  // ── 4) 권한 — 견적서를 고칠 수 있는 사람만. 본문을 받기 전이다 ─────────────
  if (!(await hasPermission(actingUser, "quotes", "WRITE"))) {
    return fail(403, "FORBIDDEN", "견적서를 고칠 권한이 없습니다.");
  }

  // ── 5) 어느 탭을 그릴까 — 본문을 받기 전에 가른다 ─────────────────────────
  const kind = request.nextUrl.searchParams.get(KIND_QUERY);
  if (!isQuoteKind(kind)) {
    return fail(400, "INVALID_KIND", "견적서 종류를 확인할 수 없습니다.");
  }

  // ── 6) 본문 — 선언 길이로 먼저 자르고, 읽으면서 다시 센다(①a 와 같다) ────────
  const declaredLength = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_ATTACHMENT_SIZE_BYTES) {
    return fail(413, "FILE_TOO_LARGE", FILE_TOO_LARGE_MESSAGE);
  }

  const body = request.body;
  if (!body) {
    return fail(400, "EMPTY_BODY", "읽을 파일이 없습니다.");
  }

  let received: { ok: true; bytes: Buffer } | { ok: false };
  try {
    received = await readBodyWithinLimit(body, MAX_ATTACHMENT_SIZE_BYTES);
  } catch {
    return fail(400, "BODY_READ_FAILED", "파일을 받는 중에 연결이 끊겼습니다. 다시 올려 주세요.");
  }
  if (!received.ok) {
    return fail(413, "FILE_TOO_LARGE", FILE_TOO_LARGE_MESSAGE);
  }
  if (received.bytes.length === 0) {
    return fail(400, "EMPTY_BODY", "빈 파일은 읽을 수 없습니다.");
  }

  // ── 7) 격자 — 메모리에서만 읽는다(머리말 '읽기 전용') ──────────────────
  let result: QuoteExcelPreviewResult;
  try {
    result = buildQuoteExcelPreview(received.bytes, { kind });
  } catch (error) {
    // 서비스는 내용 때문에 던지지 않는다. 여기로 오면 결함이다 — 오류 이름만 남긴다.
    console.error("[quote-preview-excel] 미리보기를 만들다 멈췄다", { error: errorNameOf(error) });
    return fail(500, "PREVIEW_FAILED", "미리보기를 만드는 중 문제가 발생했습니다.");
  }
  if (!result.ok) {
    return fail(STATUS_BY_PREVIEW_FAILURE[result.code], result.code, result.message);
  }

  // ── 8) JSON ─────────────────────────────────────────────────────────
  return NextResponse.json(
    { grid: result.grid, warnings: result.warnings },
    {
      status: 200,
      // 고객 견적서의 내용이다. 중간 캐시에 남지 않게 한다.
      headers: { "Cache-Control": "no-store" },
    }
  );
}

/** 본문을 끝까지 읽되 상한을 넘는 순간 멈춘다. 첨부 상한(20MB)이 있어 메모리에 담아도 된다. */
async function readBodyWithinLimit(
  body: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<{ ok: true; bytes: Buffer } | { ok: false }> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return { ok: false };
    }
    chunks.push(value);
  }
  return { ok: true, bytes: Buffer.concat(chunks, total) };
}

/** 로그에 남길 짧은 표지 — 오류 이름만. message 에는 파일의 값이 섞일 수 있다. */
function errorNameOf(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}
