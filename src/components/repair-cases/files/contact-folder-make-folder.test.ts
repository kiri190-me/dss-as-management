import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  MAKE_CONTACT_FOLDER_DISABLED_REASON,
  MAKE_CONTACT_FOLDER_MULTIPLE_REASON,
  MAKE_CONTACT_FOLDER_NO_FOLDER_REASON,
  contactFolderMakeFolderUrl,
  makeContactFolder,
} from "./contact-folder-make-folder";

/**
 * ============================================================================
 * [새 폴더] — 연락서 폴더 안에 폴더 하나를 만들어 달라고 한 번 부른다 (2026-12-10)
 * ============================================================================
 * 탐색기형 고르기 창이 쓰는 길이다. 못 박는 것:
 *  · 🔴 주소에 **자리와 이름 두 칸**이 실린다 — 🔴 자리가 **빈 글자라도 칸이 붙는다**
 *    (통로에서 「칸이 없다」와 「맨 위」는 다른 뜻이다).
 *  · 🔴 **요청이 한 번**이다 — 몰아 보내지도, 두 번 부르지도 않는다.
 *  · 🔴 **이미 있으면 오류가 아니다**(`found`) — 창이 할 일이 같으므로 `created` 와
 *    **가르지 않고** 둘 다 「그 폴더로 들어가라」로 돌려준다.
 *  · 🔴 **던지지 않는다** — 네트워크 끊김 · 서버 거절 · 모르는 모양이 전부 사유 한 줄이다.
 *  · 🔴 **모르는 모양을 「만들었다」로 지어내지 않는다** — 창이 없는 폴더로 들어가면 안 된다.
 *
 * 값으로만 시험한다 — 네트워크도 DOM 도 없다.
 * ============================================================================
 */

const CASE_ID = "99999999-9999-4999-8999-999999999999";

type Call = { url: string; method: string };

function fetchReturning(payload: unknown, init: { ok?: boolean; status?: number } = {}) {
  const calls: Call[] = [];
  const impl = async (url: string, request: { method: "POST" }) => {
    calls.push({ url, method: request.method });
    return { ok: init.ok ?? true, status: init.status ?? 200, json: async () => payload };
  };
  return { impl, calls };
}

describe("① 통로 주소 — 자리와 이름이 둘 다 실리고 싸인다", () => {
  test("🔴 맨 위에서도 **`place=` 칸이 붙는다**(빈 값) — 칸이 없는 것과 다른 뜻이다", () => {
    const url = contactFolderMakeFolderUrl(CASE_ID, [], "측정");
    assert.ok(url.startsWith(`/api/repair-cases/${CASE_ID}/contact-folder/folders?`), url);
    assert.ok(url.includes("place=&"), url);
    assert.equal(decodeURIComponent(url.split("name=")[1]), "측정");
  });

  test("한 겹 · 두 겹 — 마디를 `/` 로 잇고 통째로 싼다(한글 · 공백이 섞여 있다)", () => {
    /*
      🔵 되읽을 때 `decodeURIComponent` 를 쓰지 않는다 — `URLSearchParams` 는 공백을 `+`
      로 싸는데 그 함수는 `+` 를 공백으로 안 되돌린다. **싼 자와 같은 자**로 풀어야 한다.
    */
    const read = (url: string, key: string) => new URL(url, "http://x").searchParams.get(key);

    const one = contactFolderMakeFolderUrl(CASE_ID, ["DATA"], "1차 측정");
    assert.equal(read(one, "place"), "DATA");
    assert.equal(read(one, "name"), "1차 측정");

    const two = contactFolderMakeFolderUrl(CASE_ID, ["검사 보고서", "2026"], "1차");
    assert.equal(read(two, "place"), "검사 보고서/2026");
    // 날것 그대로 붙이지 않는다 — 공백도 `/` 도 싸여 있어야 한다.
    assert.equal(two.includes(" "), false, two);
    assert.equal(two.includes("검사 보고서/2026"), false, two);
  });
});

describe("② 🔴 요청은 **한 번**, 결과는 **하나**", () => {
  test("만들었으면 `made` — 만든 이름을 그대로 들고 온다", async () => {
    const { impl, calls } = fetchReturning({ status: "created", folderName: "측정", placePath: "측정" });
    const result = await makeContactFolder({ repairCaseId: CASE_ID, parentSegments: [], folderName: "측정" }, impl);

    assert.deepEqual(result, { status: "made", folderName: "측정" });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, "POST");
    assert.equal(calls[0].url, contactFolderMakeFolderUrl(CASE_ID, [], "측정"));
  });

  test("🔴 **이미 있어도 오류가 아니다** — `created` 와 `found` 를 가르지 않는다", async () => {
    /*
      🔴 2026-12-10 오후에 **값으로 확인한 자리다.** [새 폴더]의 고를 거리에 `DATA` 가 있고,
      연락서 폴더에는 그 폴더가 **이미 있는** 경우가 흔하다(조각 11 이후에 만든 건). 그때
      서버는 `found` 로 답하고 — 폴더는 파일과 달라 겹쳐도 해롭지 않다 — 창은 **그 폴더로
      들어간다.** 사람이 보기에는 「골랐더니 그 폴더가 열렸다」이고, 그것이 바라는 일이다.
    */
    const { impl, calls } = fetchReturning({ status: "found", folderName: "DATA", placePath: "DATA" });
    const result = await makeContactFolder({ repairCaseId: CASE_ID, parentSegments: [], folderName: "DATA" }, impl);

    assert.deepEqual(result, { status: "made", folderName: "DATA" });
    assert.equal(calls.length, 1, "요청이 한 번이 아니다");
  });

  test("🔴 서버가 **다듬은 이름**을 돌려주면 그것을 쓴다 — 적은 글자가 아니다", async () => {
    // 창이 거절형으로 먼저 보지만, 그 겹이 빠지는 날 디스크에 선 이름으로 들어가야 한다.
    const { impl } = fetchReturning({ status: "created", folderName: "측정 1", placePath: "측정 1" });
    const result = await makeContactFolder(
      { repairCaseId: CASE_ID, parentSegments: [], folderName: "측정  1" },
      impl
    );
    assert.deepEqual(result, { status: "made", folderName: "측정 1" });
  });
});

describe("③ 🔴 던지지 않는다 — 무슨 일이 나도 사유 한 줄이다", () => {
  test("연락서 폴더가 없다 · 여럿이다 · 꺼져 있다 — 사람이 **다음에 할 일**을 안다", async () => {
    for (const [payload, reason] of [
      [{ status: "no-folder" }, MAKE_CONTACT_FOLDER_NO_FOLDER_REASON],
      [{ status: "multiple", folderNames: ["a", "b"] }, MAKE_CONTACT_FOLDER_MULTIPLE_REASON],
      [{ status: "disabled" }, MAKE_CONTACT_FOLDER_DISABLED_REASON],
    ] as const) {
      const { impl } = fetchReturning(payload);
      const result = await makeContactFolder({ repairCaseId: CASE_ID, parentSegments: [], folderName: "a" }, impl);
      assert.deepEqual(result, { status: "failed", reason });
    }
    // 🔴 「폴더가 없다」는 **만드는 길**을 가리킨다 — 막다른 말이 아니다.
    assert.ok(MAKE_CONTACT_FOLDER_NO_FOLDER_REASON.includes("[폴더 만들고 열기]"), MAKE_CONTACT_FOLDER_NO_FOLDER_REASON);
  });

  test("서버가 사유를 주면 **그 글귀 그대로** 돌려준다 — 화면이 지어내지 않는다", async () => {
    const { impl } = fetchReturning({ status: "failed", reason: "공유폴더에 쓸 권한이 없습니다." });
    const result = await makeContactFolder({ repairCaseId: CASE_ID, parentSegments: [], folderName: "a" }, impl);
    assert.deepEqual(result, { status: "failed", reason: "공유폴더에 쓸 권한이 없습니다." });
  });

  test("거절 응답(400 등)이면 서버 문장을, 없으면 번호를 적는다", async () => {
    const { impl } = fetchReturning({ error: "폴더 이름을 적어 주세요.", code: "INVALID_FOLDER_NAME" }, { ok: false, status: 400 });
    const result = await makeContactFolder({ repairCaseId: CASE_ID, parentSegments: [], folderName: "" }, impl);
    assert.deepEqual(result, { status: "failed", reason: "폴더 이름을 적어 주세요." });

    const bare = fetchReturning({}, { ok: false, status: 500 });
    const fallback = await makeContactFolder(
      { repairCaseId: CASE_ID, parentSegments: [], folderName: "a" },
      bare.impl
    );
    assert.equal(fallback.status, "failed");
    assert.ok(fallback.status === "failed" && fallback.reason.includes("500"), JSON.stringify(fallback));
  });

  test("🔴 **모르는 모양을 「만들었다」로 지어내지 않는다** — 없는 폴더로 들어가면 안 된다", async () => {
    for (const payload of [null, {}, { status: "created" }, { status: "created", folderName: "" }, "문자열"]) {
      const { impl } = fetchReturning(payload);
      const result = await makeContactFolder({ repairCaseId: CASE_ID, parentSegments: [], folderName: "a" }, impl);
      assert.equal(result.status, "failed", JSON.stringify(payload));
    }
  });

  test("네트워크가 끊겨도 던지지 않는다", async () => {
    const result = await makeContactFolder({ repairCaseId: CASE_ID, parentSegments: [], folderName: "a" }, async () => {
      throw new Error("offline");
    });
    assert.equal(result.status, "failed");
  });
});
