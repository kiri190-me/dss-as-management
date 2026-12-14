import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  domesticOrderLinkNotices,
  domesticOrderLinkNoticeText,
} from "./domestic-order-link-notices";

/**
 * ============================================================================
 * 🔴 내자 정리 — 「수리 건이 못 따라갔다」를 **사람이 알게 하는가** (2026-10-30)
 * ============================================================================
 * 저장할 때 두 날짜를 묶는 일은 서버가 한다(db/mutations/domestic-orders.ts).
 * 화면이 할 일은 하나뿐이다 — 서버가 **「못 맞췄다」**를 돌려줬을 때 그것을 **읽고
 * 닫아야 하는 알림**으로 띄우는 것. 조용히 버리면 사람은 「저장했습니다」만 보고
 * 양쪽이 맞춰진 줄 알고, 다음에 수리 건을 열었을 때 제가 고친 적 없는 날짜를 본다.
 *
 * ── 여기서 지키는 것 셋 ─────────────────────────────────────────────────
 *  1. **두 저장 통로가 둘 다** 그 답을 읽는다 — 납기요청일 칸(DomesticOrderDueDatesCell)과
 *     `줄 수정` 폼(DomesticOrderEditForm). 한쪽만 읽으면 어느 길로 고쳤느냐에 따라
 *     알림이 뜨기도 안 뜨기도 한다.
 *  2. 그때 **저장 팝업을 띄우지 않는다**(return 으로 끝난다). 0.5초 뒤 저절로 닫히는
 *     팝업과 읽어야 닫히는 알림이 함께 뜨면 읽어야 하는 글이 가린다
 *     (components/common/NoticePopup.tsx 머리말).
 *  3. 🔴 팝업을 **칸 안에서 그리지 않는다** — 표의 `<td>` 안에서 태어난 대화상자는
 *     칸의 CSS(정렬·줄바꿈 금지)를 물려받아 글이 한쪽으로 쏠린다. 그래서 상태와
 *     그리기는 목록 화면이 가진다(완료 처리가 막혔을 때의 onBlocked 와 같은 길).
 *
 * 표·카드의 두 칸이 그 통로를 **정말 넘겨받는지**는 이웃 시험이 JSX 를 글자 그대로
 * 본다(domestic-order-inline-cells.test.ts).
 *
 * ── 왜 렌더하지 않고 원본을 읽는가 ──────────────────────────────────────
 * 이 파일들은 서버 액션을 import 하는 클라이언트 컴포넌트라, 그 사슬 끝의
 * `server-only` 때문에 react-server 조건 없이 도는 test:components 에서는 import
 * 자체가 던진다(이웃 시험들과 같은 방법이다).
 * ============================================================================
 */

const repoUrl = new URL("../../../", import.meta.url);
const read = (relativePath: string) =>
  readFileSync(new URL(relativePath, repoUrl), "utf8").replace(/\r\n/g, "\n");
/** 줄바꿈·들여쓰기 차이로 시험이 깨지지 않도록 공백을 하나로 접는다. */
const flat = (source: string) => source.replace(/\s+/g, " ");

const dueDatesCell = read("src/components/domestic-orders/DomesticOrderDueDatesCell.tsx");
const deliveriesCell = read("src/components/domestic-orders/DomesticOrderDeliveriesCell.tsx");
const editForm = read("src/components/domestic-orders/DomesticOrderEditForm.tsx");
const listScreen = read("src/components/domestic-orders/DomesticOrderListScreen.tsx");

/**
 * 성공한 저장에서 **「못 맞췄다」를 읽고 먼저 돌아가는가.** 세 통로가 같은 모양을
 * 쓰므로 한 함수로 본다 — 한쪽만 고쳐지면 그 자리에서 깨진다.
 *
 * 🔴 **모양이 바뀌었다**(2026-11-08). 2026-11-07 까지는 묶이는 칸이 하나여서
 * `result.requestedDueDateLink` 를 그 자리에서 읽었는데, 납품일 ↔ 실제 출하일이
 * 더해지면서 **한 저장이 둘 다 못 맞출 수 있게** 되었다. 하나만 읽으면 나머지
 * 하나가 조용히 사라지므로, 모으는 일을 한 곳이 한다
 * (domestic-order-link-notices.ts — 세 통로가 그 함수를 부른다).
 */
function assertReadsLinkOutcomeBeforePopup(source: string, label: string) {
  assert.match(
    flat(source),
    /const noticeText = domesticOrderLinkNoticeText\(domesticOrderLinkNotices\(result\)\); if \(noticeText !== null\) \{ on[A-Za-z]+\(noticeText\); return; \}/,
    `${label}: 「못 맞췄다」를 **둘 다** 읽어 알림으로 올려 보내는 길이 없다`
  );
}

/** 알림을 올려 보내는 줄이 **저장 팝업보다 앞**인가. 뒤면 두 상자가 함께 뜬다. */
function assertNoticeBeforeSavePopup(source: string, popupNeedle: string, label: string) {
  const flattened = flat(source);
  const noticeAt = flattened.indexOf("(noticeText); return;");
  const popupAt = flattened.indexOf(popupNeedle);
  assert.ok(noticeAt >= 0, `${label}: 알림을 올려 보내는 줄이 없다`);
  assert.ok(popupAt >= 0, `${label}: 저장 팝업 문구가 바뀌었다 — 이 시험도 함께 볼 것`);
  assert.ok(noticeAt < popupAt, `${label}: 알림이 저장 팝업보다 뒤에 있다 — 두 상자가 함께 뜬다`);
}

test("🔴 납기요청일 칸은 「수리 건이 못 따라갔다」를 알림으로 올려 보낸다 — 저장 팝업 대신", () => {
  assertReadsLinkOutcomeBeforePopup(dueDatesCell, "납기요청일 칸");
  assertNoticeBeforeSavePopup(
    dueDatesCell,
    'showSavePopup({ message: "납기요청일을 저장했습니다."',
    "납기요청일 칸"
  );
});

test("🔴 납품 칸도 같은 답을 읽는다 — 납품일을 고친 길에서만 알림이 사라지면 안 된다", () => {
  // 🔴 2026-11-08 에 생긴 세 번째 통로다(DomesticOrderDeliveriesCell). 표의 `납품일`
  //    칸과 `납품자` 칸이 둘 다 이 부품을 연다.
  assertReadsLinkOutcomeBeforePopup(deliveriesCell, "납품 칸");
  assertNoticeBeforeSavePopup(
    deliveriesCell,
    'showSavePopup({ message: "납품일·납품자를 저장했습니다."',
    "납품 칸"
  );
});

test("🔴 `줄 수정` 폼도 같은 답을 읽는다 — 어느 길로 고쳤느냐로 갈리지 않는다", () => {
  assertReadsLinkOutcomeBeforePopup(editForm, "줄 수정 폼");
  assertNoticeBeforeSavePopup(
    editForm,
    'showSavePopup({ message: row ? "내자 줄을 저장했습니다."',
    "줄 수정 폼"
  );
});

test("🔴 모으는 함수가 **셋 다** 담는다 — 하나만 담으면 나머지가 조용히 사라진다", () => {
  // 글자로 세지 않고 **값으로** 잰다 — 이 파일의 다른 시험들과 달리 이 함수는
  // 서버 액션을 끌어오지 않아 그대로 부를 수 있다.
  // 🔴 **셋째가 2026-12-14 에 생겼다**(사내 목표 완료일 — [납기일 확정]). 지금은 위
  //    둘과 **같은 응답에 함께 실릴 일이 없지만**(저장이 아니라 단추 하나다), 모으는
  //    자리는 하나여야 한다 — 따로 모으면 네 번째 통로에서 그 사고가 다시 열린다.
  const notices = domesticOrderLinkNotices({
    requestedDueDateLink: { linked: false, reason: "AMBIGUOUS", message: "납기요청일 쪽 글" },
    deliveredDateLink: { linked: false, reason: "NOT_SHIPPED", message: "납품일 쪽 글" },
    internalTargetLink: { linked: false, reason: "AMBIGUOUS", message: "목표 완료일 쪽 글" },
  });
  assert.deepEqual(notices, ["납기요청일 쪽 글", "납품일 쪽 글", "목표 완료일 쪽 글"]);
  // 🔵 차례는 화면의 칸 차례와 같다(발주 묶음이 먼저, 납품 묶음이 나중, 확정 단추는
  //    납기요청일 줄들 **아래**라 맨 뒤다).
  assert.equal(
    domesticOrderLinkNoticeText(notices),
    "납기요청일 쪽 글\n\n납품일 쪽 글\n\n목표 완료일 쪽 글"
  );
  // 🔴 **셋째만 왔을 때도 담긴다** — 확정 단추가 보내는 응답이 실제로 그 모양이다.
  assert.deepEqual(
    domesticOrderLinkNotices({
      internalTargetLink: { linked: false, reason: "BLOCKED_BY_RECEIVED_AT", message: "혼자 온 글" },
    }),
    ["혼자 온 글"]
  );
  // 맞춰졌거나 할 일이 없었으면 담을 것이 없다 — 그때는 평소의 저장 팝업이다.
  assert.equal(domesticOrderLinkNoticeText(domesticOrderLinkNotices({})), null);
  assert.equal(
    domesticOrderLinkNoticeText(
      domesticOrderLinkNotices({
        requestedDueDateLink: { linked: true },
        deliveredDateLink: { linked: true },
        internalTargetLink: { linked: true },
      })
    ),
    null
  );
});

test("🔴 [납기일 확정] 단추도 같은 답을 읽는다 — 네 번째 통로에서만 알림이 사라지면 안 된다", () => {
  // 🔴 2026-12-14 에 생긴 네 번째 통로다(DueDateRowConfirmToggles — 내자 정리 목록
  //    화면 **안**에 사는 부품이라 파일이 따로 없다). 저장 통로 셋과 달리 **줄을
  //    저장하지 않는데도** 수리 건의 칸 하나를 고치므로, 못 고쳤을 때 할 말이 생긴다.
  assertReadsLinkOutcomeBeforePopup(listScreen, "[납기일 확정] 단추");
  assertNoticeBeforeSavePopup(
    listScreen,
    'showSavePopup({ message: confirmed ? "이 회차의 납기일을 확정했습니다."',
    "[납기일 확정] 단추"
  );
  // 🔴 **그 자리가 하나뿐**이어야 위 두 단언이 그 자리를 가리킨다 — 목록 화면에 같은
  //    모양이 둘 생기면 어느 쪽을 쟀는지 말할 수 없다.
  assert.equal(
    flat(listScreen).split("domesticOrderLinkNoticeText(domesticOrderLinkNotices(result))").length - 1,
    1,
    "목록 화면에서 묶기 결과를 읽는 자리가 하나가 아니다"
  );
});

test("🔴 팝업은 표 칸이 아니라 **목록 화면**이 그린다 — 칸의 CSS 를 물려받지 않게", () => {
  // 띄우는 쪽(칸 · 폼)에는 대화상자가 없어야 한다. 🔴 **글자를 세지 않고 여는 꺾쇠로**
  // 본다 — 두 파일의 주석이 그 부품을 까닭으로 들고 있어서(「0.5초 팝업으로는 전할 수
  // 없다」), 이름만 세면 주석 때문에 영영 실패한다.
  assert.doesNotMatch(
    dueDatesCell,
    /<NoticePopup/,
    "납기요청일 칸이 제 안에서 팝업을 그린다 — 칸의 정렬·줄바꿈을 물려받는다"
  );
  assert.doesNotMatch(editForm, /<NoticePopup/, "`줄 수정` 폼이 제 안에서 팝업을 그린다");
  assert.doesNotMatch(deliveriesCell, /<NoticePopup/, "납품 칸이 제 안에서 팝업을 그린다");

  // 목록 화면이 상태를 쥐고, 그 상태로 알림을 그린다.
  assert.match(
    listScreen,
    /const \[requestedDueDateNotLinked, setRequestedDueDateNotLinked\] = useState<string \| null>\(null\);/
  );
  // 🔴 **제목에 칸 이름을 박지 않는다**(2026-11-08) — 묶이는 칸이 둘이라 한 상자에
  //    글이 둘 올 수 있고, 제목이 한쪽을 가리키면 나머지가 제목 밖의 글이 된다.
  //    그래서 줄도 `\n\n` 으로 갈라 **여러 줄**로 넘긴다.
  assert.match(
    flat(listScreen),
    /\{requestedDueDateNotLinked !== null && \( <NoticePopup title="수리 건의 날짜는 바뀌지 않았습니다" lines=\{requestedDueDateNotLinked\.split\("\\n\\n"\)\} onClose=\{\(\) => setRequestedDueDateNotLinked\(null\)\}/,
    "목록 화면이 그 상태로 알림을 그리지 않는다"
  );
  // `줄 수정` 폼도 같은 상태에 묶여 있어야 한다(표·카드의 두 칸은 이웃 시험이 본다).
  // 🔴 `[^>]*` 로 적지 않는다 — 이 태그의 앞 프롭에 `() => …` 가 있어서 꺾쇠가 먼저
  // 걸린다(그 글자가 화살표의 일부다). 길이를 묶은 게으른 짝짓기로 본다.
  assert.match(
    flat(listScreen),
    /<DomesticOrderEditForm[\s\S]{0,400}?onRequestedDueDateNotLinked=\{setRequestedDueDateNotLinked\}/,
    "`줄 수정` 폼이 알림 상태에 묶여 있지 않다"
  );
});

test("🔴 칸 하나를 고치는 열두 칸은 이 길을 타지 않는다 — 날짜를 안 바꾸기 때문이다", () => {
  // DomesticOrderTextCell 은 줄 전체를 되실어 보내지만 **납기요청일은 읽어 온 그대로**다.
  // 서버는 「날짜가 안 바뀐 저장」으로 보고 아무 일도 하지 않으므로 알릴 것도 없다
  // (domain/requested-due-date-link.ts 머리말 ②). 그 전제가 깨지면 이 칸에서도
  // 알림이 떠야 하는데 뜰 자리가 없다 — 그때 이 시험이 먼저 깨진다.
  const textCell = read("src/components/domestic-orders/DomesticOrderTextCell.tsx");
  assert.equal(
    textCell.includes("requestedDueDateLink"),
    false,
    "글자 칸 편집이 묶기 결과를 읽기 시작했다 — 알림을 띄울 자리가 없다"
  );
  assert.match(
    flat(textCell),
    /fields: buildDomesticOrderCellUpdateFields\(row, field, value\)/,
    "글자 칸이 보내는 값이 달라졌다 — 납기요청일을 그대로 되싣는지 다시 볼 것"
  );
});
