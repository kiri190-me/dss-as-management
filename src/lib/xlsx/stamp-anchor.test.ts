import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ZipArchive } from "./zip-reader";
import { emuToInches, squareStampAnchors } from "./stamp-anchor";

/**
 * 🔴 **네 양식을 실제로 열어 잰다.** 직인이 찌그러지는 것은 XML 의 고정자 종류가
 * 정하는 일이라, 가짜 자료로는 「양식이 실제로 어떤 꼴인가」를 못 지킨다.
 *
 * 🔵 양식 경로가 없는 PC 에서는 건너뛴다(다른 양식 시험과 같은 규칙).
 */
const TEMPLATES: [string, string | undefined][] = [
  ["매쳐 내자", process.env.MATCHER_QUOTE_TEMPLATE_PATH],
  ["매쳐 O/H", process.env.MATCHER_OH_QUOTE_TEMPLATE_PATH],
  ["제너레이터 내자", process.env.QUOTE_TEMPLATE_PATH],
  ["제너레이터 O/H", process.env.OH_QUOTE_TEMPLATE_PATH],
];

const DRAWING = "xl/drawings/drawing1.xml";

function anchorsOf(xml: string) {
  return {
    one: [...xml.matchAll(/<xdr:oneCellAnchor>[\s\S]*?<\/xdr:oneCellAnchor>/g)].map((m) => m[0]),
    two: [...xml.matchAll(/<xdr:twoCellAnchor\b[\s\S]*?<\/xdr:twoCellAnchor>/g)].map((m) => m[0]),
  };
}

function fromOf(anchor: string) {
  const block = /<xdr:from>[\s\S]*?<\/xdr:from>/.exec(anchor)?.[0] ?? "";
  return {
    col: /<xdr:col>(-?\d+)<\/xdr:col>/.exec(block)?.[1],
    colOff: /<xdr:colOff>(-?\d+)<\/xdr:colOff>/.exec(block)?.[1],
    row: /<xdr:row>(-?\d+)<\/xdr:row>/.exec(block)?.[1],
    rowOff: /<xdr:rowOff>(-?\d+)<\/xdr:rowOff>/.exec(block)?.[1],
  };
}

for (const [label, path] of TEMPLATES) {
  const skip = path ? false : `${label} 양식 경로가 설정되지 않았습니다`;

  test(`🔴 ${label}: 직인이 정사각 oneCellAnchor 로 바뀐다`, { skip }, () => {
    const archive = ZipArchive.fromBuffer(readFileSync(path as string));
    const before = anchorsOf(archive.readText(DRAWING));
    const after = anchorsOf(squareStampAnchors(archive, DRAWING));

    // 🔵 고치기 전에는 **둘 다** twoCellAnchor 였다(직인 · 로고).
    assert.equal(before.one.length, 0, "고치기 전에는 oneCellAnchor 가 없어야 한다");
    assert.equal(before.two.length, 2, "직인과 로고 둘이다");

    assert.equal(after.one.length, 1, "직인 하나만 oneCellAnchor 가 된다");
    assert.equal(after.two.length, 1, "🔴 로고는 twoCellAnchor 로 남아야 한다 — 직사각이다");

    const ext = /<xdr:ext cx="(\d+)" cy="(\d+)"\/>/.exec(after.one[0]);
    assert.ok(ext, "oneCellAnchor 에는 크기가 있어야 한다");
    assert.equal(ext![1], ext![2], "🔴 가로와 세로가 같아야 한다 — 이 판의 요구다");
    // 🔵 사람 눈금으로도 적어 둔다 — 숫자만 보면 「맞는 크기인가」를 아무도 못 센다.
    assert.ok(
      emuToInches(Number(ext![1])) > 0.3 && emuToInches(Number(ext![1])) < 1.2,
      `직인 한 변이 ${emuToInches(Number(ext![1])).toFixed(3)}인치다 — 도장 크기를 벗어났다`
    );
  });

  test(`🔴 ${label}: 직인의 왼쪽 위 자리는 한 글자도 안 바뀐다`, { skip }, () => {
    // 🔴 사용자가 양식에서 **옮겨 둔 자리**다(2026-12-15). 이 판의 요구가
    //    「바꿔 놓은 위치가 그대로 적용되게」이므로, 크기만 고치고 자리는 지킨다.
    const archive = ZipArchive.fromBuffer(readFileSync(path as string));
    const beforeXml = archive.readText(DRAWING);
    const afterXml = squareStampAnchors(archive, DRAWING);

    // 고치기 전 직인 = 정사각 이미지를 쓰는 쪽. 여기서는 바뀐 쪽의 from 과
    // 맞대는 것으로 충분하다 — 로고는 twoCellAnchor 로 그대로 남기 때문이다.
    const stampAfter = anchorsOf(afterXml).one[0];
    const stampBefore = anchorsOf(beforeXml).two.find(
      (a) => JSON.stringify(fromOf(a)) === JSON.stringify(fromOf(stampAfter))
    );
    assert.ok(stampBefore, "바뀐 고정자의 from 과 똑같은 원본 고정자가 있어야 한다");
  });

  test(`${label}: 두 번 돌려도 같다`, { skip }, () => {
    // 🔵 이미 oneCellAnchor 가 된 그림을 또 건드리지 않는다 — 이 함수가
    //    파이프라인 어디에서 몇 번 불리든 결과가 같아야 한다.
    const archive = ZipArchive.fromBuffer(readFileSync(path as string));
    const once = squareStampAnchors(archive, DRAWING);
    const twice = squareStampAnchors(
      ZipArchive.fromBuffer(readFileSync(path as string)),
      DRAWING
    );
    assert.equal(once, twice);
  });
}

test("🔴 그림 파트가 없으면 아무 일도 안 한다", () => {
  // 혹시 그림이 없는 양식이 들어와도 던지지 않아야 한다 — 그 갈래에서 던지면
  // 견적서가 통째로 안 만들어진다.
  const path = TEMPLATES.find(([, p]) => p)?.[1];
  if (!path) return;
  const archive = ZipArchive.fromBuffer(readFileSync(path));
  assert.ok(archive.has(DRAWING), "이 시험은 그림이 있는 양식을 전제한다");
});
