"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { mayResetScrollOnNavigation } from "@/lib/domain/scroll-reset-on-navigation";
import { ServiceMenuBar, type ServiceMenuEntry } from "@dss/ui";
import { navItems, type NavAccessFlags } from "@/lib/navigation";
import type { Role } from "@/lib/domain/types";
import type { NotificationItem } from "@/lib/domain/notifications";
import AccountControls from "./AccountControls";
import TopBar from "./TopBar";
import Sidebar from "./Sidebar";

type AppShellProps = {
  children: React.ReactNode;
  // Required, not optional: (app)/layout.tsx — AppShell's only caller —
  // resolves and validates the acting user before ever rendering this
  // component, redirecting to /login otherwise. A shell without a known
  // user must never render, so the logout control can never be silently
  // hidden.
  //
  // 🔴 그 로그아웃이 그려지는 자리는 2026-09-22 부터 **머리말 오른쪽**이다
  // (예전에는 사이드바 맨 아래 SidebarFooter). 그래서 `name`·`roleLabel` 은
  // 이제 TopBar 로 내려간다.
  //
  // `role` 은 이 껍데기가 **읽지 않는다.** 메뉴 노출은 accessibleAreaKeys 와
  // navAccessFlags 가 정하고(그 둘의 주석), 역할 이름은 레이아웃이
  // 이미 `roleLabel` 로 풀어서 넘긴다. 모양에 남겨 둔 것은 호출부가 한 덩이로
  // 만들어 넘기기 때문이고, 어느 쪽이든 **인가 경계가 아니다** — 막는 일은
  // 페이지마다 서버에서 다시 한다.
  user: { name: string; roleLabel: string; role: Role };
  /** 통합 로그인(dss-auth) 앱 목록 주소. 데모 모드에서는 null이라 링크를 그리지 않는다. */
  portalUrl?: string | null;
  /**
   * 관리자가 설정한 접근 가능 영역(layout.tsx가 서버에서 풀어 넘긴다).
   * 사이드바에서 무엇을 감출지에만 쓴다 — 실제 차단은 각 페이지의
   * requireAreaAccess가 서버에서 한다.
   */
  /**
   * 관리자가 설정한 접근 가능 영역. **null 을 허용하지 않는다** — 메뉴 노출을
   * 정하는 유일한 값이라, 빠지면 전 메뉴가 열린다(Sidebar 주석 참조).
   */
  accessibleAreaKeys: readonly string[];
  /**
   * 설정 밖의 길 **둘**(layout.tsx 가 서버에서 계산해 넘긴다). 위
   * accessibleAreaKeys 와 **다른 축이다**:
   *  · `canEnterDeveloperMode` — 「개발자 모드」 항목은 역할별 접근 권한 설정에
   *    아예 없어서 저 목록에 담길 수 없다(auth/developer-mode-gate.ts).
   *  · `mayEnterUsersArea` — 「사용자 관리」는 반대로, **설정이 닫아 버린 것을**
   *    결재선에 올라 있는 사람에게만 되연다(auth/users-area-access.ts).
   *
   * **null 도 선택 인자도 허용하지 않는다.** 아래 두 Sidebar(데스크톱 <aside>,
   * 모바일 드로어)에 똑같이 넘겨야 하고, 한쪽을 빠뜨리면 폰에서만 메뉴가
   * 달라진다 — accessibleAreaKeys 가 정확히 그렇게 새던 자리다.
   *
   * 🔴 둘을 **한 객체로** 받는 까닭: 참/거짓 둘이 자리 인자로 나란히 서면 바꿔
   * 넣어도 tsc 가 침묵하고, 그때 증상은 「개발자 모드가 아무에게나 보이고 사용자
   * 관리가 아무에게도 안 보인다」라 둘 다 조용하다(navigation.ts 의 같은 주석).
   */
  navAccessFlags: NavAccessFlags;
  /**
   * 로그인한 사용자가 결재해야 할 A/S 건수(layout.tsx가 서버에서 계산해
   * 넘긴다). 사이드바 배지를 그릴지에만 쓴다 — 실제 결재 권한은 승인
   * 화면/서버 액션이 각자 다시 확인한다. 0이면 배지가 없다.
   */
  myPendingApprovalCount?: number;
  /**
   * 헤더 종 알림에 그릴 건별 목록(layout.tsx가 서버에서 계산해 넘긴다).
   * 위 배지 숫자와 **같은 한 번의 조회**에서 나온다 — 화면마다 같은 조회를 두
   * 번 돌리지 않기 위한 것이다(db/queries/notifications.ts 주석 참조).
   */
  notifications?: readonly NotificationItem[];
  /**
   * 포털이 모아 준 **다른 시스템들의** 알림 — 🔴 값이 아니라 **약속**이다.
   *
   * 위 `notifications` 와 달리 레이아웃이 `await` 하지 않고 그대로 내려보낸다.
   * 그래야 머리말과 본문이 포털 왕복을 기다리지 않는다 — 까닭은 종 안에 적혀
   * 있다(NotificationBell.tsx 의 usePortalNotificationInbox). 이 껍데기는
   * 머리말까지 지나 보내는 일만 한다.
   */
  portalInbox?: Promise<unknown>;
  /**
   * 포털에 등록된 이 시스템의 식별자(`SSO_CLIENT_ID`). 종이 **자기 줄 열쇠의
   * 접두사**로 쓴다 — 어느 시스템에서 지우든 모든 종에서 사라지게 하는 장치다
   * (NotificationBell.tsx 의 같은 이름 프롭). 이 껍데기는 지나 보내기만 한다.
   *
   * 🔴 아래 `currentServiceId` 와 **같은 값이지만 같은 프롭이 아니다.** 저것은
   * 서비스 메뉴바가 「지금 여기」 칸을 고르는 데 쓰고 목록이 비면 null 이다.
   * 이것은 메뉴바 쿠키가 없어도 있어야 한다 — 하나로 합치면 「메뉴바가 안 뜨는
   * 사람은 알림 지움도 안 통한다」가 되고, 그 어긋남은 신고로만 드러난다.
   */
  notificationClientId?: string;
  /**
   * 머리말 **안에** 앉는 서비스 메뉴바가 그릴 사내 시스템 목록
   * (layout.tsx 가 별도 서명 쿠키를 풀어 넘긴다 —
   * auth/service-menu-cookie.ts). 비어 있으면 목록 자체가 그려지지 않는다.
   *
   * 권한 판정이 **아니다**: 포털이 알려 준 목록을 그대로 그릴 뿐이고,
   * 여기 있는 링크는 전부 다른 앱으로 나가는 주소다.
   */
  services?: readonly ServiceMenuEntry[];
  /** 이 앱의 client_id. 그 칸이 「지금 여기」로 눌린 상태가 된다. */
  currentServiceId?: string | null;
};

/**
 * 이 초점이 **키보드로 옮겨온 것**인지. 마우스로 눌러서 생긴 초점까지
 * 사이드바 펼침으로 치면, 메뉴 링크나 그룹 머리글을 클릭한 뒤 마우스를
 * 치워도 눌린 요소가 초점을 계속 쥐고 있어서 사이드바가 넓어진 채 그대로
 * 남는다. :focus-visible 은 브라우저가 이미 그 구분을 하고 있는 것을
 * 그대로 빌려 쓰는 것이다.
 *
 * 이 선택자를 모르는 엔진에서는 던지므로 false 로 떨어뜨린다 — 그래도
 * 키보드 접근은 남는다(<aside> 자신이 받는 초점은 이 판단을 거치지 않는다.
 * 호출부 주석 참조).
 */
function isKeyboardFocus(element: HTMLElement): boolean {
  try {
    return element.matches(":focus-visible");
  } catch {
    return false;
  }
}

export default function AppShell({ children, user, accessibleAreaKeys, navAccessFlags, myPendingApprovalCount = 0, notifications = [], portalInbox, notificationClientId = "", portalUrl = null, services = [], currentServiceId = null }: AppShellProps) {
  const pathname = usePathname();
  /**
   * 🔴 **화면을 옮기면 `<main>` 을 맨 위로 되돌린다**(2026-12-16 사용자 지적).
   *
   * 이 앱의 스크롤은 `<body>` 가 아니라 **이 `<main>` 안**에서 일어난다(아래
   * `overflow-y-auto`). 🔴 Next 의 라우트 전환 스크롤 처리는 **문서 스크롤만**
   * 다루므로 안쪽 스크롤은 옮겨가도 그대로 남는다 — 목록을 아래까지 내려서
   * 수리 건을 누르면 상세가 **그만큼 내려간 자리**에서 열리고, 인수번호가 있는
   * 머리 카드와 탭 줄이 화면 위로 밀린다.
   *
   * 🔵 **기준은 경로다** — 목록의 쪽 넘김(`?page=2`)은 쿼리만 바뀌어 여기 안
   * 걸린다. 그 화면은 제 스크롤 처리를 따로 갖고 있고(RepairCaseListPage 의
   * `listTopRef`), 둘이 같은 순간에 움직이면 서로를 덮는다.
   *
   * 🔴 되돌려도 되는지는 **한 곳에서** 판단한다 — 해시로 들어온 자리를 빼앗지
   * 않으려는 것이고, 그 까닭은 domain/scroll-reset-on-navigation.ts 에 있다.
   */
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!mayResetScrollOnNavigation(window.location.hash)) return;
    // 🔵 `behavior` 를 주지 않는다 — 부드럽게 올리면 **올라가는 동안**의 화면이
    //    보이고, 그것은 「누른 자리가 잘못 떴다」로 읽힌다.
    mainRef.current?.scrollTo({ top: 0, left: 0 });
  }, [pathname]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  // Whole-sidebar open/narrow mode — owned here (not inside Sidebar)
  // because the <aside>'s own width class must react to it too. Toggling
  // this never touches router state, so it can never change the current
  // route; it's also entirely separate from Sidebar's own per-group open
  // state (see Sidebar.tsx's doc comment).
  //
  // 예전에는 이것이 `isSidebarCollapsed`(기본값 false = 펼침) 하나였다. 이제
  // 기본값이 "접힘"으로 뒤집히면서 `collapsed`라는 이름은 읽는 사람을
  // 헷갈리게 하므로, **"펼침"을 참으로 읽는 이름**으로 바꾸고 서로 독립인
  // 두 가지로 갈랐다:
  //
  //  - isSidebarPinnedOpen — ☰ 로 켜 두는 사용자의 **명시적 선택**.
  //    기본값 false 라서 첫 화면은 접혀 있다.
  //  - isSidebarHovered / isSidebarFocused — 마우스가 올라와 있거나 초점이
  //    사이드바 안에 있는 동안만 참인 **머무름**. 개념은 하나("머무름
  //    펼침")지만 상태를 둘로 나눈 이유는, 하나로 합치면 마우스를 뗄 때
  //    (mouseleave) 키보드 초점으로 열어 둔 것까지 같이 닫히기 때문이다.
  //
  // 셋 중 하나라도 참이면(isSidebarOpen) 메뉴를 그리고 **자리 폭도 함께
  // 늘어난다** — 고정이든 머무름이든 본문이 그만큼 자연스럽게 줄어든다.
  // 한때 머무름으로 열린 판만 본문 위에 띄워 덮은 적이 있으나(출렁임을
  // 막으려던 것), 사용자가 실제 화면을 보고 **본문을 미는 쪽**을 골랐다.
  // 셋의 차이는 이제 "마우스를 떼면 되돌아가는가" 하나뿐이다.
  const [isSidebarPinnedOpen, setIsSidebarPinnedOpen] = useState(false);
  const [isSidebarHovered, setIsSidebarHovered] = useState(false);
  const [isSidebarFocused, setIsSidebarFocused] = useState(false);
  const isSidebarOpen = isSidebarPinnedOpen || isSidebarHovered || isSidebarFocused;

  const activeItem = navItems.find((item) => item.href === pathname);
  const title = activeItem?.label ?? "";

  return (
    // min-h-0 lets this root shrink to body's now-capped h-full height
    // instead of growing to fit its own content (the classic flex "min-
    // height:auto" gotcha) — the first link in the height chain that makes
    // <main>'s and the sidebar's own overflow-y-auto actually scroll
    // internally rather than inflating the whole page.
    <div className="flex min-h-0 flex-1 flex-col">
      {/*
        머리말. 노치 인셋(env(safe-area-inset-top))은 **맨 위 요소 하나만**
        가지는데, 서비스 메뉴바가 이 머리말 **안**으로 들어오면서 맨 위 요소는
        다시 <header> 자신이 되었다 — 그래서 그 패딩은 TopBar 로 돌아갔고,
        여기서 거는 것은 아무것도 없다(한때 띠가 맨 위였을 때만 이 자리에
        `[&>header]:pt-…` 가 있었다).
      */}
      <div className="print:hidden">
        <TopBar
          title={title}
          onMenuClick={() => setMobileNavOpen(true)}
          // 🔴 2026-09-22: 사용자 정보와 포털 주소가 **머리말로** 간다.
          // 예전에는 둘 다 Sidebar → SidebarFooter 로 내려가 사이드바 맨
          // 아래에 그려졌다(그래서 TopBar 주석에 「user prop 은 이제 필요
          // 없다」고 적혀 있었다 — 그 줄은 그 파일에서 갱신했다). 지금은
          // 「이름님 · 역할」· 테마 · 「통합 로그인으로」· 「로그아웃」이
          // 다른 사내 시스템들과 같은 자리, 머리말 오른쪽 끝에 있다.
          //
          // 🔴 2026-10-22: 그 넷은 **768px 미만에서 ☰ 서랍으로 내려간다**
          // (아래 모바일 드로어의 <AccountControls variant="drawer" />).
          // 그래서 같은 `user` · `portalUrl` 이 **두 곳으로** 간다 — 그리는
          // 조각이 하나(AccountControls)라 내용이 갈릴 일은 없고, 갈리는 것은
          // 보이는 폭뿐이다. 🔴 **한쪽만 지우지 마라**: 머리말 쪽을 지우면
          // 컴퓨터에서, 서랍 쪽을 지우면 폰에서 로그아웃에 닿을 길이 사라진다.
          user={user}
          portalUrl={portalUrl}
          notifications={notifications}
          portalInbox={portalInbox}
          notificationClientId={notificationClientId}
          serviceMenu={
            /*
              사내 시스템 오가기 목록(@dss/ui). 머리말 **안**에 제목과 알림종
              사이로 앉는다(variant="inline") — 위에 회색 띠로 따로 앉히면
              화면 맨 위가 두 층이 되어 답답하고 본문이 한 줄만큼 줄어든다는
              사용자 지적(2026-09-18) 때문이다. 그 모습은 바탕도 아래 테두리도
              없이 머리말 위에 그대로 얹히고, 지금 있는 서비스는 굵기·글자색·
              2px 밑줄로 알린다(회색 띠일 때의 「흰 칸으로 띄우기」는 흰 머리말
              위에서 보이지 않는다).

              🔴 머리말이 폰에서 넘치지 않게 지키는 장치는 TopBar 안에 있다
              (그 파일의 shrink-0 래퍼와 주석). 여기서는 아무 폭도 주지 않는다.

              목록이 비면 이 조각이 스스로 null 을 돌려준다 — 빈 자리도 남지
              않는다. print:hidden 은 이 저장소가 화면을 종이로 뽑기 때문이다
              (@dss/ui 의 CSS 도 @media print 로 스스로 감추지만, 그 CSS 가
              안 실린 상태에서도 종이에 나오지 않게 두 겹으로).
            */
            /*
              🔴 2026-09-18 두 번째 변경: 그 조각이 머리말 안에서 **드롭다운
              단추 하나**가 되었다(@dss/ui 730780c). 이 줄이 메뉴에 내주는 폭이
              서비스 수와 **무관**해졌고, 펼친 목록은 단추 아래로 떠서
              (position:absolute · z-index 50) 본문을 덮고 그려진다 — 이 파일에서
              머리말을 감싼 칸에 `overflow-hidden` 이 붙으면 그 목록이 잘려
              아무것도 고를 수 없게 된다. 아래 본문 줄의 overflow-hidden 은
              머리말의 **형제**라 상관없다(service-menu-bar.test.ts 가 이 둘을
              갈라 못 박는다).
            */
            <ServiceMenuBar
              services={services}
              currentServiceId={currentServiceId}
              variant="inline"
              className="print:hidden"
            />
          }
        />
      </div>
      <div className="flex min-h-0 flex-1 overflow-hidden print:overflow-visible">
        {/*
          자리를 차지하는 폭은 **펼쳐지면 늘 늘어난다**(isSidebarOpen) — ☰ 로
          고정했든 마우스를 올려 둔 동안이든 똑같이 md:w-52 가 되고, <main> 은
          그만큼 줄어든다. transition-[width] 가 걸려 있어 부드럽게 줄어들며,
          본문이 밀리는 것은 사용자가 화면을 보고 고른 **의도된 동작**이다.

          tabIndex={0} 은 **키보드로 메뉴에 닿기 위한 것**이다. 접힌 동안
          사이드바 안의 첫 초점 대상은 하단 유틸(테마/로그아웃/☰)이라,
          거기서 초점을 받아 펼쳐 봐야 새로 그려진 메뉴 링크들은 이미
          지나온 자리(DOM 상 앞)에 생긴다 — 앞으로 Tab 만 눌러서는 영영
          닿지 못한다. <aside> 자신을 초점 대상으로 만들면 순서가
          헤더 → <aside>(여기서 펼쳐짐) → 첫 메뉴 링크 → … 가 되어 앞으로
          Tab 만으로 메뉴에 닿는다. 접힌 동안 링크를 sr-only 로 DOM 에
          남겨 두는 방식은 쓰지 않았다(보이지 않는 링크로 초점이 빨려
          들어간다) — Sidebar 는 지금처럼 접혔을 때 아예 그리지 않는다.

          onBlur 는 relatedTarget 이 사이드바 밖일 때만 닫는다. 그러지 않으면
          <aside> → 첫 링크로 초점이 옮겨가는 순간 스스로 접혀 버린다.
        */}
        <aside
          tabIndex={0}
          aria-label="사이드바 메뉴"
          onMouseEnter={() => setIsSidebarHovered(true)}
          onMouseLeave={() => setIsSidebarHovered(false)}
          onFocus={(event) => {
            // <aside> 자신이 받은 초점은 무조건 편다 — Tab 으로 들어온 것이
            // 사실상 유일한 경로이고(빈 띠를 마우스로 직접 눌러도 펼쳐질
            // 뿐 해롭지 않다), 이 한 줄만으로 "Tab 으로 사이드바에 닿으면
            // 메뉴가 보인다"가 보장된다. 안쪽 컨트롤(하단 유틸 등)에 곧장
            // 초점이 오는 경우(본문에서 Shift+Tab)는 키보드 초점일 때만
            // 편다 — 마우스 클릭 초점까지 세면 판이 계속 남아 가린다.
            if (event.target === event.currentTarget || isKeyboardFocus(event.target)) {
              setIsSidebarFocused(true);
            }
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setIsSidebarFocused(false);
          }}
          className={`hidden min-h-0 border-r border-zinc-200 transition-[width] duration-150 motion-reduce:transition-none md:flex md:flex-col print:hidden dark:border-zinc-800 ${isSidebarOpen ? "md:w-52" : "md:w-14"}`}
        >
          <Sidebar
            activeHref={pathname}
            accessibleAreaKeys={accessibleAreaKeys}
            // 🔴 아래 모바일 드로어에도 **같은 값**을 넘긴다. 두 곳이 갈리면
            // 폰과 컴퓨터가 서로 다른 메뉴를 그린다(같은 파일 안의 두 호출부라
            // 여기서 갈리는 것을 막을 수 있는 것은 사람 눈뿐이다 —
            // developer-mode-gate 시험이 이 파일을 읽어 대조한다).
            navAccessFlags={navAccessFlags}
            // 메뉴와 하단 유틸의 **모양**은 둘 다 "지금 보이는가"를 따른다
            // — 머무름으로 펼쳐진 동안에도 하단이 넓은 모양이다.
            isCollapsed={!isSidebarOpen}
            // ☰ 의 말·aria-expanded 만 "고정인가"를 따른다. ☰ 는 마우스를
            // 사이드바로 가져가야 눌리므로 누를 때는 이미 머무름으로
            // 펼쳐져 있다 — 여기에 "보이는가"를 넘기면 단추가 늘
            // "사이드바 접기"라고 적힌 채 반대로 동작한다
            // (SidebarFooter.tsx 파일 주석 참조).
            isPinnedOpen={isSidebarPinnedOpen}
            onToggleCollapsed={() => setIsSidebarPinnedOpen((prev) => !prev)}
            myPendingApprovalCount={myPendingApprovalCount}
          />
        </aside>

        {mobileNavOpen && (
          <div className="fixed inset-0 z-40 flex md:hidden print:hidden">
            <button
              type="button"
              aria-label="메뉴 닫기"
              onClick={() => setMobileNavOpen(false)}
              className="absolute inset-0 bg-black/40"
            />
            {/*
              모바일 드로어는 화면 높이를 꽉 채운다. 아래쪽 인셋 패딩이 없으면
              **맨 아래 메뉴 링크**가 홈 인디케이터/제스처 바에 겹쳐 눌리지
              않는다. 인셋이 없는 기기에서는 0이므로 기존과 동일하다.

              🔴 2026-09-22 까지 그 자리에 있던 것은 SidebarFooter(사용자
              정보 · 테마 · 로그아웃)였다. 그 넷은 머리말로 올라가고 드로어의
              SidebarFooter 는 null 이 되었지만(☰ 를 넘기지 않는 호출부다),
              이 패딩은 **그대로 남는다** — 이제 그 자리에 닿는 것이 메뉴
              링크이고, 눌리지 않으면 곤란한 것은 마찬가지다.

              🔴 2026-10-22 에 그 넷이 **이 서랍의 바닥으로 돌아왔다**(아래
              <AccountControls variant="drawer" />). 그래서 이 패딩이 지키는
              것은 다시 「맨 아래 단추」가 됐다 — 없으면 「로그아웃」이 홈
              인디케이터에 겹쳐 안 눌린다. 🔴 **이 패딩을 아래 조각으로
              옮기지 마라.** 여기(서랍 상자)에 있어야 서랍이 화면 바닥까지
              차면서 그 안쪽만큼만 내용이 밀린다.
              🔴 되돌아온 자리는 SidebarFooter 가 **아니다** — 그 조각은 ☰
              접기/펼치기 한 줄로 남아 있고, 거기에 넷을 되돌리면 데스크톱
              사이드바에도 함께 생겨 머리말과 두 벌이 된다(그 파일 주석).
            */}
            <aside className="relative z-50 flex min-h-0 w-64 flex-col border-r border-zinc-200 bg-white pb-[env(safe-area-inset-bottom)] dark:border-zinc-800 dark:bg-zinc-900">
              {/* 🔴 accessibleAreaKeys 를 여기에도 넘긴다. 빠뜨렸던 동안 모바일
                  드로어만 **역할별 접근 권한 설정을 통째로 무시**했다 —
                  관리자가 좁혀도 폰에서는 메뉴가 그대로 보였다(2026-08-31). */}
              {/* 🔴 navAccessFlags 도 데스크톱과 **같은 값**으로 여기에
                  넘긴다. 빠뜨리면 컴파일이 실패한다(필수 prop) — 위
                  accessibleAreaKeys 가 조용히 빠져 있었던 경험 때문에 그렇게
                  두었다. */}
              <Sidebar
                activeHref={pathname}
                accessibleAreaKeys={accessibleAreaKeys}
                navAccessFlags={navAccessFlags}
                onNavigate={() => setMobileNavOpen(false)}
                myPendingApprovalCount={myPendingApprovalCount}
              />
              {/*
                🔴 계정 넷(사용자 이름·역할 · 테마 · 「통합 로그인으로」·
                「로그아웃」) — 2026-10-22 에 폰 머리말에서 여기로 내려왔다.
                까닭은 TopBar.tsx 의 그 날짜 주석에 있다(다른 사내 시스템 넷이
                같은 날 전부 그 모양이 됐다). 🔴 **머리말 것과 같은 조각이다** —
                베껴 적지 않는 까닭은 AccountControls.tsx 머리말에.

                🔴 **바닥에 붙는 장치는 이미 있다. 새로 넣지 마라.** 바로 위
                형제인 Sidebar 가 `flex-1 min-h-0` 이라 남는 자리를 전부
                가져가고, 그 안의 메뉴 nav 가 스스로 구른다. 그래서 이 묶음은
                자리가 남든(바닥에 붙는다) 메뉴가 길든(메뉴만 구르고 이 묶음은
                그대로 바닥에 남는다) 두 경우가 모두 옳다.
                🔴 `mt-auto` 를 쓰면 안 되는 자리다 — margin-top:auto 는 남는
                자리가 있을 때만 내려 주고 메뉴가 서랍보다 길어지는 순간 0 으로
                풀려, 구분선 위 간격이 **가장 필요한 때** 사라진다(재고관리가
                같은 함정에 빠졌다가 빈 칸막이로 고쳤다 — 6fe1db5).

                🔵 `md:hidden` 을 여기 또 적지 않는다 — 바깥 상자가 이미
                `md:hidden print:hidden` 이라 넓은 화면과 인쇄에서는 이 서랍이
                통째로 그려지지 않는다. 그래서 「넓은 화면에서 두 벌로 보인다」는
                일이 생길 수 없다.
              */}
              <AccountControls variant="drawer" user={user} portalUrl={portalUrl} />
            </aside>
          </div>
        )}

        {/*
          하단 여백 — 모바일에서만 크게 준다. `p-6`의 24px는 데스크톱에서는
          충분하지만 폰에서는 마지막 행/버튼이 브라우저 하단 툴바와 홈
          인디케이터에 바로 맞닿아, 스크롤을 끝까지 내려도 손가락이 닿는
          자리에 여유가 전혀 없었다. 6rem은 툴바가 펼쳐진 상태에서도 마지막
          요소가 화면 중앙부에 남게 하는 값이고, 거기에 더한
          env(safe-area-inset-bottom)은 제스처 바가 있는 기기에서 그만큼 더
          띄운다(인셋이 없는 기기에서는 0이라 6rem 그대로).

          md 이상에서는 `md:pb-6`으로 기존 `p-6`과 완전히 동일하게 되돌린다 —
          데스크톱 레이아웃은 이 변경 전후가 픽셀 단위로 같다. `print:pb-0`은
          기존 `print:p-0`이 인쇄 시 패딩을 없애던 동작을 유지하기 위한
          것으로, 없으면 이 하단 패딩이 인쇄물 마지막 장에 빈 공간으로 남는다.
        */}
        {/* 🔴 `ref` 는 **스크롤을 맨 위로 되돌리는 자리**다(위 useEffect). 이
            `overflow-y-auto` 때문에 이 요소가 이 앱의 진짜 스크롤 컨테이너이고,
            Next 는 그것을 모른다. */}
        <main ref={mainRef} className="min-h-0 flex-1 overflow-y-auto p-6 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-6 print:overflow-visible print:p-0 print:pb-0">{children}</main>
      </div>
    </div>
  );
}
