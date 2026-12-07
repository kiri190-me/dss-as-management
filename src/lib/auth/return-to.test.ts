import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { safeReturnTo } from "./return-to";

/**
 * ============================================================================
 * 로그인 뒤 돌아갈 곳 — 열린 리다이렉트를 막는 한 곳
 * ============================================================================
 * `?returnTo=` 는 주소창에 그대로 보이는 값이라 누구나 고칠 수 있다. 거른 적 없는
 * 값을 로그인 직후 Location 에 실으면 「DSS 로그인 화면을 거쳐 남의 사이트로
 * 데려가는」 고리가 공짜로 생긴다 — 링크를 받은 사람 눈에는 사내 주소로 시작하는
 * 멀쩡한 로그인이라 피싱으로 쓰기 좋다.
 *
 * 이 함수를 부르는 자리가 다섯이다(전부 「로그인 직후」라 던지면 안 된다):
 *   src/proxy.ts → proxy-rules.currentAddress / loginTarget
 *   src/app/(app)/layout.tsx               (머리말로 받은 값)
 *   src/app/login/page.tsx                 (질의문자열로 받은 값)
 *   src/app/api/auth/sso/start/route.ts    (쿠키에 봉인하기 전)
 *   src/app/api/auth/sso/callback/route.ts (쿠키에서 꺼내 쓰기 전)
 * ============================================================================
 */

/**
 * 제어문자를 **글자로 적지 않고** 만든다.
 *
 * 이 저장소를 고치는 도구를 거치면서 역슬래시 이스케이프가 한 겹 삼켜져
 * **소스에 날 제어문자가 그대로 박히는** 일이 실제로 있었다(NUL 이 박힌 .ts 는
 * 편집기에서도 보이지 않는다). 함수로 만들면 그 길이 아예 없다.
 */
function withCode(prefix: string, code: number, suffix: string): string {
  return `${prefix}${String.fromCharCode(code)}${suffix}`;
}

describe("safeReturnTo", () => {
  test("🔴 이 사이트 안의 경로는 질의문자열·조각까지 그대로 살린다", () => {
    // 먼저 「무엇을 재는지」를 못 박는다 — 전부 "/" 로 떨구는 구현이 아래
    // 거르기 시험만으로는 통과하기 때문이다.
    assert.equal(safeReturnTo("/dashboard"), "/dashboard");
    assert.equal(safeReturnTo("/repair-cases/123"), "/repair-cases/123");
    assert.equal(safeReturnTo("/repair-cases?status=OPEN"), "/repair-cases?status=OPEN");
    assert.equal(
      safeReturnTo("/repair-cases/123?tab=quotes#top"),
      "/repair-cases/123?tab=quotes#top",
    );
    // 사람이 볼 화면인 /api/theme/bypass 는 막지 않는다(그 통로는 쿠키 하나를
    // 굽고 /settings/developer 로 보낸다).
    assert.equal(safeReturnTo("/api/theme/bypass"), "/api/theme/bypass");
  });

  test("값이 없으면 '/' — 던지지 않는다", () => {
    // 부르는 자리가 전부 로그인 직후라, 여기서 예외가 나면 로그인 자체가 끝나지
    // 않는다. 빈 문자열까지 포함해 조용히 "/" 로 떨어져야 한다.
    assert.equal(safeReturnTo(undefined), "/");
    assert.equal(safeReturnTo(null), "/");
    assert.equal(safeReturnTo(""), "/");
  });

  test("🔴 밖을 가리키는 값은 전부 '/' 로 떨어진다", () => {
    assert.equal(safeReturnTo("https://evil.example/x"), "/");
    assert.equal(safeReturnTo("http://evil.example"), "/");
    // 🔴 '/' 로 시작하므로 앞 검사만으로는 통과한다. 브라우저가 프로토콜 상대
    // URL 로 읽어 실제로 밖으로 나간다 — 반드시 따로 막아야 하는 모양이다.
    assert.equal(safeReturnTo("//evil.example"), "/");
    assert.equal(safeReturnTo("//evil.example/path"), "/");
    // 일부 브라우저가 역슬래시를 '/' 로 고쳐 읽어 아래가 '//evil.example' 이 된다.
    assert.equal(safeReturnTo("/\\evil.example"), "/");
    assert.equal(safeReturnTo("/repair-cases\\..\\x"), "/");
    // 경로가 아닌 값.
    assert.equal(safeReturnTo("dashboard"), "/");
    assert.equal(safeReturnTo("javascript:alert(1)"), "/");
  });

  test("🔴 제어문자가 섞이면 '/' — 머리말을 하나 더 끼워 넣는 길이 된다", () => {
    assert.equal(safeReturnTo(withCode("/dashboard", 0x0a, "X-Evil: 1")), "/");
    assert.equal(safeReturnTo(withCode("/dashboard", 0x0d, "X-Evil: 1")), "/");
    assert.equal(safeReturnTo(withCode("/dash", 0x09, "board")), "/");
    assert.equal(safeReturnTo(withCode("/dash", 0x00, "board")), "/");
    // 🔴 0x7f(DEL)도 제어문자다. 경계 **바깥**이라 조건을 `code < 0x20` 하나로만
    // 적으면 이 줄이 조용히 통과한다.
    assert.equal(safeReturnTo(withCode("/dash", 0x7f, "board")), "/");
    // 빈칸(0x20)은 제어문자가 아니다 — 주소에 실제로 나올 수 있으므로 살린다.
    assert.equal(safeReturnTo("/customers?q=a b"), "/customers?q=a b");
  });

  test("길이 상한 — 512자까지 살고 513자부터 떨어진다", () => {
    const justFits = `/${"a".repeat(511)}`;
    const tooLong = `/${"a".repeat(512)}`;
    assert.equal(justFits.length, 512);
    assert.equal(tooLong.length, 513);
    assert.equal(safeReturnTo(justFits), justFits);
    assert.equal(safeReturnTo(tooLong), "/");
  });

  test("🔴 사람이 도착할 곳이 아닌 배관 셋은 '/' 로 떨어진다", () => {
    // 로그인 배관 — 돌아갈 곳으로 적히면 로그인을 마치자마자 다시 로그인 왕복을
    // 시작한다(되돌기). proxy·matcher 가 뚫려도 이것이 셋째 겹이다.
    assert.equal(safeReturnTo("/api/auth"), "/");
    assert.equal(safeReturnTo("/api/auth/sso/start"), "/");
    assert.equal(safeReturnTo("/api/auth/sso/start?returnTo=%2Fdashboard"), "/");
    assert.equal(safeReturnTo("/api/auth/login"), "/");
    assert.equal(safeReturnTo("/API/AUTH/sso/start"), "/");
    // 다른 사내 시스템이 Bearer 토큰으로 부르는 통로 — 브라우저가 가 봐야 401 이다.
    assert.equal(safeReturnTo("/api/v1"), "/");
    assert.equal(safeReturnTo("/api/v1/intakes/2026-0001"), "/");
    // 통합 로그인 포털이 포털 서비스 토큰으로 두드리는 통로.
    assert.equal(safeReturnTo("/api/integration"), "/");
    assert.equal(safeReturnTo("/api/integration/notifications"), "/");
  });

  test("🔴 이웃 주소까지 함께 떨어뜨리지 않는다 — 토막 끝을 본다", () => {
    // 제외를 `startsWith` 하나로 재면 아래가 전부 "/" 가 되는데, 그러면 사람이
    // 보는 화면으로 못 돌아간다. 「막는가」와 「안 막는가」를 같은 묶음에서 함께 센다.
    assert.equal(safeReturnTo("/api/authorize"), "/api/authorize");
    assert.equal(safeReturnTo("/api/v10/x"), "/api/v10/x");
    assert.equal(safeReturnTo("/api/v1extra/parts"), "/api/v1extra/parts");
    assert.equal(safeReturnTo("/api/integrationx"), "/api/integrationx");
    assert.equal(safeReturnTo("/api/attachments/abc/download"), "/api/attachments/abc/download");
  });
});

describe("의존성", () => {
  /**
   * 🔴 **이 파일은 아무것도 import 하지 않아야 한다.** src/proxy.ts 가 (proxy-rules
   * 를 거쳐) 이 파일에 닿는데, 그 자리는 모든 요청마다 돈다. 이 저장소의
   * `@/lib/db` 는 **모듈을 불러오는 순간** 접속 풀을 만들므로, 그 줄기에 닿는
   * 파일을 하나라도 들이면 로그인 되돌리기가 DB 가용성에 매인다.
   *
   * 주석에 적힌 "import" 글자에 걸리지 않도록 블록 주석을 먼저 걷어낸다.
   * (줄 주석은 걷지 않는다 — 걷는 정규식이 코드 속 "//" 문자열까지 잘라 내
   *  재는 대상이 달라진다.)
   */
  test("🔴 return-to.ts 는 import 가 하나도 없다", () => {
    const source = readFileSync(join(process.cwd(), "src/lib/auth/return-to.ts"), "utf8")
      .replace(/\r\n/g, "\n")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    // 걷기가 조용히 망가져 빈 글자를 재고 통과하는 일이 없게 먼저 확인한다.
    assert.match(source, /export function safeReturnTo\(/);
    assert.deepEqual(source.match(/^\s*import\s/gm) ?? [], []);
    assert.deepEqual(source.match(/\brequire\(/g) ?? [], []);
  });
});
