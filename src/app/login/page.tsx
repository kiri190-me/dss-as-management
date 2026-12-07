import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { readSession } from "@/lib/auth/session";
import { resolveActingUserForSession } from "@/lib/auth/acting-user";
import { mockUsers } from "@/lib/domain/mock-data";
import { getUiText } from "@/lib/server/ui-text";
import { getAuthSource } from "@/lib/config/auth-source";
import { isDemoLoginEnabled } from "@/lib/config/demo-login";
import { getLoginMode } from "@/lib/config/login-mode";
import { safeReturnTo } from "@/lib/auth/return-to";
import { listUsersForLoginPicker } from "@/lib/db/queries/users";
import { getLoginViewModel } from "./login-view-model";

export const metadata: Metadata = {
  title: "로그인 | DSS A/S 관리 시스템",
};

/**
 * SSO 실패 사유별 안내. 내부 사정은 담지 않는다 — 어느 쪽이 잘못됐는지를
 * 자세히 알려주면 이 화면이 "누가 이 시스템 사용자인지"를 확인해 주는
 * 조회 도구가 된다. 예외는 사용자에게 "관리자에게 문의"라는 **다음 행동이
 * 실제로 있는** 사유들뿐이고, 아래 일곱이 그것이다.
 *
 * 잠김(account_locked)과 사용 중지(account_disabled)도 이 규칙을 깨지 않는다.
 * 이 둘을 받는 사람은 포털이 이미 본인임을 확인한 사람이고, 보이는 것은 **자기
 * 계정**의 상태뿐이다 — 남의 이메일을 넣어 떠볼 입구가 없으니 "누가 사용자인지"
 * 조회하는 창구가 되지 않는다(api/auth/sso/callback 의 SPOKEN 주석과 같은 까닭).
 * 삭제된 계정은 포털 로그인으로 되살아난 뒤 이 검사를 받는다(auth/sso-login.ts).
 *
 * 계정은 이제 첫 로그인에 자동으로 만들어진다(auth/sso-provision.ts).
 * 그래서 not_provisioned는 거의 뜨지 않고, 대신 자동 생성이 막힌 이유가
 * 따로 나온다 — 셋 다 포털 설정을 고치면 풀린다.
 */
const SSO_ERROR_MESSAGES: Record<string, string> = {
  sso: "통합 로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.",
  state: "로그인 요청을 확인할 수 없습니다. 다시 시도해 주세요.",
  expired: "로그인 시간이 초과되었습니다. 다시 시도해 주세요.",
  not_provisioned:
    "통합 로그인은 되었지만 이 시스템에 사용할 계정이 연결되어 있지 않습니다. 관리자에게 문의하세요.",
  unknown_role:
    "통합 로그인에 지정된 역할을 이 시스템이 알지 못합니다. 관리자에게 문의하세요.",
  portal_role_missing:
    "통합 로그인에 이 시스템에서 쓸 역할이 지정되어 있지 않아 계정을 만들지 못했습니다. 관리자에게 문의하세요.",
  portal_email_missing:
    "통합 로그인에 이메일이 없어 이 시스템의 계정을 만들지 못했습니다. 관리자에게 문의하세요.",
  email_taken:
    "이 이메일로 만들어진 계정이 이미 있어 자동으로 연결하지 않았습니다. 관리자에게 문의하세요.",
  account_locked: "계정이 잠겨 있습니다. 관리자에게 잠금 해제를 요청하세요.",
  account_disabled: "이 시스템에서 사용이 중지된 계정입니다. 관리자에게 문의하세요.",
};

/**
 * 통합 로그인 왕복이 시작되는 자리.
 *
 * 이 화면에서 그리로 나가는 길은 **둘**(자동 이동 · 단추)이고 둘 다 아래
 * ssoStartHref 를 거친다. 셋째 길인 데모 로그인 폼은 다른 통로
 * (`/api/auth/login`)로 가며 돌아갈 주소를 나르지 않는다 — 까닭은 그 폼 위 주석.
 */
const SSO_START_PATH = "/api/auth/sso/start";

/**
 * 로그인을 마치고 돌아갈 곳을 통합 로그인 시작 통로까지 이어 나른다.
 *
 * 🔴 **이 화면에는 통합 로그인으로 나가는 길이 둘이고 둘 다 거쳐야 한다** —
 * 오류 없이 들어왔을 때의 자동 이동과, 오류가 있어 화면이 그려졌을 때의 단추.
 * 한쪽만 이으면 **그 길로 들어온 사람만** 주소를 잃는데, 잃는 쪽이 하필 오류를
 * 한 번 겪고 다시 누른 사람이라 더 알아채기 어렵다.
 *
 * 못 믿을 값이면 아예 붙이지 않는다 — 거르는 일은 start 라우트가 다시 한다.
 */
function ssoStartHref(returnTo: string | undefined): string {
  const target = safeReturnTo(returnTo);
  if (target === "/") return SSO_START_PATH;
  return `${SSO_START_PATH}?returnTo=${encodeURIComponent(target)}`;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; returnTo?: string }>;
}) {
  const session = await readSession();
  if (session) {
    // A structurally valid token alone must not hide the login screen — it
    // must still resolve to a real, currently-usable account (same check
    // (app)/layout.tsx applies) before treating this browser as logged in.
    // Otherwise a stale cookie (deleted/deactivated/locked account, or an
    // AUTH_SOURCE switch since the cookie was issued) would permanently
    // block access to /login with no way to sign in as anyone else.
    const user = await resolveActingUserForSession(session);
    if (user) {
      redirect(user.approvalStatus === "APPROVED" ? "/dashboard" : "/pending-approval");
    }
  }

  const loginMode = getLoginMode();
  const ssoMode = loginMode === "sso";
  // returnTo — 로그인 전에 열려던 이 사이트 안의 경로다. 둘 중 하나가 실어 보낸다:
  //   · src/proxy.ts       — 세션 쿠키가 아예 없을 때
  //   · (app)/layout.tsx   — 쿠키는 있는데 무효일 때(머리말로 받은 주소)
  // 여기서는 그대로 받아 ssoStartHref 에 넘기기만 한다 — 거르는 일은 그 함수와
  // start 라우트가 한다.
  const { error, returnTo } = await searchParams;
  const startHref = ssoStartHref(returnTo);

  // SSO 모드에서 이 화면이 할 수 있는 일은 버튼 하나뿐이다 — 그 버튼을
  // 사람이 누르게 하는 대신 곧바로 통합 로그인으로 보낸다. 포털에 이미
  // 로그인해 있다면 아무 화면도 보이지 않고 바로 들어오고, 아니면 포털의
  // 로그인 화면이 뜬다. 어느 쪽이든 "통합 로그인으로 계속"이라고 적힌 문을
  // 한 번 더 여는 일은 없다.
  //
  // ⚠️ 오류가 실려 왔을 때는 절대 자동으로 보내지 않는다. 연결되지 않은
  // 계정(not_provisioned)처럼 다시 시도해도 같은 결과인 오류가 대부분이라,
  // 자동 전송은 사람이 이유를 읽을 기회를 빼앗고 왕복만 반복시킨다.
  if (ssoMode && !error) {
    redirect(startHref);
  }

  const demoLoginEnabled = isDemoLoginEnabled();
  const authSource = getAuthSource();
  // In SSO mode nobody picks an account, so the picker query is skipped
  // entirely rather than fetched and hidden.
  const dbUsers =
    !ssoMode && demoLoginEnabled && authSource === "database"
      ? await listUsersForLoginPicker()
      : null;
  const viewModel = getLoginViewModel(authSource, loginMode);
  const ssoError = ssoMode && error ? (SSO_ERROR_MESSAGES[error] ?? SSO_ERROR_MESSAGES.sso) : null;
  // 계정 고르는 목록에 붙는 역할 이름 — 저장된 문구를 따른다. 이 화면은 (app)
  // 밖이라, Provider 가 루트 레이아웃에 있어야 하는 이유가 바로 여기다.
  const uiText = await getUiText();

  return (
    // AppShell 밖의 독립 화면이라 하단 여백 보정을 여기서 따로 해준다.
    // min-h-screen(=100vh)은 모바일 하단 툴바가 펼쳐지면 그만큼 화면 밖으로
    // 넘치므로 min-h-dvh로 바꾸고, 세로 패딩에 안전 영역 인셋을 더한다.
    // 계정 목록이 길어 화면보다 커지는 폰에서는 기존과 동일하게 문서 전체가
    // 스크롤된다(justify-center는 그대로 두었다).
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 pt-[calc(2rem+env(safe-area-inset-top))] pb-[calc(2rem+env(safe-area-inset-bottom))]">
      <div className="flex items-center gap-2">
        <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50">
          {viewModel.heading}
        </h1>
        <span
          className={
            authSource === "database"
              ? "inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400"
              : "inline-flex items-center rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
          }
        >
          {viewModel.sourceBadgeLabel}
        </span>
      </div>
      <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">{viewModel.description}</p>

      {ssoError ? (
        <p
          role="alert"
          className="mt-6 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        >
          {ssoError}
        </p>
      ) : null}

      {ssoMode ? (
        // 평범한 링크(GET)다. 로그인 시작은 아무것도 바꾸지 않으므로 폼이
        // 필요 없고, 폼이 없으면 CSRF 토큰도 필요 없다. 실제 방어는 왕복에
        // 실리는 state가 한다.
        <a
          // 자동 이동과 **같은 주소**다(위 startHref). 한쪽만 returnTo 를 달면
          // 오류를 한 번 겪고 이 단추를 누른 사람만 가려던 곳을 잃는다.
          href={startHref}
          className="mt-6 flex items-center justify-center rounded-md bg-primary-900 px-4 py-3 text-sm font-medium text-zinc-50 dark:bg-primary-50 dark:text-zinc-900"
        >
          DSS 통합 로그인으로 계속
        </a>
      ) : !demoLoginEnabled ? (
        <p className="mt-6 rounded-md border border-zinc-200 p-4 text-sm text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
          데모 로그인이 비활성화되어 있습니다. 관리자에게 문의하세요.
        </p>
      ) : (
        // 🔴 **이 폼은 returnTo 를 나르지 않는다**(2026-12-07, 일부러).
        // 받는 쪽(api/auth/login/route.ts)이 돌아갈 주소라는 것을 아예 모르고
        // 언제나 /dashboard · /pending-approval 둘 중 하나로 보낸다 — 여기에만
        // 숨은 칸을 달면 **아무도 읽지 않는 값**이 생겨, 나중에 보는 사람이
        // 「이어져 있다」고 잘못 읽는다. 이 길은 데모 모드(LOGIN_MODE≠sso)
        // 전용이고 운영은 통합 로그인만 쓰므로(config/demo-login.ts) 지금 잃는
        // 것은 개발 중의 편의 하나뿐이다. 이으려면 그 라우트가 returnTo 를 읽어야
        // 한다 — 이 조각의 범위 밖이라 손대지 않았다.
        <form
          method="post"
          action="/api/auth/login"
          className="mt-6 flex flex-col gap-2"
        >
          {dbUsers
            ? dbUsers.map((user) => (
                <label
                  key={user.email}
                  className="flex items-center gap-2 rounded-md border border-zinc-200 p-3 text-sm text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
                >
                  <input type="radio" name="email" value={user.email} required />
                  <span className="flex flex-col">
                    <span>
                      {user.name} ({uiText.role[user.role]})
                      {user.approvalStatus === "PENDING" ? " · 승인 대기" : ""}
                    </span>
                    {/* Email only — user.id (a real users.id UUID) is deliberately
                        never used anywhere on this page, not even as a React key:
                        Next.js's RSC hydration payload serializes key values into
                        the page's HTML, so a UUID key would leak into the response
                        even though it's never rendered as visible text. email is
                        already unique (users_email_unique) and already the radio's
                        value, so it's a safe, already-public key. No session/token
                        data reaches this page either way. */}
                    <span className="text-xs text-zinc-500 dark:text-zinc-400">{user.email}</span>
                  </span>
                </label>
              ))
            : mockUsers.map((user) => (
                <label
                  key={user.id}
                  className="flex items-center gap-2 rounded-md border border-zinc-200 p-3 text-sm text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
                >
                  <input type="radio" name="userId" value={user.id} required />
                  <span>
                    {user.name} ({uiText.role[user.role]})
                    {user.approvalStatus === "PENDING" ? " · 승인 대기" : ""}
                  </span>
                </label>
              ))}
          <button
            type="submit"
            className="mt-4 rounded-md bg-primary-900 px-4 py-2 text-sm font-medium text-zinc-50 dark:bg-primary-50 dark:text-zinc-900"
          >
            로그인
          </button>
        </form>
      )}
    </div>
  );
}
