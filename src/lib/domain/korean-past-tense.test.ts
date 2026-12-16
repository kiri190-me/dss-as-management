import { test } from "node:test";
import assert from "node:assert/strict";
import {
  toKoreanPastTenseLine,
  toKoreanPastTenseText,
  KOREAN_PAST_TENSE_KEEP_WORDS,
} from "./korean-past-tense";
import {
  SERVICE_REPORT_ACTIONS_INTRO,
  SERVICE_REPORT_MATCHER_INSPECTION_ACTIONS,
  SERVICE_REPORT_MATCHER_INSPECTION_FINDINGS,
} from "@/lib/xlsx/service-report-template";

/**
 * 🔴 **이 시험의 기준은 지어낸 문장이 아니라 양식의 실제 문구다.** 그래서 아래
 * 몇 개는 `service-report-template.ts` 의 상수를 **그대로 끌어다** 견준다 — 그
 * 문구가 바뀌는 날 이 시험이 먼저 깨져야 한다.
 */

test("🔴 검사 조치의 첫 줄이 수리 조치의 첫 줄과 **글자까지 같아진다**", () => {
  // 이것이 이 기능의 전부다. 저장소가 이미 들고 있던 검사↔수리 시제 짝
  // (SERVICE_REPORT_ACTIONS_INTRO)을 변환 규칙이 **스스로 만들어 내야** 한다.
  assert.equal(
    toKoreanPastTenseLine(SERVICE_REPORT_ACTIONS_INTRO.INSPECTION),
    SERVICE_REPORT_ACTIONS_INTRO.REPAIR
  );
});

test("아는 어미 셋을 과거로 옮긴다", () => {
  assert.equal(toKoreanPastTenseLine("출력을 확인합니다."), "출력을 확인하였습니다.");
  assert.equal(toKoreanPastTenseLine("작업이 진행됩니다."), "작업이 진행되었습니다.");
  assert.equal(toKoreanPastTenseLine("결과를 말씀드립니다."), "결과를 말씀드렸습니다.");
});

test("🔴 이미 과거형인 글은 한 글자도 안 바뀐다", () => {
  // 검사보고서의 **확인내용은 원래부터 과거형**이다 — 검사는 이미 한 일이기
  // 때문이다. 여기를 건드리면 「확인하였었습니다」 같은 것이 만들어진다.
  const already = SERVICE_REPORT_MATCHER_INSPECTION_FINDINGS;
  assert.equal(toKoreanPastTenseText(already), already, "이미 과거인 확인내용이 바뀌었다");
  assert.equal(toKoreanPastTenseLine("확인하였습니다."), "확인하였습니다.");
  assert.equal(toKoreanPastTenseLine("교체했습니다."), "교체했습니다.");
});

test("🔴 OH 권장은 과거로 안 바꾼다 — 「앞으로 하시라」는 제안이다", () => {
  const line = "OH로써 이하의 작업을 권장드립니다.";
  assert.equal(toKoreanPastTenseLine(line), line);
  // 🔵 제외는 **낱말**로 걸린다 — 「권장합니다」로 적어도 똑같이 안 바뀐다.
  assert.equal(toKoreanPastTenseLine("OH를 권장합니다."), "OH를 권장합니다.");
  assert.ok(KOREAN_PAST_TENSE_KEEP_WORDS.includes("권장"));
});

test("🔴 서술어가 없는 줄은 안 건드린다 — 항목·수치·규격", () => {
  for (const line of [
    "- MATCH바리콘 교환: 1개",
    "- VVC의 포지션 MATCH:49%, TUNE:57%",
    "(규격: R=3이하, P=3700이상, I=2060±3)",
    "",
  ]) {
    assert.equal(toKoreanPastTenseLine(line), line, line);
  }
});

test("🔴 어미 뒤에 글자가 붙으면 안 바꾼다 — 문장이 이어지는 중이다", () => {
  // 「실시합니다만 …」을 「실시하였습니다만」으로 바꾸면 뜻이 비틀린다.
  assert.equal(toKoreanPastTenseLine("실시합니다만 보류했다"), "실시합니다만 보류했다");
  assert.equal(toKoreanPastTenseLine("확인합니다요"), "확인합니다요");
});

test("🔴 한 줄에 문장이 둘이면 **둘 다** 바뀐다", () => {
  // 줄 끝만 보면 앞 문장이 현재형으로 남아 한 줄 안에서 시제가 엇갈린다.
  assert.equal(
    toKoreanPastTenseLine("출력을 확인합니다. 그리고 기판을 교환합니다."),
    "출력을 확인하였습니다. 그리고 기판을 교환하였습니다."
  );
});

test("🔴 모르는 어미는 가만둔다 — 넓게 바꾸면 못 읽는 문장이 된다", () => {
  // 「입니다」는 일부러 뺐다(모듈 머리말) — 「…할 것입니다」가 「…할 것이었습니다」가
  // 되면 예정이 지나간 예정으로 뜻이 달라진다.
  assert.equal(toKoreanPastTenseLine("정상입니다."), "정상입니다.");
  assert.equal(toKoreanPastTenseLine("교체할 것입니다."), "교체할 것입니다.");
  assert.equal(toKoreanPastTenseLine("확인 바랍니다."), "확인 바랍니다.");
});

test("🔴 줄바꿈 문자를 건드리지 않는다 — \\r 이 사라지면 양식에서 줄이 어긋난다", () => {
  assert.equal(
    toKoreanPastTenseText("확인합니다.\r\n교환합니다."),
    "확인하였습니다.\r\n교환하였습니다."
  );
  // 빈 줄도 그대로 남는다.
  assert.equal(toKoreanPastTenseText("확인합니다.\n\n교환합니다."), "확인하였습니다.\n\n교환하였습니다.");
  assert.equal(toKoreanPastTenseText(""), "");
});

test("🔴 매쳐 검사 조치 전체를 옮기면 **첫 줄만** 바뀐다", () => {
  // 실제 기본 멘트로 통째로 재 본다 — 첫 줄은 시제가 어긋나 바뀌고, OH 권장 줄과
  // 항목 줄들은 그대로여야 한다. 이 한 건이 위 규칙 넷을 한꺼번에 증명한다.
  const moved = toKoreanPastTenseText(SERVICE_REPORT_MATCHER_INSPECTION_ACTIONS);
  const before = SERVICE_REPORT_MATCHER_INSPECTION_ACTIONS.split("\n");
  const after = moved.split("\n");

  assert.equal(after.length, before.length, "줄 수가 달라졌다");
  const changed = after.filter((line, i) => line !== before[i]);
  assert.deepEqual(changed, [SERVICE_REPORT_ACTIONS_INTRO.REPAIR], "바뀐 줄이 첫 줄 하나가 아니다");
});

test("두 번 옮겨도 같다 — 이미 옮긴 글을 또 넣어도 안전하다", () => {
  const once = toKoreanPastTenseText(SERVICE_REPORT_MATCHER_INSPECTION_ACTIONS);
  assert.equal(toKoreanPastTenseText(once), once);
});
