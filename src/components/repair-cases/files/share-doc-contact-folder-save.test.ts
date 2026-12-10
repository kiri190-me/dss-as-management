import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { contactFolderShareDocSaveNotice, type ContactFolderCopyNote } from "./contact-folder-copy-notice";
import {
  saveShareDocToContactFolder,
  shareDocContactFolderSaveUrl,
  type ShareDocSaveFetch,
} from "./share-doc-contact-folder-save";

/**
 * ============================================================================
 * [연락서 폴더에 저장] — 화면 쪽 흐름 (2026-10-08)
 * ============================================================================
 * fetch 를 바꿔 끼워 **네트워크 없이 값으로** 잰다. 못 박는 것:
 *  · 🔴 가리킨 자리는 `?path=` 로 가고 **싸진다**(공백 · 한글 · `/` 가 섞인 경로다)
 *  · 🔴 **고른 폴더**는 `&category=` 로 가고, **안 고르면 칸이 아예 없다**(2026-11-18 —
 *    아무것도 고르지 않은 사람의 요청이 2026-10-08 과 한 글자도 달라지지 않는다)
 *  · 🔴 **적은 이름**은 `&name=` 으로 가고, **안 적으면 칸이 아예 없다**(2026-11-26 —
 *    같은 규율이다). 칸 차례는 `category` → `name` 으로 **고정**이다
 *  · 🔴 **던지지 않는다** — 네트워크가 끊겨도 서버가 거절해도 note 하나로 끝난다
 *  · 🔴 **몸통을 보내지 않는다** — 바이트는 브라우저를 지나지 않는다
 *  · 🔴 모르는 모양의 응답은 「넣었습니다」가 되지 않는다
 *  · 결과 문장이 `DATA` · 올리기와 **갈라져 있다**(어느 폴더를 열어야 하는지 알게)
 *  · 🔴 결과 문장이 **넣은 그 폴더**를 가리킨다 — `공통` 에 박혀 있지 않다
 * ============================================================================
 */

const CASE_ID = "11111111-1111-4111-8111-111111111111";
const SOURCE = "2. 인수시 서류/MB 인수시 체크시트.xlsx";

function fetchReturning(payload: unknown, init: { ok?: boolean; status?: number } = {}): {
  impl: ShareDocSaveFetch;
  calls: { url: string; method: string }[];
} {
  const calls: { url: string; method: string }[] = [];
  const impl: ShareDocSaveFetch = async (url, requestInit) => {
    calls.push({ url, method: requestInit.method });
    return {
      ok: init.ok ?? true,
      status: init.status ?? 200,
      json: async () => payload,
    };
  };
  return { impl, calls };
}

describe("① 통로 주소 — 가리킨 자리는 `?path=` 로 가고 싸인다", () => {
  test("건 id 와 경로를 둘 다 싼다 — 공백 · 한글 · `/` 가 섞여 있다", () => {
    const url = shareDocContactFolderSaveUrl(CASE_ID, SOURCE);
    assert.ok(url.startsWith(`/api/repair-cases/${CASE_ID}/share-docs/contact-folder?path=`), url);
    // 날것 그대로 붙이지 않는다 — 공백도 `/` 도 싸여 있어야 한다.
    assert.equal(url.includes(" "), false, url);
    assert.equal(url.includes(SOURCE), false, url);
    assert.equal(decodeURIComponent(url.split("?path=")[1]), SOURCE);
  });

  test("🔴 **안 고르면 자리 칸이 아예 없다** — 2026-10-08 의 주소 그대로다", () => {
    /*
      🔴 **2026-12-10 오후에 칸 이름이 바뀐 자리다**(`&category=` → `&place=`). 창이 탐색기
      모양이 되면서 고른 값이 분류 코드 하나에서 **자리**가 됐기 때문이다. 🔴 **지키는
      규율은 한 글자도 안 바뀌었다**: 「안 고르면 칸이 없다 = 2026-10-08 의 주소 그대로」.
      🔵 통로의 `?category=` 는 걷어내지 않았다 — 이 화면이 더는 그 칸을 안 보낼 뿐이다.
    */
    // 주지 않았을 때와 `null` 을 똑똑히 준 때가 같은 주소다.
    assert.equal(shareDocContactFolderSaveUrl(CASE_ID, SOURCE, null), shareDocContactFolderSaveUrl(CASE_ID, SOURCE));
    assert.equal(shareDocContactFolderSaveUrl(CASE_ID, SOURCE).includes("place="), false);
    // 🔴 옛 칸 이름도 안 붙는다 — 둘이 함께 오면 통로가 400 이다.
    assert.equal(shareDocContactFolderSaveUrl(CASE_ID, SOURCE).includes("category"), false);
  });

  test("🔴 고른 자리는 `&place=` 로 간다 — 경로 칸을 건드리지 않는다", () => {
    const url = shareDocContactFolderSaveUrl(CASE_ID, SOURCE, ["검사 보고서"]);
    assert.ok(url.endsWith(`&place=${encodeURIComponent("검사 보고서")}`), url);
    // 앞의 `?path=` 는 한 글자도 달라지지 않는다 — 🔴 **원본 자리와 넣을 자리는 다른 칸**이다.
    assert.ok(url.startsWith(shareDocContactFolderSaveUrl(CASE_ID, SOURCE)), url);
    assert.equal(decodeURIComponent(url.split("?path=")[1].split("&place=")[0]), SOURCE);

    // 🔴 **두 겹은 `/` 로 이어 간다** — 통로가 같은 구분자로 다시 쪼갠다.
    const deep = shareDocContactFolderSaveUrl(CASE_ID, SOURCE, ["DATA", "1차 측정"]);
    assert.equal(decodeURIComponent(deep.split("&place=")[1]), "DATA/1차 측정");

    // 🔴 **빈 배열에는 칸이 붙는다**(빈 값) — 「연락서 폴더 바로 아래」는 또렷한 자리이지
    //    「안 골랐다」가 아니다. 둘이 섞이면 통로가 `공통` 으로 읽어 엉뚱한 폴더로 간다.
    const top = shareDocContactFolderSaveUrl(CASE_ID, SOURCE, []);
    assert.ok(top.endsWith("&place="), top);
    assert.notEqual(top, shareDocContactFolderSaveUrl(CASE_ID, SOURCE));
  });

  test("🔴 **안 적으면 `name` 칸이 아예 없다** — 2026-11-18 의 주소 그대로다(2026-11-26)", () => {
    // 안 준 때 · `null` 을 똑똑히 준 때 · 빈 글자를 준 때가 모두 같은 주소다.
    for (const empty of [null, ""]) {
      assert.equal(
        shareDocContactFolderSaveUrl(CASE_ID, SOURCE, null, empty),
        shareDocContactFolderSaveUrl(CASE_ID, SOURCE),
        JSON.stringify(empty)
      );
      assert.equal(
        shareDocContactFolderSaveUrl(CASE_ID, SOURCE, ["검사 보고서"], empty),
        shareDocContactFolderSaveUrl(CASE_ID, SOURCE, ["검사 보고서"]),
        JSON.stringify(empty)
      );
    }
    assert.equal(shareDocContactFolderSaveUrl(CASE_ID, SOURCE).includes("name="), false);
  });

  test("🔴 적은 이름은 `&name=` 으로 가고 **싸인다** — 한글 · 공백이 섞여 있다", () => {
    const typed = "점검표 2026 최종.xlsx";
    const url = shareDocContactFolderSaveUrl(CASE_ID, SOURCE, ["점검표"], typed);

    // 🔴 칸 차례는 `place` → `name` 이다 — 차례가 흔들리면 「예전 주소 그대로」를 재는
    //    시험이 가려내지 못하는 변화가 생긴다.
    assert.ok(url.startsWith(shareDocContactFolderSaveUrl(CASE_ID, SOURCE, ["점검표"])), url);
    assert.ok(url.endsWith(`&name=${encodeURIComponent(typed)}`), url);
    assert.equal(url.includes(" "), false, url);
    assert.equal(decodeURIComponent(url.split("&name=")[1]), typed);
    // 앞의 두 칸은 한 글자도 달라지지 않는다.
    assert.equal(decodeURIComponent(url.split("?path=")[1].split("&place=")[0]), SOURCE);
  });

  test("자리를 안 고르고 이름만 적어도 간다 — 두 칸이 서로 묶여 있지 않다", () => {
    const url = shareDocContactFolderSaveUrl(CASE_ID, SOURCE, null, "점검표.xlsx");
    assert.equal(url.includes("place="), false, url);
    assert.ok(url.includes("&name="), url);
  });
});

describe("② 🔴 몸통을 보내지 않는다 — 바이트는 브라우저를 지나지 않는다", () => {
  test("POST 한 번, 그리고 그것이 전부다", async () => {
    const { impl, calls } = fetchReturning({ contactFolderCopy: { status: "copied", fileName: "체크시트.xlsx" } });
    const note = await saveShareDocToContactFolder({ repairCaseId: CASE_ID, relativePath: SOURCE }, impl);

    assert.deepEqual(note, { status: "copied", fileName: "체크시트.xlsx" });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, "POST");
    assert.equal(calls[0].url, shareDocContactFolderSaveUrl(CASE_ID, SOURCE));
  });

  test("🔴 고른 자리를 **그 한 번의 요청에 실어** 보낸다 — 요청이 늘지 않는다", async () => {
    const { impl, calls } = fetchReturning({ contactFolderCopy: { status: "copied", fileName: "체크시트.xlsx" } });
    await saveShareDocToContactFolder({ repairCaseId: CASE_ID, relativePath: SOURCE, place: ["점검표"] }, impl);

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, shareDocContactFolderSaveUrl(CASE_ID, SOURCE, ["점검표"]));
    assert.ok(calls[0].url.includes(`&place=${encodeURIComponent("점검표")}`), calls[0].url);
  });

  test("🔴 적은 이름도 **그 한 번의 요청에 실어** 보낸다 — 요청이 늘지 않는다", async () => {
    const { impl, calls } = fetchReturning({ contactFolderCopy: { status: "copied", fileName: "점검표.xlsx" } });
    const note = await saveShareDocToContactFolder(
      { repairCaseId: CASE_ID, relativePath: SOURCE, place: ["점검표"], fileName: "점검표.xlsx" },
      impl
    );

    assert.deepEqual(note, { status: "copied", fileName: "점검표.xlsx" });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, "POST");
    assert.equal(calls[0].url, shareDocContactFolderSaveUrl(CASE_ID, SOURCE, ["점검표"], "점검표.xlsx"));
  });

  test("🔴 안 고르면 주소가 **예전 그대로**다", async () => {
    const { impl, calls } = fetchReturning({ contactFolderCopy: { status: "copied", fileName: "체크시트.xlsx" } });
    await saveShareDocToContactFolder({ repairCaseId: CASE_ID, relativePath: SOURCE, place: null }, impl);
    await saveShareDocToContactFolder({ repairCaseId: CASE_ID, relativePath: SOURCE }, impl);

    assert.deepEqual(
      calls.map((call) => call.url),
      [shareDocContactFolderSaveUrl(CASE_ID, SOURCE), shareDocContactFolderSaveUrl(CASE_ID, SOURCE)]
    );
    assert.equal(calls[0].url.includes("place="), false, calls[0].url);
  });
});

describe("③ 🔴 던지지 않는다 — 무슨 일이 나도 note 하나로 끝난다", () => {
  test("네트워크가 끊기면 사유를 돌려준다", async () => {
    const impl: ShareDocSaveFetch = async () => {
      throw new Error("offline");
    };
    const note = await saveShareDocToContactFolder({ repairCaseId: CASE_ID, relativePath: SOURCE }, impl);
    assert.equal(note.status, "failed");
    assert.equal(note.status === "failed" && note.reason.includes("네트워크"), true, JSON.stringify(note));
  });

  test("서버가 거절하면 **서버 문장 그대로** 보여 준다", async () => {
    const { impl } = fetchReturning(
      { error: "실행 파일은 연락서 폴더에 넣을 수 없습니다.", code: "EXECUTABLE_FILE" },
      { ok: false, status: 400 }
    );
    const note = await saveShareDocToContactFolder({ repairCaseId: CASE_ID, relativePath: SOURCE }, impl);
    assert.deepEqual(note, { status: "failed", reason: "실행 파일은 연락서 폴더에 넣을 수 없습니다." });
  });

  test("거절에 문장이 없으면 HTTP 상태를 적는다", async () => {
    const { impl } = fetchReturning(null, { ok: false, status: 413 });
    const note = await saveShareDocToContactFolder({ repairCaseId: CASE_ID, relativePath: SOURCE }, impl);
    assert.equal(note.status, "failed");
    assert.equal(note.status === "failed" && note.reason.includes("413"), true, JSON.stringify(note));
  });

  test("🔴 모르는 모양이면 「넣었습니다」가 되지 않는다", async () => {
    const { impl } = fetchReturning({ contactFolderCopy: { status: "넣음" } });
    const note = await saveShareDocToContactFolder({ repairCaseId: CASE_ID, relativePath: SOURCE }, impl);
    assert.equal(note.status, "failed");
  });
});

describe("④ 결과 문장 — 사람이 **어느 폴더를 열어야 하는지** 알 수 있다", () => {
  test("넣었다 · 이미 있다 · 폴더가 없다 · 여럿이다를 갈라 말한다", () => {
    const copied = contactFolderShareDocSaveNotice([{ status: "copied", fileName: "체크시트.xlsx" }]);
    assert.equal(copied?.tone, "success");
    assert.ok(copied?.text.includes("공통"), copied?.text);
    assert.ok(copied?.text.includes("체크시트.xlsx"), copied?.text);

    const unchanged = contactFolderShareDocSaveNotice([{ status: "unchanged", fileName: "체크시트.xlsx" }]);
    assert.equal(unchanged?.tone, "success");
    assert.ok(unchanged?.text.includes("이미 있어"), unchanged?.text);

    const none = contactFolderShareDocSaveNotice([{ status: "no-folder" }]);
    assert.equal(none?.tone, "error");
    // 🔴 만드는 길을 가리킨다 — 앱은 연락서 폴더를 만들지 않는다.
    assert.ok(none?.text.includes("폴더 만들고 열기"), none?.text);

    const many = contactFolderShareDocSaveNotice([{ status: "multiple" }]);
    assert.equal(many?.tone, "error");
    assert.ok(many?.text.includes("여럿"), many?.text);
  });

  test("🔴 `공통` 자리를 파일이 막았으면 **그 사실을 말한다**", () => {
    const blocked = contactFolderShareDocSaveNotice([
      { status: "copied", fileName: "체크시트.xlsx", categoryFolderBlockedByFile: true },
    ]);
    assert.ok(blocked?.text.includes("공통 자리에 같은 이름의 파일"), blocked?.text);
  });

  test("🔴 **넣은 그 폴더**를 가리킨다 — 말이 `공통` 에 박혀 있지 않다(2026-11-18)", () => {
    // 고른 자리를 함께 넘기면 문장이 그 폴더를 가리킨다 — 안 그러면 `견적서` 에 넣고도
    // 화면은 `공통` 을 가리켜 사람이 빈 폴더를 열어 본다.
    const copied = contactFolderShareDocSaveNotice([{ status: "copied", fileName: "견적서.xlsx" }], "견적서");
    assert.equal(copied?.tone, "success");
    assert.ok(copied?.text.includes("견적서 폴더에 넣었습니다"), copied?.text);
    assert.equal(copied?.text.includes("공통"), false, copied?.text);

    const unchanged = contactFolderShareDocSaveNotice([{ status: "unchanged", fileName: "점검표.xlsx" }], "점검표");
    assert.ok(unchanged?.text.includes("점검표 폴더에 같은 파일이 이미 있어"), unchanged?.text);

    // 자리를 막은 파일을 말할 때도 **그 폴더 이름**이다.
    const blocked = contactFolderShareDocSaveNotice(
      [{ status: "copied", fileName: "통문증.pdf", categoryFolderBlockedByFile: true }],
      "통문증"
    );
    assert.ok(blocked?.text.includes("통문증 자리에 같은 이름의 파일"), blocked?.text);
  });

  test("🔴 안 넘기면 `공통` — 2026-10-08 의 문장과 한 글자도 다르지 않다", () => {
    const notes: ContactFolderCopyNote[] = [
      { status: "copied", fileName: "체크시트.xlsx" },
      { status: "unchanged", fileName: "점검표.xlsx" },
      { status: "copied", fileName: "회로도.pdf", categoryFolderBlockedByFile: true },
    ];
    for (const note of notes) {
      assert.deepEqual(contactFolderShareDocSaveNotice([note]), contactFolderShareDocSaveNotice([note], "공통"));
    }
    assert.equal(
      contactFolderShareDocSaveNotice([notes[0]])?.text,
      "연락서 폴더의 공통 폴더에 넣었습니다 — 체크시트.xlsx"
    );
  });

  test("🔴 [DATA에 저장] · 올리기와 **말이 겹치지 않는다**", async () => {
    const { contactFolderDataSaveNotice, contactFolderCopyNotice } = await import("./contact-folder-copy-notice");
    const note = [{ status: "copied" as const, fileName: "체크시트.xlsx" }];
    const texts = [
      contactFolderShareDocSaveNotice(note)?.text,
      contactFolderDataSaveNotice(note)?.text,
      contactFolderCopyNotice(note)?.text,
    ];
    assert.equal(new Set(texts).size, 3, JSON.stringify(texts));
  });
});
