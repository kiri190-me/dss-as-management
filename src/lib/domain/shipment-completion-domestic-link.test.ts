import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DOMESTIC_COMPLETION_AMBIGUOUS_MESSAGE,
  resolveShipmentCompletionDomesticPlan,
} from "./shipment-completion-domestic-link";

const line = (id: string, completedAt: Date | null = null) => ({ id, completedAt });

test("붙은 내자 줄이 없으면 할 일이 없다", () => {
  assert.deepEqual(resolveShipmentCompletionDomesticPlan({ lines: [] }), { kind: "NONE" });
});

test("줄이 하나고 아직 완료가 아니면 그 줄을 완료로 찍는다", () => {
  assert.deepEqual(resolveShipmentCompletionDomesticPlan({ lines: [line("A")] }), {
    kind: "WRITE",
    domesticOrderId: "A",
  });
});

test("🔵 그 줄이 이미 완료면 조용히 넘긴다 — 알릴 것이 없다", () => {
  // 🔴 내자에서 [완료 처리]를 눌러 수리 건이 따라온 경우가 바로 이 모양이다.
  //    여기서 「못 했습니다」가 뜨면 사람이 한 일이 실패한 것처럼 보인다.
  assert.deepEqual(
    resolveShipmentCompletionDomesticPlan({ lines: [line("A", new Date("2026-12-01"))] }),
    { kind: "NONE" },
  );
});

test("🔴 줄이 여럿이면 손대지 않고 알린다 — 어느 줄이 끝난 것인지는 사람만 안다", () => {
  const plan = resolveShipmentCompletionDomesticPlan({ lines: [line("A"), line("B")] });
  assert.equal(plan.kind, "NOT_LINKED");
  if (plan.kind !== "NOT_LINKED") return;
  assert.equal(plan.outcome.linked, false);
  assert.equal(plan.outcome.reason, "AMBIGUOUS");
  assert.equal(plan.outcome.message, DOMESTIC_COMPLETION_AMBIGUOUS_MESSAGE);
});

test("🔴 둘 중 하나가 이미 완료여도 「여럿」이다 — 남은 하나를 말없이 찍지 않는다", () => {
  /*
    🔴 이 갈래를 「아직 안 끝난 줄이 하나뿐인가」로 세면, 분할 발주에서 먼저 나간
    줄이 완료된 뒤 **남은 줄이 자동으로 완료**가 된다. 그 줄이 정말 이번에 나간
    것인지는 사람만 알고, 틀려도 아무 오류가 안 난다.
  */
  const plan = resolveShipmentCompletionDomesticPlan({
    lines: [line("A", new Date("2026-12-01")), line("B")],
  });
  assert.equal(plan.kind, "NOT_LINKED");
});

test("알림 글이 「출하는 됐다」와 「내자는 그대로다」를 둘 다 말한다", () => {
  // 사람이 할 일이 달라진다 — 출하를 다시 누르는 것이 아니라 내자로 가야 한다.
  assert.match(DOMESTIC_COMPLETION_AMBIGUOUS_MESSAGE, /출하 완료했습니다/);
  assert.match(DOMESTIC_COMPLETION_AMBIGUOUS_MESSAGE, /내자 정리에서 직접 완료/);
});
