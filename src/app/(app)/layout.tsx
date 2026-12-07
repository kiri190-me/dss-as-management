import { headers } from "next/headers";
import { redirect } from "next/navigation";
/*
  서비스 메뉴바의 생김새. @dss/ui 는 CSS 를 스스로 부르지 않는다 — 그러면
  번들러 없이는 그 조각을 부를 수 없게 되어 그쪽 시험이 깨진다(그쪽 README).
  그래서 쓰는 쪽이 한 번 부른다. 로그인 전 화면(/login · /pending-approval)은
  (app) 밖이라 이 줄이 닿지 않는다 — 메뉴바도 거기엔 없다.

  여기 한때 있던 `./service-menu-inset.css` 는 **지웠다**. 그 파일은 메뉴바가
  화면 맨 위에 회색 띠로 앉아 있을 때 노치 인셋을 띠로 옮기던 것인데, 이제
  메뉴바가 머리말 안으로 들어와 맨 위 요소가 다시 머리말이라 인셋도 머리말이
  갖는다(TopBar.tsx). 인셋을 가진 요소는 언제나 하나여야 한다.
*/
import "@dss/ui/styles.css";
/*
  머리말의 알림 종(@dss/ui 의 NotificationBell)의 생김새. 🔴 위 메뉴바의
  `styles.css` 와 **다른 파일**이다 — 묶음은 조각마다 스타일시트를 한 장씩
  따로 내준다(CSS 에서 @import 로 묶는 것을 그쪽 시험이 막는다). 둘 다 있어야
  하고, 이 줄이 빠지면 종이 모양 없이 뜬다.
*/
import "@dss/ui/notification-bell.css";
import AppShell from "@/components/layout/AppShell";
import BrowserNotifications from "@/components/layout/BrowserNotifications";
import SavePopupHost from "@/components/common/SavePopup";
import { BadgeVisibilityProvider } from "@/components/providers/BadgeVisibilityProvider";
import { readSession } from "@/lib/auth/session";
import { loginTarget, RETURN_TO_HEADER } from "@/lib/auth/proxy-rules";
import { resolveActingUserForSession } from "@/lib/auth/acting-user";
import { getBadgeVisibilitySettings } from "@/lib/server/badge-visibility";
import { getUiText } from "@/lib/server/ui-text";
import { listAccessibleAreaKeys } from "@/lib/auth/permission-resolver";
import { mayEnterDeveloperMode } from "@/lib/auth/developer-mode-gate";
import { resolveUsersAreaAccess } from "@/lib/auth/users-area-access";
import { getLoginMode } from "@/lib/config/login-mode";
import { getRepairCaseReadSource } from "@/lib/config/read-source";
import { getSsoClientId, getSsoClientIdOrEmpty, getSsoPortalUrl } from "@/lib/config/sso";
import { readServiceMenu } from "@/lib/auth/service-menu-cookie";
import { listMyNotifications } from "@/lib/db/queries/notifications";
import { getSsoSubjectForUser } from "@/lib/db/queries/users";
import { fetchPortalNotificationInbox } from "@/lib/server/integration/portal-inbox";
import { countNotificationTargetsByKind } from "@/lib/domain/notifications";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  /**
   * 지금 열려던 주소. 로그인으로 되돌릴 때 함께 실어 보낸다.
   *
   * 🔴 **서버 레이아웃은 지금 주소를 알 방법이 없다.** 그래서 src/proxy.ts 가
   * 요청 머리말에 실어 준 것을 읽는다 — 이 길이 없으면 「쿠키는 있는데 무효」인
   * 사람(8시간 만료 · 공용 PC · 계정이 지워짐)은 아래 두 redirect 에서 가려던
   * 곳을 그대로 잃는다. 쿠키가 아예 없는 사람은 proxy 가 먼저 돌려보내므로
   * 여기까지 오지 않는다.
   *
   * 🔴 **머리말 값은 믿지 않는다.** proxy 가 잡지 않는 주소로 들어오면 브라우저가
   * 보낸 같은 이름의 머리말이 그대로 닿을 수 있다 — loginTarget 안에서
   * safeReturnTo 를 다시 거친다(auth/return-to.ts).
   *
   * headers() 를 읽는다고 이 화면이 새로 느려지지는 않는다. 바로 아래
   * readSession 이 이미 cookies() 를 읽어 이 레이아웃은 늘 동적이었다.
   */
  const requestedAddress = (await headers()).get(RETURN_TO_HEADER);

  const session = await readSession();
  if (!session) {
    redirect(loginTarget(requestedAddress ?? "/"));
  }

  // Resolve the live account before trusting anything else about this
  // session. A structurally valid (correctly signed, unexpired) token can
  // still point at an account that no longer exists or is no longer usable
  // (deleted/deactivated/locked, or AUTH_SOURCE changed since the cookie
  // was issued) — that must be treated as "not authenticated", not as a
  // session that silently renders the app shell with no user info and no
  // way to log out or switch accounts.
  const user = await resolveActingUserForSession(session);
  if (!user) {
    redirect(loginTarget(requestedAddress ?? "/"));
  }

  // approvalStatus is read from the live resolved user, not the session
  // token's embedded (possibly stale) field — an account demoted from
  // APPROVED to PENDING after the token was issued must lose access
  // immediately, not just once the 8-hour token expires.
  //
  // 🔴 이 갈래만은 **돌아갈 주소를 싣지 않는다**(위 둘과 일부러 다르다). 승인
  // 대기 중인 사람은 아직 그 화면을 볼 자격이 없어서, 주소를 실어 봐야 승인 뒤에
  // 다시 여기로 와 또 튕긴다. 같은 판단을 api/auth/sso/callback 이 한다.
  if (user.approvalStatus !== "APPROVED") {
    redirect("/pending-approval");
  }

  // 사이드바에서 감출 항목을 정하기 위한 것이다. 차단 자체는 각 페이지가
  // requireAreaAccess로 따로 하므로, 여기서 열려 있다고 들어가지지는 않는다.
  //
  // 🔴 [사용자 관리]만은 **설정 밖의 길이 하나 더 있다**(2026-10-26). 지금 쓰이는
  // 결재선에 이름이 올라 있는 사람은 `users.view` 가 NONE 으로 저장돼 있어도 그
  // 화면에 들어가 **「결재권 위임」 탭 하나**를 쓸 수 있다 — 까닭과 판정은
  // auth/users-area-access.ts 에 있다. 🔴 **그 페이지의 관문도 같은 함수를 본다**
  // (app/(app)/users/page.tsx) — 메뉴만 열고 페이지를 안 열면 눌러도 쫓겨난다.
  //
  // 🔴 **같은 묶음으로 던진다.** 이 레이아웃은 모든 화면에 딸려 오므로 줄 세우면
  // 전 화면이 그 왕복만큼 느려진다. 결재선 조회는 요청 단위로 묶여 있어
  // (users-area-access.ts 의 cache) /users 페이지가 다시 물어도 왕복이 늘지 않는다.
  //
  // 🔵 **배지 표시 설정도 이 묶음에 얹는다**(2026-11-13). 관리자가 [시스템 설정] →
  // [배지 표시]에서 끈 (배지, 자리) 쌍이고, 행 수가 최대 31 인 작은 조회다. 이 아래
  // 어느 화면에서 배지를 그리든 같은 값을 봐야 해서 레이아웃이 한 번 읽어 내려보낸다
  // (components/providers/BadgeVisibilityProvider.tsx). 표가 아직 없는 DB 에서도
  // 빈 목록으로 답한다 — 빈 목록은 「전부 보임」이라 이 기능을 넣기 전과 같은 화면이다.
  const [accessibleAreaKeys, usersAreaAccess, badgeVisibility] = await Promise.all([
    listAccessibleAreaKeys(user),
    resolveUsersAreaAccess(user),
    getBadgeVisibilitySettings(),
  ]);

  // 개발자 모드는 위 목록에 **담길 수 없다** — PERMISSION_AREAS 에 없기 때문이고,
  // 없는 이유는 역할별 접근 권한 설정이 「접근을 넓히는 화면」이라서다
  // (auth/developer-mode-gate.ts). 그래서 노출 여부를 여기서 따로 계산해
  // 내려보낸다. 차단 자체는 여전히 그 페이지가 같은 함수로 다시 한다 —
  // 여기서 감춘다고 막히는 것이 아니다.
  const canEnterDeveloperMode = mayEnterDeveloperMode(user);

  // 헤더 종 알림 + 사이드바 "내게 온 결재 요청" 배지 — 여기서 넘기는 사용자
  // id와 역할은 **둘 다 위에서 살아 있는 계정을 다시 읽어 푼 것**이다
  // (resolveActingUserForSession) — 토큰에 박힌 옛 역할이 아니고, 다른 사람
  // 것을 요구할 수 있는 인자도 없다. 결재 권한 판정은 조회 함수가 서버에서
  // 스스로 하고, 실제 승인/반려는 여전히 서버 액션이 다시 확인한다. mock 읽기
  // 모드에는 DB가 없으므로 빈 목록으로 둔다(종·배지 없음).
  //
  // 조회는 여기 한 번뿐이다 — 배지 숫자는 그 결과에서 뽑는다. 배지가 따로 count
  // 조회를 부르면 모든 페이지 로드마다 같은 조회가 두 번 돈다.
  //
  // ── 🟢 **결재권 위임을 여기서 묻지 않는다**(2026-11-16, 설계 B-12) ──────────
  // 2026-11-16 낮에는 이 자리에 **포털 왕복이 하나** 있었다. 승인함에만 위임을 맡은
  // 사람의 종에 그 건이 뜨게 하려면 포털에 물을 수밖에 없었고, 그 대가로 **모든 화면
  // 이동에 상한 2초가 붙어** 있었다 — 이 레이아웃은 모든 화면에 딸려 오기 때문이다.
  // 같은 날 저녁에 방식이 **포털이 전파하는** 쪽으로 뒤집히면서 그 줄이 A/S 안의 표에
  // 앉았고, 이제 아래 조회가 **제 DB 에서** 두 표를 함께 읽는다. 🔴 **여기에 포털
  // 왕복을 다시 들이지 마라** — 이 파일에 이미 적혀 있는 「기다리면 전 화면이 느려진다」
  // 가 그 까닭이고, 아래 포털 알림함이 끝까지 `await` 를 안 붙이는 것도 같은 규칙이다.
  const notifications =
    getRepairCaseReadSource() === "database" ? await listMyNotifications(user.id, user.role) : [];
  const myPendingApprovalCount = countNotificationTargetsByKind(notifications).REPAIR_CASE_APPROVAL;

  // 같은 종에 실리는 **다른 시스템들의** 알림(개선요청 · 계측기 · PO/내자 ·
  // 휴가). 합치는 일은 포털이 한다 — A/S 는 「이 사람의 다른 시스템 알림」을 한
  // 번 물어 자기 목록 **뒤에** 이어 붙인다(포털은 부른 사이트 자신에게는 묻지
  // 않는다 — dss-auth/docs/사이트-알림-통로.md).
  //
  // 🔴 물어볼 수 없는 경우가 둘이고, 둘 다 **정상이다**:
  //  - 데모 모드(LOGIN_MODE≠sso) — 포털이 아예 없다. 포털 주소·자격증명도 없다.
  //  - 포털 계정에 이어지지 않은 로컬 계정(sso_subject 가 비어 있다, 설계서
  //    F-3) — 그 사람은 자기 알림만 본다.
  // 그때는 묻지 않고 약속도 만들지 않는다(종은 예전과 똑같이 자기 것만 그린다).
  const portalSubject = getLoginMode() === "sso" ? await getSsoSubjectForUser(user.id) : null;
  //
  // 🔴🔴 **여기에 `await` 를 붙이지 마라.** 이 레이아웃은 이 앱의 모든 화면에
  // 딸려 오므로, 기다리면 **모든 화면 이동이 포털 왕복만큼 느려진다**(포털이
  // 느리면 더). 약속을 그대로 내려보내면 머리말 · 본문 · A/S 자신의 알림은
  // 예전과 같은 시점에 뜨고, 포털 목록만 도착한 뒤에 이어 붙는다 — 푸는 자리와
  // 그 까닭은 components/layout/NotificationBell.tsx 의
  // usePortalNotificationInbox 주석에 있다.
  //
  // 🔴 이 약속은 **깨지지 않는다** — fetchPortalNotificationInbox 가 거절 ·
  // 시간 초과 · 설정 누락 · 이상한 JSON 을 전부 삼키고 빈 목록을 돌려준다.
  // 그래서 이 자리에 error boundary 도, try 도 없다. 받는 쪽이 한 겹 더 거르는
  // 것은 「값의 모양」을 못 믿기 때문이지 「깨질까 봐」가 아니다.
  const portalInbox = portalSubject ? fetchPortalNotificationInbox(portalSubject) : undefined;

  // 통합 로그인으로 들어온 경우에만 포털로 돌아가는 길을 보여준다. 데모
  // 모드에는 갈 곳이 없고, 그 상태에서 링크만 떠 있으면 눌러도 아무 일이
  // 없거나 설정이 없다며 터진다.
  const portalUrl = getLoginMode() === "sso" ? getSsoPortalUrl() : null;

  // 머리말 **안**에 앉는 서비스 메뉴바가 그릴 목록. 포털이 로그인 ID 토큰에
  // 실어 보낸 것을 SSO 콜백이 **별도 서명 쿠키**에 구워 두었다
  // (auth/service-menu-cookie.ts — 세션 쿠키에는 넣지 않는다).
  //
  // 쿠키가 없거나 못 믿을 것이면 빈 배열이고, 그때 목록은 아예 그려지지 않는다
  // (빈 자리도 남기지 않는다 — @dss/ui 의 ServiceMenuBar 가 그렇게 동작한다).
  // 포털의 그 기능이 배포되기 전까지는 늘 이 상태다.
  const serviceMenu = await readServiceMenu();
  // 「지금 여기」로 눌러 그릴 칸을 고르는 열쇠 — 이 앱의 client_id 다
  // (= ID 토큰의 aud, rf-service-system). 목록이 있을 때만 읽는다: 데모
  // 모드에는 SSO_CLIENT_ID 가 없고, 그때는 쿠키도 없으므로 여기 오지 않는다.
  const currentServiceId = serviceMenu.length > 0 ? getSsoClientId() : null;

  // 종에 실리는 **자기 줄 열쇠의 접두사**(`rf-service-system:{id}`). 어느 사내
  // 시스템에서 지우든 모든 종에서 사라지게 하려면 열쇠 모양이 포털의 것과 같아야
  // 한다(dss-auth/docs/사이트-알림-통로.md, domain/notification-bell-items.ts).
  //
  // 🔴 **던지지 않는 쪽으로 읽는다**(바로 위 getSsoClientId 와 다른 함수다).
  //    설정이 빠진 서버에서 이 한 줄이 던지면 이 레이아웃이, 곧 모든 화면이
  //    깨진다. 못 읽으면 빈 문자열이고 그때는 접두사 없는 예전 모양으로 물러선다
  //    — 잃는 것은 제 줄 지움이 포털과 안 통하는 것 하나뿐이다.
  //
  // 🔴 위 `currentServiceId` 를 돌려쓰지 않는다. 그것은 **서비스 메뉴바 목록이
  //    있을 때만** 값이 있어서, 합치면 「메뉴바 쿠키가 없는 사람은 알림 지움도
  //    안 통한다」가 된다 — 두 기능이 서로 모르게 묶인다.
  const notificationClientId = getSsoClientIdOrEmpty();

  // 사이드바 프로필에 찍히는 역할 이름은 저장된 문구를 따른다. 조회는 루트
  // 레이아웃에서 이미 한 번 돌았고, getUiText 는 요청 단위 cache 라 여기서
  // 다시 불러도 DB 를 또 읽지 않는다.
  const uiText = await getUiText();

  return (
    <>
      {/*
        🔴 배지 표시 설정은 **여기**가 자리다 — 루트 레이아웃이 아니다.
        UiTextProvider 가 루트에 있는 까닭(/login · /pending-approval 이 (app) 밖인데
        역할 이름 같은 문구를 쓴다)이 배지에는 해당하지 않는다: 등록부의 자리 여섯이
        전부 이 아래이고, 로그인 전 두 화면은 배지를 하나도 그리지 않는다. 루트에
        두면 아직 아무도 아닌 사람에게 질의가 한 번씩 더 돈다.

        🔴 DOM 을 하나도 만들지 않는다(Context.Provider 뿐이다) — AppShell 이
        여전히 이 조각의 직계라 배치가 그대로다.

        🔴 **아래 둘(BrowserNotifications · SavePopupHost)까지 감싸지 않는다.**
        배지를 그리는 것은 AppShell 아래뿐이고, 이 클라이언트 조각에 자식을 **둘
        이상** 넘기면 서버에서 건너온 슬롯이 배열이 되어 브라우저 콘솔에
        `unique "key" prop` 경고가 뜬다 — 이 저장소에는 브라우저가 없어 시험으로
        못 잡는 종류다. 자식이 하나면 그 길이 아예 없다(UiTextProvider 와 같은 모양).
      */}
      <BadgeVisibilityProvider value={badgeVisibility}>
        <AppShell
          user={{ name: user.name, roleLabel: uiText.role[user.role], role: user.role }}
          accessibleAreaKeys={accessibleAreaKeys}
          // 🔴 설정 밖의 길 **둘**을 한 객체로 넘긴다. 참/거짓 둘이 자리 인자로 나란히
          //    서면 바꿔 넣어도 tsc 가 침묵하고, 그때 고장은 조용하다(navigation.ts).
          navAccessFlags={{
            canEnterDeveloperMode,
            mayEnterUsersArea: usersAreaAccess.mayEnterUsersArea,
          }}
          myPendingApprovalCount={myPendingApprovalCount}
          notifications={notifications}
          portalInbox={portalInbox}
          // 🔴 「이 알림은 그만 보겠다」를 **여기서 내려보내지 않는다**(2026-10-20).
          //    한때 `notificationDismissal={{ userId, issuedAt }}` 이 이 자리에
          //    있었다 — 지움을 이 브라우저의 localStorage 어느 칸에 적을지 가르는
          //    값이었다. 지움이 포털로 옮겨 가면서 그 칸도, 그것을 가르는 값도
          //    없어졌다. 적는 일은 TopBar 가 종에 건네는 서버 액션이 하고
          //    (server/actions/notification-dismissals.ts), **누구의 지움인지는 그
          //    액션이 제 세션에서 다시 읽는다** — 그래서 사람을 가리키는 값이 이
          //    줄기를 타고 내려갈 까닭이 없다.
          //
          // 자기 줄 열쇠의 접두사(바로 위 notificationClientId 주석).
          notificationClientId={notificationClientId}
          portalUrl={portalUrl}
          services={serviceMenu}
          currentServiceId={currentServiceId}
        >
          {children}
        </AppShell>
      </BadgeVisibilityProvider>
      {/*
        화면을 하나도 그리지 않는다(return null) — 위 종에 뜬 것과 **같은 목록**을
        받아, 새로 생긴 것만 컴퓨터·폰 알림창에 띄우는 일만 한다. 조회는 여전히
        위의 한 번뿐이다.

        AppShell 안이 아니라 여기 있는 이유는 사용자 id 때문이다: 이미 띄운
        알림은 사람마다 갈라 적어 둬야 하는데(공용 PC), 종까지 내려보내려면
        AppShell과 TopBar가 쓰지도 않을 값을 날라야 한다.
      */}
      <BrowserNotifications userKey={user.id} items={notifications} />
      {/*
        저장·등록 뒤 0.5초 뜨는 팝업. 폼이 showSavePopup 을 부르면 여기서 그리고,
        넘어갈 곳이 있으면 여기서 넘긴다. 레이아웃은 화면을 옮겨도 다시 만들어지지
        않으므로 목록이 그려질 때까지 팝업이 남는다(common/SavePopup.tsx).
      */}
      <SavePopupHost />
    </>
  );
}
