"use client";

import { contactFolderPlaceToQuery } from "@/lib/domain/contact-folder-place";

/**
 * ============================================================================
 * [새 폴더] — 연락서 폴더 안에 폴더 하나를 만들어 달라고 한 번 부른다 (2026-12-10)
 * ============================================================================
 * 탐색기형 고르기 창(ShareDocFolderPickerDialog)이 쓴다. 이웃 두 모듈
 * (contact-folder-data-save.ts · share-doc-contact-folder-save.ts)을 **본떴다**:
 *  · 🔴 **던지지 않는다** — 무슨 일이 나도 결과 하나로 끝난다(네트워크 끊김 · 서버 거절).
 *  · 🔴 **한 번에 폴더 하나.** 몰아 보내지 않는다.
 *  · fetch 를 바꿔 끼울 수 있다 — 네트워크 없이 값으로 시험한다.
 *
 * 🔴 **이 모듈은 아무것도 판정하지 않는다.** 이름이 쓸 수 있는지도 · 자리가 두 겹 안인지도
 * **창이 한 번, 통로가 제 손으로 한 번 더** 본다(domain/contact-folder-place.ts 의
 * checkContactFolderNewFolderName). 여기서 또 보면 규칙이 세 벌이 되어 갈라진다.
 *
 * 🔴 **이미 있으면 오류가 아니다** — 서버가 `found` 로 답한다(사람이 탐색기에서 먼저
 * 만들어 두었거나 둘이 같은 이름을 동시에 만든 경우다). 창은 둘을 **같게** 다룬다:
 * 어느 쪽이든 그 폴더로 들어간다.
 * ============================================================================
 */

/** 통로 주소. 🔴 자리는 `?place=`, 이름은 `&name=` — 통로가 읽는 두 칸 그대로다. */
export function contactFolderMakeFolderUrl(
  repairCaseId: string,
  parentSegments: readonly string[],
  folderName: string
): string {
  const url = `/api/repair-cases/${encodeURIComponent(repairCaseId)}/contact-folder/folders`;
  const params = new URLSearchParams();
  // 🔴 **빈 글자도 붙인다** — 통로에서 「칸이 없다」와 「맨 위」는 다른 뜻이다.
  params.set("place", contactFolderPlaceToQuery(parentSegments));
  params.set("name", folderName);
  return `${url}?${params.toString()}`;
}

/**
 * 서버의 답 — 🔴 **경로도 연락서 폴더 이름도 담는 칸이 없다.**
 *  · `made` — 만들었거나(created) 이미 있었다(found). 둘 다 **그 폴더로 들어가면 된다.**
 *  · `failed` — 사유 한 줄. 서버가 적어 준 글귀 그대로다(창이 지어내지 않는다).
 */
export type MakeContactFolderResult =
  | { status: "made"; folderName: string }
  | { status: "failed"; reason: string };

type MakeFolderResponse = {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
};

export type MakeContactFolderFetch = (
  url: string,
  init: { method: "POST" }
) => Promise<MakeFolderResponse>;

const NETWORK_FAILED_REASON = "서버에 닿지 못했습니다(네트워크 상태를 확인해 주세요)";
const UNREADABLE_RESPONSE_REASON = "서버 응답을 읽지 못했습니다";
/** 🔴 연락서 폴더가 아직 없다 — **앱은 그 폴더를 만들지 않는다**(사본 꽂기와 같은 말). */
export const MAKE_CONTACT_FOLDER_NO_FOLDER_REASON =
  "연락서 폴더가 아직 없습니다 — 「기본 정보」의 [폴더 만들고 열기]로 폴더를 먼저 만들어 주세요.";
export const MAKE_CONTACT_FOLDER_MULTIPLE_REASON =
  "연락서 폴더가 여럿이라 어디에 만들지 알 수 없습니다 — 공유폴더에서 하나로 정리해 주세요.";
export const MAKE_CONTACT_FOLDER_DISABLED_REASON = "이 환경에는 공유폴더가 설정되어 있지 않습니다.";

function rejectedReason(status: number): string {
  return `서버가 요청을 처리하지 못했습니다(HTTP ${status})`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 실패 응답 `{ error, code }` 의 문장 — 서버 문장 그대로다(경로가 없는 문장이다). */
async function failureReason(response: MakeFolderResponse): Promise<string> {
  const payload = await response.json().catch(() => null);
  const error = isRecord(payload) && typeof payload.error === "string" ? payload.error.trim() : "";
  return error !== "" ? error : rejectedReason(response.status);
}

/**
 * 서버의 200 본문을 읽는다. 🔴 **모르는 모양이면 실패로 친다** — 「만들었습니다」를
 * 지어내면 창이 없는 폴더로 들어간다.
 */
function readAnswer(payload: unknown): MakeContactFolderResult {
  if (!isRecord(payload)) return { status: "failed", reason: UNREADABLE_RESPONSE_REASON };
  const folderName = payload.folderName;
  if (
    (payload.status === "created" || payload.status === "found") &&
    typeof folderName === "string" &&
    folderName.length > 0
  ) {
    // 🔴 만든 것과 이미 있던 것을 **가르지 않는다** — 창이 할 일이 같다(그 폴더로 들어간다).
    return { status: "made", folderName };
  }
  if (payload.status === "no-folder") return { status: "failed", reason: MAKE_CONTACT_FOLDER_NO_FOLDER_REASON };
  if (payload.status === "multiple") return { status: "failed", reason: MAKE_CONTACT_FOLDER_MULTIPLE_REASON };
  if (payload.status === "disabled") return { status: "failed", reason: MAKE_CONTACT_FOLDER_DISABLED_REASON };
  if (payload.status === "failed" && typeof payload.reason === "string" && payload.reason.length > 0) {
    return { status: "failed", reason: payload.reason };
  }
  return { status: "failed", reason: UNREADABLE_RESPONSE_REASON };
}

/** 폴더 하나를 만들어 달라고 부른다. **던지지 않는다.** */
export async function makeContactFolder(
  request: { repairCaseId: string; parentSegments: readonly string[]; folderName: string },
  fetchImpl: MakeContactFolderFetch = (url, init) => fetch(url, init)
): Promise<MakeContactFolderResult> {
  let response: MakeFolderResponse;
  try {
    response = await fetchImpl(
      contactFolderMakeFolderUrl(request.repairCaseId, request.parentSegments, request.folderName),
      { method: "POST" }
    );
  } catch {
    return { status: "failed", reason: NETWORK_FAILED_REASON };
  }
  if (!response.ok) return { status: "failed", reason: await failureReason(response) };
  return readAnswer(await response.json().catch(() => null));
}
