import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  INTAKE_DELIVERIES_MAX,
  foldIntakeDeliveries,
  parseIntakeNumbers,
  type IntakeDeliveryRow,
} from "./intake-deliveries";

const row = (over: Partial<IntakeDeliveryRow> = {}): IntakeDeliveryRow => ({
  intakeNumber: "D260701",
  domesticOrderId: "order-1",
  isOrderCompleted: false,
  deliveredDate: null,
  ...over,
});

describe("물어볼 번호 고르기", () => {
  test("쉼표로 가르고 다듬는다", () => {
    assert.deepEqual(parseIntakeNumbers(" d260701 , D260702 "), ["D260701", "D260702"]);
  });

  test("🔴 모양이 아닌 것은 **거절하지 않고 뺀다**", () => {
    // 받는 쪽은 옛 줄의 빈 칸이나 손으로 적은 글자를 섞어 보낼 수 있다.
    // 그 한 줄 때문에 화면 전체가 못 맞춰지면 안 된다.
    assert.deepEqual(parseIntakeNumbers("D260701,,  ,없는번호,D260702"), ["D260701", "D260702"]);
    assert.deepEqual(parseIntakeNumbers(null), []);
    assert.deepEqual(parseIntakeNumbers(""), []);
  });

  test("같은 번호는 한 번만 묻는다", () => {
    assert.deepEqual(parseIntakeNumbers("D260701,D260701,d260701"), ["D260701"]);
  });

  test(`🔴 한 번에 ${INTAKE_DELIVERIES_MAX} 개까지만 — 그 한 번이 DB 를 길게 붙들지 않게`, () => {
    // 🔵 `D` + **숫자 여섯 자리**여야 한다 — 자릿수가 모자라거나 넘으면 모양
    //    검사에서 빠져 이 시험이 상한이 아니라 자릿수를 재게 된다.
    const many = Array.from({ length: INTAKE_DELIVERIES_MAX + 50 }, (_, i) =>
      "D" + String(100000 + i)
    ).join(",");
    assert.equal(parseIntakeNumbers(many).length, INTAKE_DELIVERIES_MAX);
  });
});

describe("답으로 접기", () => {
  test("🔴 못 찾은 번호도 줄이 온다 — 「답이 없다」와 「아직」을 안 가르게", () => {
    assert.deepEqual(foldIntakeDeliveries(["D260701"], []), [
      { intakeNumber: "D260701", isCompleted: false, deliveredDate: null },
    ]);
  });

  test("줄 하나 · 납품일 하나면 그 날짜를 준다", () => {
    const got = foldIntakeDeliveries(
      ["D260701"],
      [row({ isOrderCompleted: true, deliveredDate: "2026-07-20" })]
    );
    assert.deepEqual(got, [
      { intakeNumber: "D260701", isCompleted: true, deliveredDate: "2026-07-20" },
    ]);
  });

  test("🔴 내자 줄이 **여럿**이면 아무 말도 안 한다 — 어느 줄인지 사람만 안다", () => {
    const got = foldIntakeDeliveries(
      ["D260701"],
      [
        row({ domesticOrderId: "order-1", isOrderCompleted: true, deliveredDate: "2026-07-20" }),
        row({ domesticOrderId: "order-2", isOrderCompleted: true, deliveredDate: "2026-07-22" }),
      ]
    );
    assert.deepEqual(got, [
      { intakeNumber: "D260701", isCompleted: false, deliveredDate: null },
    ]);
  });

  test("🔴 납품일이 적힌 회차가 **여럿**이면 날짜를 안 준다", () => {
    const got = foldIntakeDeliveries(
      ["D260701"],
      [
        row({ isOrderCompleted: true, deliveredDate: "2026-07-20" }),
        row({ isOrderCompleted: true, deliveredDate: "2026-07-22" }),
      ]
    );
    assert.equal(got[0].isCompleted, true, "완료 자체는 참이다");
    assert.equal(got[0].deliveredDate, null, "어느 날짜인지 모르는데 골랐다");
  });

  test("🔵 같은 날짜가 여러 회차에 적혀 있으면 **하나로 본다**", () => {
    const got = foldIntakeDeliveries(
      ["D260701"],
      [
        row({ isOrderCompleted: true, deliveredDate: "2026-07-20" }),
        row({ isOrderCompleted: true, deliveredDate: "2026-07-20" }),
      ]
    );
    assert.equal(got[0].deliveredDate, "2026-07-20");
  });

  test("🔴 납품일이 **안 적힌 회차**는 안 센다 — 그것은 「아직 안 왔다」다", () => {
    const got = foldIntakeDeliveries(
      ["D260701"],
      [
        row({ isOrderCompleted: true, deliveredDate: "2026-07-20" }),
        row({ isOrderCompleted: true, deliveredDate: null }),
      ]
    );
    assert.equal(got[0].deliveredDate, "2026-07-20", "빈 회차가 날짜를 지웠다");
  });

  test("🔴 줄이 하나인데 납품일이 하나도 없으면 날짜는 null 이다", () => {
    const got = foldIntakeDeliveries(["D260701"], [row({ isOrderCompleted: true })]);
    assert.equal(got[0].isCompleted, true);
    assert.equal(got[0].deliveredDate, null);
  });

  test("여러 번호를 **물은 차례 그대로** 돌려준다", () => {
    const got = foldIntakeDeliveries(
      ["D260701", "D260702", "D260703"],
      [row({ intakeNumber: "D260702", isOrderCompleted: true, deliveredDate: "2026-07-20" })]
    );
    assert.deepEqual(got.map((item) => item.intakeNumber), ["D260701", "D260702", "D260703"]);
    assert.equal(got[1].deliveredDate, "2026-07-20");
    assert.equal(got[0].deliveredDate, null);
  });
});
