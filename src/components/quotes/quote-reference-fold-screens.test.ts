import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * ============================================================================
 * 견적서 수정 화면이 참고 구역 셋을 **접히는 그릇으로** 그리는가
 * ============================================================================
 * 2026-12-04 사용자 요청 — 「[O/H 부품 템플릿], [이 건의 내자 견적서에 적은 부품],
 * [이 접수 건에 출고된 부품]등이 있는데 기본적으로 접혀 있고, 펼치는 형태로
 * 만들어줘.」
 *
 * 접을지 말지와 머리글 글자는 도메인이 정하고, 그 판정은 값으로 본다
 * (lib/domain/quote-reference-fold.test.ts). 여기서 지키는 것은 **화면이 그
 * 판정을 제자리에서 쓰는가**다:
 *   · 세 구역이 다 QuoteReferenceFoldSection 으로 싸여 있다(맨 <section> 이 아니다).
 *   · 🔴 폼도 그릇도 **접을지를 다시 판정하지 않는다** — open 은 fold 에서만 온다.
 *   · 접힌 줄에 **머리글과 덧말**이 그려진다(펼치지 않고도 수가 보이는 유일한 자리).
 *
 * ── 왜 렌더하지 않고 원본을 읽는가 ──────────────────────────────────────
 * QuoteEditForm 은 **서버 액션을 직접 import 하는 클라이언트 컴포넌트**라, 그 사슬
 * 끝의 `server-only` 때문에 react-server 조건 없이 도는 test:components 에서는
 * import 자체가 던진다. 이웃 시험(quote-edit-work-scope-suppression.test.ts)과
 * 같은 방법으로 원본을 글자로 읽는다.
 * ============================================================================
 */

const repoUrl = new URL("../../../", import.meta.url);
/** CRLF 로 받아 둔 저장소에서도 표지가 맞도록 LF 로 맞춘다. */
const read = (relativePath: string) =>
  readFileSync(new URL(relativePath, repoUrl), "utf8").replace(/\r\n/g, "\n");

/** 줄바꿈·들여쓰기 차이로 시험이 깨지지 않도록 공백을 하나로 접는다. */
const flat = (source: string) => source.replace(/\s+/g, " ");

const form = read("src/components/quotes/QuoteEditForm.tsx");
const shell = read("src/components/quotes/QuoteReferenceFoldSection.tsx");
const flatForm = flat(form);
const flatShell = flat(shell);

describe("폼이 세 구역을 접히는 그릇으로 싼다", () => {
  test("그릇과 규칙을 둘 다 들여온다", () => {
    assert.match(flatForm, /import \{ buildQuoteReferenceFold \} from "@\/lib\/domain\/quote-reference-fold"/);
    assert.match(
      flatForm,
      /import QuoteReferenceFoldSection from "@\/components\/quotes\/QuoteReferenceFoldSection"/
    );
  });

  test("세 구역이 저마다 제 fold 를 받는다", () => {
    for (const foldName of ["ohTemplateFold", "carryoverFold", "usedPartsFold"]) {
      assert.match(
        flatForm,
        new RegExp(`<QuoteReferenceFoldSection fold=\\{${foldName}\\}`),
        `${foldName} 를 넘기는 자리가 없다`
      );
    }
  });

  test("세 구역이 그릇으로 열리고 닫힌다 (여는 꼬리표 3 · 닫는 꼬리표 3)", () => {
    assert.equal(form.match(/<QuoteReferenceFoldSection/g)?.length, 3);
    assert.equal(form.match(/<\/QuoteReferenceFoldSection>/g)?.length, 3);
  });

  test("🔴 옛 맨 <section> 상자가 남아 있지 않다 — 두 꼴이 섞이면 하나만 접힌다", () => {
    // 세 구역이 쓰던 색이다. 그릇으로 옮겼으므로 폼 쪽에는 이제 없어야 한다.
    assert.doesNotMatch(flatForm, /<section className="rounded-lg border border-sky-200 bg-sky-50/);
    assert.doesNotMatch(flatForm, /<section className="rounded-lg border border-amber-200 bg-amber-50/);
  });

  test("🔴 폼이 접을지를 **다시 판정하지 않는다** — open 을 손으로 넘기는 자리가 없다", () => {
    assert.doesNotMatch(flatForm, /<QuoteReferenceFoldSection[^>]*\bopen=/);
  });

  test("세 구역이 전부 buildQuoteReferenceFold 로 정해진다", () => {
    assert.equal(form.match(/buildQuoteReferenceFold\(\{/g)?.length, 3);
  });
});

describe("그릇이 접힌 줄에 사실을 남긴다", () => {
  test("<details> 로 접는다 — 여닫기를 브라우저가 들고 상태가 안 는다", () => {
    assert.match(flatShell, /<details open=\{fold\.open\}/);
  });

  test("🔴 접힌 줄에 머리글과 덧말이 그려진다 (수가 보이는 유일한 자리)", () => {
    assert.match(flatShell, /\{fold\.summary\}/);
    assert.match(flatShell, /\{fold\.note\.text\}/);
  });

  test("눈에 띄는 덧말과 그냥 덧말의 색이 다르다", () => {
    assert.match(flatShell, /fold\.note\.tone === "ATTENTION"/);
  });

  test("펼치기 · 접기 글자가 있다", () => {
    assert.match(flatShell, /펼치기/);
    assert.match(flatShell, /접기/);
  });

  test("🔴 그릇이 판정을 **다시 하지 않는다** — 갈래 이름이 한 글자도 없다", () => {
    for (const word of ["UNAVAILABLE", "NOT_LOADED", "READY", "LOOKUP_FAILED"]) {
      assert.doesNotMatch(flatShell, new RegExp(word), `그릇이 ${word} 를 스스로 본다`);
    }
  });
});
