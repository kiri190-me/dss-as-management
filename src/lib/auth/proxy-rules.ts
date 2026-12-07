/**
 * proxy(src/proxy.ts)가 「어떤 주소를 잡고, 로그인 화면으로 무엇을 실어 보내는가」를
 * 정하는 한 곳.
 *
 * ── 왜 파일을 따로 두는가 ───────────────────────────────────────────────
 * src/proxy.ts 는 `next/server` 를 끌고 오고 **모든 요청마다** 도는 자리라, 판정
 * 하나를 시험하려고 그 파일을 통째로 부를 수 없다. 그래서 판정만 여기 순수
 * 함수로 두고, proxy.ts 는 그것을 요청·응답에 붙이는 배관만 한다.
 *
 * 🔴 이 파일이 들이는 것은 `./return-to` 하나뿐이고 그 파일은 아무것도 들이지
 * 않는다. DB·환경변수·next 에 닿는 파일을 여기에 더하지 마라 — 접속 풀이 모든
 * 요청의 경로에 묶인다(return-to.ts 머리말).
 *
 * ── proxy 가 하는 일은 「주워 담기」뿐이다 ──────────────────────────────
 * 🔴 **여기서도 proxy 에서도 인증을 판정하지 않는다.** 보는 것은 세션 쿠키가
 * 있는지 **없는지**뿐이다. 서명 검증도, 세션 해석도, DB 조회도 하지 않는다.
 * Next 문서는 이 쓰임을 optimistic check(낙관적 확인)라 부른다
 * (node_modules/next/dist/docs/01-app/02-guides/authentication.md).
 *
 * 진짜 인증 판정은 지금까지처럼 화면 틀((app)/layout.tsx)이 readSession →
 * resolveActingUserForSession → approvalStatus 세 겹으로 그대로 한다. proxy 는
 * 그 방어선을 **옮기는 것이 아니라**, 그 앞에 「가려던 주소를 주워 담는 자리」를
 * 하나 더 두는 것이다. 그래서 길이 다 필요하다:
 *
 *   쿠키가 아예 없다 + 화면을 여는 요청
 *                     → proxy 가 곧바로 로그인 화면으로 보낸다(주소를 싣고)
 *   쿠키가 아예 없다 + 화면 안에서 보낸 요청(fetch·XHR·<img src>)
 *                     → 되돌리지 않고 401 과 JSON 을 그대로 돌려준다
 *                       (까닭은 아래 isScreenRequest 머리말)
 *   쿠키는 있으나 무효 → proxy 는 통과시키고, 대신 지금 주소를 **요청** 머리말에
 *                       실어 보낸다. 화면 틀이 그 머리말을 받아 같은 주소를 싣고
 *                       로그인 화면으로 보낸다.
 *
 * 마지막 길이 없으면 만료·위조된 쿠키를 든 사람은 여전히 주소를 잃는다 —
 * 서버 레이아웃은 지금 주소가 무엇인지 알 방법이 **없기** 때문이다.
 */
import { safeReturnTo } from "./return-to";

/**
 * proxy 가 지금 주소를 실어 보내는 **요청** 머리말의 이름.
 *
 * proxy 가 `NextResponse.next({ request: { headers } })` 로 더하고
 * `(app)/layout.tsx` 가 `headers()` 로 읽는다. 응답 머리말이 아니라 **요청**
 * 머리말이다 — 브라우저로 나가지 않는다.
 *
 * 🔴 그래도 이 값은 믿지 않는다. proxy 가 잡지 않는 주소(아래 UNGUARDED_PREFIXES)
 * 로 들어오면 브라우저가 보낸 같은 이름의 머리말이 그대로 서버에 닿을 수 있다.
 * 읽는 쪽은 반드시 safeReturnTo 를 한 번 더 거친다((app)/layout.tsx).
 */
export const RETURN_TO_HEADER = "x-rf-service-return-to";

/**
 * 세션 쿠키의 이름. **있는지 없는지만** 보는 데 쓴다.
 *
 * 🔴 auth/session.ts 의 SESSION_COOKIE_NAME 과 같은 값을 여기 한 번 더 적는다.
 * 그 파일은 `next/headers` 와 `node:crypto` 를 끌고 오는데, 모든 요청이 지나가는
 * 자리에 세션 해석 쪽 파일을 연결해 두면 나중에 그 파일이 무거워지는 날 proxy 가
 * 그걸 그대로 업게 된다. 이름 하나를 베끼는 편이 싸다. 두 값이 갈라지면 proxy 가
 * **늘 「쿠키 없음」으로 보고 로그인한 사람까지 되돌리므로**, 갈라지지 않는지를
 * proxy-rules.test.ts 가 session.ts 의 글자를 읽어 대조한다.
 */
export const SESSION_COOKIE_NAME = "dss_session";

/**
 * 쿠키가 없을 때 보내는 곳.
 *
 * 🔴 **`/api/auth/sso/start` 가 아니라 `/login` 이다.** 다른 사내 시스템은 곧장
 * 포털로 보내지만 A/S 는 로그인 화면을 거친다. 까닭이 둘 있다:
 *
 *  ① 데모 모드(LOGIN_MODE≠sso)에서 `/api/auth/sso/start` 는 **404 JSON** 을
 *     돌려준다(그 라우트 첫 줄). 거기로 보내면 통합 로그인을 안 쓰는 환경에서
 *     로그인하려던 사람이 화면 대신 JSON 을 본다.
 *  ② SSO 모드에서도 그 화면은 「로그인이 거절된 까닭」을 보여주는 자리다
 *     (`?error=…`). 건너뛰면 사람이 이유를 영영 못 본다.
 *
 * 그 화면이 다시 `/api/auth/sso/start?returnTo=…` 로 이어 나른다(login/page.tsx).
 */
export const LOGIN_PATH = "/login";

/**
 * 🔴 proxy 가 **잡지 말아야 할** 자리. 빼는 까닭이 묶음마다 다르다.
 *
 * · `/api/auth/…` — 로그인 통로 그 자체다. 잡으면 로그인하러 가는 요청을 다시
 *   로그인으로 보내 **무한 되돌기**가 된다. 사이트에 아무도 못 들어온다.
 *
 * · `/api/v1/…` · `/api/integration/…` — 🔴 **보호가 뚫리는 구멍이 아니다.**
 *   이 아홉 통로는 세션 쿠키를 아예 안 보고 **제 손으로 Bearer 토큰을 검증한다**
 *   (2026-12-07 실측, 라우트 파일 전수):
 *     - `/api/v1/*` 넷(intakes · product-models · users · domestic-orders 완료
 *       통보) — `checkSharedApiToken` / `checkWriteApiToken`(lib/api/*). PO·재고
 *       관리가 접수 번호와 모델·사용자 목록을 읽어 가고 완료를 알리는 통로다.
 *     - `/api/integration/*` 다섯(approvals · approval-history · delegations ·
 *       notifications · notification-settings) — `verifyPortalServiceToken`
 *       (auth/portal-service-token.ts). **통합 로그인 포털(dss-auth)이 이 다섯
 *       경로를 제 코드에 글자로 박아 두고 실제로 두드린다.**
 *   proxy 가 세션 쿠키 없음을 이유로 303 을 내면, 토큰만 들고 오는 외부 호출은
 *   JSON 대신 리다이렉트를 받아 **조용히 깨진다** — 포털의 통합 알림함·승인함에서
 *   A/S 몫이 사라지고 시스템 간 연동이 멈춘다. 진짜 자격 판정은 각 라우트의 토큰
 *   검사가 그대로 하므로 여기서 빼도 보안이 약해지지 않는다.
 *
 * · `/api/theme/bypass` — 🔴 **화면이 안 보이게 됐을 때의 탈출구다.** 그 라우트는
 *   이 저장소에서 유일하게 「로그인 여부조차 보지 않는다」고 제 머리말에 적어 둔
 *   자리이고, 적어 둔 까닭이 바로 **「로그인 화면 자체가 안 보일 수 있다 →
 *   로그인을 요구하면 고칠 수 없는 상태가 만들어진다」** 이다(루트 레이아웃이
 *   로그인 화면 위에도 있어서 잘못된 테마 토큰 하나가 전 직원의 로그인 화면을
 *   지운다). proxy 가 이것을 잡으면 그 탈출구가 다시 로그인 뒤로 숨어 — 하필
 *   로그인할 수 없는 순간에 — 그 라우트가 막으려던 상태가 그대로 돌아온다.
 *   얻는 것도 없다: 바뀌는 것은 부른 사람 제 브라우저의 쿠키 하나뿐이고, 그 상태는
 *   이 기능이 없던 때의 화면과 같다(그 라우트 머리말 ①③). 돌아갈 주소를 잃지도
 *   않는다 — 그 통로는 **언제나** `/settings/developer` 로 보내도록 되어 있다.
 *   🔵 정확히 이 한 경로만 뺀다. `/api/theme` 도 `/api/theme/bypassx` 도 여전히
 *   잡힌다(아래 토막 비교).
 *
 * · `/login` — 로그인 화면. 잡으면 되돌기다.
 *
 * · `/_next/…` — 개발 서버의 HMR 까지 포함한 Next 내부 자산. 잡을 이유가 없다.
 *
 * 🔵 `/pending-approval` 은 **일부러 여기 없다.** 그 화면도 세션이 있어야 보이고
 * (page.tsx 가 readSession 으로 직접 막는다), 쿠키 없이 열면 로그인으로 보내는
 * 것이 맞다. 돌아갈 주소로서는 쓸모가 없지만(승인되면 어차피 /dashboard 로
 * 튕긴다) 해롭지도 않다.
 *
 * 마침표가 든 주소(/favicon.ico · /manifest.webmanifest · 이미지)도 뺀다 —
 * 아래 isGuardedPath 를 보라.
 *
 * 🔴 토막(segment) 단위로 견준다. `/api/authorize` 는 `/api/auth` 로,
 * `/api/v10` 은 `/api/v1` 로 시작하지만 각각 **다른 주소**다 — 그리고 그 이웃
 * 주소가 바로 사람이 보는 화면일 수 있다. `=== prefix` 또는
 * `startsWith(prefix + "/")` 가 그것을 가린다.
 */
const UNGUARDED_PREFIXES = [
  "/api/auth",
  "/api/v1",
  "/api/integration",
  "/api/theme/bypass",
  "/login",
  "/_next",
] as const;

/**
 * proxy 가 이 주소를 잡아야 하는가.
 *
 * 🔴 src/proxy.ts 의 `config.matcher` 와 **같은 판정**이다. matcher 가 이미
 * 걸러 주는데 또 보는 까닭: matcher 는 글자로 적은 정규식이라 누군가 한 조각을
 * 고치면 조용히 틀어지고, 그때 나는 사고가 하필 **무한 되돌기**(아무도 못
 * 들어옴)다. 두 겹으로 막아 두고 둘이 어긋나지 않는지를 시험이 본다
 * (proxy-rules.test.ts — matcher 글자를 직접 읽어 이 함수와 대조한다).
 *
 * 대소문자를 내려 견주는 것은 Next 가 matcher 를 대소문자 구분 없이 컴파일하기
 * 때문이다. 한쪽만 대소문자를 보면 `/API/AUTH/…` 에서 둘의 답이 갈린다.
 */
export function isGuardedPath(pathname: string): boolean {
  // 주소로 보이지 않는 값은 건드리지 않는다. 모르는 것에 손대지 않는 쪽이 안전하다.
  if (!pathname.startsWith("/")) return false;

  // 끝의 '/' 를 떼고 견준다. Next 는 "/login/" 을 "/login" 으로 되돌리지만,
  // 그 되돌림보다 proxy 가 먼저 도는 경우가 있다.
  const trimmed = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  const path = trimmed.toLowerCase();

  for (const prefix of UNGUARDED_PREFIXES) {
    if (path === prefix || path.startsWith(`${prefix}/`)) return false;
  }

  // 🔴 정적 파일. 마침표가 **어디에든** 있으면 뺀다 — matcher 쪽 `.*\.` 와 같은
  // 규칙이다. A/S 의 화면 주소에는 마침표가 쓰이지 않으므로(번호에도 안 나온다)
  // 규칙 하나로 /favicon.ico · /manifest.webmanifest · /theme-init.js 를 모두 덮는다.
  if (path.includes(".")) return false;

  return true;
}

/**
 * 브라우저가 「이 요청이 무엇을 하려는 것인지」를 스스로 적어 보내는 머리말 둘.
 * `Sec-` 로 시작하는 이름이라 화면의 코드가 제 손으로 붙이거나 고칠 수 없다
 * (fetch 가 막는 forbidden header name) — 브라우저가 적은 값만 온다.
 */
const SEC_FETCH_MODE_HEADER = "sec-fetch-mode";
const SEC_FETCH_DEST_HEADER = "sec-fetch-dest";

/**
 * 이 요청은 **화면을 여는 요청**인가(주소창·링크·폼 제출), 아니면 이미 열린
 * 화면 **안에서** 코드가 보낸 요청인가(fetch·XMLHttpRequest·`<img src>`).
 *
 * ── 🔴 왜 이 갈래가 필요한가 ───────────────────────────────────────────
 * 화면을 열어 둔 채 로그인 시간이 지나면 쿠키가 사라진다(쿠키에 만료 시각이
 * 박혀 있다). 그 뒤 화면 안에서 나간 fetch 까지 303 으로 로그인 화면에 보내면,
 * JSON 을 기다리던 코드가 엉뚱한 것을 받는다. 🔵 **지금 당장 「조용한 성공」이
 * 되지는 않는다** — 로그인 화면(/login)이 GET 만 받아 405 로 끝난다(2026-12-07
 * 실측). 그래도 고치는 까닭은 셋이다: (1) 안전한 까닭이 「로그인 화면이 마침
 * GET 만 받아서」라는 우연이고 그 화면이 POST 를 받게 되는 날 조용히 뒤집힌다
 * (2) 「받을 수 없는 방식(405)」은 「로그인이 풀렸다」는 뜻이 아니라 쓰는 사람도
 * 나중에 로그를 보는 사람도 헤맨다 (3) 고치면 401 과 또렷한 문구가 나간다.
 *
 * 🔴 **머리말이 둘 다 없으면 화면으로 친다.** 구형 브라우저·curl·알 수 없는
 * 쪽이 그렇다. 모르는 것을 401 로 보내면 지금 되던 것이 깨진다.
 *
 * 🔵 A/S 의 목록 화면 찾기 상자(품명·고객사명·담당자명)는 **링크를 누르는**
 * 자리가 아니라 주소창 자체를 바꾸는 navigate 라 이 갈래의 영향을 받지 않는다
 * — 바뀌는 것은 fetch·`<img src>` 쪽뿐이다.
 *
 * 🔵 Next 의 화면 전환(RSC fetch)은 Sec-Fetch-Mode: cors 로 오므로 여기서 401 을
 * 받는다 — 그래도 길을 잃지 않는다. Next 의 라우터는 **RSC 가 아닌 답이나 2xx 가
 * 아닌 답을 받으면 그 주소로 통째 이동(MPA)** 하고, 그 이동은 navigate 라 303 을
 * 받아 로그인으로 간다. 근거는 저장소 안의 Next 소스다:
 *   node_modules/next/dist/client/components/router-reducer/fetch-server-response.js
 *   `if (!isFlightResponse || !res.ok || !res.body) return doMpaNavigation(...)`
 */
export function isScreenRequest(headers: Headers): boolean {
  const mode = headers.get(SEC_FETCH_MODE_HEADER)?.toLowerCase() ?? null;
  const dest = headers.get(SEC_FETCH_DEST_HEADER)?.toLowerCase() ?? null;
  if (mode === null && dest === null) return true;
  return mode === "navigate" || dest === "document";
}

/** 머리말(헤더)에 그대로 실을 수 있는 글자의 범위: '!' 부터 '~' 까지. */
const FIRST_HEADER_SAFE_CODE = 0x21;
const LAST_HEADER_SAFE_CODE = 0x7e;

/**
 * 머리말에 실을 수 있는 형태로 고친다.
 *
 * 🔴 이것이 없으면 한글이 든 주소에서 **그 자리가 TypeError 로 죽는다** — 즉
 * proxy 가 통째로 터지고 그 요청은 아예 응답을 못 받는다. 요청 머리말의 값은
 * ByteString(0~255)이라 "품"(U+D488) 같은 글자를 그대로 넣으면 `Headers.set` 이
 * 던진다(이 저장소에서 한글을 HTTP 머리말에 넣어 요청이 아예 안 나간 사고가
 * 실제로 있었다).
 *
 * 🔴 **A/S 는 특히 위험하다.** 목록 화면의 찾기 상자가 주소 상태로 가는데, 거기
 * 들어가는 것이 품명·고객사명·담당자명이다 — 영문 모델명으로 찾을 때는 멀쩡하다가
 * 한글로 찾은 순간 조용히(= 아무 로그도 없이) 죽는 모양이 된다.
 *
 * 퍼센트로 바꿔도 잃는 것이 없다: 주소창에는 그대로 한글로 보이고, 화면의
 * searchParams 도 같은 값을 읽는다.
 *
 * 문자열의 for…of 는 서로게이트 쌍(이모지)을 한 글자로 돌려준다.
 * encodeURIComponent 가 던지는 경우(짝 없는 서로게이트)는 정상적인 주소에서 나올
 * 수 없으니 그 글자만 버린다.
 */
function toHeaderSafe(value: string): string {
  let result = "";
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code >= FIRST_HEADER_SAFE_CODE && code <= LAST_HEADER_SAFE_CODE) {
      result += character;
      continue;
    }
    try {
      result += encodeURIComponent(character);
    } catch {
      // 짝 없는 서로게이트 하나 — 건너뛴다.
    }
  }
  return result;
}

/**
 * 지금 요청이 가리키던 주소. 로그인을 마치고 돌아올 곳이다.
 *
 * 🔴 `safeReturnTo`(밖을 가리키는가 · 배관을 가리키는가)를 거친 뒤
 * `toHeaderSafe`(머리말에 실을 수 있는 형태로)를 한 번 더 거친다 — 돌려주는 값은
 * **머리말에 그대로 실을 수 있는 형태**여야 한다.
 *
 * `search` 는 '?' 를 포함한 모양이거나 빈 문자열이다(URL.search 그대로). Next 가
 * 제 내부 질의(_rsc)를 미리 떼고 주므로 그것까지 실릴 걱정은 없다.
 */
export function currentAddress(pathname: string, search: string): string {
  return toHeaderSafe(safeReturnTo(`${pathname}${search}`));
}

/**
 * 로그인 화면으로 보낼 곳(이 사이트 안의 경로).
 *
 * (app)/layout.tsx 가 만드는 것과 **같은 모양**이어야 한다 — 두 길(쿠키가 없다 /
 * 쿠키는 있는데 무효다)이 서로 다른 주소를 만들면 한쪽만 고쳐졌을 때 알아채기
 * 어렵다. 시험이 둘을 함께 본다.
 *
 * 못 믿을 값이면 returnTo 를 아예 붙이지 않는다 — 로그인 뒤 첫 화면으로 간다.
 */
export function loginTarget(returnTo: string): string {
  const target = safeReturnTo(returnTo);
  if (target === "/") return LOGIN_PATH;
  return `${LOGIN_PATH}?returnTo=${encodeURIComponent(target)}`;
}
