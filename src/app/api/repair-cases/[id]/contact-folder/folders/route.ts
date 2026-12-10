import { NextResponse, type NextRequest } from "next/server";

import { resolveActingUserForSession } from "@/lib/auth/acting-user";
import { hasPermission } from "@/lib/auth/permission-resolver";
import { isTrustedOrigin } from "@/lib/auth/request-guards";
import { readSession } from "@/lib/auth/session";
import { getAuthSource } from "@/lib/config/auth-source";
import { recordContactFolderSubfolderCreated } from "@/lib/db/mutations/contact-folders";
import { getRepairCaseContactFolderKeyById } from "@/lib/db/queries/repair-cases";
import {
  CONTACT_FOLDER_NEW_FOLDER_TOO_DEEP_REASON,
  CONTACT_FOLDER_PLACE_MAX_DEPTH,
  checkContactFolderNewFolderName,
  contactFolderPlaceToQuery,
  readContactFolderPlace,
} from "@/lib/domain/contact-folder-place";
import {
  createContactFolderSubfolder,
  resolveContactFolderArchiveRoot,
} from "@/lib/storage/contact-folder-archive";

/**
 * ============================================================================
 * POST /api/repair-cases/{id}/contact-folder/folders — **[새 폴더]** (2026-12-10)
 * ============================================================================
 * [연락서에 저장]의 고르기 창이 탐색기 모양이 되면서 쓰는 분이 바란 일이다:
 *
 *   「[공유 폴더]모양으로 해서 **폴더를 만들기도 하고, 폴더 속에 폴더를 만들 수도
 *     있도록** 해줘.」
 *
 * ── 🔴 이 저장소가 **임의 이름 · 임의 자리**로 폴더를 만드는 첫 길이다 ──
 * 2026-12-10 아침까지 앱이 공유폴더에 만든 폴더는 **전부 이름이 정해진 것**이었다 —
 * 연락서 폴더(인수번호로 짓는다) · `DATA` · `공통` · 분류 이름표. 「사람이 적은 이름으로
 * 아무 데나」는 **새 공격면**이므로 울타리를 통로와 저장 모듈 **양쪽에** 둔다. 통로가
 * 보는 것은 넷이고, **같은 넷을 저장 모듈이 제 손으로 다시 본다**
 * (storage/contact-folder-archive.ts 의 createContactFolderSubfolder 머리말):
 *
 *  ① 🔴 **경로 탈출** — `?place=` 는 목록 통로가 쓰는 **그 함수**로 읽는다
 *     (domain/contact-folder-place.ts → checkQuoteFolderRelativePath). `..` · `.` ·
 *     절대 경로 · 드라이브 문자 · UNC · 제어문자 · Windows 금지 글자 · 빈 마디 · 끝이
 *     점 · 공백인 마디가 **디스크를 보기 전에** 400 이 된다.
 *     🔴 **`assertInsideShareFolderRoot` 로는 모자란다** — 그 함수가 보는 것은 「공유폴더
 *     **루트** 안인가」이고, `…/../D260911 …` 은 루트 안이면서 **남의 수리 건 폴더**다.
 *  ② 🔴 **이름** — 거절형 검사자 하나다(checkContactFolderNewFolderName — 길이 20 ·
 *     경로 글자 · 금지 글자 · **목록이 감추는 이름**). 🔴 바꿔서 만들지 않는다: 사람이
 *     적은 이름과 디스크에 선 이름이 달라지면 안 된다. 까닭 글귀는 domain 이 적어 준
 *     **그대로** 나간다 — 창이 같은 함수로 같은 글귀를 보여 주므로 둘이 갈라지지 않는다.
 *  ③ 🔴 **깊이 두 겹** — 서버가 **값으로** 막는다. 화면만 막으면 주소로 뚫린다.
 *  ④ 🔴 **권한** — `repairCases.files` **WRITE**. 새 권한을 만들지 않았다: 이웃한
 *     [폴더 만들고 열기](../route.ts 의 POST)가 쓰는 그 문이고, 이 길도 **사람의 서류함에
 *     폴더를 하나 늘리는** 일이다.
 *
 * ── 🔴 출하 완료 잠금을 **걸지 않는다**(알고 고른 것) ───────────────────
 * 이웃 [폴더 만들고 열기]는 출하 완료로 잠긴 건에서 409 로 막는다. 여기서는 막지 않는다 —
 * 🔴 **이 폴더는 이미 다른 길로 생기고 있기** 때문이다: [연락서에 저장]으로 파일을 꽂으면
 * 저장 모듈이 그 자리의 하위 폴더를 **그때 만들고**(copyInto → openSubfolder), 그 저장
 * 길은 2026-10-28 사용자 결정으로 **잠금에서 풀려 있다.** 만들기만 막으면 같은 창에서
 * [새 폴더]는 거절당하는데 [이 위치에 저장]은 되는 반쪽 화면이 된다. 🔴 이웃 통로가 막는
 * 것은 **공유폴더 맨 위의 연락서 폴더**이고(거기서 폴더가 늘면 한 수리 건의 서류가 둘로
 * 갈린다), 이 길은 **이미 있는 그 건의 폴더 안**이라 성질이 다르다.
 *
 * ── 🔴 이미 있으면 오류가 아니다 ────────────────────────────────────────
 * `found` 로 끝난다(makeOneFolder 의 EEXIST 처리). 둘이 같은 이름을 동시에 만들었거나
 * 사람이 탐색기에서 먼저 만들어 둔 경우다 — 폴더는 파일과 달라 **겹쳐도 해롭지 않다.**
 * 🔴 같은 이름의 **파일**이 자리를 막고 있으면 만들지 않고 사유를 돌려준다. **그 파일을
 * 지우지도 옮기지도 않는다.**
 *
 * ── 🔴 지우지 않는다 · 이름을 바꾸지 않는다 ─────────────────────────────
 * 이 파일에 `unlink` · `rm` · `rmdir` · `rename` 이 한 글자도 없고 DELETE · PUT · PATCH 도
 * 없다. 늘어난 능력은 **「만든다」 하나뿐**이고, 그 사실을 route-source.test.ts 가 원본을
 * 글자로 읽어 못 박는다.
 *
 * ── 🔴 절대 경로를 싣지 않는다 ─────────────────────────────────────────
 * 응답 타입에 그 칸이 아예 없다. 나가는 것은 **연락서 폴더 안에서의 자리**와 경로 없는
 * 짧은 사유뿐이고, 연락서 폴더 이름(고객사 · 모델 · S/N 이 들어 있다)도 루트도 없다.
 *
 * ── 감사 ────────────────────────────────────────────────────────────────
 * 🔴 **이번에 만들었을 때만** 한 줄 남긴다(CREATE · repair_case_contact_folder).
 * 무엇을 적고 **무엇을 일부러 안 적는지**는 db/mutations/contact-folders.ts 의
 * recordContactFolderSubfolderCreated 머리말에 있다(요약: 연락서 폴더 이름은 안 적는다).
 * 스키마 변경 0 — 기존 enum 값과 기존 대상 이름을 쓴다.
 *
 * ── 응답 ────────────────────────────────────────────────────────────────
 *  · 200 `{ status: "created" | "found", folderName, placePath }`
 *  · 200 `{ status: "no-folder" }` · `{ status: "multiple", folderNames }`
 *  · 200 `{ status: "disabled" }` · `{ status: "failed", reason }`
 *  · 실패 `{ error, code }` — 400 · 401 · 403 · 404 · 500.
 * ============================================================================
 */

// 파일시스템을 다루므로 Node 런타임이 필요하다.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type FailureCode =
  | "UNTRUSTED_ORIGIN"
  | "DATABASE_MODE_REQUIRED"
  | "UNAUTHENTICATED"
  | "ACCOUNT_NOT_APPROVED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  /** 🔴 만들 자리가 규칙 밖이다 — 디스크를 보기 전에 끝난다(`..` · 세 겹째가 여기다). */
  | "INVALID_PLACE"
  /** 🔴 쓸 수 없는 폴더 이름을 적었다 — 길이 · 경로 글자 · 금지 글자 · 감추는 이름. */
  | "INVALID_FOLDER_NAME"
  /** 폴더는 만들었는데 감사 기록을 남기지 못했다 — 사람이 알아야 한다. */
  | "AUDIT_FAILED";

type ContactFolderSubfolderResponse =
  /** 🔴 **연락서 폴더 이름을 담는 칸이 타입 수준에 없다** — 자리는 그 안에서의 경로뿐이다. */
  | { status: "created" | "found"; folderName: string; placePath: string }
  | { status: "no-folder" }
  | { status: "multiple"; folderNames: string[] }
  | { status: "disabled" }
  | { status: "failed"; reason: string };

function fail(status: number, code: FailureCode, message: string): NextResponse {
  // 🔴 실패 응답에 공유폴더 경로 · 루트를 싣지 않는다(이웃 통로들과 같은 규율).
  return NextResponse.json({ error: message, code }, { status });
}

function respond(body: ContactFolderSubfolderResponse): NextResponse {
  return NextResponse.json(body, { status: 200, headers: { "Cache-Control": "no-store" } });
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

  // ── 5) 수리 건 — 없다 · 휴지통 · id 모양이 아니다를 모두 404 로 모은다 ──
  const { id } = await context.params;
  const repairCase = await getRepairCaseContactFolderKeyById(id);
  if (!repairCase) {
    return fail(404, "NOT_FOUND", "해당 수리 건을 찾을 수 없습니다.");
  }

  // ── 6) 🔴 만들 자리 — **디스크를 보기 전**이다(울타리 ① ③) ─────────────
  //    칸이 없으면 **연락서 폴더 바로 아래**다. `..` · 구분자 · 감추는 이름 · 세 겹째가
  //    여기서 끝난다. 🔴 「모르면 맨 위」로 삼키지 않는다 — 삼키면 틀린 값을 보낸 쪽이
  //    그 사실을 영영 모르고, 사람은 만든 적 없는 자리에서 폴더를 찾는다.
  const parentSegments = readContactFolderPlace(request.nextUrl.searchParams.get("place") ?? "");
  if (parentSegments === null) {
    return fail(400, "INVALID_PLACE", "폴더를 만들 자리가 올바르지 않습니다.");
  }
  // 🔴 **만들고 나면 한 겹 더 깊어진다** — 그래서 부모가 상한에 닿아 있으면 거절이다.
  if (parentSegments.length + 1 > CONTACT_FOLDER_PLACE_MAX_DEPTH) {
    return fail(400, "INVALID_PLACE", CONTACT_FOLDER_NEW_FOLDER_TOO_DEEP_REASON);
  }

  // ── 7) 🔴 폴더 이름 — 역시 디스크를 보기 전이다(울타리 ②) ───────────────
  //    🔴 까닭은 domain 이 적어 준 **그대로** 나간다(창이 같은 함수로 같은 글귀를 쓴다).
  const requestedName = request.nextUrl.searchParams.get("name");
  const nameReason = checkContactFolderNewFolderName(requestedName);
  if (nameReason !== null) {
    return fail(400, "INVALID_FOLDER_NAME", nameReason);
  }

  // ── 8) 공유폴더 루트 — 이 값은 만들기에만 쓰고 응답에 싣지 않는다 ───────
  const archiveRoot = resolveContactFolderArchiveRoot();
  if (archiveRoot === null) {
    return respond({ status: "disabled" });
  }

  // ── 9) 만든다 — 🔴 연락서 폴더 자체는 만들지 않는다(없으면 no-folder) ────
  //    저장 모듈이 **같은 울타리를 제 손으로 다시** 본다(통로가 하나가 아니고 늘 수 있다).
  const result = await createContactFolderSubfolder({
    root: archiveRoot,
    intakeNumber: repairCase.intakeNumber,
    parentSegments,
    folderName: requestedName ?? "",
  });

  if (result.status === "created") {
    // 🔴 **이번에 새로 만들었을 때만** 기록한다. 이미 있었으면(`found`) 공유폴더에 새로
    //    생긴 것이 없다 — 이웃 기록 셋과 같은 규율이다.
    const placePath = contactFolderPlaceToQuery([...parentSegments, result.folderName]);
    try {
      await recordContactFolderSubfolderCreated({
        actorUserId: actingUser.id,
        repairCaseId: id,
        // 🔴 연락서 폴더 **안에서의** 자리만 적는다 — 폴더 이름에는 고객 정보가 있다.
        placePath,
      });
    } catch (error) {
      // 🔴 오류 message 를 싣지 않는다 — 전체 경로가 들어 있다.
      console.error("[contact-folder-subfolder] 감사 기록을 남기지 못했다", {
        repairCaseId: id,
        name: error instanceof Error ? error.name : typeof error,
      });
      return fail(500, "AUDIT_FAILED", "폴더는 만들었지만 기록을 남기지 못했습니다. 관리자에게 알려 주세요.");
    }
    return respond({ status: "created", folderName: result.folderName, placePath });
  }

  if (result.status === "found") {
    return respond({
      status: "found",
      folderName: result.folderName,
      placePath: contactFolderPlaceToQuery([...parentSegments, result.folderName]),
    });
  }
  if (result.status === "no-folder") return respond({ status: "no-folder" });
  if (result.status === "multiple") return respond({ status: "multiple", folderNames: result.folderNames });
  if (result.status === "disabled") {
    // 위 8) 에서 루트를 먼저 보았으므로 닿지 않는다. 상태가 하나 늘면 컴파일러가 짚게 둔다.
    return respond({ status: "disabled" });
  }
  return respond({ status: "failed", reason: result.reason });
}
