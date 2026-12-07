/**
 * The values that must survive the round trip to the DSS login portal and
 * back, plus the cookie that carries them.
 *
 * Kept here rather than in either route file: both routes need them, and
 * importing non-route exports out of a route module is a habit worth
 * avoiding — route files are analyzed for their HTTP handlers.
 *
 * No "server-only" marker: this file holds a type and two constants, no
 * secrets and no server APIs.
 */
export const SSO_TX_COOKIE_NAME = "dss_sso_tx";

/**
 * Ten minutes. Long enough to hesitate on the Kakao consent screen, short
 * enough that an abandoned attempt stops being usable quickly.
 */
export const SSO_TX_MAX_AGE_SECONDS = 600;

export type SsoTransaction = {
  /** Guards against a login response for someone else landing here. */
  state: string;
  /** Guards against an old ID token being replayed. */
  nonce: string;
  /** PKCE: never leaves this server, so an intercepted code is unusable. */
  codeVerifier: string;
  /** Unix seconds. Checked on the way back — the cookie's own Max-Age is a browser courtesy, not a guarantee. */
  expiresAt: number;
  /**
   * 로그인 전에 열려던 이 사이트 안의 경로. 콜백이 로그인을 마치고 보낼 곳이다.
   *
   * 🔴 왜 쿠키에 **봉인**해 나르는가: 포털로 나갔다 돌아오는 동안 이 값을 들고
   * 있을 자리가 여기뿐이다. 질의문자열로 포털에 넘겨 되받으면 그 사이에 누구나
   * 고칠 수 있고, 그러면 「DSS 로그인 화면을 거쳐 남의 사이트로 데려가는」 고리가
   * 생긴다. 이 쿠키는 세션 쿠키와 같은 HMAC 으로 서명돼 있어(auth/token.ts)
   * 브라우저가 고치면 콜백의 verifyToken 에서 통째로 떨어진다.
   *
   * 🔵 **물음표가 붙어 있다** — 타입을 더하기 전에 구워진 쿠키에는 이 칸이 없다.
   * 수명이 10분이라 배포 순간에 왕복 중이던 로그인이 실제로 그 상태로 돌아온다.
   * 읽는 쪽(callback)이 safeReturnTo 로 받으면 없는 값은 `"/"` 가 되어 예전과
   * 똑같이 /dashboard 로 끝난다 — 넣는 쪽(start)은 언제나 채워 넣는다.
   *
   * 값은 start 가 safeReturnTo 로 한 번 거른 것이고, callback 이 쓰기 전에 한 번
   * 더 거른다(auth/return-to.ts).
   */
  returnTo?: string;
};
