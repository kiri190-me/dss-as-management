import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

/**
 * ============================================================================
 * POST /api/repair-cases/{id}/share-docs/contact-folder — 규율 (2026-10-08)
 * ============================================================================
 * 이 저장소는 라우트를 직접 부르지 않는다(세션 · DB · 디스크가 필요하다). 그래서 이
 * 통로에서 **바뀌면 안 되는 것**을 원본 글자로 본다:
 *
 *  · 🔴 **「1. 수리 관련」에 쓰지 않는다** — 운영에서 그 볼륨은 읽기 전용이다
 *  · 🔴 **바이트를 브라우저로 내보내지 않는다** — 스트림 · 내려받기 갈래가 없다
 *  · 🔴 꽂는 자리는 **사람이 고른 폴더**다(2026-11-18) — 안 고르면 `공통` 이고, 길은
 *    이미 있던 함수 **둘뿐**이며(`DATA` 로 새지 않는다), 목록 밖은 통로가 거절한다
 *  · 🔴 **연락서 폴더를 만들지 않는다**(하위 폴더만 없으면 만든다 — 꽂는 함수의 규율)
 *  · 🔴 권한은 **이미 있는 문**이다(`repairCases.files` WRITE) — 새 권한이 없다
 *  · 🔴 설정이 **하나라도** 비면 DB 도 디스크도 안 본다
 *  · 🔴 화면이 보낸 경로를 **다시 본다** — 목록 통로가 쓰는 그 검사다
 *  · 🔴 화면이 보낸 **파일 이름**도 다시 본다(2026-11-26) — 디스크를 보기 전에 거르고,
 *    안 적었으면 읽은 원본 이름 그대로이며, 이름 규칙을 통로가 제 손으로 들지 않는다
 *  · 🔴 상한 · 실행 파일 거절을 통로가 **다시 짜지 않는다** — 저장소 모듈이 쥔다
 *  · 🔴 감사는 **새로 꽂았을 때만** · 응답과 로그에 경로가 없다
 *
 * 읽기 자체는 lib/storage/repair-docs-file-read.test.ts 가, 꽂기는
 * lib/storage/contact-folder-common-copy.test.ts 가, 화면 쪽 흐름은
 * components/repair-cases/files/share-doc-contact-folder-save.test.ts 가 본다.
 * ============================================================================
 */

const route = readFileSync(new URL("./route.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
/** 주석을 뺀 코드 — 머리말이 까닭을 설명하느라 적은 낱말에 걸리지 않게. */
const code = route.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const postBody = code.slice(code.indexOf("export async function POST("), code.indexOf("function toNote("));

function exportedNames(source: string): string[] {
  return [
    ...source.matchAll(
      /^export\s+(?:async\s+)?(?:function|const|let|var|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm
    ),
  ]
    .map((match) => match[1])
    .sort();
}

describe("[연락서 폴더에 저장] 통로 — 원본으로 지킨다", () => {
  test("🔴 Next 가 정한 이름만 export 한다 — POST · runtime · dynamic 뿐", () => {
    assert.deepEqual(exportedNames(route), ["POST", "dynamic", "runtime"]);
    assert.ok(route.includes('export const runtime = "nodejs";'));
    assert.ok(route.includes('export const dynamic = "force-dynamic";'));
    for (const method of ["GET", "PUT", "PATCH", "DELETE"]) {
      assert.equal(
        new RegExp(`export\\s+(?:async\\s+)?function\\s+${method}\\b`).test(route),
        false,
        `${method} 가 생겼다`
      );
    }
  });

  test("🔴 「1. 수리 관련」에 쓰지 않는다 — 쓰기 · 지우기 · 옮기기가 한 글자도 없다", () => {
    for (const forbidden of [
      /\bunlink\b/,
      /\brm\b/,
      /\brmdir\b/,
      /\brename\b/,
      /\btruncate\b/,
      /\bmkdir\b/,
      /\bwriteFile\b/,
      /\bnode:fs\b/,
    ]) {
      assert.equal(forbidden.test(code), false, `흔적: ${forbidden}`);
    }
    // 서류함에서 하는 일은 **읽기 하나**다.
    assert.equal(code.match(/readRepairDocsFile\(/g)?.length, 1, "읽는 자리가 하나가 아니다");
  });

  test("🔴 바이트를 브라우저로 내보내지 않는다 — 내려받기 · 미리보기 갈래가 없다", () => {
    for (const forbidden of [
      "Content-Disposition",
      "ReadableStream",
      "createReadStream",
      "new Response(",
      'toString("base64")',
    ]) {
      assert.equal(code.includes(forbidden), false, `바이트를 내보내는 흔적: ${forbidden}`);
    }
    // 바이트가 가는 곳은 **꽂기와 크기 재기** 둘뿐이다.
    assert.deepEqual(code.match(/read\.bytes[.\w]*/g)?.sort(), ["read.bytes", "read.bytes.byteLength"]);
  });

  test("🔴 **고른 폴더**에 꽂는다 — 안 고르면 `공통` · 길은 둘뿐 · 폴더를 만들지 않는다", () => {
    // 🔴 2026-11-18 에 뒤집힌 자리다. 그 전에는 「`공통` 에만 꽂는다」가 지켜야 할 것이었고
    //    이 시험이 그것을 원본 글자로 못 박고 있었다. 이제 지켜야 할 것은 **셋**이다:
    //    고른 폴더로 간다 · 안 고르면 `공통` 이다 · 그래도 연락서 폴더는 만들지 않는다.

    // ① 길은 **둘뿐**이고 둘 다 **이미 있던 함수**다 — 꽂는 규율을 통로가 새로 쓰지 않았다.
    assert.ok(code.includes("copyIntoContactFolderCommonFolder(copyInput)"), "공통에 꽂는 함수를 안 쓴다");
    assert.equal(code.match(/copyIntoContactFolderCommonFolder\(/g)?.length, 1, "공통에 꽂는 자리가 하나가 아니다");
    assert.ok(
      code.includes("copyIntoContactFolder({ ...copyInput, category: target.category })"),
      "고른 분류 폴더에 꽂는 함수를 안 쓴다"
    );
    assert.equal(code.match(/\bcopyIntoContactFolder\(/g)?.length, 1, "분류 폴더에 꽂는 자리가 하나가 아니다");
    /*
      🔴 **2026-12-10 오후에 길이 셋이 됐다.** 창이 탐색기 모양이 되면서 사람이 고른 것이
      분류 코드 하나가 아니라 **자리**가 됐고, 그 자리로 꽂는 길
      (`copyIntoContactFolderPlace`)이 하나 늘었다. 🔴 **그것도 이미 있던 몸통을 지난다** —
      저장 모듈의 넷째 위임이고 꽂는 규율(덮어쓰지 않기 · NFC/NFD · 번호 비켜 가기 ·
      연락서 폴더는 안 만들기)을 통로가 새로 쓰지 않았다.
      🔴 **옛 두 길은 그대로 산다**(위 두 단언) — `?category=` 로 오는 요청이 한 글자도
      달라지지 않아야 한다.
    */
    assert.ok(
      code.includes("copyIntoContactFolderPlace({ ...copyInput, placeSegments: place })"),
      "고른 자리에 꽂는 함수를 안 쓴다"
    );
    // 🔴 꽂는 호출은 **그 셋이 전부**다 — 네 번째 자리가 생기면 여기서 걸린다.
    assert.equal(code.match(/copyIntoContactFolder\w*\(/g)?.length, 3, "꽂는 자리가 셋이 아니다");
    // 🔴 `DATA` 로 새는 길은 여전히 없다 — 사람이 측정 자료를 넣는 자리는 고를 거리가 아니다.
    for (const forbidden of ["copyIntoContactFolderDataFolder", "CONTACT_FOLDER_DATA_FOLDER_NAME"]) {
      assert.equal(code.includes(forbidden), false, `다른 자리로 가는 길이 섞였다: ${forbidden}`);
    }

    // ② 🔴 **안 고르면 `공통`** — 가르는 일을 통로가 제 손으로 적지 않고 domain 하나를 부른다.
    assert.ok(postBody.includes("readContactFolderSaveTarget("), "고른 값을 가르는 함수를 안 쓴다");
    // 🔴 2026-12-10 — 값을 **한 번 더 쓰게 되어**(`?place=` 와 함께 오면 400) 읽는 줄이
    //    한 줄 위로 올라갔다. 🔴 **어디서 오는지는 그대로** `?category=` 다.
    assert.ok(postBody.includes('request.nextUrl.searchParams.get("category")'), "고른 값이 `?category=` 에서 오지 않는다");
    assert.ok(postBody.includes("readContactFolderSaveTarget(rawCategory)"), "고른 값을 그 칸에서 안 읽는다");
    assert.ok(postBody.includes('target.kind === "category"'), "고른 갈래로 가르지 않는다");
    /*
      🔴 **2026-12-10 — 자리를 두 가지로 말한 요청은 400 이다.** `?place=`(탐색기가 고른
      자리)와 `?category=`(2026-11-18 의 분류 코드)가 함께 오면 어느 쪽을 따를지 서버가
      고르게 되는데, 고르면 틀렸을 때 **조용히** 틀린다.
    */
    assert.ok(postBody.includes('request.nextUrl.searchParams.get("place")'), "자리 칸을 안 읽는다");
    assert.ok(
      postBody.includes("rawPlace !== null && rawCategory !== null"),
      "🔴 두 칸이 함께 와도 거절하지 않는다"
    );
    assert.ok(postBody.includes("readContactFolderPlace(rawPlace)"), "자리를 가르는 domain 함수를 안 쓴다");
    // 🔴 이름표 · 폴더 이름 · 분류 목록을 통로가 **베껴 적지 않았다**.
    for (const forbidden of [
      "contactFolderCategoryFolderName",
      "attachmentCategoryLabels",
      "ATTACHMENT_CATEGORY_CODES",
      "INSPECTION_REPORT",
      "CHECKLIST",
      "공통",
    ]) {
      assert.equal(code.includes(forbidden), false, `통로가 목록 · 이름을 베꼈다: ${forbidden}`);
    }

    // ③ 🔴 **목록 밖은 거절한다** — 화면이 열셋만 내미는 것은 울타리가 아니다.
    assert.ok(code.includes('fail(400, "INVALID_CATEGORY"'), "목록 밖을 거절하지 않는다");
    const guard = postBody.indexOf("readContactFolderSaveTarget(");
    assert.ok(guard >= 0 && guard < postBody.indexOf("readRepairDocsFile({"), "디스크를 읽은 뒤에 고른 값을 본다");

    // ④ 🔴 연락서 폴더를 만드는 길이 없다 — 없으면 `no-folder` 로 사람에게 말한다.
    //    (하위 폴더만 없으면 만든다 — 그것은 꽂는 두 함수가 함께 쓰는 몸통의 규율이다.)
    for (const forbidden of ["createContactFolder", "recordContactFolderCreated"]) {
      assert.equal(code.includes(forbidden), false, `폴더를 만든다: ${forbidden}`);
    }
    assert.ok(code.includes('status: "no-folder"'), "폴더가 없을 때를 말하지 않는다");
  });

  test("🔴 권한은 이미 있는 문이다 — `repairCases.files` WRITE, 새 권한이 없다", () => {
    assert.ok(postBody.includes('hasPermission(actingUser, "repairCases.files", "WRITE")'), "문턱이 다르다");
    assert.equal(/"productModels\./.test(code), false, "다른 메뉴의 권한을 끌어왔다");
    assert.equal(/"shareDocs\./.test(code), false, "새 권한을 만들었다");
    // 🔴 권한이 조회 · 디스크보다 앞이다.
    const permission = postBody.indexOf('hasPermission(actingUser, "repairCases.files", "WRITE")');
    const query = postBody.indexOf("getRepairCaseContactFolderKeyById(");
    const disk = postBody.indexOf("readRepairDocsFile({");
    assert.ok(permission >= 0 && query > permission, "🔴 권한보다 조회가 앞이다");
    assert.ok(disk > permission, "🔴 권한보다 디스크가 앞이다");
  });

  test("🔴 설정이 **하나라도** 비면 DB 도 디스크도 보지 않는다", () => {
    const guard = postBody.indexOf("resolveRepairDocsArchiveRoot() === null || resolveContactFolderArchiveRoot() === null");
    assert.ok(guard >= 0, "두 설정을 함께 보지 않는다");
    assert.ok(guard < postBody.indexOf("getRepairCaseContactFolderKeyById("), "설정을 보기 전에 DB 를 읽는다");
    assert.ok(guard < postBody.indexOf("readRepairDocsFile({"), "설정을 보기 전에 디스크를 읽는다");
    // 다만 권한은 그보다 먼저 본다 — 설정 상태조차 아무에게나 알리지 않는다.
    assert.ok(postBody.indexOf('hasPermission(actingUser, "repairCases.files", "WRITE")') < guard);
  });

  test("🔴 화면이 보낸 경로를 다시 본다 — 목록 통로가 쓰는 **그 검사**다", () => {
    assert.ok(postBody.includes("checkQuoteFolderRelativePath(sourcePath)"), "경로를 안 본다");
    assert.ok(
      postBody.indexOf("checkQuoteFolderRelativePath(sourcePath)") < postBody.indexOf("readRepairDocsFile({"),
      "디스크를 본 뒤에 경로를 본다"
    );
    // 🔴 규칙을 베껴 적은 자리가 없다 — 상한 · 실행 파일 · 깊이는 저장소 모듈이 쥔다.
    for (const forbidden of [
      "MAX_ATTACHMENT_SIZE_BYTES",
      "isExecutableExtension",
      "EXECUTABLE_EXTENSIONS",
      '".."',
      "normalizeFileExtension",
      "path.join",
      "REPAIR_DOCS_ARCHIVE_DIR",
      "CONTACT_FOLDER_ARCHIVE_DIR",
    ]) {
      assert.equal(code.includes(forbidden), false, `통로가 제 규칙을 들었다: ${forbidden}`);
    }
    // 거절 갈래는 **코드**로 가른다 — 사유 글귀로 갈라 보면 글귀가 바뀔 때 조용히 틀린다.
    assert.ok(code.includes("REJECTION_RESPONSE[read.rejection]"), "거절 갈래를 코드로 가르지 않는다");
    for (const rejection of ["INVALID_PATH", "NOT_FOUND", "NOT_A_FILE", "EXECUTABLE", "TOO_LARGE"]) {
      assert.ok(code.includes(`${rejection}:`), `거절 갈래 ${rejection} 을 다루지 않는다`);
    }
  });

  test("🔴 화면이 보낸 **파일 이름**을 다시 본다 — 디스크를 보기 전이다 (2026-11-26)", () => {
    // 🔴 2026-10-08 부터 이 통로의 파일 이름은 사람 손을 한 번도 거치지 않았다(읽은 원본
    //    그대로였다). 이제 `?name=` 이 올 수 있으므로 고른 폴더와 **같은 규율**이 선다.
    assert.ok(postBody.includes('request.nextUrl.searchParams.get("name")'), "적은 이름을 `?name=` 에서 안 읽는다");
    assert.ok(postBody.includes("checkContactFolderSaveFileName(requestedFileName)"), "적은 이름을 안 가른다");
    assert.ok(code.includes('fail(400, "INVALID_FILE_NAME"'), "쓸 수 없는 이름을 거절하지 않는다");

    // 🔴 **디스크를 보기 전**이다 — 값이 틀렸으면 읽을 까닭이 없다(경로 · 분류와 같은 자리).
    const guard = postBody.indexOf("checkContactFolderSaveFileName(");
    assert.ok(guard >= 0 && guard < postBody.indexOf("readRepairDocsFile({"), "디스크를 읽은 뒤에 이름을 본다");

    // 🔴 사람에게 보일 까닭은 **저쪽이 적어 준 것 그대로**다 — 통로가 손으로 다시 적지 않는다
    //    (창이 같은 함수로 같은 글귀를 보여 주므로 둘이 갈라지면 안 된다).
    assert.ok(postBody.includes('fail(400, "INVALID_FILE_NAME", fileNameReason)'), "까닭을 통로가 지어 적었다");

    // 🔴 꽂는 함수에 넘기는 이름은 **domain 이 고른 그 값 하나**다.
    assert.ok(
      code.includes("originalFileName: contactFolderSaveFileName(requestedFileName, read.fileName)"),
      "적은 이름이 꽂는 함수까지 가지 않는다"
    );
    assert.equal(code.match(/originalFileName:/g)?.length, 1, "이름을 넘기는 자리가 하나가 아니다");

    // 🔴 이름 규칙을 통로가 **제 손으로 들지 않았다** — 다듬기 · 금지 글자 · 확장자 · 상한이
    //    한 글자도 없다(그 전부는 domain 과 꽂는 함수의 몫이다).
    for (const forbidden of [
      "sanitizeShareFolderNamePiece",
      "contactFolderCopyFileName",
      "isSafeFileNameString",
      "isIgnoredShareFolderEntryName",
      "lastIndexOf",
      "MAX_FILE_NAME_LENGTH",
      ".trim()",
      "normalize(",
    ]) {
      assert.equal(code.includes(forbidden), false, `통로가 이름 규칙을 들었다: ${forbidden}`);
    }
  });

  test("🔴 폴더는 가져오지 않는다 · 한 번에 한 줄이다", () => {
    assert.ok(code.includes('code: "NOT_A_FILE"'), "폴더를 거절하지 않는다");
    // 여러 자리를 한 번에 받는 칸이 없다 — 화면이 한 줄씩 부른다.
    for (const forbidden of ["paths", "JSON.parse", "request.json(", "formData(", "zip", "ZIP"]) {
      assert.equal(code.includes(forbidden), false, `몰아 받는 흔적: ${forbidden}`);
    }
  });

  test("🔴 감사 기록 — 새로 꽂았을 때만 · 응답과 로그에 경로가 없다", () => {
    assert.ok(code.includes("recordContactFolderShareDocSaved({"), "기록을 남기지 않는다");
    assert.equal(code.match(/recordContactFolderShareDocSaved\(/g)?.length, 1, "기록하는 자리가 하나가 아니다");
    // 🔴 `copied` 일 때만 — 같은 내용이 이미 있어 안 쓴 경우에는 새로 생긴 것이 없다.
    const audit = code.indexOf("recordContactFolderShareDocSaved({");
    const guard = code.lastIndexOf('result.status === "copied"', audit);
    assert.ok(guard >= 0 && guard < audit, "🔴 unchanged 에도 기록을 남긴다");
    // 어느 수리건에 · 어느 가리킴에서 · 무슨 이름으로 — 셋을 적는다.
    const entry = code.slice(audit, code.indexOf("}", code.indexOf("fileSize:", audit)));
    for (const field of ["repairCaseId:", "sourceRelativePath: sourcePath", "fileName: result.fileName", "fileSize:"]) {
      assert.ok(entry.includes(field), `감사에 ${field} 가 빠졌다`);
    }

    // 로그 · 응답에 경로가 없다.
    assert.equal(/reason:\s*[A-Za-z_$][\w$]*\.message/.test(code), false, "오류 message 를 사유로 썼다");
    for (const forbidden of ["error.message", "String(error)", "JSON.stringify(error)"]) {
      assert.equal(code.includes(forbidden), false, `로그에 ${forbidden} 가 들어간다`);
    }
    assert.ok(code.includes("error instanceof Error ? error.name :"), "오류 이름만 적는 모양이 아니다");
    // 나가는 칸은 상태 · 파일 이름 · 막힘 여부 · 사유뿐이다.
    const note = route.slice(route.indexOf("type ContactFolderCopyNote ="), route.indexOf("const REJECTION_RESPONSE"));
    assert.equal(/\bfolderName\b/.test(note), false, "폴더 이름까지 싣는다");
    assert.equal(/\bpath\b/i.test(note), false, "경로를 담는 칸이 있다");
  });

  test("🔴 바꾸는 통로다 — 출처와 저장 모드를 먼저 본다", () => {
    assert.ok(postBody.includes("isTrustedOrigin(request)"), "출처를 보지 않는다");
    assert.ok(postBody.indexOf("isTrustedOrigin(request)") < postBody.indexOf("readSession("), "출처가 뒤에 있다");
    assert.ok(postBody.includes('getAuthSource() !== "database"'), "저장 모드를 보지 않는다");
    // 휴지통 건 · 없는 건 · id 모양이 아닌 것이 모두 404 로 모인다(이웃 통로와 같다).
    assert.ok(postBody.includes('fail(404, "NOT_FOUND"'), "없는 건을 404 로 모으지 않는다");
  });
});
