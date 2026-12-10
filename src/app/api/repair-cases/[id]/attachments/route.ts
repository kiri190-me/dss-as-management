import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { resolveActingUserForSession } from "@/lib/auth/acting-user";
import { hasPermission } from "@/lib/auth/permission-resolver";
import { isTrustedOrigin } from "@/lib/auth/request-guards";
import { readSession } from "@/lib/auth/session";
import {
  MAX_ATTACHMENT_SIZE_BYTES,
  canonicalMimeTypeForExtension,
  isAllowedExtension,
  isCategoryOpenToAnyExtension,
  isExtensionAllowedForCategory,
  isUploadContentCompatible,
  normalizeFileExtension,
} from "@/lib/domain/attachment-allowlist";
import {
  attachmentCategoryLabels,
  isAttachmentCategory,
  isAttachmentCategoryAllowedForOwner,
} from "@/lib/domain/attachment-category";
import { buildAttachmentStoredPath } from "@/lib/domain/attachment-path";
import { createAttachmentRecord } from "@/lib/db/mutations/attachments";
import { getAttachmentUploadTarget } from "@/lib/db/queries/attachments";
import { getAttachmentStorage } from "@/lib/storage/local-fs-adapter";
import { AttachmentTooLargeError } from "@/lib/storage/storage-adapter";

/**
 * ============================================================================
 * POST /api/repair-cases/{id}/attachments — 파일이 실제로 들어오는 통로
 * ============================================================================
 * 서버 액션이 아니라 Route Handler다. 이유는 두 가지다.
 *  1. 서버 액션은 본문을 통째로 메모리에 올린다. 20MB 파일 몇 개가 동시에
 *     올라오는 순간 그대로 프로세스에 부담이 되고, 상한을 올리는 날 사고가 된다.
 *     여기서는 `request.body`를 스트림 그대로 저장소에 흘려보낸다.
 *  2. 3단계의 다운로드도 어차피 이 통로가 필요하다.
 *
 * ── multipart/form-data를 쓰지 않는다 ────────────────────────────────────
 * `request.formData()`는 파일 전체를 메모리에 담고 나서야 돌려준다 — 위 1번을
 * 정면으로 어긴다. 그래서 **본문은 파일 바이트 그 자체**이고, 메타데이터
 * (분류·원본 파일명·설명)는 쿼리 문자열로 받는다. 클라이언트는
 * `fetch(url, { method: "POST", body: file })` 한 줄이면 된다.
 *
 * ── 순서가 이 파일의 핵심이다 ────────────────────────────────────────────
 *  1) 본문을 **받기 전에** 세션·권한·접수 건 존재를 확인한다. 막히면 한
 *     바이트도 받지 않는다. (2026-10-28 전에는 여기에 출하 잠금도 있었다 —
 *     아래 「잠긴 건에도 올린다」 절.)
 *  2) 임시 파일로 흘려보내며 크기·SHA-256을 동시에 계산한다. 20MB를 넘으면
 *     그 자리에서 끊고 임시 파일을 버린다.
 *  3) 확장자 허용목록 + 실제 앞머리 바이트 대조. 브라우저가 보낸 MIME은 믿지
 *     않는다.
 *  4) 임시 파일을 최종 자리로 **이동(commit)**.
 *  5) **그 다음에** 한 트랜잭션 안에서 attachments 행 + audit_logs(FILE_UPLOAD).
 *
 * ⚠️ **4번과 5번을 뒤집지 않는다.** 파일 이동이 먼저, DB가 나중이다. 반대로
 * 하면 DB에는 있는데 디스크에 없는 파일이 생기고, 그건 화면에서 눌러도 아무것도
 * 나오지 않는 **깨진 기록**이다. 지금 순서에서 최악의 경우는 주인 없는 파일이
 * 하나 남는 것인데, 그건 나중에 훑어서 치울 수 있는 문제다. 되돌릴 수 없는
 * 고장과 치울 수 있는 찌꺼기 중에서 후자를 고른 것이다.
 *
 * ── 잠긴 건에도 올린다 (2026-10-28 사용자 결정) ───────────────────────────
 * 2026-10-28 전까지 위 1) 에는 관문이 하나 더 있었다. 지운 글자 그대로다:
 *
 *     if (target.isLocked) {
 *       return fail(409, "CASE_LOCKED", "출하 완료로 잠긴 접수 건에는 파일을 올릴 수 없습니다.");
 *     }
 *
 * 왜 두었는지는 첨부 휴지통 쪽 머리말(mutations/attachment-trash.ts)이 이렇게 적고
 * 있었다 — 「잠금의 뜻이 "이 건의 자료 구성은 확정됐다"인데 첨부만 뺄 수 있으면 그
 * 뜻이 반만 지켜진다.」
 *
 * 사용자가 그것을 뒤집었다: **출하가 끝난 건에도 [파일관리] 탭에서 파일을 올릴 수
 * 있어야 한다.** 같은 날 함께 푼 것이 둘 더 있다 — 휴지통행과 되살리기
 * (attachment-trash.ts). 셋을 한꺼번에 푼 까닭은 하나다: 올리기만 풀면 **잘못 올린
 * 파일을 치울 길이 없다.**
 *
 * 🔴 위 걱정(「반만 지켜진다」)은 **이미 현실이었다.** 영구 삭제
 * (mutations/attachment-purge.ts)와 내려받기(queries/attachment-download.ts)에는 처음부터
 * 이 검사가 없다 — 잠긴 건의 첨부를 디스크에서 영영 지우는 일이 그동안 그냥 통과하고
 * 있었다. 셋을 푸는 쪽이 오히려 앞뒤가 맞는다.
 *
 * 🔴 **잃는 것**: 출하가 끝난 뒤에도 첨부 구성이 바뀐다. 「이 건의 자료 구성은
 * 확정됐다」는 뜻이 그만큼 약해지고, 남는 것은 **누가 언제 무엇을 했는가**뿐이다
 * (FILE_UPLOAD · FILE_DELETE · RESTORE 감사 세 줄).
 *
 * 🔴 **푼 것은 잠금 하나뿐이다.** 나머지 관문은 한 글자도 바뀌지 않았다 — 신뢰 출처 ·
 * 세션 · 살아 있는 계정 · 승인 상태 · 권한(repairCases.files WRITE) · 건 존재(휴지통이면
 * 404) · 분류 · 확장자 · 내용 대조 · 20MB.
 *
 * 🔴 **넷째가 같은 날 뒤따랐다 — 사진 회전 저장.** 위 셋을 푼 뒤 같은 [파일관리] 탭에서
 * **같은 사진을 올릴 수도 지울 수도 있는데 돌려서 저장만 안 되는** 모양이 남았고,
 * 사용자가 「같은 탭인데 하나만 막히면 이상하다」로 그것도 풀었다. 🔴 그쪽은 **원본을
 * 덮어쓰고 되돌릴 수 없다** — 잃는 것이 이 셋보다 크고, 사용자가 그 점을 알고 골랐다
 * (api/attachments/[id]/rotation/route.ts · mutations/attachment-rotation.ts 머리말).
 *
 * 🔴 **잠금 자체는 그대로 선다** — workflow-transitions.ts 의 SHIPMENT_COMPLETED 전이가
 * 지금도 repair_cases.is_locked 를 true 로 세운다. 첨부 쪽이 그 값을 안 볼 뿐이다.
 * 그래서 「출하 잠금은 이제 다 풀렸다」로 읽으면 틀린다. **2026-10-28 에 직접 세어 본
 * 살아 있는 잠금이 다섯**이다(그날 저녁 기준 — 회전이 빠진 뒤의 수다):
 *   · 워크플로 전이       mutations/workflow-transitions.ts
 *   · 수동 단계 세우기     mutations/case-workflow-steps.ts
 *   · 결재 요청            mutations/repair-case-approvals.ts
 *   · 사용 부품            auth/repair-case-used-parts-authorization.ts (가져온 건만 예외)
 *   · 연락서 폴더 만들기   api/repair-cases/[id]/contact-folder/route.ts — 🔴 **이것만
 *                          남았다.** 파일을 다루는 일이 아니라 **사람의 서류함에 폴더를
 *                          만드는** 일이라 이번 결정에 들어가지 않았다
 * 이미 무력화된 것(인자는 그대로 받되 늘 false 를 돌려준다): auth/repair-case-edit-
 * authorization.ts 의 isBlockedByShipmentLock · auth/procedure-case-execution-
 * authorization.ts 의 isBlockedByCaseLock.
 *
 * ── 6) 공유폴더 자동 사본은 **없어졌다** (2026-12-10 사용자 요청) ─────────
 * 2026-10-05(연락서 조각 6)부터 2026-12-10 까지, 이 통로에는 **6단계**가 있었다 —
 * DB 기록이 끝난 **직후 같은 요청 안에서** 그 건의 연락서 폴더(사내 공유폴더)에 사람이
 * 읽는 이름으로 사본을 하나 더 꽂았다. 🔴 **그 자동 복사를 통째로 걷어냈다.** 쓰는 분의
 * 말 그대로다 — 「[파일 올리기]로 올린 파일들이 바로 공유폴더에 저장되지 않도록 해줘.」
 *
 * 🔴 **설정으로 끈 것이 아니다.** 부르는 자리와 그 자리만 거들던 것들을 함께 걷어냈다:
 *   · `copyToContactFolder` 함수 · 응답의 `contactFolderCopy` 칸 ·
 *     `ContactFolderCopyNote` / `…PlaceNote` 두 타입
 *   · 「폴더 이름 (선택)」을 받던 `?folder=` · 실패 코드 `INVALID_UPLOAD_FOLDER` ·
 *     그 검사자 한 벌(domain/contact-folder-upload-folder-name.ts — 파일째 없앴다)
 * 🔴 **그 칸이 함께 죽은 까닭**: 그 칸이 정하던 것은 **이 자동 복사가 어느 하위 폴더로
 * 갈지**뿐이었다. 복사가 없어지면 적어도 아무 일이 일어나지 않는 칸이 되고, 효과 없는
 * 칸이 화면에 서 있으면 적은 사람이 속는다(쓰는 분이 같은 날 그 칸도 없애 달라고 했다).
 *
 * 🔴 **잃는 것 — 「올리면 바로 탐색기에 보인다」가 없어졌다.** 공유폴더를 직접 여는
 * 사람에게는 **사람이 저장 단추를 누르기 전까지** 그 파일이 없다. 목록에서 「이 첨부가
 * 공유폴더에 있는가」를 아는 길은 애초에 없다 — DB 에 「어느 파일이 어느 첨부의
 * 사본인가」를 적지 않기로 한 결정(조각 6)이 그대로이기 때문이다. 그래서 화면은 표시가
 * 아니라 **[파일 올리기] 칸 아래의 한 줄 안내**로 그 사실을 알린다(FilesScreen.tsx).
 *
 * 🔴 **공유폴더로 가는 길 자체는 살아 있다** — 저장된 파일 줄의 [DATA에 저장]
 * (api/attachments/[id]/contact-folder) · 가리킨 서류의 [연락서 폴더에 저장]
 * (api/repair-cases/[id]/share-docs/contact-folder) · 연락서 서식(service-report) 이다.
 * 꽂는 셈(storage/contact-folder-archive.ts)도 한 글자도 안 건드렸다 — **이 통로가 더
 * 이상 부르지 않을 뿐**이고, 그 함수에는 지금도 다른 부르는 자리가 셋 있다.
 *
 * 🔴 **되살리려거든 그 자리가 어디였는지**: 5단계(createAttachmentRecord) 바로 뒤,
 * 201 응답 바로 앞이었다. 차례가 그랬던 까닭은 「DB 보다 뒤」여야 DB 기록이 실패했을 때
 * 사람의 서류함에 주인 없는 사본이 남지 않기 때문이고, 사본이 실패해도 201 이었던 까닭은
 * 시스템 창고에는 이미 들어갔기 때문이다. 🔴 되살리는 것은 **사용자 결정을 뒤집는 일**이다.
 * ============================================================================
 */

// 파일을 다루므로 Node 런타임이 필요하다(node:fs, node:crypto).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type FailureCode =
  | "UNTRUSTED_ORIGIN"
  | "UNAUTHENTICATED"
  | "ACCOUNT_NOT_APPROVED"
  | "FORBIDDEN"
  | "CASE_NOT_FOUND"
  // 🔴 "CASE_LOCKED" 가 여기 없는 것은 빠뜨린 것이 아니다 — 2026-10-28 에 뺐다
  //    (머리말의 「잠긴 건에도 올린다」). 화면은 이 코드를 따로 다루지 않았다.
  | "INVALID_CATEGORY"
  | "CATEGORY_NOT_ALLOWED_FOR_OWNER"
  | "INVALID_FILE_NAME"
  // 🔴 "INVALID_UPLOAD_FOLDER" 가 여기 없는 것도 빠뜨린 것이 아니다 — 2026-12-10 에 뺐다
  //    (머리말의 6절). 「폴더 이름 (선택)」 칸이 공유폴더 자동 사본과 함께 없어졌고,
  //    화면은 이 코드를 따로 다루지 않았다(돌려준 까닭 글귀를 그대로 띄웠을 뿐이다).
  | "EXTENSION_NOT_ALLOWED"
  | "EXTENSION_NOT_ALLOWED_FOR_CATEGORY"
  | "EMPTY_BODY"
  | "FILE_TOO_LARGE"
  | "CONTENT_MISMATCH"
  | "STORAGE_FAILED"
  | "RECORD_FAILED";

function fail(status: number, code: FailureCode, message: string): NextResponse {
  // 무엇이 왜 막혔는지 사람이 읽을 수 있게 돌려준다. 다만 저장 루트나
  // 내부 경로는 절대 싣지 않는다 — 실패 응답이 디스크 구조를 알려 주는
  // 창구가 되면 안 된다.
  return NextResponse.json({ error: message, code }, { status });
}

const MAX_ORIGINAL_FILE_NAME_LENGTH = 255;
const MAX_DESCRIPTION_LENGTH = 500;

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  // ── 1) 본문을 받기 전에 끝내야 하는 확인들 ────────────────────────────
  if (!isTrustedOrigin(request)) {
    return fail(403, "UNTRUSTED_ORIGIN", "요청 출처를 확인할 수 없습니다.");
  }

  const session = await readSession();
  if (!session) {
    return fail(401, "UNAUTHENTICATED", "로그인이 필요합니다.");
  }

  const actingUser = await resolveActingUserForSession(session);
  if (!actingUser) {
    return fail(401, "UNAUTHENTICATED", "사용자 정보를 확인할 수 없습니다.");
  }
  if (actingUser.approvalStatus !== "APPROVED") {
    return fail(403, "ACCOUNT_NOT_APPROVED", "승인 대기 중인 계정은 파일을 올릴 수 없습니다.");
  }

  if (!(await hasPermission(actingUser, "repairCases.files", "WRITE"))) {
    return fail(403, "FORBIDDEN", "이 접수 건에 파일을 올릴 권한이 없습니다.");
  }

  const { id: repairCaseId } = await context.params;

  const target = await getAttachmentUploadTarget(repairCaseId);
  if (!target) {
    return fail(404, "CASE_NOT_FOUND", "해당 접수 건을 찾을 수 없습니다.");
  }
  // 🔴 조회는 출하 잠금 값을 그대로 돌려주지만 **여기서 보지 않는다**(2026-10-28
  //    사용자 결정 — 머리말의 「잠긴 건에도 올린다」). 그 값을 지금 쓰는 곳은 연락서
  //    폴더 만들기 통로 하나이고, 그래서 조회에서 칸을 빼지 않았다.

  // ── 메타데이터(쿼리 문자열) 검증 — 아직 본문은 건드리지 않았다 ────────
  const searchParams = request.nextUrl.searchParams;

  const category = (searchParams.get("category") ?? "").trim();
  if (!isAttachmentCategory(category)) {
    return fail(400, "INVALID_CATEGORY", "첨부 분류가 올바르지 않습니다.");
  }
  // 「스크린샷」은 어느 주인에게도 붙지 않는다(attachment-category.ts). 제품 모델 통로와
  // 같은 자리 · 같은 응답이다. 2026-12-10 부터는 **거둔 다섯**(견적서 · 오실로스코프
  // 데이터 · 로그 파일 · 펌웨어 · 회로도)도 여기서 걸린다 — 화면에서 내린 것만으로는
  // 모자라고(주소는 아무 웹페이지나 만든다), 그 다섯은 제품 모델 통로에서는 그대로
  // 지나간다(REPAIR_CASE_RETIRED_CATEGORIES).
  if (!isAttachmentCategoryAllowedForOwner(category, "REPAIR_CASE")) {
    return fail(
      400,
      "CATEGORY_NOT_ALLOWED_FOR_OWNER",
      `'${attachmentCategoryLabels[category]}' 분류는 접수 건 파일에 쓸 수 없습니다.`
    );
  }

  const originalFileName = (searchParams.get("fileName") ?? "").trim();
  if (originalFileName.length === 0 || originalFileName.length > MAX_ORIGINAL_FILE_NAME_LENGTH) {
    return fail(400, "INVALID_FILE_NAME", "파일 이름이 비어 있거나 너무 깁니다.");
  }

  // 🔴 여기에 2026-11-26~2026-12-10 사이에는 관문이 하나 더 있었다 — `?folder=` 로 받은
  //    「폴더 이름 (선택)」을 checkContactFolderUploadFolderName 으로 보고 쓸 수 없으면
  //    400 INVALID_UPLOAD_FOLDER 로 거절했다. 그 칸이 정하던 것은 **공유폴더 자동 사본이
  //    어느 하위 폴더로 갈지**뿐이라, 사본이 없어진 지금은 받을 값 자체가 없다(머리말 6절).
  //    🔴 **지금은 `?folder=` 가 와도 조용히 무시한다** — 예전 화면이 떠 있는 탭에서 온
  //    요청을 400 으로 거절하면 올리기가 통째로 막힌다. 파일은 그대로 저장되고, 달라지는
  //    것은 「공유폴더에 사본이 안 간다」 하나뿐이다.

  const extension = normalizeFileExtension(originalFileName);
  // 전체 허용목록(14종) 관문. 🔴 **형식을 가리지 않는 분류는 이 관문을 지나지
  // 않는다** — 그 판정은 바로 아래 isExtensionAllowedForCategory 하나가 한다
  // (attachment-allowlist.ts 의 ANY_EXTENSION_CATEGORIES).
  //
  // ⚠️ **접수 건에서 실제로 지나가는 분류가 있다** — 「점검표」(CHECKLIST)다
  // (2026-09-30 사용자 정정: 실제로 인쇄한 점검표를 기록으로 올리는 자리). 처음
  // 이 줄을 적을 때는 모델 전용 셋뿐이라 여기 닿을 수 없었지만 지금은 아니다.
  // 형식 규칙은 주인과 무관하게 분류가 정하므로, 모델에서 올리든 수리 건에서
  // 올리든 점검표가 받는 형식은 똑같다.
  if (!extension || (!isCategoryOpenToAnyExtension(category) && !isAllowedExtension(extension))) {
    return fail(415, "EXTENSION_NOT_ALLOWED", "허용되지 않는 파일 형식입니다.");
  }
  if (!isExtensionAllowedForCategory(extension, category)) {
    return fail(
      415,
      "EXTENSION_NOT_ALLOWED_FOR_CATEGORY",
      `'${category}' 분류에는 이 확장자(.${extension})를 올릴 수 없습니다.`
    );
  }

  const rawDescription = (searchParams.get("description") ?? "").trim();
  const description = rawDescription.length > 0 ? rawDescription.slice(0, MAX_DESCRIPTION_LENGTH) : null;

  // 브라우저가 알려 준 크기로 미리 자른다. 이 값은 믿을 수 없지만(진짜 판정은
  // 아래 writeTemp가 센 바이트로 한다) 맞을 때는 20MB를 받아 놓고 버리는 일을
  // 통째로 아낀다.
  const declaredLength = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_ATTACHMENT_SIZE_BYTES) {
    return fail(413, "FILE_TOO_LARGE", "파일이 20MB를 넘습니다.");
  }

  const body = request.body;
  if (!body) {
    return fail(400, "EMPTY_BODY", "올릴 파일이 없습니다.");
  }

  const storage = getAttachmentStorage();

  // ── 2) 임시 파일로 흘려보내며 크기·체크섬 계산 ────────────────────────
  let written;
  try {
    written = await storage.writeTemp(body, { maxBytes: MAX_ATTACHMENT_SIZE_BYTES });
  } catch (error) {
    if (error instanceof AttachmentTooLargeError) {
      // 임시 파일은 writeTemp가 던지기 전에 이미 지웠다.
      return fail(413, "FILE_TOO_LARGE", "파일이 20MB를 넘습니다.");
    }
    console.error("첨부 임시 저장 실패", error);
    return fail(500, "STORAGE_FAILED", "파일을 저장하는 중 문제가 발생했습니다.");
  }

  // ── 3) 확장자 ↔ 실제 내용 대조 ────────────────────────────────────────
  if (written.size === 0) {
    await storage.discard(written.tempPath);
    return fail(400, "EMPTY_BODY", "빈 파일은 올릴 수 없습니다.");
  }
  if (!isUploadContentCompatible(extension, category, written.header)) {
    await storage.discard(written.tempPath);
    return fail(
      415,
      "CONTENT_MISMATCH",
      `파일 내용이 확장자(.${extension})와 맞지 않습니다. 이름만 바꾼 파일은 올릴 수 없습니다.`
    );
  }

  const attachmentId = randomUUID().toLowerCase();
  const storedPath = buildAttachmentStoredPath({ repairCaseId, attachmentId, extension });

  // ── 4) 파일을 최종 자리로 옮긴다 (DB보다 먼저 — 파일 상단 ⚠️ 참조) ────
  try {
    await storage.commit(written.tempPath, storedPath);
  } catch (error) {
    await storage.discard(written.tempPath);
    console.error("첨부 파일 이동 실패", error);
    return fail(500, "STORAGE_FAILED", "파일을 저장하는 중 문제가 발생했습니다.");
  }

  // ── 5) 그 다음에 DB (행 + 감사 로그, 한 트랜잭션) ─────────────────────
  let created;
  try {
    created = await createAttachmentRecord({
      id: attachmentId,
      owner: { kind: "REPAIR_CASE", repairCaseId: target.id },
      category,
      originalFileName,
      storedPath,
      // 브라우저가 보낸 Content-Type이 아니라 확장자에서 서버가 고른 값이다.
      mimeType: canonicalMimeTypeForExtension(extension) ?? "application/octet-stream",
      fileSize: written.size,
      checksumSha256: written.sha256,
      description,
      uploadedBy: actingUser.id,
    });
  } catch (error) {
    // 기록을 만들지 못했으면 방금 놓은 파일은 주인이 없다. 치워 보되,
    // 실패해도 여기서 더 하지 않는다 — 주인 없는 파일은 나중에 훑어 치울 수
    // 있지만, 이 시점에 DB를 억지로 채우면 그게 깨진 기록이 된다.
    await storage.delete(storedPath).catch(() => undefined);
    console.error("첨부 기록 생성 실패", error);
    return fail(500, "RECORD_FAILED", "파일 기록을 저장하는 중 문제가 발생했습니다.");
  }

  // 🔴 **여기가 6단계가 서 있던 자리다**(2026-10-05 ~ 2026-12-10). DB 기록 바로 뒤 ·
  //    201 바로 앞에서 그 건의 연락서 폴더에 사본을 꽂았고, 2026-12-10 사용자 요청으로
  //    통째로 없앴다 — 까닭과 함께 죽은 것들은 이 파일 머리말의 6절에 있다.
  //    🔴 **이 통로가 공유폴더에 닿는 길은 이제 한 가닥도 없다.**

  return NextResponse.json(
    {
      id: created.id,
      repairCaseId: target.id,
      category,
      originalFileName,
      fileSize: written.size,
      checksumSha256: written.sha256,
      uploadedAt: created.uploadedAt,
      // 🔴 `contactFolderCopy` 칸은 2026-12-10 에 사라졌다(위 6단계와 함께). 화면 쪽
      //    읽개(components/…/contact-folder-copy-notice.ts 의 readContactFolderCopyNote)는
      //    모르는 모양을 null 로 읽으므로, 옛 화면이 떠 있어도 거짓말을 하지 않는다.
    },
    { status: 201 }
  );
}
