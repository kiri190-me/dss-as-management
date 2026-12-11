import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  REPAIR_CASE_RETIRED_CATEGORIES,
  attachmentCategoriesForOwner,
  attachmentCategoryLabels,
} from "./attachment-category";
import {
  CONTACT_FOLDER_COMMON_FOLDER_NAME,
  CONTACT_FOLDER_DATA_FOLDER_NAME,
  CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH,
  contactFolderCategoryFolderName,
} from "./contact-folder-naming";
import {
  CONTACT_FOLDER_NEW_FOLDER_CHARACTER_REASON,
  CONTACT_FOLDER_NEW_FOLDER_EMPTY_REASON,
  CONTACT_FOLDER_NEW_FOLDER_HIDDEN_REASON,
  CONTACT_FOLDER_NEW_FOLDER_PATH_REASON,
  CONTACT_FOLDER_NEW_FOLDER_TOO_LONG_REASON,
  CONTACT_FOLDER_PLACE_DEFAULT,
  CONTACT_FOLDER_PLACE_MAX_DEPTH,
  CONTACT_FOLDER_PLACE_ROOT_LABEL,
  canAddContactFolderDepth,
  checkContactFolderNewFolderName,
  contactFolderNewFolderSuggestions,
  contactFolderPlaceToQuery,
  isContactFolderPlaceSegment,
  readContactFolderPlace,
} from "./contact-folder-place";

/**
 * ============================================================================
 * [연락서에 저장] — **연락서 폴더 안의 어느 자리인가** (2026-12-10)
 * ============================================================================
 * 2026-11-18 의 고르기 창은 분류 **라디오 목록**이었다. 쓰는 분이 그것을 탐색기 모양으로
 * 바꾸라고 하면서 고른 값이 **코드 하나**에서 **자리**(상대 경로)가 됐다.
 *
 * 🔴 **이 파일이 재는 것이 이 조각의 알맹이다.** 화면도 통로도 저장 모듈도 **같은 함수**를
 * 보므로, 여기서 참이면 세 겹이 다 같은 판정을 한다. 못 박는 것:
 *
 *  · 🔴 **경로 탈출** — `..` · 절대 경로 · 드라이브 문자 · UNC · 구분자 섞기가 **값으로**
 *    거절된다. 🔴 한글이 섞여도 마찬가지다(글자가 아니라 **모양**으로 가른다).
 *  · 🔴 **세 겹째가 막힌다** — 마디가 셋이면 거절. 화면이 쓰는 판정(canAddContactFolderDepth)
 *    도 같은 숫자를 본다.
 *  · 🔴 **빈 글자는 거절이 아니다** — 연락서 폴더 **바로 아래**라는 또렷한 자리다.
 *  · 🔴 **첫 화면은 맨 위**다(2026-12-10 오후 쓰는 분이 띄워 보고 뒤집은 결정).
 *  · 🔴 [새 폴더] 이름은 **거절형**으로 본다 — 바꿔서 만들지 않는다.
 *  · 🔴 고를 거리의 글자를 **여기서 짓지 않는다** — 자동 저장이 만드는 폴더와 같은 이름이다.
 *
 * ⚠️ **반대쪽을 늘 함께 잰다.** 「막힌다」만 재면 기능이 통째로 죽어도 통과한다 — 막히는
 * 값 옆에 **지나가야 하는 값**을 나란히 둔다.
 * ============================================================================
 */

describe("① 🔴 경로 탈출이 **값으로** 막힌다", () => {
  test("🔴 `..` · `.` 로는 한 칸도 못 나간다 — 한글이 섞여도 같다", () => {
    for (const escape of [
      "..",
      ".",
      "../",
      "../다른건",
      "DATA/..",
      "DATA/../../다른건",
      "./DATA",
      "DATA/./측정",
      "..\\다른건",
    ]) {
      assert.equal(readContactFolderPlace(escape), null, `빠져나갔다: ${escape}`);
    }
  });

  test("🔴 절대 경로 · 드라이브 문자 · UNC 도 막힌다", () => {
    for (const absolute of [
      "/etc",
      "/DATA",
      "C:/Windows",
      "c:\\Windows",
      "\\\\192.168.0.222\\2_AS센터",
      "\\DATA",
    ]) {
      assert.equal(readContactFolderPlace(absolute), null, `절대 경로가 지나갔다: ${absolute}`);
    }
  });

  test("🔴 구분자 · 금지 글자 · 제어문자 · 끝의 점이 막힌다", () => {
    for (const bad of [
      "DATA\\측정",
      "DA:TA",
      "DATA?",
      'DA"TA',
      "DATA|측정",
      "DATA\u0000",
      "DATA\n측정",
      "측정.",
      "측정 ",
      "DATA//측정",
      "DATA/",
      "",
    ].slice(0, 11)) {
      assert.equal(readContactFolderPlace(bad), null, `지나갔다: ${JSON.stringify(bad)}`);
    }
  });

  test("🔴 **목록이 감추는 이름**은 자리가 될 수 없다 — 넣었는데 안 보이는 파일이 생긴다", () => {
    for (const hidden of [".측정", "~$측정", "Thumbs.db", "desktop.ini", "DATA/.숨김", "DATA/~$측정"]) {
      assert.equal(readContactFolderPlace(hidden), null, `감추는 이름이 지나갔다: ${hidden}`);
    }
  });

  test("🔵 **반대쪽** — 쓸 수 있는 자리는 그대로 지나간다(막기만 하면 기능이 죽는다)", () => {
    assert.deepEqual(readContactFolderPlace("DATA"), ["DATA"]);
    assert.deepEqual(readContactFolderPlace("공통"), ["공통"]);
    // 한글 · 공백 · 점이 **가운데** 있는 이름은 멀쩡하다(끝에 있을 때만 막힌다).
    assert.deepEqual(readContactFolderPlace("1차 측정"), ["1차 측정"]);
    assert.deepEqual(readContactFolderPlace("2026.12 점검"), ["2026.12 점검"]);
    // 두 겹도 지나간다.
    assert.deepEqual(readContactFolderPlace("DATA/1차 측정"), ["DATA", "1차 측정"]);
    // 🔴 **빈 글자는 거절이 아니다** — 연락서 폴더 바로 아래라는 또렷한 자리다.
    assert.deepEqual(readContactFolderPlace(""), []);
  });

  test("🔴 글자가 아니면 **거절**이다 — 「칸이 없다」와 섞지 않는다", () => {
    // 통로는 `get()` 이 `null` 을 주는 것으로 「칸이 없다」를 가른다. 여기서 null 을 빈
    // 자리로 삼키면 통로마다 기본값이 달라진다(한쪽은 `DATA`, 한쪽은 `공통`).
    for (const value of [null, undefined, 1 as unknown as string, {} as unknown as string]) {
      assert.equal(readContactFolderPlace(value), null, `삼켰다: ${String(value)}`);
    }
  });

  test("마디 하나짜리 판정도 같은 규칙이다 — 저장 모듈이 제 손으로 다시 본다", () => {
    for (const ok of ["DATA", "공통", "1차 측정", "2026.12 점검"]) {
      assert.equal(isContactFolderPlaceSegment(ok), true, ok);
    }
    for (const bad of ["", ".", "..", "a/b", "a\\b", ".숨김", "~$x", "Thumbs.db"]) {
      assert.equal(isContactFolderPlaceSegment(bad), false, bad);
    }
  });
});

describe("② 🔴 **세 겹째가 막힌다** — 서버도 화면도 같은 숫자를 본다", () => {
  test("마디가 셋이면 거절, 둘까지는 지나간다", () => {
    assert.equal(CONTACT_FOLDER_PLACE_MAX_DEPTH, 2);
    // 🔵 표본: 두 겹은 실제로 지나간다(막기만 하면 기능이 죽는다).
    assert.deepEqual(readContactFolderPlace("DATA/1차"), ["DATA", "1차"]);
    assert.equal(readContactFolderPlace("DATA/1차/2026"), null, "세 겹이 지나갔다");
    assert.equal(readContactFolderPlace("a/b/c/d"), null, "네 겹이 지나갔다");
  });

  test("🔴 화면이 쓰는 판정도 **같은 상한**이다 — 들어가기와 [새 폴더]가 함께 막힌다", () => {
    assert.equal(canAddContactFolderDepth([]), true);
    assert.equal(canAddContactFolderDepth(["DATA"]), true);
    // 🔴 두 겹에 서 있으면 더 못 간다 — 거기서 만들면 세 겹이 된다.
    assert.equal(canAddContactFolderDepth(["DATA", "1차"]), false);
    assert.equal(canAddContactFolderDepth(["a", "b", "c"]), false);
  });
});

describe("③ 🔴 **첫 화면은 연락서 폴더 맨 위** (2026-12-10 오후 — 뒤집힌 결정)", () => {
  test("기본 자리가 비어 있다 — 한 겹 들어간 채 열리지 않는다", () => {
    /*
      🔴 그날 **두 번** 바뀐 자리다. 2026-11-18 의 기본 선택은 `공통` 이었고, 그날 낮의
      지시는 「기본 자리를 `DATA` 로」였다. 🔴 쓰는 분이 띄워 보고 뒤집었다 — 맨 위에서
      시작해야 사람이 어디서 출발하는지 안다. **되돌리지 말 것.**
    */
    assert.deepEqual([...CONTACT_FOLDER_PLACE_DEFAULT], []);
    assert.equal(contactFolderPlaceToQuery(CONTACT_FOLDER_PLACE_DEFAULT), "");
    // 🔴 그 자리는 **거절이 아니다** — 통로가 빈 글자를 받아 맨 위로 읽는다.
    assert.deepEqual(readContactFolderPlace(contactFolderPlaceToQuery(CONTACT_FOLDER_PLACE_DEFAULT)), []);
  });

  test("🔴 길 표시의 맨 앞은 **고객 정보가 없는 말**이다", () => {
    // 연락서 폴더의 진짜 이름에는 고객사 · 모델 · L/N · S/N 이 들어 있다.
    assert.equal(CONTACT_FOLDER_PLACE_ROOT_LABEL, "연락서 폴더");
  });

  test("마디를 통로 글자로 잇고 되읽으면 그대로다 — 한글 · 공백이 섞여도", () => {
    for (const place of [[], ["DATA"], ["공통"], ["DATA", "1차 측정"], ["검사 보고서", "2026.12"]]) {
      assert.deepEqual(readContactFolderPlace(contactFolderPlaceToQuery(place)), place, place.join("/"));
    }
  });
});

describe("④ 🔴 **[새 폴더] 이름은 거절형**이다 — 바꿔서 만들지 않는다", () => {
  test("쓸 수 있는 이름은 `null`(= 괜찮다)", () => {
    for (const ok of ["측정", "1차 측정", "2026.12 점검", "DATA", "A".repeat(CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH)]) {
      assert.equal(checkContactFolderNewFolderName(ok), null, ok);
    }
  });

  test("🔴 까닭마다 **다른 말**을 돌려준다 — 사람이 무엇을 고칠지 알아야 한다", () => {
    assert.equal(checkContactFolderNewFolderName(""), CONTACT_FOLDER_NEW_FOLDER_EMPTY_REASON);
    assert.equal(checkContactFolderNewFolderName("   "), CONTACT_FOLDER_NEW_FOLDER_EMPTY_REASON);
    assert.equal(
      checkContactFolderNewFolderName("가".repeat(CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH + 1)),
      CONTACT_FOLDER_NEW_FOLDER_TOO_LONG_REASON
    );
    // 🔴 경로 글자 — 폴더 이름은 경로가 아니다.
    for (const bad of ["a/b", "a\\b", "..", "a..b"]) {
      assert.equal(checkContactFolderNewFolderName(bad), CONTACT_FOLDER_NEW_FOLDER_PATH_REASON, bad);
    }
    // 🔴 다듬기가 글자를 바꾸는 이름 — 바꿔서 만들면 적은 이름과 선 이름이 달라진다.
    for (const bad of ["측정:1", "측정*", "측정?", "측정|1", "측정<1>", "측정."]) {
      assert.equal(checkContactFolderNewFolderName(bad), CONTACT_FOLDER_NEW_FOLDER_CHARACTER_REASON, bad);
    }
    // 🔴 목록이 감추는 이름 — 만들었는데 화면에도 탐색기에도 안 보이는 폴더가 선다.
    for (const bad of [".측정", "~$측정", "Thumbs.db", "desktop.ini"]) {
      assert.equal(checkContactFolderNewFolderName(bad), CONTACT_FOLDER_NEW_FOLDER_HIDDEN_REASON, bad);
    }
  });

  test("🔴 까닭 글귀에 **경로도 루트도 없다** — 화면과 서버가 같은 말을 쓴다", () => {
    for (const reason of [
      CONTACT_FOLDER_NEW_FOLDER_EMPTY_REASON,
      CONTACT_FOLDER_NEW_FOLDER_TOO_LONG_REASON,
      CONTACT_FOLDER_NEW_FOLDER_PATH_REASON,
      CONTACT_FOLDER_NEW_FOLDER_CHARACTER_REASON,
      CONTACT_FOLDER_NEW_FOLDER_HIDDEN_REASON,
    ]) {
      assert.equal(reason.includes("192.168"), false, reason);
      assert.equal(/[A-Za-z]:\\/.test(reason), false, reason);
      assert.ok(reason.length > 0);
    }
    // 길이 상한은 **숫자를 베끼지 않고** 상수에서 온다.
    assert.ok(
      CONTACT_FOLDER_NEW_FOLDER_TOO_LONG_REASON.includes(String(CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH)),
      CONTACT_FOLDER_NEW_FOLDER_TOO_LONG_REASON
    );
  });
});

describe("⑤ 🔴 [새 폴더]의 **고를 거리** (2026-12-10 오후 · 2026-12-11 쓰는 분)", () => {
  test("🔴 수리 건 [파일관리]의 「분류」 칸과 **한 벌**이다 (2026-12-11 — 뒤집은 시험)", () => {
    /*
      🔴 **2026-12-11 에 재는 것이 바뀐 자리다.** 예전 글은 「열둘이고 맨 앞이 `공통`,
      나머지는 2026-11-18 라디오 목록(CONTACT_FOLDER_SAVE_TARGET_CATEGORIES)」이었다.
      쓰는 분이 수리 건 [파일관리]의 「분류」 칸을 가리키며 「내용을 **이 분류들**로」라고
      해서 거리가 그 칸과 같은 한 벌이 됐다. 🔴 **지우지 않고 뒤집는다** — 옛 목록이
      슬그머니 돌아오면 두 화면이 다른 분류를 내놓는다.
    */
    const names = contactFolderNewFolderSuggestions();
    // 🔵 표본: 비어 있지 않은가(빈 목록이면 아래 「없다」들이 전부 공짜로 통과한다).
    assert.ok(names.length > 0, names.join(","));
    // 🔴 그 칸의 목록을 짓는 **그 함수**다(FilesScreen 의 REPAIR_CASE_UPLOAD_CATEGORIES).
    const categories = attachmentCategoriesForOwner("REPAIR_CASE");
    assert.equal(names.length, categories.length, names.join(","));
    assert.equal(names.length, 14, names.join(","));
    // 🔴 이름을 **짓지 않는다** — 분류 폴더 이름을 짓는 그 함수가 지은 글자 그대로다.
    //    손으로 적으면 자동 저장이 만드는 폴더와 이름이 갈려 같은 뜻의 폴더가 둘 생긴다.
    assert.deepEqual(
      names,
      categories.map((category) => contactFolderCategoryFolderName(category))
    );
    // 🔴 차례도 여기서 정하지 않는다 — 분류 목록의 차례 그대로라 인수 사진이 처음이고
    //    「기타는 언제나 맨 끝」이 이 창에서도 지켜진다.
    assert.equal(names[0], "인수 사진", names.join(","));
    assert.equal(names.at(-1), "기타", names.join(","));
    // 🔴 `DATA` 는 [DATA에 저장]이 꽂는 **그 폴더와 같은 글자**여야 한다.
    assert.ok(names.includes(CONTACT_FOLDER_DATA_FOLDER_NAME), names.join(","));
  });

  test("🔴 ① 2026-12-10 에 거둔 **다섯이 하나도 없다** — ② 새 다섯은 다 있다", () => {
    const names = contactFolderNewFolderSuggestions();
    // 🔵 무엇을 재는지 먼저 — 거둔 다섯의 이름표가 실제로 이 글자들인가. 이름표가 바뀌면
    //    아래 「없다」가 엉뚱한 글자를 찾아 공짜로 통과한다.
    const retired = REPAIR_CASE_RETIRED_CATEGORIES.map((category) => attachmentCategoryLabels[category]);
    assert.deepEqual(retired, ["견적서", "오실로스코프 데이터", "로그 파일", "펌웨어", "회로도"]);
    for (const label of retired) {
      assert.equal(names.includes(label), false, `수리 건에서 거둔 분류가 돌아왔다: ${label}`);
    }
    // 🔴 **반대쪽** — 2026-12-11 에 새로 들어온 사진 다섯은 하나도 빠지지 않는다. 위 줄만
    //    재면 목록이 통째로 좁아져도 통과한다.
    for (const label of ["인수 사진", "외관 상태", "수리 중", "수리 후", "출하 사진"]) {
      assert.ok(names.includes(label), `새로 들어와야 할 분류가 없다: ${label}`);
    }
  });

  test("🔴 ③ **`공통` 이 없다** (2026-12-11) — 분류가 아니라 접수가 만드는 자리다", () => {
    /*
      🔴 2026-12-10 까지는 **맨 앞**이 `공통` 이었다. 쓰는 분이 가리킨 목록에 그것이 없어
      내렸다 — 분류가 아니라 **접수가 종류 공통 서류를 넣으며 만드는 자리**이고, 그 폴더는
      자동 저장이 알아서 만든다. 🔵 **길이 막힌 것은 아니다** — 이름 칸에 직접 적으면
      지금도 만들 수 있다(아래 마지막 시험이 그 글자가 쓸 수 있는 이름인지도 잰다).
    */
    const names = contactFolderNewFolderSuggestions();
    // 🔵 무엇을 재는지 — 그 글자가 실제로 `공통` 이다(상수가 바뀌어 공짜로 통과하지 않게).
    assert.equal(CONTACT_FOLDER_COMMON_FOLDER_NAME, "공통");
    assert.equal(names.includes(CONTACT_FOLDER_COMMON_FOLDER_NAME), false, names.join(","));
    // 🔴 **함께 내려간 둘** — 견적서에만 붙는 칸이라 수리 건의 분류 칸에도 없다.
    assert.equal(names.includes("결재 견적서 PDF"), false, names.join(","));
    assert.equal(names.includes("수기 견적서 엑셀"), false, names.join(","));
    // 🔴 **반대쪽** — 서류 분류는 그대로 선다. 「없다」만 재면 목록이 비어도 통과한다.
    for (const label of ["검사 보고서", "수리 보고서", "교산 문서", "고객사 문서", "점검표", "통문증", "수리 의뢰서"]) {
      assert.ok(names.includes(label), `서류 분류가 사라졌다: ${label}`);
    }
  });

  test("🔴 고를 거리가 **그대로 자리가 될 수 있다** — 골라 만든 폴더로 저장이 된다", () => {
    // 고른 글자가 폴더 이름 검사도 · 자리 검사도 지나야 한다. 한쪽만 지나면 만들어 놓고
    // 저장할 수 없는 폴더가 생긴다.
    for (const name of contactFolderNewFolderSuggestions()) {
      assert.equal(checkContactFolderNewFolderName(name), null, `만들 수 없는 이름: ${name}`);
      assert.deepEqual(readContactFolderPlace(name), [name], `자리가 될 수 없는 이름: ${name}`);
    }
  });
});
