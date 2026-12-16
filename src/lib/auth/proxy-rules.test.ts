import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { NextRequest } from "next/server";

import {
  currentAddress,
  isGuardedPath,
  isScreenRequest,
  loginTarget,
  LOGIN_PATH,
  RETURN_TO_HEADER,
  SESSION_COOKIE_NAME,
} from "./proxy-rules";
import { proxy } from "../../proxy";

/**
 * ============================================================================
 * 🔴 모든 요청이 지나가는 자리 — 잘못 잡으면 아무도 못 들어온다
 * ============================================================================
 * src/proxy.ts 는 이 사이트의 **모든 요청**을 지난다. 여기서 나는 사고는 셋이고
 * 셋 다 조용하다:
 *
 *   1. 🔴 /api/auth/… 를 잡으면 — 로그인하러 가는 요청을 다시 로그인으로 보내
 *      **무한 되돌기**가 된다. 아무도 못 들어온다.
 *   2. 🔴 /api/v1/… · /api/integration/… 을 잡으면 — Bearer 토큰만 들고 오는
 *      외부 호출(포털의 통합 알림함·승인함, PO·재고관리의 조회)이 JSON 대신
 *      303 을 받아 **조용히 깨진다**. 화면에는 아무 표시도 없다.
 *   3. 반대로 제외를 **너무 넓게** 적으면 — 사람이 보는 화면이 함께 빠져 로그인
 *      없이 열려 버린다. 1·2 만 재는 시험은 이쪽을 못 잡는다.
 *
 * 그래서 아래 표는 GUARDED(잡아야 한다)와 UNGUARDED(잡으면 안 된다)를 **한 쌍**
 * 으로 두고, 같은 표를 네 번 돌린다 — isGuardedPath 로, matcher 글자로, 그리고
 * `src/app/api` 아래 **실제 라우트 파일 전수**로.
 *
 * 판정이 두 곳에 적혀 있다는 것이 이 파일의 핵심이다:
 *   · `config.matcher` — Next 가 읽는 **글자 그대로의** 정규식. 상수를 들여와
 *     쓰면 조용히 무시되므로(문서: "values need to be constants") 중복이 강제다.
 *   · `isGuardedPath` — proxy 함수 안에서 한 겹 더 보는 순수 함수.
 * 둘이 어긋나면 한쪽만 고친 사람이 사고를 낸다.
 * ============================================================================
 */

const ROOT = process.cwd();

/** 🔴 줄바꿈을 LF 로 눕혀서 읽는다 — 이 저장소의 소스는 CRLF 가 섞여 있다. */
function readSource(relative: string): string {
  return fs.readFileSync(path.join(ROOT, relative), "utf8").replace(/\r\n/g, "\n");
}

/**
 * 주석을 떼어 낸 코드만. 🔴 **글자로 재는 시험은 주석까지 긁는다** — 「있어야
 * 한다」 쪽은 설명문만으로도 영영 통과한다. 설명을 지우는 대신 재는 쪽을 좁힌다.
 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

/* ── 잡아야 하는 주소 / 잡으면 안 되는 주소 ──────────────────────────────
   아래 셋째 묶음에서 matcher 글자와 isGuardedPath 를 **같은 표로** 견준다.
   그래서 여기에는 질의문자열 없이 경로만 적는다 — matcher 는 경로만 본다. */

const GUARDED: [string, string][] = [
  ["/", "루트 — /dashboard 로 보내는 화면"],
  ["/dashboard", "첫 화면"],
  ["/repair-cases", "수리 건 목록"],
  ["/repair-cases/123", "수리 건 상세 — 알림을 눌러 바로 오는 자리"],
  ["/domestic-orders/45", "내자 상세"],
  ["/settings/developer", "개발자 설정 화면"],
  ["/users", "사용자 관리"],
  [
    "/pending-approval",
    "승인 대기 화면 — 세션이 있어야 보인다. 일부러 잡는다(page.tsx 가 readSession 으로 직접 막는다)",
  ],
  [
    "/api/attachments/abc/download",
    "🔴 세션 쿠키로 부르는 통로 — /api 라고 통째로 빼면 이런 자리가 함께 빠진다",
  ],
  ["/api/quotes/next-number", "같은 까닭 — 사람이 쿠키로 부르는 통로"],
  ["/api/theme", "🔴 /api/theme/bypass 의 **윗 토막** — 제외는 그 한 통로뿐이다"],
  ["/api/theme/bypassx", "🔴 bypass 로 시작하지만 다른 주소다(가상) — 토막 끝을 본다"],
  ["/api/authorize", "🔴 /api/auth 로 시작하지만 다른 주소다 — 토막 단위로 견뎌야 한다"],
  [
    "/api/v10/x",
    "🔴 /api/v1 로 시작하지만 다른 주소다(가상의 v10) — 제외 규칙이 너무 넓으면 이런 이웃까지 빠지는데, " +
      "그것이 바로 사람이 보는 화면이 뚫리는 길이다",
  ],
  ["/api/v1extra/parts", "🔴 /api/v1 뒤에 바로 다른 글자가 붙는 주소(가상)"],
  ["/api/integrationx", "🔴 /api/integration 로 시작하지만 다른 주소다(가상)"],
  ["/logindepot", "login 으로 시작하지만 다른 주소다"],
];

const UNGUARDED: [string, string][] = [
  ["/api/auth", "🔴 로그인 통로의 뿌리"],
  ["/api/auth/", "🔴 로그인 통로(끝 슬래시)"],
  ["/api/auth/sso/start", "🔴 로그인 통로 — 잡으면 무한 되돌기"],
  ["/api/auth/sso/callback", "🔴 포털이 돌려보내는 자리"],
  ["/api/auth/sso/backchannel-logout", "🔴 포털이 뒤로 부르는 자리"],
  ["/api/auth/login", "🔴 데모 로그인 통로"],
  ["/api/auth/logout", "🔴 로그아웃 — 잡으면 로그아웃이 로그인으로 간다"],
  [
    "/API/AUTH/sso/start",
    "🔴 대소문자를 바꿔도 로그인 통로다 — Next 는 matcher 를 대소문자 구분 없이 컴파일한다",
  ],
  ["/api/v1", "🔴 Bearer 토큰으로 부르는 통로의 뿌리(checkSharedApiToken)"],
  ["/api/v1/", "🔴 같은 통로(끝 슬래시)"],
  ["/api/v1/intakes/2026-0001", "🔴 PO 가 접수 번호를 읽어 가는 통로"],
  ["/api/v1/product-models", "🔴 모델 목록을 읽어 가는 통로"],
  ["/api/v1/users", "🔴 사용자 목록을 읽어 가는 통로"],
  ["/api/v1/domestic-orders/45/completion", "🔴 완료를 알려 오는 쓰기 통로(checkWriteApiToken)"],
  ["/api/integration", "🔴 포털 서비스 토큰으로 부르는 통로의 뿌리"],
  ["/api/integration/", "🔴 같은 통로(끝 슬래시)"],
  ["/api/integration/approvals", "🔴 포털의 통합 승인함이 두드리는 자리"],
  ["/api/integration/notifications", "🔴 포털의 통합 알림함이 두드리는 자리 — 증상이 「알림이 없다」뿐이다"],
  [
    "/api/theme/bypass",
    "🔴 화면이 안 보일 때의 탈출구 — 로그인 뒤로 숨기면 그 라우트가 막으려던 상태가 그대로 돌아온다",
  ],
  ["/api/theme/bypass/", "🔴 같은 통로(끝 슬래시)"],
  ["/login", "로그인 화면 — 잡으면 되돌기"],
  ["/login/", "같은 화면(끝 슬래시)"],
  ["/_next/static/chunks/main.js", "Next 내부 자산"],
  ["/_next/image", "이미지 최적화"],
  ["/_next/webpack-hmr", "개발 서버의 새로고침 통로"],
  ["/favicon.ico", "정적 파일"],
  ["/manifest.webmanifest", "정적 파일(app/manifest.ts 가 내준다)"],
  ["/theme-init.js", "루트 레이아웃이 읽어 넣는 public 파일"],
];

/* ── 1. 잡아야 하는 주소 ──────────────────────────────────────────────── */

describe("isGuardedPath", () => {
  test("🔴 사람이 보는 화면과 쿠키로 부르는 통로는 잡는다", () => {
    // 표가 비어서 공짜로 통과하지 않게 먼저 센다.
    assert.ok(GUARDED.length >= 15, "GUARDED 표가 비었거나 너무 줄었다");
    for (const [pathname, why] of GUARDED) {
      assert.equal(isGuardedPath(pathname), true, `${pathname} — ${why}`);
    }
  });

  test("🔴 로그인 통로(/api/auth/…)는 잡지 않는다 — 잡으면 무한 되돌기다", () => {
    // 이 묶음이 이 파일에서 가장 중요하다. 여기가 깨지면 로그인하러 가는 요청이
    // 다시 로그인으로 가고, 사이트에 아무도 들어오지 못한다.
    const loginPlumbing = UNGUARDED.filter(([p]) => p.toLowerCase().includes("/api/auth"));
    assert.ok(loginPlumbing.length >= 7, "로그인 통로 표본이 줄었다");
    for (const [pathname, why] of loginPlumbing) {
      assert.equal(isGuardedPath(pathname), false, `${pathname} — ${why}`);
    }
  });

  test("🔴 토큰으로 부르는 통로 · 탈출구 · 로그인 화면 · 정적 파일도 잡지 않는다", () => {
    assert.ok(UNGUARDED.length >= 25, "UNGUARDED 표가 비었거나 너무 줄었다");
    for (const [pathname, why] of UNGUARDED) {
      assert.equal(isGuardedPath(pathname), false, `${pathname} — ${why}`);
    }
  });

  test("주소로 보이지 않는 값에는 손대지 않는다", () => {
    assert.equal(isGuardedPath(""), false);
    assert.equal(isGuardedPath("dashboard"), false);
    assert.equal(isGuardedPath("https://evil.example/x"), false);
  });
});

/* ── 2. 🔴 매처 글자와 판정이 어긋나지 않는다 ────────────────────────── */

/**
 * src/proxy.ts 에 **글자로** 적힌 matcher 를 읽어 정규식으로 만든다.
 *
 * 왜 글자를 읽는가: Next 는 matcher 를 빌드 때 정적으로 읽는다. 상수를 들여와
 * 쓰면 무시되므로 이 판정만은 중복이 강제된다 — 그 중복이 갈라지지 않는지를
 * 보는 것이 이 시험이다.
 */
function matcherFromSource(): RegExp {
  const source = readSource("src/proxy.ts");
  const found = source.match(/matcher:\s*\[\s*("(?:[^"\\]|\\.)*")/);
  assert.ok(found, "src/proxy.ts 에서 config.matcher 를 찾지 못했습니다");
  // 큰따옴표 문자열이라 JSON 으로 그대로 풀린다. 역슬래시가 한 겹 삼켜졌다면
  // 여기서 바로 터진다 — 그 편이 조용히 다른 정규식이 되는 것보다 낫다.
  const pattern: string = JSON.parse(found[1]);
  return new RegExp(`^${pattern}[/#?]?$`, "i");
}

describe("config.matcher", () => {
  test("🔴 matcher 와 isGuardedPath 가 같은 답을 낸다", () => {
    const matcher = matcherFromSource();
    for (const [pathname, why] of [...GUARDED, ...UNGUARDED]) {
      assert.equal(
        matcher.test(pathname),
        isGuardedPath(pathname),
        `${pathname} — ${why}\n  matcher 와 isGuardedPath 가 갈렸습니다. 한쪽만 고친 것이 아닌지 보세요.`,
      );
    }
  });

  test("🔴 matcher 는 글자 그대로 적혀 있다 — 상수를 들여오면 조용히 무시된다", () => {
    const code = stripComments(readSource("src/proxy.ts"));
    const found = code.match(/matcher:\s*\[([\s\S]*?)\]/);
    assert.ok(found, "config.matcher 를 찾지 못했습니다");
    // 따옴표로 시작하지 않으면 변수를 넣은 것이다. Next 가 그것을 무시하면
    // proxy 가 정적 파일·HMR 까지 포함한 **모든 요청**에서 돈다.
    assert.match(found[1].trim(), /^"/);
  });
});

/* ── 3. 🔴 실제 라우트 파일 전수 — 「빠지는가」와 「여전히 잡는가」를 함께 ── */

/** `src/app/api` 아래 route.ts 를 전부 찾아 URL 경로로 바꾼다. */
function apiRoutePaths(): string[] {
  const apiDir = path.join(ROOT, "src/app/api");
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name === "route.ts" || entry.name === "route.tsx") {
        const url = `/api/${path
          .relative(apiDir, dir)
          .split(path.sep)
          .join("/")}`;
        // `[id]` 같은 동적 토막은 실제로 올 법한 값으로 바꾼다 — 대괄호가
        // 그대로 있어도 판정은 같지만, 실제 주소로 재는 편이 거짓 통과가 적다.
        found.push(url.replace(/\[\.{3}[^\]]+\]/g, "a/b").replace(/\[[^\]]+\]/g, "sample"));
      }
    }
  };
  walk(apiDir);
  return found.sort();
}

describe("실제 API 라우트 전수", () => {
  /**
   * 🔴 「통로가 빠지는가」만 재면 제외를 아무리 넓게 적어도 통과한다. 그래서 같은
   * 묶음에서 **나머지 전부가 여전히 잡히는가**를 함께 센다 — 둘을 떼어 놓으면
   * `/api` 를 통째로 빼 놓고도 초록이다.
   */
  test("🔴 토큰으로 자기를 밝히는 통로와 탈출구만 빠진다 — 나머지 통로는 그대로 잡힌다", () => {
    const routes = apiRoutePaths();
    // 걷기가 조용히 망가져 0개를 찾고 통과하는 일이 없게 먼저 확인한다.
    assert.ok(routes.length >= 45, `src/app/api 아래 route.ts 를 ${routes.length}개만 찾았다`);

    const unguarded = routes.filter((route) => !isGuardedPath(route));
    assert.deepEqual(
      unguarded,
      [
        // 로그인 배관 다섯 — 잡으면 무한 되돌기.
        "/api/auth/login",
        "/api/auth/logout",
        "/api/auth/sso/backchannel-logout",
        "/api/auth/sso/callback",
        "/api/auth/sso/start",
        // 포털이 포털 서비스 토큰으로 두드리는 다섯(verifyPortalServiceToken).
        "/api/integration/approval-history",
        "/api/integration/approvals",
        "/api/integration/delegations",
        "/api/integration/notification-settings",
        "/api/integration/notifications",
        // 화면이 안 보일 때의 탈출구 — 로그인을 요구하면 고칠 수 없는 상태가 된다.
        "/api/theme/bypass",
        // 다른 사내 시스템이 Bearer 토큰으로 부르는 **다섯**(checkSharedApiToken /
        // checkWriteApiToken). 🔵 `deliveries` 는 2026-12-16 에 늘었다 — RF 이슈관리가
        // [출장 일정]의 날짜를 내자 납품일에 맞출 때 **여럿을 한 번에** 묻는다.
        "/api/v1/domestic-orders/sample/completion",
        "/api/v1/intakes/deliveries",
        "/api/v1/intakes/sample",
        "/api/v1/product-models",
        "/api/v1/users",
      ],
      "proxy 가 비켜 주는 통로 목록이 달라졌다 — 새 통로가 생겼거나 제외가 넓어졌다",
    );

    // 그리고 나머지 전부는 여전히 잡힌다. 이 쪽을 빼면 위 목록은 제외를 넓게 적어도
    // 통과한다(목록이 「빠진 것」만 보기 때문이다).
    const guarded = routes.filter((route) => isGuardedPath(route));
    assert.equal(guarded.length, routes.length - 16);
    assert.ok(guarded.length >= 30, `잡히는 통로가 ${guarded.length}개뿐이다 — 제외가 너무 넓다`);
    for (const must of [
      "/api/attachments/sample/download",
      "/api/quotes/next-number",
      "/api/repair-cases/sample/attachments",
    ]) {
      assert.ok(guarded.includes(must), `${must} 가 더 이상 잡히지 않는다`);
    }
  });
});

/* ── 4. 가려던 주소를 어떻게 싣는가 ─────────────────────────────────── */

describe("currentAddress", () => {
  test("경로와 질의문자열이 그대로 살아서 실린다", () => {
    assert.equal(currentAddress("/", ""), "/");
    assert.equal(currentAddress("/dashboard", ""), "/dashboard");
    assert.equal(currentAddress("/repair-cases/123", ""), "/repair-cases/123");
    assert.equal(currentAddress("/repair-cases", "?status=OPEN"), "/repair-cases?status=OPEN");
  });

  test("🔴 로그인 통로를 가리키는 주소는 되돌아갈 곳이 되지 못한다", () => {
    // matcher 와 isGuardedPath 가 둘 다 뚫린 최악의 경우에도 되돌기가 생기지
    // 않는다 — safeReturnTo 가 세 번째 겹이다.
    assert.equal(currentAddress("/api/auth/sso/start", "?returnTo=%2Fdashboard"), "/");
    assert.equal(currentAddress("/api/auth/sso/callback", "?code=x"), "/");
  });

  test("🔴 머리말에 그대로 실을 수 있는 형태로만 돌려준다 — 한글 주소에서 proxy 가 죽지 않게", () => {
    // 요청 머리말의 값은 ByteString 이라 한글을 그대로 넣으면 그 자리에서
    // TypeError 가 난다. proxy 가 이 값을 머리말에 싣기 때문에 실제로 일어난다.
    // 🔴 A/S 는 목록 찾기 상자(품명·고객사명)가 주소 상태로 가므로 특히 위험하다.
    const raw = "/repair-cases?q=계측기";
    assert.throws(() => new Headers().set(RETURN_TO_HEADER, raw), TypeError);

    const value = currentAddress("/repair-cases", "?q=계측기");
    assert.doesNotThrow(() => new Headers().set(RETURN_TO_HEADER, value));
    assert.notEqual(value, raw);
    assert.equal(value, "/repair-cases?q=%EA%B3%84%EC%B8%A1%EA%B8%B0");
    // 잃는 것이 없다 — 풀면 같은 주소다.
    assert.equal(decodeURIComponent(value), raw);
  });

  test("🔴 밖을 가리키는 값은 첫 화면으로 떨군다", () => {
    // 판정 자체는 return-to.ts 의 safeReturnTo 가 맡는다(그쪽 시험이 자세히 본다).
    // 여기서는 proxy-rules 가 그 판정을 **거치기는 하는지**만 확인한다.
    assert.equal(currentAddress("//evil.example", ""), "/");
    assert.equal(loginTarget("//evil.example"), LOGIN_PATH);
  });
});

describe("loginTarget", () => {
  test("🔴 로그인 **화면**으로 보낸다 — 포털 통로로 곧장 보내지 않는다", () => {
    // 데모 모드(LOGIN_MODE≠sso)에서 /api/auth/sso/start 는 404 JSON 이다. 거기로
    // 보내면 통합 로그인을 안 쓰는 환경에서 화면 대신 JSON 이 뜬다. 그리고 SSO
    // 모드에서도 그 화면이 「로그인이 거절된 까닭」을 보여주는 자리다.
    assert.equal(LOGIN_PATH, "/login");
    assert.equal(loginTarget("/"), "/login");
  });

  test("돌아갈 곳을 질의문자열로 단다", () => {
    assert.equal(loginTarget("/repair-cases/123"), "/login?returnTo=%2Frepair-cases%2F123");
    assert.equal(
      loginTarget(currentAddress("/repair-cases", "?status=OPEN")),
      "/login?returnTo=%2Frepair-cases%3Fstatus%3DOPEN",
    );
  });

  test("🔴 로그인으로 보내는 주소 자신이 다시 잡히지 않는다 — 되돌기가 없다", () => {
    for (const candidate of [
      "/",
      "/dashboard",
      "/repair-cases/123?tab=quotes",
      "/api/auth/sso/start",
      "//evil.example",
      "/login",
    ]) {
      const target = loginTarget(candidate);
      const { pathname } = new URL(target, "http://example.invalid");
      assert.equal(
        isGuardedPath(pathname),
        false,
        `loginTarget("${candidate}") 가 proxy 에 다시 잡히는 곳(${pathname})을 가리킨다 — 무한 되돌기다`,
      );
    }
  });

  test("🔴 로그인 통로를 그대로 열면 returnTo 가 붙지 않는다", () => {
    assert.equal(loginTarget("/api/auth/sso/start"), LOGIN_PATH);
    assert.equal(loginTarget("/login"), `${LOGIN_PATH}?returnTo=%2Flogin`);
  });
});

/* ── 5. 구조 — 무엇이 어디에 있고 무엇에 닿지 않는가 ────────────────── */

const proxyCode = stripComments(readSource("src/proxy.ts"));
const layoutCode = stripComments(readSource("src/app/(app)/layout.tsx"));
const loginPageCode = stripComments(readSource("src/app/login/page.tsx"));
const sessionCode = stripComments(readSource("src/lib/auth/session.ts"));
const startCode = stripComments(readSource("src/app/api/auth/sso/start/route.ts"));
const callbackCode = stripComments(readSource("src/app/api/auth/sso/callback/route.ts"));

describe("배관 구조", () => {
  test("🔴 Next 16 의 이름으로 놓여 있다 — src/proxy.ts 의 proxy 함수", () => {
    // Next 16 에서 middleware 가 proxy 로 바뀌었다. 옛 이름으로 둔 파일은
    // **조용히 안 돈다** — 그러면 로그인 없이 연 주소가 전부 첫 화면으로 떨어지고
    // 아무도 그 까닭을 모른다.
    assert.ok(fs.existsSync(path.join(ROOT, "src/proxy.ts")), "src/proxy.ts 가 없습니다");
    assert.equal(
      fs.existsSync(path.join(ROOT, "src/middleware.ts")),
      false,
      "src/middleware.ts 는 Next 16 에서 더 이상 그 이름으로 불리지 않습니다",
    );
    assert.match(proxyCode, /export function proxy\(request: NextRequest\)/);
  });

  test("🔴 proxy 는 쿠키가 있는지만 본다 — 세션 해석·DB 에 닿지 않는다", () => {
    // 이 자리는 미리 가져오는 요청까지 포함해 모든 요청마다 돈다. 여기에 세션
    // 해석이나 DB 가 들어오면 사이트 전체가 그 왕복만큼 느려지고, 접속 풀이 모든
    // 요청의 경로에 묶인다. 진짜 판정은 화면 틀이 그대로 한다.
    assert.match(proxyCode, /request\.cookies\.has\(SESSION_COOKIE_NAME\)/);
    for (const forbidden of [
      "@/lib/auth/session",
      "@/lib/db",
      "@/lib/config",
      "readSession",
      "parseSessionToken",
      "verifyToken",
      "drizzle",
    ]) {
      assert.equal(
        proxyCode.includes(forbidden),
        false,
        `src/proxy.ts 가 ${forbidden} 에 닿습니다 — proxy 에서 인증을 판정하지 않습니다`,
      );
    }
  });

  test("🔴 303 이고, 되돌릴 곳은 NextResponse.redirect 로 만든다", () => {
    // 303: 307 이면 세션이 끊긴 채 보낸 POST(서버 액션)가 GET 만 받는 로그인
    // 화면으로 그대로 POST 되어 405 가 된다.
    assert.match(proxyCode, /status: 303/);
    assert.match(proxyCode, /"cache-control": "no-store"/);

    // 🔴 **여기서만은 절대 URL 이다.** 이 저장소의 api/auth/* 는 상대 경로
    // Location 을 손으로 만드는데(폰이 못 따라가는 localhost 사고), proxy 에서
    // 같은 모양을 쓰면 **그 자리에서 죽는다** — Next 의 proxy 어댑터가 응답의
    // Location 을 base 없이 `new NextURL(location, …)` 로 다시 읽어
    // `TypeError: Invalid URL` 이 된다(2026-12-07 실측).
    assert.match(
      proxyCode,
      /NextResponse\.redirect\(new URL\(loginTarget\(returnTo\), request\.nextUrl\)/,
    );
    assert.equal(
      /headers:\s*\{[^}]*Location:/.test(proxyCode),
      false,
      "Location 을 손으로 적고 있습니다 — 상대 경로면 Next 어댑터가 그 자리에서 죽습니다",
    );
    // 실제로 죽는지 여기서 한 번 재 본다. 어댑터가 하는 것과 같은 호출이다.
    assert.throws(() => new URL(loginTarget("/repair-cases/123")), TypeError);
  });

  test("가려던 주소가 화면 틀까지 가는 길", () => {
    // proxy 가 **요청** 머리말에 싣고(응답 머리말이 아니다 — 그것은 브라우저로
    // 나간다), 화면 틀이 그것을 읽어 loginTarget 으로 넘긴다.
    assert.match(proxyCode, /NextResponse\.next\(\{ request: \{ headers \} \}\)/);
    assert.match(proxyCode, /headers\.set\(RETURN_TO_HEADER, returnTo\)/);

    assert.match(layoutCode, /\(await headers\(\)\)\.get\(RETURN_TO_HEADER\)/);
    assert.match(layoutCode, /redirect\(loginTarget\(requestedAddress \?\? "\/"\)\)/);
  });

  test("🔴 쿠키 이름이 session.ts 와 같다", () => {
    // proxy-rules.ts 는 session.ts 를 직접 import 하는 대신(그 파일이 next/headers
    // 를 끌고 오므로) 이름을 한 번 더 적는다. 두 값이 갈라지면 proxy 가 **늘
    // 「쿠키 없음」으로 보고 로그인한 사람까지 로그인 화면으로 되돌린다**.
    assert.equal(SESSION_COOKIE_NAME, "dss_session");
    assert.match(
      sessionCode,
      new RegExp(`export const SESSION_COOKIE_NAME = "${SESSION_COOKIE_NAME}";`),
    );
  });
});

/* ── 6. 🔴 승인 대기 갈래는 돌아갈 주소를 쓰지 않는다 ───────────────── */

describe("승인 대기", () => {
  /**
   * 승인 대기 중인 사람은 아직 안쪽 화면을 볼 자격이 없다. 돌아갈 주소를 쓰면
   * 승인도 안 났는데 안쪽으로 보내려다 다시 튕기는 **왕복**이 생기고, 그 왕복은
   * 주소창에 흔적을 안 남겨 「눌렀는데 아무 일도 안 일어난다」로만 보인다.
   */
  test("🔴 콜백: 승인됐을 때만 returnTo 를 쓴다 — 아니면 /pending-approval 로 못 박는다", () => {
    assert.match(callbackCode, /const returnTo = safeReturnTo\(decoded\.returnTo\);/);
    // 세 갈래가 한 식에 모여 있다. 글자 그대로 못 박아, 승인 갈래를 건드리면
    // 이 줄이 먼저 깨지게 한다.
    const destination = callbackCode.match(/const destination =[\s\S]*?;/);
    assert.ok(destination, "destination 을 정하는 자리를 찾지 못했다");
    assert.match(destination[0], /approvalStatus === "APPROVED"/);
    assert.match(destination[0], /returnTo === "\/"\s*\?\s*"\/dashboard"\s*:\s*returnTo/);
    assert.match(destination[0], /:\s*"\/pending-approval"/);
    // 🔴 승인 대기 쪽에 returnTo 가 섞여 들어오지 않았는지 — 승인 갈래를 지난
    // 뒤에 returnTo 가 다시 나오면 안 된다.
    const pendingAt = destination[0].indexOf('"/pending-approval"');
    assert.equal(
      destination[0].slice(pendingAt).includes("returnTo"),
      false,
      "승인 대기 갈래가 돌아갈 주소를 쓰고 있다",
    );
  });

  test("🔴 화면 틀: 승인 대기로 보낼 때는 아무 주소도 싣지 않는다", () => {
    // loginTarget 을 부르는 자리는 **정확히 둘**이다(세션 없음 · 계정 못 품).
    // 승인 대기 갈래가 그 셋째가 되면 이 수가 늘어 바로 걸린다.
    assert.equal((layoutCode.match(/loginTarget\(/g) ?? []).length, 2);
    assert.match(layoutCode, /redirect\("\/pending-approval"\);/);
  });
});

/* ── 7. 로그인 화면이 통합 로그인 통로까지 이어 나른다 ──────────────── */

describe("로그인 화면", () => {
  test("🔴 자동 이동과 단추가 **같은 주소**를 쓴다 — 한쪽만 이으면 그 길로 온 사람만 잃는다", () => {
    assert.match(loginPageCode, /const \{ error, returnTo \} = await searchParams;/);
    assert.match(loginPageCode, /const startHref = ssoStartHref\(returnTo\);/);
    // 자동 이동(오류 없이 들어왔을 때)
    assert.match(loginPageCode, /if \(ssoMode && !error\) \{\s*redirect\(startHref\);/);
    // 단추(오류가 있어 화면이 그려졌을 때)
    assert.match(loginPageCode, /href=\{startHref\}/);
    // 🔴 통합 로그인 통로 주소가 글자로 적힌 자리는 **한 곳**뿐이다. 둘이 되면
    // 한쪽만 고쳐져 갈라진다.
    assert.equal((loginPageCode.match(/\/api\/auth\/sso\/start/g) ?? []).length, 1);
    assert.match(loginPageCode, /const SSO_START_PATH = "\/api\/auth\/sso\/start";/);
  });

  test("🔴 로그인 화면은 그대로 남아 있다 — 자동 이동도 단추도 폼도", () => {
    // 되돌아갈 주소를 잇는 일이 이 화면을 없애는 쪽으로 번지지 않게 못 박는다.
    assert.match(loginPageCode, /redirect\(user\.approvalStatus === "APPROVED"/);
    assert.match(loginPageCode, /DSS 통합 로그인으로 계속/);
    assert.match(loginPageCode, /action="\/api\/auth\/login"/);
  });

  test("🔴 질의문자열로 온 값은 반드시 safeReturnTo 를 거친다", () => {
    assert.match(loginPageCode, /function ssoStartHref\(returnTo: string \| undefined\): string/);
    assert.match(loginPageCode, /const target = safeReturnTo\(returnTo\);/);
    assert.match(loginPageCode, /if \(target === "\/"\) return SSO_START_PATH;/);
  });
});

/* ── 8. 왕복 쿠키에 봉인하고 꺼내 쓴다 ──────────────────────────────── */

describe("SSO 왕복", () => {
  test("🔴 start 가 거른 값만 봉인한다", () => {
    assert.match(
      startCode,
      /const returnTo = safeReturnTo\(request\.nextUrl\.searchParams\.get\("returnTo"\)\);/,
    );
    // 서명되는 payload 에 들어가야 한다 — 질의문자열로 포털에 넘겼다 되받으면
    // 그 사이에 누구나 고칠 수 있다.
    const transaction = startCode.match(/const transaction: SsoTransaction = \{[\s\S]*?\};/);
    assert.ok(transaction, "transaction 을 만드는 자리를 찾지 못했다");
    assert.match(transaction[0], /returnTo,/);
    assert.match(startCode, /signPayload\(transaction, secret\)/);
    // 🔴 포털로 나가는 authorize 주소에는 싣지 않는다(포털이 알 까닭도 없고,
    // 거기 실으면 고칠 수 있는 자리가 하나 더 생긴다).
    const authorize = startCode.match(/authorizeUrl\.search = new URLSearchParams\(\{[\s\S]*?\}\)/);
    assert.ok(authorize, "authorize 주소를 만드는 자리를 찾지 못했다");
    assert.equal(authorize[0].includes("returnTo"), false);
  });

  test("🔴 타입에 칸이 있고, 옛 쿠키(칸이 없는 것)도 받아 준다", () => {
    const transactionType = stripComments(readSource("src/lib/auth/sso-transaction.ts"));
    // 물음표가 붙어 있어야 한다 — 수명이 10분이라 배포 순간 왕복 중이던 로그인이
    // 칸 없는 쿠키로 돌아온다.
    assert.match(transactionType, /returnTo\?: string;/);
    // 그리고 콜백의 모양 검사가 이 칸을 **요구하지 않아야** 한다(요구하면 그
    // 로그인이 "expired" 로 떨어진다).
    const guard = callbackCode.match(/function isTransaction\([\s\S]*?\n\}/);
    assert.ok(guard, "isTransaction 을 찾지 못했다");
    assert.equal(
      guard[0].includes("returnTo"),
      false,
      "모양 검사가 returnTo 를 요구한다 — 배포 순간 왕복 중이던 로그인이 전부 떨어진다",
    );
  });
});

/* ── 9. 🔴 쿠키가 없을 때 — 화면을 여는 요청이냐, 화면 안에서 보낸 요청이냐 ──
   ============================================================================
   🔴 이 묶음만은 순수 함수가 아니라 **proxy 함수 자체를 돌린다.** 위 묶음들이
   보는 것은 「무엇을 잡는가」이고, 여기서 보는 것은 「잡아서 무엇을 돌려주는가」
   다 — 상태 코드와 본문은 소스 글자로 재면 「있는가」만 통과하고 **뒤집혀 있어도
   모른다.**

   여기서 틀리면 나는 사고가 특히 크다: 화면을 여는 요청까지 401 로 보내면
   사이트가 통째로 흰 화면이 된다. 그래서 **양쪽을 같은 표로 함께** 센다.
   ============================================================================ */

const ORIGIN = "http://localhost:3000";

/** 쿠키 없이 이 주소를 두드린다. 머리말은 브라우저가 붙이는 값을 흉내 낸다. */
function withoutCookie(pathAndSearch: string, headers: Record<string, string>) {
  return proxy(new NextRequest(`${ORIGIN}${pathAndSearch}`, { headers }));
}

/** 세션 쿠키를 들고 두드린다. 값은 보지 않으므로(있는지만 본다) 아무 글자나 된다. */
function withCookie(pathAndSearch: string, headers: Record<string, string>) {
  return proxy(
    new NextRequest(`${ORIGIN}${pathAndSearch}`, {
      headers: { ...headers, cookie: `${SESSION_COOKIE_NAME}=whatever` },
    }),
  );
}

/** 화면을 여는 요청 — 303 이어야 한다(오늘까지의 동작 그대로). */
const SCREEN_HEADERS: [Record<string, string>, string][] = [
  [{ "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }, "주소창에 치거나 링크를 누른 것"],
  [{ "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" }, "<iframe> 안에서 문서를 여는 것 — 거기도 문서다"],
  [{ "sec-fetch-mode": "navigate" }, "Mode 만 오는 쪽"],
  [{ "sec-fetch-dest": "document" }, "Dest 만 오는 쪽"],
  [{}, "🔴 머리말이 아예 없다 — 구형 브라우저·curl. 모르면 지금 동작(303)을 지킨다"],
  [{ "SEC-FETCH-MODE": "NAVIGATE" }, "대소문자가 달라도 화면이다"],
];

/** 이미 열린 화면 **안에서** 보낸 요청 — 401 이어야 한다. */
const IN_SCREEN_HEADERS: [Record<string, string>, string][] = [
  [{ "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" }, "fetch() — 화면 안에서 보내는 요청"],
  [{ "sec-fetch-mode": "same-origin", "sec-fetch-dest": "empty" }, "XMLHttpRequest · 같은 출처 fetch"],
  [{ "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" }, "<img src> — 깨진 그림으로 보인다"],
  [{ "sec-fetch-mode": "no-cors", "sec-fetch-dest": "script" }, "<script src>"],
];

/**
 * 🔴 401 의 본문. **proxy.ts 를 보고 베끼지 않고 여기 따로 적는다** — 같은 곳을
 * 두 번 읽으면 뒤집혀도 통과한다. 모양을 고치려면 두 파일을 함께 고쳐야 한다.
 */
const UNAUTHENTICATED_BODY = { error: "로그인이 필요합니다.", code: "UNAUTHENTICATED" };

describe("쿠키가 없을 때 — 화면을 여는 요청이냐, 화면 안에서 보낸 요청이냐", () => {
  test("🔴 화면을 여는 요청과 화면 안의 요청을 가른다 — isScreenRequest", () => {
    // 표가 비어 있으면 아래 단언이 한 번도 안 돌고도 통과한다. 먼저 센다.
    assert.ok(SCREEN_HEADERS.length >= 6 && IN_SCREEN_HEADERS.length >= 4);
    for (const [headers, why] of SCREEN_HEADERS) {
      assert.equal(isScreenRequest(new Headers(headers)), true, `${JSON.stringify(headers)} — ${why}`);
    }
    for (const [headers, why] of IN_SCREEN_HEADERS) {
      assert.equal(isScreenRequest(new Headers(headers)), false, `${JSON.stringify(headers)} — ${why}`);
    }
  });

  test("🔴 쿠키가 없고 화면을 여는 요청이면 303 — 가려던 주소를 싣고 로그인으로", () => {
    // 🔴 이 단언이 깨지면 사이트에 아무도 못 들어온다. 새 갈래를 더하면서 가장
    // 먼저 지켜야 하는 것이다.
    const expected = new URL(
      loginTarget(currentAddress("/repair-cases", "?status=OPEN")),
      ORIGIN,
    ).toString();

    for (const [headers, why] of SCREEN_HEADERS) {
      const response = withoutCookie("/repair-cases?status=OPEN", headers);
      assert.equal(response.status, 303, `${JSON.stringify(headers)} — ${why}`);
      assert.equal(response.headers.get("location"), expected, `${why} — 가려던 주소가 실리지 않았습니다`);
      assert.equal(response.headers.get("cache-control"), "no-store");
    }
  });

  test("🔴 쿠키가 없고 화면 안에서 보낸 요청이면 401 — 되돌리지 않는다", async () => {
    for (const [headers, why] of IN_SCREEN_HEADERS) {
      const response = withoutCookie("/repair-cases?status=OPEN", headers);
      assert.equal(response.status, 401, `${JSON.stringify(headers)} — ${why}`);
      // 🔴 되돌리지 않는다. Location 이 남아 있으면 fetch 가 그대로 따라간다.
      assert.equal(response.headers.get("location"), null, `${why} — 되돌림이 남아 있습니다`);
      assert.match(response.headers.get("content-type") ?? "", /^application\/json/);
      assert.equal(response.headers.get("cache-control"), "no-store");
      // 🔴 본문이 JSON 이어야 한다 — 받는 쪽이 response.json() 으로 읽을 수 있게.
      assert.deepEqual(await response.json(), UNAUTHENTICATED_BODY, `${why} — 본문 모양이 다릅니다`);
    }
  });

  test("🔴 401 의 모양이 /api/quotes/next-number 의 그것과 같다 — 두 벌로 갈라지지 않는다", () => {
    // 같은 상황(세션 쿠키 없음)에 proxy 와 라우트가 서로 다른 말을 하면, 쓰는
    // 사람은 같은 실패를 두 가지 문장으로 보게 된다. 이 저장소에서 세션이
    // 없을 때 401 을 돌려주는 라우트 서른 곳 남짓이 전부 쓰는 모양이다
    // (`fail(401, "UNAUTHENTICATED", "로그인이 필요합니다.")` →
    //  `NextResponse.json({ error: message, code }, { status })`).
    const nextNumberRoute = stripComments(readSource("src/app/api/quotes/next-number/route.ts"));
    assert.match(nextNumberRoute, /fail\(401, "UNAUTHENTICATED", "로그인이 필요합니다\."\)/);
    assert.match(nextNumberRoute, /NextResponse\.json\(\{ error: message, code \}, \{ status \}\)/);
  });

  test("🔴 쿠키가 있으면 둘 다 그냥 통과하고 가려던 주소가 머리말에 실린다", () => {
    // 쿠키가 있을 때는 갈래가 없다 — 화면이든 fetch 든 통과시키고 머리말만 싣는다.
    // 🔵 재는 법: NextResponse.next({ request: { headers } }) 가 더한 **요청**
    // 머리말은 Next 가 `x-middleware-request-…` 라는 이름으로 되돌려 준다(실측).
    // 겉에서 그 값을 볼 수 있는 길이 이것뿐이다 — Next 가 이 방식을 바꾸면 여기서
    // 먼저 깨지고, 그때는 깨지는 편이 맞다(머리말이 조용히 안 실리면 세션이 끊긴
    // 사람이 또 주소를 잃는다).
    for (const [headers, why] of [...SCREEN_HEADERS, ...IN_SCREEN_HEADERS]) {
      const response = withCookie("/repair-cases?status=OPEN", headers);
      assert.equal(response.status, 200, `${JSON.stringify(headers)} — ${why}`);
      assert.equal(response.headers.get("x-middleware-next"), "1", `${why} — 통과시키지 않았습니다`);
      assert.equal(response.headers.get("location"), null, `${why} — 되돌리고 있습니다`);
      assert.equal(
        response.headers.get(`x-middleware-request-${RETURN_TO_HEADER}`),
        currentAddress("/repair-cases", "?status=OPEN"),
        `${why} — 가려던 주소가 요청 머리말에 실리지 않았습니다`,
      );
    }
  });

  test("🔴 제외한 주소는 401 로도 가지 않는다 — 로그인·외부 API·통합 알림이 먼저다", () => {
    // 새 갈래를 쿠키 검사보다 앞에 두면 /api/auth/… 가 401 이 되어 로그인이 통째로
    // 막히고, /api/v1/… 이 401 이 되어 PO·재고관리의 조회가, /api/integration/… 이
    // 401 이 되어 포털의 통합 알림·결재가 깨진다. 제외 판정(isGuardedPath)이
    // 여전히 맨 앞인지 결과로 확인한다.
    for (const [pathname, why] of UNGUARDED) {
      for (const [headers] of [...SCREEN_HEADERS, ...IN_SCREEN_HEADERS]) {
        const response = withoutCookie(pathname, headers);
        assert.equal(response.status, 200, `${pathname} — ${why}`);
        assert.equal(response.headers.get("x-middleware-next"), "1", `${pathname} — ${why}`);
      }
    }
  });
});
