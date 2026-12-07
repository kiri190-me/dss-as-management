/**
 * 로그인 뒤 돌아갈 곳을 안전하게 다듬는 **의존성이 하나도 없는** 순수 함수.
 *
 * ── 왜 session.ts 안이 아니라 따로 두는가 ───────────────────────────────
 * 이 판정을 쓰는 자리가 넷인데 그 가운데 하나가 `src/proxy.ts` 다 —
 * **모든 요청마다 도는 자리**. 그래서 이 파일은 아무것도 import 하지 않는다.
 *
 *   · auth/session.ts 를 끌어오면 `next/headers` 가 딸려 온다.
 *   · 이 저장소의 `@/lib/db` 는 **모듈을 불러오는 순간** 접속 풀을 만든다
 *     (db/index.ts). 그 줄기에 닿는 파일을 proxy 가 들이면 로그인 되돌리기
 *     자체가 DB 가용성에 매인다 — 같은 일을 계측기(njlee)와 게시판(dss-board)이
 *     실제로 겪었다(그쪽 auth/return-to.ts 머리말).
 *
 * 그래서 「돌아갈 주소가 안전한가」만 떼어 여기 둔다. node:crypto 도 next 도
 * db 도 환경변수도 끌어오지 않는다. 🔴 **여기에 import 를 더하지 마라** —
 * auth/proxy-rules.test.ts 가 이 파일의 import 줄을 세어 0 인지 본다.
 *
 * ── 무엇을 막는가 ───────────────────────────────────────────────────────
 * 열린 리다이렉트(open redirect)다. `?returnTo=` 는 주소창에 그대로 보이는
 * 값이라 누구나 고칠 수 있고, 거른 적 없는 값을 로그인 직후 Location 에 실으면
 * 「DSS 로그인 화면을 거쳐 남의 사이트로 데려가는」 고리가 공짜로 만들어진다.
 * 그래서 **이 사이트 안의 경로**만 통과시킨다.
 */

/**
 * 돌아갈 주소의 길이 상한(글자 수).
 *
 * 쿠키(SSO 왕복)에 서명돼 들어가고 요청 머리말에도 실리는 값이라 상한이 필요하다.
 * A/S 의 가장 긴 화면 주소(수리 건 상세의 탭·필터가 전부 붙은 모양)가 200자
 * 언저리라 두 배 넘게 잡았다 — 사람이 실제로 여는 주소는 걸리지 않고, 쿠키를
 * 부풀려 보려는 값만 걸린다.
 */
const RETURN_TO_MAX_LENGTH = 512;

/** 제어문자의 경계. 0x20(빈칸)은 제어문자가 아니고, 0x7f(DEL)은 맞다. */
const FIRST_PRINTABLE_CODE = 0x20;
const DELETE_CODE = 0x7f;

/**
 * 제어문자가 섞여 있는가.
 *
 * 줄바꿈(0x0a)이 섞인 값이 Location 이나 요청 머리말에 그대로 실리면 머리말을
 * 하나 더 끼워 넣는 길이 된다. 정상적인 화면 주소에는 하나도 들어 있지 않다.
 */
function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < FIRST_PRINTABLE_CODE || code === DELETE_CODE) return true;
  }
  return false;
}

/**
 * 이 사이트 안이지만 **사람이 도착할 곳이 아닌** 자리인가.
 *
 * 세 묶음이고, 빼는 까닭이 서로 다르다:
 *
 *  · `/api/auth/…` — 로그인 배관 그 자체다. 돌아갈 곳으로 적히면 로그인을
 *    마치자마자 다시 로그인 왕복을 시작한다(되돌기). proxy 와 matcher 가 이미
 *    두 겹으로 막지만, 둘 다 뚫린 최악의 경우에 이 함수가 셋째 겹이다.
 *  · `/api/v1/…` — 다른 사내 시스템이 **Bearer 토큰**으로 부르는 통로다
 *    (checkSharedApiToken · checkWriteApiToken). 브라우저가 가 봐야 401 JSON 이다.
 *  · `/api/integration/…` — 통합 로그인 포털(dss-auth)이 포털 서비스 토큰으로
 *    두드리는 통로다(verifyPortalServiceToken). 역시 사람이 볼 화면이 아니다.
 *
 * 🔴 토막(segment) 단위로 견준다. `/api/authorize` 는 `/api/auth` 로, `/api/v10`
 * 은 `/api/v1` 로 시작하지만 **다른 주소**다 — `startsWith` 하나로 재면 이웃
 * 주소까지 함께 떨어뜨린다.
 *
 * 🔵 `/api/theme/bypass` 는 **여기 없다.** 그 통로는 쿠키 하나를 굽고 곧바로
 * `/settings/developer` 로 보내는 **사람용 탈출구**라, 돌아갈 곳으로 적혀도
 * 사람이 화면에 도착한다(그 라우트 머리말). proxy 가 그 주소를 잡지 않는 것과
 * 는 별개의 판단이다.
 */
function isSitePlumbing(value: string): boolean {
  const path = value.split(/[?#]/, 1)[0].toLowerCase();
  for (const prefix of ["/api/auth", "/api/v1", "/api/integration"]) {
    if (path === prefix || path.startsWith(`${prefix}/`)) return true;
  }
  return false;
}

/**
 * 로그인 뒤 돌아갈 주소를 안전하게 다듬는다. 못 믿을 값은 **던지지 않고** `"/"`
 * 로 떨어뜨린다 — 부르는 자리가 전부 「로그인 직후」라, 거기서 예외가 나면
 * 사람이 로그인 자체를 못 끝낸다.
 *
 * `"/"` 는 「돌아갈 곳이 따로 없다」는 뜻이다. 부르는 쪽이 그때 제 기본값으로
 * 간다(콜백은 `/dashboard`, proxy 는 returnTo 를 아예 안 붙인다).
 *
 * 거르는 것:
 *  · `/` 로 시작하지 않는 값 — `https://evil.example/x` 같은 절대 주소.
 *  · `//evil.example` — 브라우저가 **프로토콜 상대 URL** 로 읽어 밖으로 나간다.
 *    `/` 로 시작하므로 위 검사만으로는 통과한다. 반드시 따로 막아야 한다.
 *  · 역슬래시가 든 값 — 일부 브라우저가 `\` 를 `/` 로 고쳐 읽어 `/\evil.example`
 *    이 `//evil.example` 과 같아진다.
 *  · 제어문자 · 길이 상한 · 위 isSitePlumbing.
 */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value) return "/";
  if (value.length > RETURN_TO_MAX_LENGTH) return "/";
  if (!value.startsWith("/")) return "/";
  if (value.startsWith("//")) return "/";
  if (value.includes("\\")) return "/";
  if (hasControlCharacter(value)) return "/";
  if (isSitePlumbing(value)) return "/";
  return value;
}
