/**
 * 로그인하지 않은 채 A/S 의 **어떤 주소를 열어도**, 로그인을 마치면 **그 주소로**
 * 도착하게 하는 자리.
 *
 * 그전에는 「알림을 눌렀는데 그 시스템에 한 번도 안 들어간 상태면 첫 화면으로
 * 간다」가 증상이었다. 가려던 주소를 아무도 주워 담지 않았기 때문이다 — 서버
 * 레이아웃은 **지금 주소를 알 방법이 없다**.
 *
 * ── 🔴 Next.js 16 에서 middleware 가 proxy 로 바뀌었다 ──────────────────
 * 파일 이름은 `src/proxy.ts`(app 과 같은 층), 내보내는 함수 이름은 `proxy`,
 * 기본 실행 환경은 Node.js 다. 옛 자료의 `middleware.ts` / `export function
 * middleware` 는 이 판에서 더 이상 그 이름으로 불리지 않는다 — 그 이름으로 두면
 * **조용히 안 돈다**(오류도 경고도 없다). 근거는 저장소 안에 실려 있는 공식 문서:
 *   node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md
 *   node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md
 *
 * ── 여기서 하는 일은 하나뿐이다 ────────────────────────────────────────
 * 세션 쿠키가 **있는지만** 본다. 없으면 로그인 화면으로 보내되 가려던 주소를
 * 싣고, 있으면 그냥 통과시키되 가려던 주소를 **요청** 머리말에 실어 준다.
 *
 * 🔴 2026-12-07 — 쿠키가 없을 때가 다시 둘로 갈린다. **화면을 여는 요청**만
 * 로그인 화면으로 보내고, 이미 열린 화면 **안에서** 보낸 요청(fetch·XHR·
 * `<img src>`)은 되돌리지 않고 401 과 JSON 으로 끝낸다. 가르는 법과 까닭은
 * lib/auth/proxy-rules.ts 의 isScreenRequest 머리말에 적어 두었다.
 *
 * 🔴 인증을 판정하지 않는다. 서명 검증도, 세션 해석도, DB 조회도 없다. 까닭은
 * lib/auth/proxy-rules.ts 머리말에 적어 두었다 — 요약하면 (1) 이 자리는 미리
 * 가져오는 요청까지 포함해 모든 요청마다 돈다 (2) **진짜 판정은 화면 틀의
 * readSession → resolveActingUserForSession → approvalStatus 가 그대로 한다.**
 * 이것은 그 방어선을 옮기는 것이 아니라 그 앞에 자리를 하나 더 두는 것이다.
 *
 * 판정 자체는 전부 lib/auth/proxy-rules.ts 의 순수 함수에 있다 — 이 파일은
 * 그것을 요청·응답에 붙이는 배관일 뿐이다.
 */
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import {
  currentAddress,
  isGuardedPath,
  isScreenRequest,
  loginTarget,
  RETURN_TO_HEADER,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/proxy-rules";

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // matcher 가 이미 걸러 주지만 한 겹 더 본다. 여기서 틀어질 때 나는 사고가
  // 하필 **무한 되돌기**(로그인하러 가는 요청을 다시 로그인으로 보냄)라 두
  // 겹으로 막는다. 둘이 어긋나지 않는지는 lib/auth/proxy-rules.test.ts 가 본다.
  if (!isGuardedPath(pathname)) return NextResponse.next();

  // 가려던 주소. 🔴 이 값은 이미 safeReturnTo 와 toHeaderSafe 를 거쳤다 — 이
  // 사이트 안의 경로이고, 머리말에 그대로 실을 수 있는 형태다.
  const returnTo = currentAddress(pathname, search);

  // ── 쿠키가 아예 없다 ────────────────────────────────────────────────
  //
  // ── 🔴 여기서만은 **절대 URL** 이다(이 저장소의 다른 되돌리기와 반대다) ──
  // api/auth/login · logout · sso/callback 의 redirectTo 는 `next dev` 가
  // request.url 을 서버 제 bind 주소(http://localhost:3000)로 보고하는 실측
  // 사고 때문에 **상대 경로** Location 을 손으로 만든다. proxy 에서 같은 모양을
  // 쓰면 **그 자리에서 죽는다**: Next 의 proxy 어댑터는 응답의 Location 을
  // `new NextURL(location, { headers, nextConfig })` 로 다시 읽는데, 이때 base 를
  // 주지 않아 상대 경로는 `TypeError: Invalid URL` 이 된다
  // (node_modules/next/dist/server/web/adapter.js 349-356줄,
  //  server/web/next-url.js 의 parseURL — 2026-12-07 실측으로 확인).
  //
  // 🔵 그래도 **브라우저가 받는 것은 상대 경로다.** 바로 그 어댑터가 되돌릴 곳의
  // host 가 요청의 host 와 같으면 getRelativeURL 로 다시 상대 경로로 바꿔 내보낸다
  // (adapter.js 361-364줄). 즉 손으로 상대 경로를 만들던 까닭이 여기서는 Next
  // 안쪽에서 이미 지켜지고 있다 — 폰이 못 따라가는 Location 은 나가지 않는다.
  if (!request.cookies.has(SESSION_COOKIE_NAME)) {
    // 🔴 여기서 한 번 더 갈린다 — 이미 열린 화면 **안에서** 보낸 요청은
    // 로그인 화면으로 되돌리지 않는다. 되돌리면 JSON 을 기다리던 코드가 로그인
    // 화면이나 「받을 수 없는 방식(405)」을 받고, 그것은 사람에게도 나중에
    // 로그를 보는 사람에게도 「로그인이 풀렸다」로 읽히지 않는다.
    // 판정과 까닭은 lib/auth/proxy-rules.ts 의 isScreenRequest 머리말에 있다.
    if (!isScreenRequest(request.headers)) {
      return NextResponse.json(
        // 🔴 모양을 새로 만들지 않는다 — 이 저장소에서 **세션이 없을 때** 401 을
        // 돌려주는 라우트 서른 곳 남짓이 전부 쓰는 모양과 글자까지 같다(예:
        // app/api/quotes/next-number/route.ts 의 `fail(401, "UNAUTHENTICATED",
        // "로그인이 필요합니다.")` → `NextResponse.json({ error: message, code },
        // { status })`). `error` 가 사람이 읽을 한국어, `code` 가 기계가 보는
        // 값이다 — 화면 쪽(예: ServiceReportForm.tsx 의 FAILURE_MESSAGES)이 이미
        // `code` 로 문구를 갈라 쓰고 있다.
        { error: "로그인이 필요합니다.", code: "UNAUTHENTICATED" },
        {
          status: 401,
          // 아래 303 과 같은 까닭 — 답이 쿠키·머리말에 따라 갈리는데 주소만
          // 보면 같다. no-store 라 어디에도 남지 않으므로 vary 는 따로 붙이지
          // 않는다.
          headers: { "cache-control": "no-store" },
        },
      );
    }

    return NextResponse.redirect(new URL(loginTarget(returnTo), request.nextUrl), {
      // 🔴 307(메서드 보존)이 아니라 303 이다. 307 이면 세션이 끊긴 채 보낸
      // POST(서버 액션)가 GET 만 받는 로그인 화면으로 그대로 POST 되어 405 가
      // 된다. 303 은 무엇으로 왔든 다음 요청을 GET 으로 만든다 — 이 저장소의
      // api/auth/login · logout · sso/callback 이 쓰는 것과 같은 값이다.
      //
      // 🔵 바로 위에 401 갈래가 생긴 뒤로, 이 자리에 POST 로 닿는 것은 **폼
      // 제출**뿐이다(서버 액션의 fetch 는 Sec-Fetch-Mode 가 navigate 가 아니라
      // 위에서 갈라진다). 자바스크립트가 아직 안 붙은 화면에서 `<form>` 이
      // 그대로 POST 되는 일은 여전히 있으므로 303 은 그대로 필요하다.
      status: 303,
      // 이 응답은 쿠키가 있고 없고에 따라 갈리는데 주소만 보면 같다. 어딘가
      // 캐시되면 이미 로그인한 사람에게도 이 되돌기가 나간다.
      headers: { "cache-control": "no-store" },
    });
  }

  // ── 쿠키는 있다 ─────────────────────────────────────────────────────
  // 통과시킨다. 다만 그 세션이 만료·위조된 것이거나, 살아 있어도 계정이 지워졌을
  // 수 있고, 그때 잡아내는 것은 화면 틀((app)/layout.tsx)이다. 🔴 서버 레이아웃은
  // 지금 주소를 알 방법이 없으므로 여기서 요청 머리말에 실어 준다. 없으면 그
  // 경우에 또 주소를 잃는다 — 쿠키가 남아 있는 쪽이 오히려 흔한 길이다(8시간
  // 만료, 공용 PC).
  //
  // 🔴 `NextResponse.next({ request: { headers } })` 여야 한다.
  // `NextResponse.next({ headers })` 는 **브라우저로 나가는** 응답 머리말이라
  // 레이아웃이 못 읽는다 — 오류 없이 조용히 안 듣는다.
  //
  // set 이라 브라우저가 같은 이름으로 보낸 값이 있어도 덮어쓴다. 그래도 읽는
  // 쪽은 믿지 않고 safeReturnTo 를 한 번 더 거친다((app)/layout.tsx).
  const headers = new Headers(request.headers);
  headers.set(RETURN_TO_HEADER, returnTo);
  return NextResponse.next({ request: { headers } });
}

/**
 * 🔴 matcher 는 **글자 그대로** 적어야 한다.
 *
 * "The `matcher` values need to be constants so they can be statically analyzed
 *  at build-time. Dynamic values such as variables will be ignored."
 * (proxy API 문서 136줄). 즉 lib/auth/proxy-rules.ts 에서 상수를 들여와 쓰면
 * **조용히 무시되어** proxy 가 모든 요청에서 돌게 된다. 그래서 여기에만 중복으로
 * 적고, 같은 판정을 하는 isGuardedPath 와 어긋나지 않는지는 시험이 본다.
 *
 * 읽는 법: 「'/' 로 시작하는 모든 주소. 단 바로 뒤가 아래 가운데 하나면 뺀다」
 *
 *   api/auth$ · api/auth/        — 🔴 로그인 통로. 빼지 않으면 로그인하러 가는
 *                                  요청을 다시 로그인으로 보내 **무한 되돌기**가
 *                                  된다. `/api/authorize` 같은 이웃 주소까지
 *                                  빼지 않도록 토막 끝($ 또는 /)을 함께 본다.
 *   api/v1$ · api/v1/            — PO·재고관리가 Bearer 토큰으로 부르는 통로 넷.
 *   api/integration$ · …/        — 통합 로그인 포털이 Bearer 토큰으로 부르는 통로
 *                                  다섯. 잡으면 포털의 통합 알림함·승인함에서
 *                                  A/S 몫이 조용히 사라진다.
 *   api/theme/bypass$ · …/       — 화면이 안 보일 때의 탈출구. 로그인 뒤로 숨기면
 *                                  안 되는 유일한 통로다.
 *   login$ · login/              — 로그인 화면(거절 사유를 보여주는 자리).
 *   _next$ · _next/              — Next 내부 자산(정적 파일·이미지·HMR).
 *   .*\                          — 마침표가 든 주소 = 정적 파일(/favicon.ico ·
 *                                  /manifest.webmanifest · /theme-init.js).
 *                                  잡아 봐야 느려질 뿐이다.
 *
 * 까닭은 묶음마다 lib/auth/proxy-rules.ts 의 UNGUARDED_PREFIXES 머리말에 길게
 * 적어 두었다. matcher 를 아예 두지 않으면 정적 파일과 이미지까지 전부 이 함수를
 * 지난다.
 *
 * 🔴 **matcher 와 isGuardedPath 를 함께 고쳐라.** 한쪽만 고치면 isGuardedPath 는
 * 통과시키는데 matcher 가 여전히 그 경로에서 proxy 를 돌리는(또는 그 반대의)
 * 자리가 생긴다 — 판정 결과가 맞아도 **헛도는 자리**가 생기는 것 자체가 둘이
 * 어긋났다는 신호다. 두 겹이 같은 답을 내는지는
 * lib/auth/proxy-rules.test.ts 가 이 matcher 글자를 직접 읽어 본다.
 */
export const config = {
  matcher: [
    "/((?!api/auth$|api/auth/|api/v1$|api/v1/|api/integration$|api/integration/|api/theme/bypass$|api/theme/bypass/|login$|login/|_next$|_next/|.*\\.).*)",
  ],
};
