import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

/**
 * ============================================================================
 * POST /api/repair-cases/{id}/contact-folder/folders — **[새 폴더]** (2026-12-10)
 * ============================================================================
 * 🔴 **이 저장소가 공유폴더에 임의 이름 · 임의 자리로 폴더를 만드는 첫 통로다.** 그래서
 * 「지금은 안 한다」가 아니라 **원본 글자로** 못 박는다 — 누군가 `rm` 한 줄이나 DELETE 하나를
 * 들이면 앱이 사람의 서류함을 **고치게** 된다.
 *
 * 못 박는 것:
 *  · 🔴 **늘어난 능력은 「만든다」 하나뿐** — 지우기 · 이름 바꾸기 · 파일 쓰기가 없고
 *    GET · PUT · PATCH · DELETE 도 없다(POST 하나다).
 *  · 🔴 울타리 넷이 **디스크를 보기 전에** 선다 — 출처 · 세션 · 권한(`repairCases.files`
 *    WRITE) · 자리 · 이름. 그 차례가 조회보다 **앞**이다.
 *  · 🔴 자리와 이름의 규칙을 **통로가 제 손으로 적지 않는다** — domain 함수를 부른다.
 *  · 🔴 **세 겹째를 값으로 막는다**(화면만 막으면 주소로 뚫린다).
 *  · 🔴 감사는 **만들었을 때만** 남기고, **연락서 폴더 이름을 적지 않는다**(고객 정보).
 *  · 🔴 응답 · 로그에 **절대 경로 · 루트가 없다.**
 *
 * 동작 자체(폴더가 실제로 서는가 · `..` 로 못 나가는가 · 이미 있으면 오류가 아닌가)는
 * storage/contact-folder-place-copy.test.ts 가 **임시 폴더에서 값으로** 잰다.
 * ============================================================================
 */

const source = readFileSync(new URL("./route.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
/** 주석을 뺀 코드 — 머리말이 까닭을 설명하느라 적은 낱말(`rm` · 지우기 …)에 걸리지 않게. */
const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("[새 폴더] 통로 — 원본으로 지킨다", () => {
  test("🔴 **만들기 하나뿐**이다 — 지우기 · 이름 바꾸기 · 파일 쓰기가 한 글자도 없다", () => {
    // 🔵 표본: 만드는 함수를 실제로 부른다(안 부르면 아래 금지들이 공짜로 통과한다).
    assert.ok(code.includes("createContactFolderSubfolder({"), "폴더를 만드는 함수를 안 쓴다");
    for (const forbidden of [
      /\bunlink\b/,
      /\brm\b/,
      /\brmdir\b/,
      /\brename\b/,
      /\btruncate\b/,
      /\bwriteFile\b/,
      /\bmkdir\b/,
      /\bopen\(/,
    ]) {
      assert.equal(forbidden.test(code), false, `파일시스템을 직접 만진다: ${forbidden}`);
    }
    // 🔴 `node:fs` 를 아예 가져오지 않는다 — 디스크 일은 저장 모듈 하나가 한다.
    assert.equal(code.includes("node:fs"), false, "통로가 fs 를 가져왔다");
  });

  test("🔴 **POST 하나뿐**이다 — 조회도 지우기도 내보내지 않는다", () => {
    const exported = [...source.matchAll(/^export\s+(?:async\s+)?(?:function|const)\s+([A-Za-z_$][\w$]*)/gm)].map(
      (match) => match[1]
    );
    assert.deepEqual(exported.sort(), ["POST", "dynamic", "runtime"]);
    for (const method of ["GET", "PUT", "PATCH", "DELETE"]) {
      assert.equal(new RegExp(`export async function ${method}\\b`).test(source), false, `${method} 가 있다`);
    }
    assert.ok(code.includes('export const runtime = "nodejs";'), "Node 런타임이 아니다");
  });

  test("🔴 울타리 넷이 **조회보다 앞**이다 — 출처 · 세션 · 권한, 그리고 디스크 전에 값 검사", () => {
    const origin = code.indexOf("isTrustedOrigin(request)");
    const session = code.indexOf("await readSession()");
    const permission = code.indexOf('hasPermission(actingUser, "repairCases.files", "WRITE")');
    const caseLookup = code.indexOf("getRepairCaseContactFolderKeyById(");
    const place = code.indexOf("readContactFolderPlace(");
    const name = code.indexOf("checkContactFolderNewFolderName(");
    const make = code.indexOf("createContactFolderSubfolder({");
    for (const [label, at] of [
      ["출처", origin],
      ["세션", session],
      ["권한", permission],
      ["수리 건", caseLookup],
      ["자리", place],
      ["이름", name],
      ["만들기", make],
    ] as const) {
      assert.ok(at >= 0, `${label} 단계가 없다`);
    }
    assert.ok(origin < session, "출처가 세션보다 뒤다");
    assert.ok(session < permission, "세션이 권한보다 뒤다");
    // 🔴 권한이 **조회보다 앞**이다 — 못 보는 사람에게 그 건이 있는지 알려 주지 않는다.
    assert.ok(permission < caseLookup, "🔴 권한이 조회보다 뒤다");
    // 🔴 자리 · 이름 검사가 **만들기보다 앞**이다 — 쓸 수 없는 값으로 디스크를 보지 않는다.
    assert.ok(place < make && name < make, "🔴 값 검사가 만들기보다 뒤다");
    // 🔴 **새 권한을 만들지 않았다** — 이웃 [폴더 만들고 열기]가 쓰는 그 문이다.
    assert.equal(code.match(/hasPermission\(/g)?.length, 1, "권한을 두 번 묻는다");
  });

  test("🔴 자리 · 이름의 **규칙을 통로가 들지 않는다** — domain 함수를 부른다", () => {
    for (const used of [
      "readContactFolderPlace(",
      "checkContactFolderNewFolderName(",
      "CONTACT_FOLDER_PLACE_MAX_DEPTH",
      "CONTACT_FOLDER_NEW_FOLDER_TOO_DEEP_REASON",
    ]) {
      assert.ok(code.includes(used), `통로가 ${used} 를 안 쓴다`);
    }
    // 🔴 금지 글자 표 · 길이 숫자 · 감추는 이름 규칙을 **베껴 적지 않았다**.
    for (const forbidden of ["sanitizeShareFolderNamePiece", "isIgnoredShareFolderEntryName", "Thumbs.db", "~$"]) {
      assert.equal(code.includes(forbidden), false, `통로가 규칙을 베꼈다: ${forbidden}`);
    }
    // 🔴 **깊이를 값으로 막는다** — 만들고 나면 한 겹 더 깊어지므로 부모가 상한에 닿으면 거절.
    assert.ok(
      code.includes("parentSegments.length + 1 > CONTACT_FOLDER_PLACE_MAX_DEPTH"),
      "🔴 세 겹째를 통로가 안 막는다"
    );
    // 🔴 화면이 빠져도 **저장 모듈이 한 번 더** 본다(같은 함수를 양쪽에서 부른다).
    assert.ok(code.includes("folderName: requestedName ?? \"\""), "날것을 저장 모듈에 안 넘긴다");
  });

  test("🔴 감사 — **만들었을 때만** · 연락서 폴더 이름을 적지 않는다", () => {
    assert.ok(code.includes("recordContactFolderSubfolderCreated({"), "기록을 남기지 않는다");
    assert.equal(code.match(/recordContactFolderSubfolderCreated\(/g)?.length, 1, "기록하는 자리가 하나가 아니다");
    const audit = code.indexOf("recordContactFolderSubfolderCreated({");
    const guard = code.lastIndexOf('result.status === "created"', audit);
    assert.ok(guard >= 0 && guard < audit, "🔴 이미 있던 폴더에도 기록을 남긴다");
    /*
      🔴 적는 것은 **연락서 폴더 안에서의 자리**뿐이다 — 그 폴더 이름에는 고객사 · 모델 ·
      L/N · S/N 이 들어 있다(domain/contact-folder-naming.ts). 🔴 **기록 토막만 떼어** 본다:
      통로 전체로 세면 바로 아래 `createContactFolderSubfolder({ … intakeNumber … })` 에
      걸려 거짓으로 실패한다(그쪽은 찾는 열쇠라 **있어야 하는** 값이다).
    */
    const record = code.slice(audit, code.indexOf("});", audit) + 3);
    assert.ok(record.includes("placePath,"), "자리를 안 적는다");
    for (const forbidden of ["intakeNumber", "folderName", "root", "relativePath"]) {
      assert.equal(record.includes(forbidden), false, `기록에 ${forbidden} 가 들어간다`);
    }
    // 🔵 표본: 그 토막이 비어서 공짜로 통과하지 않았는가.
    assert.ok(record.includes("actorUserId:") && record.includes("repairCaseId:"), record);
    // 🔴 기록이 실패하면 **사실대로 알린다** — 폴더는 생겼는데 기록이 없으면 사람이 알아야 한다.
    assert.ok(code.includes('"AUDIT_FAILED"'), "기록 실패를 안 알린다");
  });

  test("🔴 응답 · 로그에 **절대 경로 · 루트가 없다**", () => {
    assert.equal(code.includes("CONTACT_FOLDER_ARCHIVE_DIR"), false, "루트 설정 이름이 통로에 있다");
    assert.equal(/reason:\s*[A-Za-z_$][\w$]*\.message/.test(code), false, "오류 message 를 사유로 썼다");
    for (const forbidden of ["error.message", "String(error)", "JSON.stringify(error)"]) {
      assert.equal(code.includes(forbidden), false, `로그에 ${forbidden} 가 들어간다`);
    }
    assert.ok(code.includes("error instanceof Error ? error.name :"), "오류 이름만 적는 모양이 아니다");
    // 🔴 나가는 칸은 상태 · 만든 이름 · 자리 · 짧은 사유뿐이다 — 연락서 폴더 이름 칸이 없다.
    const body = code.slice(code.indexOf("type ContactFolderSubfolderResponse"), code.indexOf("function fail("));
    assert.ok(body.includes("folderName: string; placePath: string"), body);
    assert.equal(body.includes("root"), false, "응답에 루트 칸이 있다");
    assert.equal(body.includes("uncPath"), false, "응답에 UNC 칸이 있다");
  });

  test("🔵 **출하 잠금을 안 건다** — 알고 고른 것이다(그 까닭이 머리말에 적혀 있다)", () => {
    /*
      이웃 [폴더 만들고 열기](../route.ts 의 POST)는 출하 완료로 잠긴 건을 409 로 막는다.
      🔴 여기서 안 막는 까닭은 **이 폴더가 이미 다른 길로 생기고 있기** 때문이다 —
      [연락서에 저장]으로 파일을 꽂으면 저장 모듈이 그 자리의 하위 폴더를 그때 만들고,
      그 저장 길은 2026-10-28 사용자 결정으로 잠금에서 풀려 있다. 만들기만 막으면 같은
      창에서 [새 폴더]는 거절당하는데 [이 위치에 저장]은 되는 반쪽 화면이 된다.
      🔴 **까닭이 사라지지 않게 머리말을 함께 잰다** — 글이 빠지면 다음 사람이 「빠뜨렸다」고
      읽고 그냥 넣는다.
    */
    assert.equal(code.includes("getAttachmentUploadTarget"), false, "잠금 판정 재료를 읽는다");
    assert.equal(code.includes("CASE_LOCKED"), false, "잠금으로 막는다");
    assert.ok(source.includes("출하 완료 잠금을 **걸지 않는다**(알고 고른 것)"), "🔴 까닭이 머리말에서 사라졌다");
  });
});
