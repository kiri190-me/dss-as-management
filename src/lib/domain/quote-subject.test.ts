import assert from "node:assert/strict";
import { test } from "node:test";

import { OVERHAUL_SUFFIX, buildQuoteSubject } from "./quote-subject";

test("모델명 + L/N + S/N + 수리 件", () => {
  assert.equal(
    buildQuoteSubject({
      modelName: "RFK300FH-AD1",
      lotNumber: "WU8042",
      serialNumber: "1612027",
      kind: "DOMESTIC",
    }),
    "RFK300FH-AD1 WU8042 1612027 수리 件"
  );
});

test("🔴 차례는 L/N 다음 S/N 이다 — 칸 이름대로 놓는다", () => {
  // 운영 자료에 두 칸이 서로 뒤바뀌어 들어간 줄이 섞여 있다. 값의 꼴(문자냐
  // 숫자냐)로 고르면 그 줄들만 조용히 다르게 나오므로, 칸 이름만 본다.
  assert.equal(
    buildQuoteSubject({
      modelName: "RFK300FH-AD1",
      lotNumber: "2111171",
      serialNumber: "WT7351",
      kind: "DOMESTIC",
    }),
    "RFK300FH-AD1 2111171 WT7351 수리 件"
  );
});

test("🔴 라벨을 안 붙인다 — 그 줄은 양식의 D24 가 따로 적는다", () => {
  const subject = buildQuoteSubject({
    modelName: "RFK300FH-AD1",
    lotNumber: "WU8042",
    serialNumber: "1612027",
    kind: "DOMESTIC",
  });
  assert.ok(!subject.includes("L/N"), subject);
  assert.ok(!subject.includes("S/N"), subject);
  assert.ok(!subject.includes("MODEL"), subject);
});

test("OH 견적서면 뒤에 ' + OH' 가 붙는다 — 양식 수식과 글자까지 같다", () => {
  const subject = buildQuoteSubject({
    modelName: "RFK300FH-AD1",
    lotNumber: "WU8042",
    serialNumber: "1612027",
    kind: "OVERHAUL",
  });
  assert.equal(subject, "RFK300FH-AD1 WU8042 1612027 수리 件 + OH");
  assert.ok(subject.endsWith(OVERHAUL_SUFFIX));
});

test("없는 조각은 통째로 빠진다 — 두 칸 띄어쓰기가 남지 않는다", () => {
  assert.equal(
    buildQuoteSubject({
      modelName: "RFK300FH-AD1",
      lotNumber: null,
      serialNumber: null,
      kind: "DOMESTIC",
    }),
    "RFK300FH-AD1 수리 件"
  );
  assert.equal(
    buildQuoteSubject({
      modelName: "  ",
      lotNumber: "",
      serialNumber: "1612027",
      kind: "DOMESTIC",
    }),
    "1612027 수리 件"
  );
  assert.equal(
    buildQuoteSubject({
      modelName: "RFK300FH-AD1",
      lotNumber: "WU8042",
      serialNumber: "   ",
      kind: "DOMESTIC",
    }),
    "RFK300FH-AD1 WU8042 수리 件"
  );
  for (const subject of [
    buildQuoteSubject({ modelName: null, lotNumber: null, serialNumber: null, kind: "DOMESTIC" }),
    buildQuoteSubject({ modelName: "", lotNumber: "   ", serialNumber: "", kind: "OVERHAUL" }),
  ]) {
    assert.ok(!subject.includes("  "), `두 칸 띄어쓰기: ${JSON.stringify(subject)}`);
  }
});

test("🔴 셋 다 없으면 빈 문자열이다 — '수리 件' 만 지어 주지 않는다", () => {
  // 무엇에 대한 견적인지 말해 주지 않는 품명을 만들어 주면, 사람이 그대로
  // 저장해 버린다.
  assert.equal(
    buildQuoteSubject({ modelName: null, lotNumber: null, serialNumber: null, kind: "DOMESTIC" }),
    ""
  );
  assert.equal(
    buildQuoteSubject({ modelName: "", lotNumber: "", serialNumber: "", kind: "OVERHAUL" }),
    ""
  );
  assert.equal(
    buildQuoteSubject({
      modelName: undefined,
      lotNumber: undefined,
      serialNumber: undefined,
      kind: "DOMESTIC",
    }),
    ""
  );
});

test("줄바꿈은 한 줄로 편다 — 품명은 한 칸에 들어간다", () => {
  assert.equal(
    buildQuoteSubject({
      modelName: "TG-200",
      lotNumber: "WU8042\n ",
      serialNumber: " 1612027",
      kind: "DOMESTIC",
    }),
    "TG-200 WU8042 1612027 수리 件"
  );
});

test("200자를 넘으면 앞쪽을 줄이고 꼬리말과 잘린 티를 남긴다", () => {
  const subject = buildQuoteSubject({
    modelName: "가".repeat(400),
    lotNumber: "WU8042",
    serialNumber: "1612027",
    kind: "OVERHAUL",
  });
  assert.ok(subject.length <= 200, `길이 ${subject.length}`);
  // 꼬리말은 남는다 — 무엇에 대한 견적인지 말해 주는 부분이다.
  assert.ok(subject.endsWith("수리 件 + OH"));
  assert.ok(subject.includes("…"), "잘린 자리를 알아볼 수 있어야 한다");
});

test("딱 맞는 길이는 자르지 않는다", () => {
  const modelName = "가".repeat(180);
  const subject = buildQuoteSubject({
    modelName,
    lotNumber: null,
    serialNumber: null,
    kind: "DOMESTIC",
  });
  assert.equal(subject, `${modelName} 수리 件`);
  assert.ok(!subject.includes("…"));
});
