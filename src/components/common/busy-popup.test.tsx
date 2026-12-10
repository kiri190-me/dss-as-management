import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import BusyPopup from "./BusyPopup";

/**
 * ============================================================================
 * **하는 중** 알림 — 끝날 때까지 떠 있는다 (2026-12-10)
 * ============================================================================
 * 쓰는 분이 13 장을 한 번에 저장해 보고 말했다 — 「여러건을 한번에 저장할 경우 이렇게
 * 어정쩡한 화면이 지속되는데, 이러지 말고 **[저장 중] 팝업**을 띄우면 좋을 것 같아.」
 *
 * 🔴 이 부품의 알맹이는 **안 닫히는 것**이다. 그래서 「닫는 길이 없다」를 세 갈래로 못 박는다:
 *  · 🔴 **타이머가 한 개도 없다** — 저장 팝업(0.5 초)을 쓰면 일이 끝나기 전에 사라진다.
 *  · 🔴 **[닫기] 단추가 없다** — 일은 도는데 알림만 사라지면 화면이 다시 「어정쩡」해진다.
 *  · 🔴 **`Esc` 도 막는다** — 네이티브 `<dialog>` 는 기본으로 거기에 닫힌다.
 *
 * ⚠️ 이 저장소의 화면 시험에는 DOM 이 없다 — `showModal()` 이 실제로 불리는지는 못 잰다.
 * **그려진 결과**와 **원본 글자**로 가른다(이웃 SavePopup.test.tsx 와 같은 길이다).
 * ============================================================================
 */

const source = readFileSync(new URL("./BusyPopup.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
/** 주석을 뺀 코드 — 머리말이 까닭을 설명하느라 적은 낱말(타이머 · 닫기 …)에 걸리지 않게. */
const code = source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1");

function markup(line = "사진을 줄이는 중… 13장 중 6장째"): string {
  return renderToStaticMarkup(createElement(BusyPopup, { title: "저장 중", line }));
}

describe("① 무엇을 하는 중인지 · 몇 장째인지 보여 준다", () => {
  test("제목과 한 줄이 그대로 그려진다", () => {
    const html = markup();
    assert.ok(html.includes("data-busy-popup"), html);
    assert.ok(html.includes(">저장 중</h2>"), html);
    assert.ok(html.includes("사진을 줄이는 중… 13장 중 6장째"), html);
    // 🔴 낭독기가 바뀌는 줄을 읽는다 — 눈으로 못 보는 사람도 몇 장째인지 안다.
    assert.ok(html.includes('aria-live="polite"'), html);
    assert.ok(html.includes('aria-busy="true"'), html);
  });

  test("바탕을 가린다 — 뒤 화면이 눌리지 않는다(네이티브 `<dialog>`)", () => {
    const html = markup();
    assert.ok(html.startsWith("<dialog"), html.slice(0, 80));
    assert.ok(html.includes("backdrop:bg-black/50"), html);
    // 종이에는 안 찍힌다(이 앱의 다른 팝업과 같은 선).
    assert.ok(html.includes("print:hidden"), html);
  });
});

describe("② 🔴 **닫는 길이 없다** — 띄운 쪽이 꺼야 꺼진다", () => {
  test("🔴 타이머가 한 개도 없다 — 저장 팝업(0.5 초)과 바꿔 끼우면 안 된다", () => {
    for (const forbidden of ["setTimeout", "setInterval", "SAVE_POPUP", "showSavePopup", "VISIBLE_MS"]) {
      assert.equal(code.includes(forbidden), false, `스스로 닫는 길이 있다: ${forbidden}`);
    }
  });

  test("🔴 [닫기] 단추가 없다 · 닫는 함수도 안 받는다", () => {
    const html = markup();
    assert.equal(html.includes("<button"), false, "누를 수 있는 것이 있다");
    assert.equal(html.includes("닫기"), false, html);
    // 🔴 `onClose` 를 받지 않는다 — 열림 여부의 주인이 **띄운 쪽의 상태** 하나뿐이다.
    assert.equal(code.includes("onClose"), false, "닫는 함수를 받는다");
    assert.equal(/\.close\(\)/.test(code), false, "스스로 닫는다");
  });

  test("🔴 `Esc` 를 막는다 — 안 막으면 한 번 눌러 사라진다", () => {
    assert.ok(code.includes("onCancel={(event) => event.preventDefault()}"), code);
  });

  test("🔵 **반대쪽** — 뜨기는 뜬다(showModal 을 부른다)", () => {
    // 「안 닫힌다」만 재면 **아예 안 뜨는** 부품도 통과한다.
    assert.ok(code.includes("dialog.showModal()"), code);
  });
});
