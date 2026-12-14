import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { PORTAL_TARGET_DATE_NOTE_STATUS_LABELS } from "@/lib/domain/customer-portal-target-date-note";

/**
 * ============================================================================
 * 비고에 붙는 **사내 목표 완료일** — 화면과 내보내기의 **배선** (2026-12-14)
 * ============================================================================
 * 값으로 도는 부분(네 상태인가 · 무엇이 붙는가 · 엑셀 칸이 어떻게 되는가)은 unit
 * 목록의 셋이 다 잰다 — domain/customer-portal-target-date-note.test.ts ·
 * domain/customer-portal-export.test.ts · xlsx/customer-portal-export-workbook.test.ts.
 * 여기서 못 박는 것은 **그 값이 어디에 꽂혀 있는가**이고, 그중 셋은 값으로는 영영
 * 못 잡는 종류다:
 *
 *  1. 🔴 **판정이 한 곳이다.** 네 상태의 글자가 도메인 파일 **말고** 어디에도 적혀
 *     있으면 안 된다. 두 벌이 되면 한쪽만 고쳐지고, 그날 「화면에는 보이는데 파일에는
 *     안 나가는」 줄이 생긴다 — 둘 다 「맞게」 도는 터라 어느 시험도 깨지지 않는다.
 *  2. 🔴 **사람이 치는 입력칸에는 안 넣는다.** 넣으면 그대로 저장되어 사람이 친 비고
 *     (`repair_case_customer_status.note`)에 날짜가 들어가 버린다 — DB 에는 한 글자도
 *     안 쓴다는 것이 이 기능의 전제다. 입력칸의 값은 여전히 `view.note` 하나다.
 *  3. 🔴 **저장 꾸러미에 섞이지 않는다**(toSavePayload). 2번이 지켜져도 보내는 쪽에서
 *     합치면 결과는 같아진다.
 *  4. 화면이 그 줄을 **입력칸 아래**에 그린다 — 보이지 않으면 담당자는 무엇이 고객에게
 *     나가는지 모른 채 저장한다(이 저장소의 「화면 표와 고객사 엑셀이 같은 글자」 규율,
 *     db/queries/customer-portal.ts 머리말).
 *
 * ── 왜 렌더하지 않고 원본을 글자로 읽는가 ───────────────────────────────
 * CustomerPortalScreen 은 서버 액션(actions/customer-portal)을 직접 import 하는
 * 클라이언트 컴포넌트라, 그 사슬 끝의 `server-only` 때문에 react-server 조건 없이
 * 도는 test:components 에서는 import 자체가 던진다. 이웃
 * customer-portal-form-view.test.ts 와 같은 방법이다.
 *
 * 🔴 **주석을 걷어 낸 글자로 센다.** 이 파일들은 주석에 네 상태의 이름과 서로의 함수
 * 이름을 **까닭과 함께** 적어 두므로, 날것으로 세면 1번이 주석 때문에 영영 실패한다.
 * ============================================================================
 */

const repoUrl = new URL("../../../", import.meta.url);

/** CRLF 로 받아 둔 저장소에서도 같게 읽히도록 LF 로 맞춘다. */
const read = (relativePath: string) =>
  readFileSync(new URL(relativePath, repoUrl), "utf8").replace(/\r\n/g, "\n");

/** 주석을 걷어 낸 원본(블록 · 줄 주석 둘 다). 이웃 시험들과 같은 방식이다. */
const code = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1");

/** 줄바꿈·들여쓰기 차이로 깨지지 않게 공백을 하나로 접는다. */
const flat = (source: string) => source.replace(/\s+/g, " ");

/**
 * 조각 하나의 본문만 잘라 낸다 — **다음 `function` 선언 앞까지**.
 *
 * 🔴 이웃 시험들이 쓰는 `/function 이름\(([\s\S]*?)\n}/` 를 여기서는 못 쓴다.
 * 인자를 여러 줄로 **구조 분해**해 받는 조각(화면 컴포넌트가 다 그렇다)은
 * `}: {` 의 `}` 가 첫 `\n}` 라서, 그 정규식이 **인자 목록만** 집어 온다. 그러면
 * 아래 단언들이 「본문에 그 글자가 없다」로 **전부 조용히 통과**한다 — 실제로
 * 그렇게 한 번 터졌다(2026-12-14). 🔵 그래서 못 찾으면 빈 글자를 돌려주고,
 * 부르는 쪽이 **비었는지 먼저 단언**한다.
 */
const sliceFunction = (source: string, name: string): string => {
  const start = source.indexOf(`function ${name}(`);
  if (start === -1) return "";
  const rest = source.slice(start + 1);
  const end = rest.indexOf("\nfunction ");
  return end === -1 ? rest : rest.slice(0, end);
};

const DOMAIN_PATH = "src/lib/domain/customer-portal-target-date-note.ts";
const SCREEN_PATH = "src/components/customer-portal/CustomerPortalScreen.tsx";
const EXPORT_PATH = "src/lib/domain/customer-portal-export.ts";

const domain = code(read(DOMAIN_PATH));
const screen = code(read(SCREEN_PATH));
const exportDomain = code(read(EXPORT_PATH));

describe("🔴 1. 판정은 한 곳 — 네 상태의 글자가 도메인 파일 말고는 없다", () => {
  test("🔵 먼저 — 네 글자가 도메인 파일에 **코드로** 있다(주석을 걷어 내도)", () => {
    assert.equal(PORTAL_TARGET_DATE_NOTE_STATUS_LABELS.length, 4);
    for (const label of PORTAL_TARGET_DATE_NOTE_STATUS_LABELS) {
      assert.ok(domain.includes(`"${label}"`), `${label} 이 도메인 파일에서 사라졌다`);
    }
  });

  test("🔴 화면도 내보내기도 그 글자를 **한 벌 더 적지 않는다**", () => {
    for (const [what, source] of [
      ["화면(CustomerPortalScreen)", screen],
      ["내보내기(customer-portal-export)", exportDomain],
    ] as const) {
      for (const label of PORTAL_TARGET_DATE_NOTE_STATUS_LABELS) {
        assert.equal(
          source.includes(label),
          false,
          `${what} 가 「${label}」 을 제 글자로 적고 있다 — 판정이 두 벌이 된다`
        );
      }
    }
  });

  test("🔴 둘 다 **같은 도메인 모듈**에서 가져다 쓴다", () => {
    assert.match(screen, /from "@\/lib\/domain\/customer-portal-target-date-note"/);
    assert.match(exportDomain, /from "\.\/customer-portal-target-date-note"/);
    assert.ok(screen.includes("portalTargetDateNoteLine("), "화면이 그 함수를 안 부른다");
    assert.ok(
      exportDomain.includes("portalNoteWithTargetDate("),
      "내보내기가 그 함수를 안 부른다"
    );
  });

  test("🔴 내보내기의 비고 칸이 **그 함수를 지난다** — 날것 `statusNote` 로 돌아가지 않았다", () => {
    assert.match(
      flat(exportDomain),
      /case "NOTE": return textOrEmpty\(portalNoteWithTargetDate\(item\)\);/,
      "비고 칸이 다시 날것을 적고 있다 — 그러면 고객사 파일에 날짜가 안 나간다"
    );
  });
});

describe("🔴 2·3. DB 로 새어 들어가지 않는다", () => {
  test("🔴 비고 입력칸의 값은 여전히 `view.note` 하나다 — 날짜를 섞지 않는다", () => {
    const flatScreen = flat(screen);
    assert.ok(
      flatScreen.includes("<input value={view.note} disabled={!canEdit} maxLength={1000}"),
      "비고 입력칸의 모양이 바뀌었다 — 자동 글자가 섞이면 그대로 저장된다"
    );
  });

  test("🔴 저장 꾸러미(toSavePayload)에 그 값이 섞이지 않는다", () => {
    const payload = /function toSavePayload\(([\s\S]*?)\n}/.exec(screen)?.[0] ?? "";
    assert.notEqual(payload, "", "toSavePayload 를 못 찾았다 — 아래 단언이 뜻을 잃는다");
    assert.ok(payload.includes("note: note || null"), "보내는 비고가 화면의 값이 아니다");
    for (const token of ["internalTargetShipmentDate", "portalTargetDateNoteLine", "목표 완료일"]) {
      assert.equal(
        payload.includes(token),
        false,
        `저장 꾸러미에 ${token} 이 들어 있다 — 사람이 친 비고에 날짜가 저장된다`
      );
    }
  });
});

describe("🔴 4. 화면이 「함께 나갈 글자」를 비고 입력칸 아래에 그린다", () => {
  test("비고 칸이 그 줄을 **입력칸 다음에** 그린다", () => {
    const flatScreen = flat(screen);
    const inputAt = flatScreen.indexOf("<input value={view.note}");
    const lineAt = flatScreen.indexOf("<NoteTargetDateLine text={targetDateLine} />");
    assert.notEqual(inputAt, -1, "비고 입력칸을 못 찾았다");
    assert.notEqual(lineAt, -1, "함께 나갈 글자를 그리는 자리가 없다");
    assert.ok(inputAt < lineAt, "미리 보이는 줄이 입력칸보다 앞에 있다");
  });

  test("🔴 붙을 것이 없으면 아무것도 안 그린다 — 빈 꼬리표가 남지 않는다", () => {
    assert.match(
      flat(screen),
      /\{targetDateLine \? <NoteTargetDateLine text=\{targetDateLine\} \/> : null\}/
    );
  });

  test("🔴 그 줄은 **지금 고른 상태**를 따른다 — 고르개를 바꾸면 바로 바뀐다", () => {
    const flatScreen = flat(screen);
    /*
     * ⚠️ 2026-12-14 에 인자가 셋이 됐다 — 양식마다의 스위치(`showsInternalTargetDate`)가
     * 더해졌다. 🔴 단언을 느슨하게 풀지 않고 **새 모양 그대로** 다시 적는다: 이 줄이
     * 재는 것은 「무엇을 보고 그리는가」이고, 셋 중 하나만 엉뚱한 것을 보면 화면과
     * 고객사 파일이 갈린다. 아래 5번 묶음이 셋째 인자를 따로 또 문다.
     */
    assert.match(
      flatScreen,
      /const targetDateLine = portalTargetDateNoteLine\(\{ statusLabel: previewStatusLabelOf\(view, statusOptions\), internalTargetShipmentDate: item\.internalTargetShipmentDate, showsInternalTargetDate: item\.showsInternalTargetDate, \}\);/
    );
    // 🔴 고른 것이 없을 때만 서버에서 온 이름을 본다 — 비활성으로 내려둔 상태의 줄은
    //    고르개가 비어 있는데 엑셀에는 그 이름이 그대로 나간다(그때 미리보기만 사라지면
    //    화면과 파일이 갈린다).
    const picker = /function previewStatusLabelOf\(([\s\S]*?)\n}/.exec(screen)?.[0] ?? "";
    assert.notEqual(picker, "", "previewStatusLabelOf 를 못 찾았다");
    assert.ok(picker.includes("view.item.statusLabel"), "서버에서 온 이름을 아예 안 본다");
    assert.ok(picker.includes("view.baseline.optionId"), "사람이 비운 줄과 비활성 줄을 안 가른다");
  });
});

/**
 * ============================================================================
 * 🔴 5. **양식마다의 스위치** — 켬/끔이 어디서 와서 어디로 가는가 (2026-12-14)
 * ============================================================================
 * 쓰는 분: 「고객 안내 현황 창에서 **양식별로** 목표완료일을 넣을지 뺄지 선택」.
 * 값 판정(끄면 null)은 unit 의 domain 시험 둘이 다 잰다. 여기서 못 박는 것은 값으로는
 * 영영 못 잡는 **배선** 셋이다:
 *
 *  1. 🔴 **미리보기는 줄에 실려 온 값을 본다** — 스위치의 화면 상태가 아니다. 화면
 *     상태에서 읽으면 저장되기 전의 값으로 미리보기가 먼저 바뀌고, 그 사이에 엑셀을
 *     뽑으면 **화면과 파일이 갈린다**(이 화면이 가장 피하는 모양이다).
 *  2. 🔴 **켬/끔이 [저장] 꾸러미에 섞이지 않는다.** 섞이면 줄마다의 낙관적 잠금에
 *     줄이 아닌 것이 실리고, 「고친 줄 0개」인 채로 저장 단추가 꺼져 영영 저장되지
 *     않는 길이 생긴다.
 *  3. 🔴 **바꾸는 권한이 `canEdit` 이 아니다.** 줄 하나가 아니라 그 고객사에 나가는
 *     파일 전체의 모양을 바꾸므로 「관리」(`canManageForms`)로 묶었다 — 쓰기만 가진
 *     사람에게는 **보이되 안 눌린다**(감추면 미리보기가 왜 없는지 알 길이 없다).
 * ============================================================================
 */
describe("🔴 5. 양식마다의 스위치 — 배선", () => {
  test("🔵 먼저 — 화면에 스위치 조각이 실제로 **있다**(아래 단언들이 잴 것이 있다)", () => {
    assert.ok(
      screen.includes("function TargetDateFormSwitch("),
      "TargetDateFormSwitch 가 없다 — 아래가 전부 공짜로 통과한다"
    );
    assert.ok(
      screen.includes("<TargetDateFormSwitch"),
      "스위치를 만들어만 두고 화면에 안 그린다"
    );
  });

  test("🔴 1. 미리보기는 **줄에 실려 온 켬/끔**을 본다 — 스위치의 화면 상태가 아니다", () => {
    const flatScreen = flat(screen);
    assert.ok(
      flatScreen.includes("showsInternalTargetDate: item.showsInternalTargetDate,"),
      "미리보기가 줄의 값을 안 본다"
    );
    // 🔴 짝 — `formSettings` 로는 그리지 않는다. 그 꾸러미는 스위치 자신의 모양에만
    //    쓰이고(줄이 없는 양식도 스위치가 서야 한다), 미리보기가 그것을 보면
    //    고객사 엑셀이 읽는 값과 출처가 갈린다.
    //    🔵 갈래를 **글자 두 개 사이**로 잘라 낸다 — 들여쓰기로 끝을 잡으면 한 칸만
    //       밀려도 아무 말 없이 빈 글자가 되어 아래가 공짜로 통과한다.
    const noteStart = screen.indexOf('case "NOTE": {');
    const manualStart = screen.indexOf('case "MANUAL": {');
    assert.notEqual(noteStart, -1, "비고 갈래를 못 찾았다 — 아래 단언이 뜻을 잃는다");
    assert.ok(manualStart > noteStart, "손입력 갈래가 비고 갈래 뒤에 없다 — 자를 수가 없다");
    const noteBranch = screen.slice(noteStart, manualStart);
    assert.ok(
      noteBranch.includes("portalTargetDateNoteLine("),
      "비고 갈래가 그 함수를 안 부른다 — 이 단언의 자리가 틀렸다"
    );
    assert.equal(
      noteBranch.includes("formSettings"),
      false,
      "미리보기가 스위치 쪽 꾸러미를 본다 — 저장 전 값으로 화면만 먼저 바뀐다"
    );
  });

  test("🔴 2. 저장 꾸러미(toSavePayload)에 켬/끔이 섞이지 않는다", () => {
    const payload = /function toSavePayload\(([\s\S]*?)\n}/.exec(screen)?.[0] ?? "";
    assert.notEqual(payload, "", "toSavePayload 를 못 찾았다 — 아래 단언이 뜻을 잃는다");
    for (const token of ["showsInternalTargetDate", "formSettings", "TargetDateFormSwitch"]) {
      assert.equal(
        payload.includes(token),
        false,
        `저장 꾸러미에 ${token} 이 들어 있다 — 줄 저장에 양식 설정이 섞였다`
      );
    }
  });

  test("🔴 2. 스위치는 **제 서버 통로**로 바로 저장한다 — [저장]을 거치지 않는다", () => {
    const switchBody = sliceFunction(screen, "TargetDateFormSwitch");
    assert.notEqual(switchBody, "", "TargetDateFormSwitch 를 못 찾았다");
    assert.ok(
      switchBody.includes("setPortalFormTargetDateVisibilityAction("),
      "스위치가 제 서버 통로를 안 부른다"
    );
    assert.ok(
      switchBody.includes("router.refresh()"),
      "저장한 뒤 다시 읽지 않는다 — 미리보기가 옛 값으로 남는다"
    );
    assert.equal(
      switchBody.includes("saveCustomerStatusesAction("),
      false,
      "스위치가 줄 저장 통로를 부른다"
    );
  });

  test("🔴 3. 바꾸는 권한이 `canEdit` 이 아니라 `canManageForms` 다", () => {
    const flatScreen = flat(screen);
    assert.ok(
      flatScreen.includes("canManage={canManageForms}"),
      "스위치가 관리 권한을 안 받는다"
    );
    const switchBody = sliceFunction(screen, "TargetDateFormSwitch");
    assert.notEqual(switchBody, "", "TargetDateFormSwitch 를 못 찾았다");
    // 🔵 잘라 낸 것이 **인자 목록만**이 아닌지 먼저 본다 — 그렇게 되면 아래 「없다」
    //    단언들이 전부 공짜로 통과한다(sliceFunction 주석).
    assert.ok(
      switchBody.includes("setPortalFormTargetDateVisibilityAction("),
      "잘라 낸 것이 본문이 아니다 — 아래 단언들이 뜻을 잃는다"
    );
    assert.equal(
      switchBody.includes("canEdit"),
      false,
      "스위치가 쓰기 권한을 본다 — 줄을 고칠 수 있는 사람이면 양식까지 끌 수 있게 된다"
    );
    // 🔴 보이되 안 눌린다 — 감추지 않는다(머리말 3번).
    assert.ok(
      switchBody.includes("disabled={!canManage || saving}"),
      "못 누르게 막는 자리가 없다"
    );
    assert.equal(
      /if \(!canManage\) \{\s*return null;/.test(switchBody),
      false,
      "권한이 없으면 스위치를 통째로 감춘다 — 미리보기가 왜 없는지 알 길이 사라진다"
    );
  });
});
