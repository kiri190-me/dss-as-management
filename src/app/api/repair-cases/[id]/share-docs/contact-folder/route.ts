import { NextResponse, type NextRequest } from "next/server";

import { resolveActingUserForSession } from "@/lib/auth/acting-user";
import { hasPermission } from "@/lib/auth/permission-resolver";
import { isTrustedOrigin } from "@/lib/auth/request-guards";
import { readSession } from "@/lib/auth/session";
import { getAuthSource } from "@/lib/config/auth-source";
import { recordContactFolderShareDocSaved } from "@/lib/db/mutations/contact-folders";
import { getRepairCaseContactFolderKeyById } from "@/lib/db/queries/repair-cases";
import {
  checkContactFolderSaveFileName,
  contactFolderSaveFileName,
} from "@/lib/domain/contact-folder-save-file-name";
import { readContactFolderPlace } from "@/lib/domain/contact-folder-place";
import { readContactFolderSaveTarget } from "@/lib/domain/contact-folder-save-targets";
import { checkQuoteFolderRelativePath } from "@/lib/domain/quote-folder-link";
import {
  copyIntoContactFolder,
  copyIntoContactFolderCommonFolder,
  copyIntoContactFolderPlace,
  resolveContactFolderArchiveRoot,
  type ContactFolderCopy,
} from "@/lib/storage/contact-folder-archive";
import {
  readRepairDocsFile,
  resolveRepairDocsArchiveRoot,
  type RepairDocsFileRejection,
} from "@/lib/storage/repair-docs-archive";

/**
 * ============================================================================
 * POST /api/repair-cases/{id}/share-docs/contact-folder — **[연락서 폴더에 저장]**
 * ============================================================================
 * 수리 건 상세 「파일 관리」의 두 구역 — 「그 종류의 공통 서류」와 「이 제품 모델 전용
 * 서류」 — 에서 한 줄의 [열기] 옆에 선 단추가 부른다. 그 줄이 가리킨 「1. 수리 관련」
 * 서류함의 파일을 서버가 읽어 **이 건의 연락서 폴더에 꽂는다.**
 *
 * ── 🔴 **어느 폴더에 꽂는지는 사람이 고른다** (2026-11-18) ───────────────
 * 2026-10-08 부터 이 통로는 `공통` 에만 꽂았다. 이제 단추를 누르면 창이 하나 뜨고, 사람이
 * 고른 자리로 간다 — 🔴 **아무것도 고르지 않으면 `공통`** 이라 예전 동작 그대로다.
 *  · `공통` → `copyIntoContactFolderCommonFolder`(접수 자동 복사가 쓰는 **그 함수**).
 *  · 서류 분류 열둘 → `copyIntoContactFolder`(올리기가 쓰는 **그 함수**) — 분류의 한글
 *    이름표 폴더(`견적서` · `점검표` …)에 꽂힌다. 🔴 **두 길 다 이미 있던 함수다** — 꽂는
 *    규율을 이 통로가 새로 쓰지 않는다.
 *  · 🔴 고를 거리는 **통로가 제 손으로** 가린다(domain/contact-folder-save-targets.ts).
 *    주소는 아무 웹페이지나 만든다 — 「화면이 열둘만 내민다」는 울타리가 아니다.
 *
 * 덮어쓰지 않기 · 같은 내용이면 안 쓰기 · NFC/NFD · 번호 비켜 가기 · 하위 폴더는 없으면
 * 만들기 · 🔴 **연락서 폴더는 만들지 않기**가 전부 그 함수 한 벌(둘이 같은 몸통을 지난다)의
 * 규율이고, 여기서 한 글자도 다시 적지 않는다.
 *
 * ── 🔴 **창이 탐색기 모양이 되면서 칸이 하나 더** (2026-12-10) ───────────
 * 쓰는 분이 「[분류 목록]중에서 선택하는 방식에서 [공유 폴더]모양으로 … 폴더를 만들기도
 * 하고, 폴더 속에 폴더를 만들 수도 있도록」을 바랐다. 고른 자리가 **코드 하나**에서
 * **경로**가 됐으므로 칸이 하나 늘었다:
 *  · `?place=` — 연락서 폴더 **안에서의** 자리(`/` 로 이은 마디, **두 겹까지**).
 *    🔴 **칸 이름이 `path` 가 아닌 까닭**은 이 통로에서 `?path=` 가 이미 **가리킨 원본**
 *    자리를 뜻하기 때문이다 — 두 경로가 한 이름을 나눠 쓰면 주소만 보고 어느 쪽인지 알 수
 *    없다.
 *    🔴 **빈 글자는 연락서 폴더 바로 아래**이고 **칸이 아예 없는 것과 다르다**(없으면
 *    여전히 `공통`). 읽는 규칙은 domain/contact-folder-place.ts 한 자리이고, `..` ·
 *    절대 경로 · 구분자 · 세 겹째 · 목록이 감추는 이름이 **디스크를 보기 전에** 400 이 된다.
 *  · 🔴 **`?category=` 와 함께 오면 400** — 같은 것을 두 가지로 말한 요청이라 서버가
 *    고르면 틀렸을 때 조용히 틀린다. 옛 칸은 **걷어내지 않았다**.
 *
 * ── 🔴 **어떤 이름으로 꽂을지도 사람이 적는다** (2026-11-26) ─────────────
 * 2026-10-08 부터 이 통로는 **공유폴더에서 읽은 원본 이름**을 그대로 넘겼다. 이제 고르는
 * 창에 이름 칸이 있어 `?name=` 이 올 수 있다 — 🔴 **칸이 없으면 원본 이름 그대로**라
 * 예전 동작과 한 글자도 다르지 않다.
 *  · 🔴 **화면이 보낸 글자를 믿지 않는다**(경로 · 분류와 같은 결). 쓸 수 있는 이름인지는
 *    domain 의 checkContactFolderSaveFileName 이 **디스크를 보기 전에** 가른다 —
 *    경로 글자(`/` · `\` · `..`) · 제어문자 · 목록이 감추는 이름이 거기서 걸린다.
 *  · 🔴 **다듬기를 건너뛰지 않는다.** 사람이 적은 글자도 꽂는 함수 안의
 *    contactFolderCopyFileName 을 그대로 지난다(금지 글자 · 글자 수 84 · 바이트 255 ·
 *    확장자는 그대로). 그래서 원본 이름과 **완전히 같은 길**을 지난다.
 *  · 🔴 **규칙을 통로가 들지 않는다** — 거절할지도 · 무엇을 넘길지도 domain 한 자리에서
 *    오고, 사람에게 보일 까닭 글귀도 거기서 온 것을 **그대로** 돌려준다(화면이 창에서
 *    보여 주는 글귀와 갈라지지 않게).
 *
 * 🔴 **감사 기록은 한 글자도 바꾸지 않았다.** 이름을 바꿨다는 사실은 이미 두 칸에 남는다 —
 * `sourceRelativePath` 의 마지막 마디가 **어디서 온 무엇인지**를, `fileName` 이 **공유폴더에
 * 실제로 선 이름**을 적는다. 그 둘이 다르면 이름이 바뀐 것이다. 사람이 적은 날것을 한 칸 더
 * 두면 「적은 글자」와 「디스크에 선 이름」이 둘 다 남아 보기 좋지만, 감사를 읽는 사람이
 * 묻는 것은 늘 「무엇이 왜 여기 있나」이고 그 답은 이미 다 있다.
 *
 * ── 🔴 바이트는 브라우저로 나가지 않는다 ────────────────────────────────
 * 이 통로는 **내려받기가 아니다.** 서버가 읽어 곧바로 다른 폴더에 쓰고, 응답으로 나가는
 * 것은 **꽂은 결과**(상태 · 디스크에 실제로 쓴 파일 이름 · 경로 없는 짧은 사유)뿐이다.
 * 스트림도 `Content-Disposition` 도 미리보기 갈래도 없다 — 그래서 「공유폴더 파일은 첨부
 * 통로의 방어선 밖에 있다」는 걱정이 여기서는 성립하지 않는다(읽는 모듈
 * storage/repair-docs-archive.ts 의 머리말).
 *
 * ── 🔴 「1. 수리 관련」에 **쓰지 않는다** ───────────────────────────────
 * 운영에서 그 볼륨은 **읽기 전용**으로 붙어 있다(2026-10-08). 이 파일에 그쪽을 향한
 * `mkdir` · `writeFile` · `rm` · `rename` 이 한 글자도 없다는 사실을 route-source.test.ts
 * 가 원본 글자로 본다.
 *
 * ── 🔴 화면이 보낸 경로를 믿지 않는다 ───────────────────────────────────
 * `?path=` 는 **루트 안에서의 자리**다(목록 통로 둘과 같은 모양). 검사는 **이미 있는
 * 것을 그대로** 쓴다 — `checkQuoteFolderRelativePath` 가 여기서 한 번(디스크를 보기 전),
 * 읽는 모듈이 제 안에서 한 번 더, 그리고 걷는 동안 마디마다 「보이는 폴더 줄인가」와
 * `assertInsideShareFolderRoot` 가 본다. 🔴 상한(크기 20MB · 실행 파일 거절 · 깊이 ·
 * 기다리기)은 **저장소 모듈이 쥔다** — 통로가 제 숫자를 들지 않는다.
 *
 * ── 🔴 폴더는 가져오지 않는다 ───────────────────────────────────────────
 * 가리킨 줄이 폴더면 거절한다(400). 폴더째 복사는 범위가 다르고 상한을 셀 수 없다.
 * 화면도 **파일 줄에만** 단추를 그린다 — 두 겹이다.
 *
 * ── 순서 ────────────────────────────────────────────────────────────────
 *  1) 출처 → 2) 저장 모드 → 3) 세션 · 살아 있는 계정 · 승인
 *  → 4) 권한(repairCases.files WRITE) → 5) 🔴 두 공유폴더 설정(하나라도 비면 409,
 *  DB 도 디스크도 안 본다) → 6) 수리 건(휴지통이면 없는 것) → 7) 경로 검사
 *  → 8) 🔴 고른 폴더 가리기(디스크를 보기 전이다 — 값이 틀렸으면 읽을 까닭이 없다)
 *  → 9) 🔴 적은 이름 가리기(역시 디스크를 보기 전이다)
 *  → 10) 바이트 읽기 → 11) 고른 자리에 꽂기 → 12) 감사(새로 꽂았을 때만) → 13) JSON
 *
 * ── 권한 ────────────────────────────────────────────────────────────────
 * **`repairCases.files` WRITE** 다 — 🔴 새 권한을 만들지 않았다. 이 탭이 올리기 ·
 * 지우기에 쓰는 바로 그 문이고, 이 길도 **파일을 하나 늘리는** 일이다. 화면은 그 권한이
 * 없거나 설정이 비면 단추를 **아예 그리지 않는다**(눌러도 막히는 단추를 내밀지 않는다).
 *
 * ── 응답 ────────────────────────────────────────────────────────────────
 *  · 200 `{ contactFolderCopy }` — 올리기 · [DATA에 저장]과 **같은 모양**이라 화면이
 *    같은 읽개를 쓴다(components/repair-cases/files/contact-folder-copy-notice.ts).
 *  · 실패 `{ error, code }` — 400 · 401 · 403 · 404 · 409 · 413 · 500.
 *    🔴 어느 쪽에도 절대 경로 · 루트 · 연락서 폴더 이름이 들어가지 않는다.
 * ============================================================================
 */

// 파일을 다루므로 Node 런타임이 필요하다.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type FailureCode =
  | "UNTRUSTED_ORIGIN"
  | "DATABASE_MODE_REQUIRED"
  | "UNAUTHENTICATED"
  | "ACCOUNT_NOT_APPROVED"
  | "FORBIDDEN"
  | "SHARE_FOLDER_DISABLED"
  | "NOT_FOUND"
  /** 🔴 가리킨 자리가 규칙 밖이다 — 디스크를 보기 전에 끝난다. */
  | "INVALID_PATH"
  /** 🔴 고를 수 없는 폴더를 보냈다 — 화면에 없는 값이다(역시 디스크를 보기 전이다). */
  | "INVALID_CATEGORY"
  /** 🔴 고를 수 없는 **자리**를 보냈다 — `..` · 세 겹째 · 감추는 이름(2026-12-10). */
  | "INVALID_PLACE"
  /** 🔴 쓸 수 없는 파일 이름을 적었다 — 경로 글자 · 제어문자 · 목록이 감추는 이름이다. */
  | "INVALID_FILE_NAME"
  /** 그 자리에 아무것도 없다(바로가기도 여기로 모인다). */
  | "SOURCE_NOT_FOUND"
  /** 폴더를 가리킨 줄이다 — 폴더째 가져오지 않는다. */
  | "NOT_A_FILE"
  | "EXECUTABLE_FILE"
  | "TOO_LARGE"
  | "AUDIT_FAILED";

/**
 * 공유폴더에 꽂은 결과 — 🔴 **응답에 절대 경로 · 루트 · 연락서 폴더 이름을 담는 칸이
 * 없다.** 모양은 올리기 · [DATA에 저장] 통로의 `contactFolderCopy` 와 **같다**(화면이
 * 같은 읽개를 쓴다).
 */
type ContactFolderCopyNote =
  /**
   * 🔴 `uploadFolderBlockedByFile` 은 **둘째 겹을 고른 길에서만** 붙는다(2026-12-10 —
   * 탐색기형 창이 두 겹까지 고른다). 한 겹뿐인 길에는 칸이 아예 없고, 화면 읽개도
   * 「참일 때만」 읽는다(components/…/contact-folder-copy-notice.ts).
   */
  | {
      status: "copied";
      fileName: string;
      categoryFolderBlockedByFile: boolean;
      uploadFolderBlockedByFile?: boolean;
    }
  | {
      status: "unchanged";
      fileName: string;
      categoryFolderBlockedByFile: boolean;
      uploadFolderBlockedByFile?: boolean;
    }
  /** 🔴 연락서 폴더가 아직 없다 — 만들지 않았다. */
  | { status: "no-folder" }
  /** 맞는 폴더가 여럿이라 어디에 넣을지 앱이 고르지 않았다. */
  | { status: "multiple" }
  | { status: "failed"; reason: string };

/** 거절 갈래 → HTTP 상태 · 코드. 🔴 사유 **글귀**로 갈라 보지 않는다(바뀌면 조용히 틀린다). */
const REJECTION_RESPONSE: Record<RepairDocsFileRejection, { status: number; code: FailureCode }> = {
  INVALID_PATH: { status: 400, code: "INVALID_PATH" },
  NOT_FOUND: { status: 404, code: "SOURCE_NOT_FOUND" },
  NOT_A_FILE: { status: 400, code: "NOT_A_FILE" },
  EXECUTABLE: { status: 400, code: "EXECUTABLE_FILE" },
  TOO_LARGE: { status: 413, code: "TOO_LARGE" },
};

function fail(status: number, code: FailureCode, message: string): NextResponse {
  // 🔴 실패 응답에 공유폴더 경로 · 루트를 싣지 않는다 — 이 서류함의 폴더 이름에는
  //    고객사명이 섞여 있다(이웃 통로들과 같은 규율).
  return NextResponse.json({ error: message, code }, { status });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  // ── 1) 출처 — 바꾸는 통로다 ──────────────────────────────────────────
  if (!isTrustedOrigin(request)) {
    return fail(403, "UNTRUSTED_ORIGIN", "요청 출처를 확인할 수 없습니다.");
  }

  // ── 2) 저장 모드 — 이웃한 수리 건 통로들과 같은 자리다 ───────────────
  if (getAuthSource() !== "database") {
    return fail(403, "DATABASE_MODE_REQUIRED", "데이터베이스 저장 모드가 아닙니다.");
  }

  // ── 3) 세션 · 살아 있는 계정 · 승인 ──────────────────────────────────
  const session = await readSession();
  if (!session) {
    return fail(401, "UNAUTHENTICATED", "로그인이 필요합니다.");
  }
  // 세션에 박힌 값이 아니라 살아 있는 계정을 다시 읽는다 — 정지 · 삭제 · 강등됐을 수 있다.
  const actingUser = await resolveActingUserForSession(session);
  if (!actingUser) {
    return fail(401, "UNAUTHENTICATED", "사용자 정보를 확인할 수 없습니다.");
  }
  if (actingUser.approvalStatus !== "APPROVED") {
    return fail(403, "ACCOUNT_NOT_APPROVED", "계정이 아직 승인되지 않았습니다.");
  }

  // ── 4) 권한 — 🔴 조회보다 앞이다. 이 탭이 쓰는 문 그대로(새 권한 없음) ──
  if (!(await hasPermission(actingUser, "repairCases.files", "WRITE"))) {
    return fail(403, "FORBIDDEN", "이 작업을 수행할 권한이 없습니다.");
  }

  // ── 5) 두 공유폴더 — 🔴 하나라도 비면 DB 도 디스크도 보지 않는다 ───────
  //    읽을 곳(수리 관련)과 쓸 곳(연락서 폴더)이 **둘 다** 있어야 성립하는 일이다.
  if (resolveRepairDocsArchiveRoot() === null || resolveContactFolderArchiveRoot() === null) {
    return fail(409, "SHARE_FOLDER_DISABLED", "이 환경에는 공유폴더가 설정되어 있지 않습니다.");
  }

  // ── 6) 수리 건 — 없다 · 휴지통 · id 모양이 아니다를 모두 404 로 모은다 ──
  const { id } = await context.params;
  const repairCase = await getRepairCaseContactFolderKeyById(id);
  if (!repairCase) {
    return fail(404, "NOT_FOUND", "해당 수리 건을 찾을 수 없습니다.");
  }

  // ── 7) 가리킨 자리 — 🔴 도우미 주소 · 목록 통로와 **같은 규칙**으로 본다 ──
  const sourcePath = request.nextUrl.searchParams.get("path") ?? "";
  if (checkQuoteFolderRelativePath(sourcePath) !== null) {
    return fail(400, "INVALID_PATH", "가리킨 자리가 올바르지 않습니다.");
  }

  // ── 8) 어느 폴더에 꽂을 것인가 — 🔴 통로가 **제 손으로** 목록을 본다 ────
  //    칸이 없으면 `공통` 이다(2026-10-08 부터의 동작 그대로). 목록 밖이면 400 —
  //    「모르면 공통」으로 삼키면 사람이 고른 적 없는 폴더에서 파일을 찾게 된다.
  const rawCategory = request.nextUrl.searchParams.get("category");
  const target = readContactFolderSaveTarget(rawCategory);
  if (target === null) {
    return fail(400, "INVALID_CATEGORY", "고를 수 없는 폴더입니다.");
  }

  // ── 8-2) 🔴 **탐색기형 창이 고른 자리** — `?place=` (2026-12-10) ─────────
  //    가리킨 **원본** 자리가 이미 `?path=` 를 쓰고 있으므로(위 7), 넣을 자리는 다른
  //    이름을 쓴다 — 두 경로가 한 칸 이름을 나눠 쓰면 어느 쪽인지 주소만 보고 알 수 없다.
  //
  //    🔴 **빈 글자는 연락서 폴더 바로 아래**이고 **칸이 아예 없는 것과 다르다**(없으면
  //    2026-10-08 부터의 `공통`). 그래서 `get()` 의 `null` 로 가른다.
  //    🔴 `?category=` 와 **함께 오면 400** — 같은 것을 두 가지로 말한 요청이다.
  const rawPlace = request.nextUrl.searchParams.get("place");
  if (rawPlace !== null && rawCategory !== null) {
    return fail(400, "INVALID_PLACE", "넣을 자리를 두 가지로 보냈습니다.");
  }
  const place = rawPlace === null ? null : readContactFolderPlace(rawPlace);
  if (rawPlace !== null && place === null) {
    return fail(400, "INVALID_PLACE", "고를 수 없는 자리입니다.");
  }

  // ── 9) 어떤 이름으로 꽂을 것인가 — 🔴 역시 디스크를 보기 전이다 ──────────
  //    칸이 없으면 **읽은 원본 이름 그대로**다(2026-10-08 부터의 동작). 쓸 수 없는
  //    글자를 적었으면 400 이고, 🔴 사람에게 보일 까닭은 domain 이 적어 준 **그대로**
  //    나간다 — 창이 같은 함수로 같은 글귀를 보여 주므로 둘이 갈라지지 않는다.
  const requestedFileName = request.nextUrl.searchParams.get("name");
  const fileNameReason = checkContactFolderSaveFileName(requestedFileName);
  if (fileNameReason !== null) {
    return fail(400, "INVALID_FILE_NAME", fileNameReason);
  }

  // ── 10) 바이트를 읽는다 — 🔴 상한 · 실행 파일 · 걷기는 저장소 모듈이 쥔다 ──
  const read = await readRepairDocsFile({ relativePath: sourcePath });
  if (read.status === "rejected") {
    const mapped = REJECTION_RESPONSE[read.rejection];
    // 사유는 읽는 모듈이 정한 **경로 없는** 문장 그대로다 — 여기서 짓지 않는다.
    return fail(mapped.status, mapped.code, read.reason);
  }
  if (read.status === "disabled") {
    // 위 5) 에서 루트를 먼저 보았으므로 닿지 않는다. 상태가 하나 늘면 컴파일러가 짚게 둔다.
    return fail(409, "SHARE_FOLDER_DISABLED", "이 환경에는 공유폴더가 설정되어 있지 않습니다.");
  }
  if (read.status === "failed") {
    // 🔴 느림 · 연결 끊김 같은 **지나가는 일**이다. 꽂기 실패와 같은 모양으로 답해
    //    화면이 그 한 줄을 그대로 보여 주고 사람이 다시 눌러 볼 수 있게 한다.
    return NextResponse.json({ contactFolderCopy: { status: "failed", reason: read.reason } }, { status: 200 });
  }

  // ── 11) 꽂는다 — 🔴 **고른 자리에**. 연락서 폴더는 만들지 않는다(없으면 no-folder) ──
  //    🔴 두 길에 **같은 재료**를 넘긴다 — 다른 것은 분류 하나뿐이다. 바이트를 두 번 적지
  //    않는 것도 같은 까닭이다(바이트가 가는 자리가 늘면 원본 시험이 걸린다).
  //    🔴 이름은 **적었으면 그것, 안 적었으면 읽은 원본**이다. 어느 쪽이든 여기서 다듬지
  //    않는다 — 다듬기는 꽂는 함수 안의 한 자리에서만 일어난다.
  const copyInput = {
    intakeNumber: repairCase.intakeNumber,
    originalFileName: contactFolderSaveFileName(requestedFileName, read.fileName),
    bytes: read.bytes,
  };
  const result: ContactFolderCopy =
    place !== null
      ? // 🔴 탐색기형 창이 고른 자리 — 두 겹까지다. 울타리는 저장 모듈이 제 손으로 다시 본다.
        await copyIntoContactFolderPlace({ ...copyInput, placeSegments: place })
      : target.kind === "category"
        ? await copyIntoContactFolder({ ...copyInput, category: target.category })
        : await copyIntoContactFolderCommonFolder(copyInput);

  // ── 12) 감사 — 🔴 **이번에 새로 꽂았을 때만**(이웃 둘과 같은 규율) ──────
  if (result.status === "copied") {
    try {
      await recordContactFolderShareDocSaved({
        actorUserId: actingUser.id,
        repairCaseId: repairCase.id,
        sourceRelativePath: sourcePath,
        fileName: result.fileName,
        fileSize: read.bytes.byteLength,
      });
    } catch (error) {
      // 🔴 오류 message 를 싣지 않는다 — 전체 경로가 들어 있다.
      console.error("[share-doc-contact-folder-save] 감사 기록을 남기지 못했다", {
        repairCaseId: repairCase.id,
        name: error instanceof Error ? error.name : typeof error,
      });
      return fail(500, "AUDIT_FAILED", "공유폴더에는 넣었지만 기록을 남기지 못했습니다. 관리자에게 알려 주세요.");
    }
  }

  return NextResponse.json({ contactFolderCopy: toNote(result) }, { status: 200 });
}

/**
 * 저장 모듈의 결과를 **응답에 실어도 되는 모양**으로 줄인다(경로 · 폴더 이름을 뺀다).
 * 🔴 두 길(`공통` · 분류 폴더)이 **같은 모양**으로 답하므로 줄이는 자리도 하나다.
 */
function toNote(result: ContactFolderCopy): ContactFolderCopyNote {
  if (result.status === "copied" || result.status === "unchanged") {
    return {
      status: result.status,
      fileName: result.fileName,
      // 🔴 꽂으려던 하위 폴더 자리를 같은 이름의 **파일**이 막아 폴더 바로 아래로 비켜 갔는가.
      categoryFolderBlockedByFile: result.categoryFolderBlockedByFile,
      // 🔴 **둘째 겹을 고른 길에서만** 칸이 붙는다(2026-12-10) — 한 겹짜리 길의 응답이
      //    한 글자도 달라지지 않아야 한다.
      ...(result.uploadFolderBlockedByFile === undefined
        ? {}
        : { uploadFolderBlockedByFile: result.uploadFolderBlockedByFile }),
    };
  }
  if (result.status === "no-folder") return { status: "no-folder" };
  if (result.status === "multiple") return { status: "multiple" };
  if (result.status === "disabled") {
    // 위에서 루트를 먼저 보았으므로 닿지 않는다. 상태가 하나 늘면 컴파일러가 짚게 둔다.
    return { status: "failed", reason: "공유폴더가 설정되어 있지 않습니다." };
  }
  return { status: "failed", reason: result.reason };
}
