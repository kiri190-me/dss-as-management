import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { contactFolderCopyFileName } from "@/lib/domain/contact-folder-naming";
import {
  CONTACT_FOLDER_NEW_FOLDER_HIDDEN_REASON,
  CONTACT_FOLDER_NEW_FOLDER_PATH_REASON,
  CONTACT_FOLDER_PLACE_DEFAULT,
  CONTACT_FOLDER_PLACE_MAX_DEPTH,
  CONTACT_FOLDER_PLACE_ROOT_LABEL,
  contactFolderNewFolderSuggestions,
} from "@/lib/domain/contact-folder-place";
import {
  CONTACT_FOLDER_SAVE_FILE_NAME_HIDDEN_REASON,
  CONTACT_FOLDER_SAVE_FILE_NAME_PATH_REASON,
  contactFolderSaveFileNameDefault,
} from "@/lib/domain/contact-folder-save-file-name";
import ShareDocContactFolderButton from "./ShareDocContactFolderButton";
import ShareDocFolderPickerDialog, {
  SHARE_DOC_FOLDER_PICKER_CANCEL_TEXT,
  SHARE_DOC_FOLDER_PICKER_FILE_NAME_HINT,
  SHARE_DOC_FOLDER_PICKER_FILE_NAME_LABEL,
  SHARE_DOC_FOLDER_PICKER_FILE_NAME_MANY_HINT,
  SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_HINT,
  SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_NONE_TEXT,
  SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_TEXT,
  SHARE_DOC_FOLDER_PICKER_SAVE_TEXT,
  SHARE_DOC_FOLDER_PICKER_TITLE,
  SHARE_DOC_FOLDER_PICKER_TOO_DEEP_TEXT,
  shareDocFolderPickerSubjectText,
} from "./ShareDocFolderPickerDialog";

/**
 * ============================================================================
 * [연락서에 저장] — **어느 폴더에 넣을까요** 창 (2026-11-18 · 2026-12-10 탐색기로)
 * ============================================================================
 * 2026-11-18 에 이 창은 **분류 라디오 목록 열둘**이었다. 2026-12-10 에 쓰는 분 요청으로
 * **탐색기 모양**이 됐다 — 「[분류 목록]중에서 선택하는 방식에서 [공유 폴더]모양으로 해서
 * 폴더를 만들기도 하고, 폴더 속에 폴더를 만들 수도 있도록 … 버튼은 [취소]/[이 위치에
 * 저장]으로」. 🔴 그래서 **라디오를 재던 시험 넷을 지우지 않고 뒤집었다**(무엇이 바뀌었고
 * 무엇이 안 바뀌었는지를 아래 각 시험의 머리말에 적어 둔다).
 *
 * 못 박는 것:
 *  · 🔴 **그리자마자 떠 있지 않다** — 단추를 눌러야 뜬다(그려진 결과로 잰다)
 *  · 🔴 **라디오가 한 칸도 없다** — 고를 거리가 「목록」에서 「지금 서 있는 자리」로 바뀌었다
 *  · 🔴 단추가 **[취소] / [이 위치에 저장]** 이다(쓰는 분의 말 그대로)
 *  · 🔴 [새 폴더]가 있다 · **두 겹까지**다(들어가기와 만들기가 **같은 판정**을 쓴다)
 *  · 🔴 [새 폴더]의 고를 거리가 **드롭다운**이다(2026-12-11) — 알약이 한 칸도 없고, 첫 칸은
 *    **「고르지 않음」(빈 값)** 이며, 거리는 수리 건 [파일관리]의 「분류」 칸과 **한 벌**이다
 *  · 🔴 **첫 화면은 연락서 폴더 맨 위**다 — 🔴 여기 「기본 자리가 `DATA`」라고 적혀 있었는데
 *    그것은 2026-12-10 **낮**의 사실이고, 그날 오후 쓰는 분이 띄워 보고 뒤집었다(아래 ⑤가
 *    값으로 잰다). 뒤집힌 줄을 머리말이 그대로 들고 있어 2026-12-11 에 맞췄다
 *  · 🔴 창은 **저장 요청을 제 손으로 보내지 않는다**([새 폴더]만 제 자리에서 부른다)
 *  · 🔴 [취소]는 **닫기만** 한다 — 저장 요청이 한 번도 나가지 않는다
 *  · 🔴 줄에서 물려받는 글자 모양(`text-right`·`text-xs`)을 창 안에서 끊는다
 *  · 🔴 **파일 이름 칸**의 기본값이 **장수에 따라 다르다**(한 장이면 저장될 이름, 여러
 *    장이면 빈 칸) · 규칙도 까닭 글귀도 창이 들고 있지 않다 · 쓸 수 없는 이름이면
 *    **창이 안 닫힌다**
 *
 * ⚠️ 이 저장소의 화면 시험에는 DOM 이 없다(renderToStaticMarkup 뿐이고 jsdom 이 없다) —
 * **누를 수가 없고 `useEffect` 도 돌지 않는다.** 그래서 「눌렀을 때 · 목록을 읽은 뒤에
 * 무엇이 일어나는가」는 **순수 함수를 값으로**(lib/domain/contact-folder-place.test.ts)
 * 재고, 화면이 그 함수를 **실제로 쓰는지**를 여기서 원본 글자로 본다. 고른 값이 주소에
 * 실리는 일도 값으로 잰다(share-doc-contact-folder-save.test.ts).
 * ============================================================================
 */

const dialogSource = readFileSync(new URL("./ShareDocFolderPickerDialog.tsx", import.meta.url), "utf8").replace(
  /\r\n/g,
  "\n"
);
const buttonSource = readFileSync(new URL("./ShareDocContactFolderButton.tsx", import.meta.url), "utf8").replace(
  /\r\n/g,
  "\n"
);

/** "이 글자가 있으면 안 된다" 를 볼 때 쓴다 — 주석에 적힌 까닭에 걸리지 않게. */
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/.*$/gm, "$1");

const CASE_ID = "99999999-9999-4999-8999-999999999999";
const SOURCE_PATH = "2. 인수시 서류/MB 인수시 체크시트.xlsx";

function dialogMarkup(subjects: readonly string[] = [SOURCE_PATH]): string {
  return renderToStaticMarkup(
    createElement(ShareDocFolderPickerDialog, {
      repairCaseId: CASE_ID,
      subjects,
      onSave: () => {},
      onCancel: () => {},
      // 🔴 네트워크를 때리지 않는다 — 효과가 돌지 않는 환경이지만, 돌더라도 못 나가게 막는다.
      entriesFetch: async () => {
        throw new Error("시험에서 통로를 불렀다");
      },
    })
  );
}

function buttonMarkup(): string {
  return renderToStaticMarkup(
    createElement(ShareDocContactFolderButton, { repairCaseId: CASE_ID, relativePath: SOURCE_PATH })
  );
}

describe("① 🔴 창은 **눌러야** 뜬다 — 그리자마자 떠 있지 않다", () => {
  test("단추만 있고 창은 없다 — 줄마다 창이 하나씩 서 있지 않다", () => {
    const html = buttonMarkup();
    // 표본이 비어 공짜로 통과하지 않게, 단추가 그려졌다는 사실을 먼저 잰다.
    assert.ok(html.includes("data-share-doc-contact-folder-save"), html);
    assert.equal(html.includes("data-share-doc-folder-picker"), false, "창이 처음부터 떠 있다");
    assert.equal(html.includes('role="dialog"'), false, html);
    // 🔴 단추가 **여는 일**을 한다는 사실이 보조기기에도 드러난다.
    assert.ok(html.includes('aria-haspopup="dialog"'), html);
  });

  test("🔴 단추를 누르는 자리가 **창 열기**다 — 거기서 보내지 않는다", () => {
    const body = code(buttonSource);
    assert.ok(body.includes("onClick={() => setPicking(true)}"), "단추가 창을 열지 않는다");
    // 보내는 자리는 하나뿐이고, 그것은 창의 [이 위치에 저장]이 부르는 handleSave 안이다.
    assert.equal(body.match(/saveShareDocToContactFolder\(/g)?.length, 1, "보내는 자리가 하나가 아니다");
    assert.equal(body.match(/handleSave\(/g)?.length, 2, "handleSave 를 부르는 자리가 하나가 아니다");
    // 🔴 2026-12-10 에 넘기는 값의 **뜻이 바뀌었다**(분류 코드 하나 → 자리). 받아 가지
    //    않으면 사람이 걸어 들어간 자리가 조용히 버려지고 늘 `공통` 으로 저장된다.
    assert.ok(body.includes("void handleSave(place, fileName);"), "창의 [이 위치에 저장]이 보내지 않는다");
    // 🔴 [취소]는 **닫기만** 한다 — 이 줄에 보내는 일이 한 글자도 없다.
    const cancel = body.match(/onCancel=\{[^}]*\}/)?.[0];
    assert.ok(cancel !== undefined, "[취소]를 잇지 않았다");
    assert.equal(cancel, "onCancel={() => setPicking(false)}");
  });

  test("🔴 창에 **건 id 를 넘긴다** — 그 건의 폴더 안을 읽어야 한다", () => {
    // 2026-11-18 의 창은 건이 누구든 같은 열둘이라 id 가 필요 없었다. 탐색기는 **그 건의
    // 연락서 폴더 안**을 보여 주므로, 안 넘기면 창이 아무것도 못 읽는다.
    assert.ok(code(buttonSource).includes("repairCaseId={repairCaseId}"), "건 id 를 안 넘긴다");
    assert.ok(code(buttonSource).includes("subjects={[relativePath]}"), "가리킨 줄을 안 넘긴다");
  });
});

describe("② 🔴 **라디오 목록이 사라졌다** — 고를 거리가 「지금 서 있는 자리」다", () => {
  test("🔴 라디오가 **한 칸도 없다** (2026-12-10 에 뒤집은 시험)", () => {
    /*
      🔴 예전 글은 「라디오가 열둘이고 켜져 있는 것은 하나 — 그 하나가 `공통` 이다」였다.
      쓰는 분이 「기존의 [분류 목록]중에서 선택하는 방식에서 [공유 폴더]모양으로」를
      바라면서 그 목록 자체가 없어졌다. 🔴 **지우지 않고 뒤집는다** — 라디오가 슬그머니
      돌아오면 두 가지 고르는 법이 한 창에 서게 된다.
    */
    const html = dialogMarkup();
    // 🔵 표본: 창이 실제로 그려졌는가(못 찾아 공짜로 통과하지 않게).
    assert.ok(html.includes("data-share-doc-folder-picker"), html.slice(0, 300));
    assert.equal(html.includes('type="radio"'), false, "라디오가 남아 있다");
    assert.equal(html.includes("data-share-doc-folder-option"), false, "분류 칸이 남아 있다");
    // 🔴 **반대쪽** — 자리를 보여 주는 두 칸이 그 자리에 선다(라디오만 빼고 끝내지 않았다).
    assert.ok(html.includes("data-share-doc-folder-picker-trail"), "길 표시가 없다");
    assert.ok(html.includes("data-share-doc-folder-picker-entries"), "목록 칸이 없다");
  });

  test("🔴 고를 거리를 **창이 정하지 않는다** — 분류 이름표가 한 글자도 없다", () => {
    const body = code(dialogSource);
    // 2026-11-18 의 창은 domain 의 분류 목록을 들여왔다. 이제 그 목록 자체를 쓰지 않는다.
    for (const forbidden of [
      "CONTACT_FOLDER_SAVE_TARGET_OPTIONS",
      "attachmentCategoryLabels",
      "INSPECTION_REPORT",
      "검사 보고서",
    ]) {
      assert.equal(body.includes(forbidden), false, `창이 분류 목록을 들고 있다: ${forbidden}`);
    }
    // 🔴 **반대쪽** — 자리의 규칙은 domain 에서 온다(창이 제 손으로 짓지 않는다).
    for (const used of [
      "CONTACT_FOLDER_PLACE_DEFAULT",
      "canAddContactFolderDepth(",
      "contactFolderNewFolderSuggestions(",
      "checkContactFolderNewFolderName(",
    ]) {
      assert.ok(body.includes(used), `창이 ${used} 를 안 쓴다 — 규칙을 제 손으로 들었다`);
    }
  });

  test("🔴 길 표시의 맨 앞이 **연락서 폴더**다 — 고객 정보가 든 진짜 이름을 안 적는다", () => {
    const html = dialogMarkup();
    assert.ok(html.includes(`>${CONTACT_FOLDER_PLACE_ROOT_LABEL}</span>`), html);
    // 🔴 그 폴더의 진짜 이름에는 고객사 · 모델 · S/N 이 들어 있다(연락서 폴더 이름 규칙).
    //    창이 그것을 길 표시에 적지 않는다는 사실을 상수 쪽에서 함께 못 박는다.
    assert.equal(CONTACT_FOLDER_PLACE_ROOT_LABEL, "연락서 폴더");
  });
});

describe("③ 창의 생김새 · 단추 이름 · **보내지 않는다**는 사실", () => {
  test("🔴 단추가 **[취소] / [이 위치에 저장]** 이다 — 쓰는 분의 말 그대로", () => {
    const html = dialogMarkup();
    assert.ok(html.includes('role="dialog"'), html);
    assert.ok(html.includes('aria-modal="true"'), html);
    assert.ok(html.includes("fixed inset-0"), html);
    assert.ok(html.includes("bg-black/50"), html);
    assert.ok(html.includes(SHARE_DOC_FOLDER_PICKER_TITLE), html);
    // 🔴 글자가 바뀐 자리다 — 2026-11-18 에는 그냥 「저장」이었다.
    assert.equal(SHARE_DOC_FOLDER_PICKER_SAVE_TEXT, "이 위치에 저장");
    assert.ok(html.includes(`>${SHARE_DOC_FOLDER_PICKER_SAVE_TEXT}</button>`), html);
    assert.ok(html.includes(`>${SHARE_DOC_FOLDER_PICKER_CANCEL_TEXT}</button>`), html);
    // 🔴 무엇을 넣는 중인지 적는다 — 창이 어느 줄의 것인지 사람이 알아야 한다.
    assert.ok(html.includes(SOURCE_PATH), html);
    // 🔴 종이에는 안 찍힌다(두 구역과 같은 선).
    assert.ok(html.includes("print:hidden"), html);
  });

  test("🔴 여러 장이면 **이름이 안 보이고 수만** 보인다 — 한 장이면 이름이 보인다", () => {
    /*
      🔴 2026-12-10 오후에 뒤집은 자리다. 예전에는 장마다 한 줄씩 적었고, 쓰는 분이 13 장을
      고른 창을 보고 「목록들이 많이 나와 있는데 **안보이게** 해줘」라고 했다. 🔴 **수까지
      숨기지는 않는다** — 13 장인 줄 모르고 [이 위치에 저장]을 누르면 안 된다.
      🔴 **두 쪽을 같은 줄에서 잰다** — 한쪽만 재면 둘 다에서 사라져도 통과한다.
    */
    const many = dialogMarkup(["외관.jpg", "파형.jpg", "점검표.xlsx"]);
    // 🔵 표본: 창이 그려졌고 머리 칸이 실제로 있는가.
    assert.ok(many.includes("data-share-doc-folder-picker-subjects"), many.slice(0, 300));
    for (const subject of ["외관.jpg", "파형.jpg", "점검표.xlsx"]) {
      assert.equal(many.includes(subject), false, `${subject} 가 아직 보인다`);
    }
    assert.ok(many.includes("파일 3개"), many);
    assert.equal(shareDocFolderPickerSubjectText(["a", "b", "c"]), "파일 3개");

    // 🔴 **반대쪽** — 혼자 뜨는 길(가리킴 한 줄)은 늘 한 장이고, 거기서는 이름이 그대로다.
    const one = dialogMarkup();
    assert.ok(one.includes(SOURCE_PATH), one);
    assert.equal(one.includes("파일 1개"), false, one);
    assert.equal(shareDocFolderPickerSubjectText([SOURCE_PATH]), SOURCE_PATH);
  });

  test("🔴 안내 문단이 **없다** — 쓰는 분이 「이 내용들은 안보여도 돼」라고 했다", () => {
    const html = dialogMarkup(["외관.jpg", "파형.jpg"]);
    // 🔵 표본: 판이 실제로 그려졌는가(못 찾아 공짜로 통과하지 않게).
    assert.ok(html.includes("data-share-doc-folder-picker-entries"), html.slice(0, 300));
    assert.equal(html.includes("없는 폴더는 저장할 때 만들고"), false, "안내 문단이 남아 있다");
    assert.equal(html.includes("공유폴더의 원본은 그대로 둡니다"), false, "안내 문단이 남아 있다");
  });

  test("🔴 줄에서 물려받는 글자 모양을 **끊는다** — 오른쪽으로 쏠리지 않는다", () => {
    // 이 창은 `text-right`·`text-xs` 인 줄 안에서 태어난다. `fixed` 로 띄워도 글자 크기와
    // 정렬은 DOM 부모를 따라 내려오므로 안쪽 상자에서 다시 적어야 한다.
    const html = dialogMarkup();
    assert.ok(html.includes("text-left"), html);
    assert.ok(/text-left[^"]*text-sm|text-sm[^"]*text-left/.test(html), "글자 크기를 다시 적지 않았다");
  });

  test("🔴 창은 **저장 요청을 제 손으로 보내지 않는다** — fetch 도 통로 주소도 없다", () => {
    /*
      🔴 2026-11-18 의 「아무것도 보내지 않는다」가 **읽기 쪽에서만** 풀렸다. 탐색기는
      목록을 읽어야 하고 [새 폴더]는 누른 그 자리에서 만들어야 한다 — 창을 닫았다 열어야
      폴더가 생기면 그것은 탐색기가 아니다. 🔴 **그래도 저장은 여전히 안 보낸다**: 아래
      금지 목록에 저장 통로의 이름이 그대로 있고, 주소를 짓는 일도 창에 없다.
    */
    const body = code(dialogSource);
    for (const forbidden of [
      "fetch(",
      "/api/",
      'method: "POST"',
      "saveShareDocToContactFolder",
      "saveEachToDataFolder",
      "contactFolderDataSaveUrl",
    ]) {
      assert.equal(body.includes(forbidden), false, `창이 저장을 제 손으로 한다: ${forbidden}`);
    }
    // 🔴 읽기 · 만들기도 **주소를 짓지 않는다** — 그 일을 하는 모듈을 그대로 부른다.
    assert.ok(body.includes("loadContactFolderEntries("), "목록을 공용 함수로 읽지 않는다");
    assert.ok(body.includes("makeContactFolder("), "폴더 만들기를 공용 함수로 하지 않는다");
  });
});

describe("④ 🔴 **[새 폴더]** 와 두 겹 울타리 (2026-12-10)", () => {
  test("[새 폴더] 단추가 선다 — 처음에는 이름 칸도 꾸지람도 없다", () => {
    const html = dialogMarkup();
    assert.ok(html.includes("data-share-doc-folder-picker-new-folder="), "[새 폴더]가 없다");
    assert.ok(html.includes(SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_TEXT), html);
    // 🔴 눌러야 칸이 열린다 — 열자마자 빈 칸이 서 있으면 그것이 곧 「폴더를 만들어라」다.
    assert.equal(html.includes("data-share-doc-folder-picker-new-folder-name="), false, html);
    assert.equal(html.includes("data-share-doc-folder-picker-new-folder-error="), false, html);
  });

  test("🔴 **들어가기와 만들기가 같은 판정**을 쓴다 — 한쪽만 막으면 다른 쪽으로 뚫린다", () => {
    const body = code(dialogSource);
    // 화면이 숫자를 제 손으로 세지 않는다(domain 의 한 함수를 두 자리가 함께 본다).
    assert.equal(body.match(/canAddContactFolderDepth\(/g)?.length, 1, "깊이 판정이 둘 이상이다");
    assert.equal(body.match(/canGoDeeper/g)?.length, 3, "그 판정을 두 자리가 안 쓴다");
    // 🔴 화면에 숫자가 박혀 있지 않다 — 상한이 바뀌면 domain 한 줄만 고치면 된다.
    assert.equal(/place\.length\s*[<>]=?\s*\d/.test(body), false, "화면이 깊이를 제 손으로 센다");
  });

  test("🔴 세 겹째는 **까닭 한 줄**이 선다 — 까닭 없는 죽은 단추를 만들지 않는다", () => {
    assert.ok(
      SHARE_DOC_FOLDER_PICKER_TOO_DEEP_TEXT.includes(`${CONTACT_FOLDER_PLACE_MAX_DEPTH}겹까지`),
      SHARE_DOC_FOLDER_PICKER_TOO_DEEP_TEXT
    );
    // 🔴 **막히지 않는 일도 함께 말한다** — 거기서도 저장은 된다.
    assert.ok(SHARE_DOC_FOLDER_PICKER_TOO_DEEP_TEXT.includes("저장할 수는 있습니다"), SHARE_DOC_FOLDER_PICKER_TOO_DEEP_TEXT);
    // 맨 위(겹 0)에서는 그 줄이 안 뜬다 — 반대쪽을 같은 줄에서 센다.
    assert.equal(dialogMarkup().includes("data-share-doc-folder-picker-too-deep"), false);
  });

  test("🔴 [새 폴더]에서 **분류를 드롭다운으로 고른다** (2026-12-11 — 뒤집은 시험)", () => {
    /*
      「[+새 폴더]를 눌렀을 때, **분류 목록중에서 선택하든 폴더 명을 적든지** 할 수 있도록」
      (2026-12-10 오후) → 「폴더 이름 템플릿을 **알약이 아니라 드롭다운 형식**으로 바꾸고,
      내용을 **이 분류들**로」(2026-12-11 — 수리 건 [파일관리]의 「분류」 칸을 가리키며).

      🔴 **이름을 판이 짓지 않는다** — 자동 저장이 만드는 폴더와 같은 이름이어야 하므로
      domain 의 함수를 그대로 부른다. 🔴 **지우지 않고 뒤집는다**: 알약이 슬그머니 돌아오면
      고르는 법이 둘이 되고, 그때마다 「골라도 곧바로 만들지 않는다」를 두 번 지켜야 한다.
    */
    const names = contactFolderNewFolderSuggestions();
    /*
      🔵 표본: 고를 거리가 실제로 있는가(빈 목록이면 아래가 공짜로 통과한다).
      🔴 **수가 더는 생김새의 근거가 아니다.** 알약 때는 2 · 3 칸 격자의 줄 끝을 맞추려고
      **열둘**이어야 했고(12 는 둘로도 셋으로도 나누어떨어진다) 그 수까지 시험이 쥐고
      있었다. 드롭다운은 한 줄에 하나씩 펼치므로 그 얽매임이 **사라졌다** — 그래서
      나누어떨어지는지는 더 재지 않고, 수는 「분류 칸과 같은 한 벌인가」로만 잰다.
      무엇이 들고 나는지는 domain 쪽 시험이 한 줄씩 못 박는다(contact-folder-place.test.ts ⑤).
    */
    assert.equal(names.length, 14, names.join(","));
    assert.equal(names[0], "인수 사진", names.join(","));
    assert.ok(names.includes("DATA"), names.join(","));
    // 🔴 **반대쪽** — 2026-12-10 에 내린 둘은 여기에도 없고, `공통` 은 2026-12-11 에 빠졌다.
    assert.equal(names.includes("견적서"), false, names.join(","));
    assert.equal(names.includes("회로도"), false, names.join(","));
    assert.equal(names.includes("공통"), false, names.join(","));

    const body = code(dialogSource);
    /*
      🔴 **알약이 아니라 고르는 칸 하나**다 — 손잡이(`data-`)는 2026-12-10 의 이름 그대로
      두고 **달린 곳만** 바뀌었다(알약 격자 → `select`, 알약 → `option`).
      🔴 「`rounded-full` 이 없다」로 재지 말 것 — 창의 [닫기] ×가 그 글자를 쓴다(실제로
      한 번 걸렸다). 손잡이가 **어느 꼬리표에 달렸는지**를 재는 쪽이 알약을 정확히 가른다.
    */
    const one = body.indexOf('data-share-doc-folder-picker-new-folder-suggestion=""');
    const all = body.indexOf('data-share-doc-folder-picker-new-folder-suggestions=""');
    assert.ok(one > 0, "칸 하나하나의 손잡이가 없다");
    assert.ok(all > 0, "고르는 칸의 손잡이가 없다");
    assert.ok(body.startsWith("<select", body.lastIndexOf("<", all)), "고르는 칸이 드롭다운이 아니다");
    assert.ok(body.startsWith("<option", body.lastIndexOf("<", one)), "고를 거리가 아직 알약(단추)이다");
    // 🔴 **첫 칸은 「고르지 않음」(빈 값)** — 열릴 때 아무것도 고르지 않은 상태여야 한다.
    assert.ok(body.includes('<option value="">'), "「고르지 않음」 자리가 없다");
    assert.equal(SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_NONE_TEXT, "고르지 않음");
    // 🔴 고른 칸을 **따로 기억하지 않는다** — 이름 칸에서 거꾸로 읽는다(두 자리가 다른 말을
    //    하지 않게). 손으로 고치면 고른 칸이 「고르지 않음」으로 돌아간다.
    assert.ok(body.includes("NEW_FOLDER_SUGGESTIONS.includes(newFolderName)"), "고른 칸을 따로 기억한다");
    // 🔴 고르면 **곧바로 만들지 않는다** — 앱은 폴더를 지우지 않으므로 한 번 고른 실수가
    //    되돌릴 수 없는 폴더가 되면 안 된다. 그 사실을 곁말이 미리 말한다.
    assert.ok(
      SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_HINT.includes("[만들기]를 눌러야"),
      SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_HINT
    );
    // 🔴 **알약 전제의 글이 남아 있지 않다** — 「누르면」이라고 적혀 있으면 화면이 거짓말한다.
    assert.equal(
      SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_HINT.includes("누르면"),
      false,
      SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_HINT
    );
    // 🔵 손으로 적는 길이 그대로 열려 있다는 것도 곁말이 말한다(쓰는 분의 「폴더 명을 적든지」).
    assert.ok(
      SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_HINT.includes("직접 적어도"),
      SHARE_DOC_FOLDER_PICKER_NEW_FOLDER_SUGGEST_HINT
    );
    assert.ok(body.includes("setNewFolderName(name);"), "고른 글자를 이름 칸에 안 적는다");
    // 🔴 만드는 자리는 **하나**다 — 고르기가 두 번째 길을 내면 검사가 두 벌이 된다.
    assert.equal(body.match(/makeContactFolder\(/g)?.length, 1, "폴더를 만드는 자리가 둘 이상이다");
  });

  test("🔴 폴더 이름의 **까닭 글귀를 창이 짓지 않는다** — domain 에서 온다", () => {
    const body = code(dialogSource);
    for (const reason of [CONTACT_FOLDER_NEW_FOLDER_PATH_REASON, CONTACT_FOLDER_NEW_FOLDER_HIDDEN_REASON]) {
      assert.equal(body.includes(reason), false, `창이 까닭을 베꼈다: ${reason}`);
    }
    // 🔴 검사가 **먼저**이고, 걸리면 `return;` 으로 돌아선다 — 요청이 나가지 않는다.
    const check = body.indexOf("checkContactFolderNewFolderName(");
    const send = body.indexOf("makeContactFolder(");
    assert.ok(check >= 0 && send >= 0, body);
    assert.ok(check < send, "검사보다 보내기가 앞이다");
    assert.ok(/setNewFolderError\(reason\);\s*return;/.test(body), "걸렸을 때 돌아서지 않는다");
  });
});

describe("⑤ 🔴 **첫 화면은 연락서 폴더 맨 위** (2026-12-10 오후 — 뒤집힌 결정)", () => {
  test("🔴 한 겹 들어간 채 열리지 않는다 — 길 표시에 토막이 **하나**다", () => {
    /*
      🔴 **그날 두 번 바뀐 자리다.** 낮의 지시는 「기본 자리를 `DATA` 로」였고 실제로 한 겹
      들어간 채 열리게 만들었다. 쓰는 분이 **띄워 보고 뒤집었다** — 맨 위에서 시작해야
      사람이 어디서 출발하는지 안다. 🔴 되돌리지 말 것(지시서에는 아직 옛 글이 있다).
    */
    assert.deepEqual([...CONTACT_FOLDER_PLACE_DEFAULT], []);
    const html = dialogMarkup();
    // 🔵 표본: 길 표시가 실제로 그려졌는가.
    assert.ok(html.includes("data-share-doc-folder-picker-trail"), html.slice(0, 300));
    // 🔴 토막이 하나(= 맨 위)이고 그것이 연락서 폴더다. 들어간 채 열리면 둘이 된다.
    assert.equal(html.match(/›/g)?.length ?? 0, 0, "한 겹 들어간 채 열린다");
    assert.ok(html.includes(`>${CONTACT_FOLDER_PLACE_ROOT_LABEL}</span>`), html);
    // 🔴 맨 위에서는 [위로]가 없다 — 갈 데가 없는 단추를 내밀지 않는다.
    assert.equal(html.includes("data-share-doc-folder-picker-up="), false, "맨 위에 [위로]가 있다");
  });

  test("🔴 그 자리를 **판이 정하지 않는다** — domain 의 상수를 그대로 쓴다", () => {
    const body = code(dialogSource);
    assert.ok(body.includes("useState<readonly string[]>(CONTACT_FOLDER_PLACE_DEFAULT)"), "판이 기본 자리를 베꼈다");
    // 🔴 폴더 이름이 판의 코드에 **한 글자도 박혀 있지 않다** — 고를 거리도 domain 이 짓는다.
    assert.equal(/"DATA"/.test(body), false, "판에 폴더 이름이 박혀 있다");
    assert.equal(/"공통"/.test(body), false, "판에 폴더 이름이 박혀 있다");
  });
});

describe("⑥ 🔴 **파일 이름 칸** — 장수에 따라 기본값이 다르다 (2026-11-26 · 2026-12-10)", () => {
  test("한 장이면 적혀 있는 글자가 **지금 저장될 이름**이다(2026-11-26 그대로)", () => {
    const html = dialogMarkup();
    const field = html.indexOf("data-share-doc-folder-picker-file-name=");
    assert.ok(field >= 0, "파일 이름 칸이 없다");
    // 🔴 사용자가 적은 차례다 — 「저장될 폴더를 선택한 **다음에** 파일 이름을」.
    assert.ok(field > html.lastIndexOf("data-share-doc-folder-picker-entries"), "칸이 목록보다 위에 있다");
    assert.ok(field < html.indexOf("data-share-doc-folder-picker-save="), "칸이 [이 위치에 저장]보다 아래에 있다");
    assert.ok(html.includes(`>${SHARE_DOC_FOLDER_PICKER_FILE_NAME_LABEL}</span>`), html);

    // 🔵 무엇을 재는지 먼저 — 이 창이 가리키는 줄의 마지막 마디가 원본 이름이다.
    const source = SOURCE_PATH.split("/").at(-1) ?? "";
    assert.equal(source, "MB 인수시 체크시트.xlsx");
    // 🔴 적혀 있는 글자 = **아무것도 안 건드리고 저장했을 때 디스크에 설 이름**이다.
    assert.equal(contactFolderSaveFileNameDefault(SOURCE_PATH), contactFolderCopyFileName(source));
    assert.ok(html.includes(`value="${contactFolderSaveFileNameDefault(SOURCE_PATH)}"`), html);
    assert.ok(html.includes(SHARE_DOC_FOLDER_PICKER_FILE_NAME_HINT), html);
  });

  test("🔴 **여러 장이면 빈 칸**이다 — 안 건드린 사람의 파일이 한 이름으로 몰리지 않게", () => {
    const html = dialogMarkup(["외관.jpg", "파형.jpg"]);
    const field = html.indexOf("data-share-doc-folder-picker-file-name=");
    assert.ok(field >= 0, "파일 이름 칸이 없다");
    // 🔴 칸이 비어 있다 — 첫 장의 이름이 미리 적혀 있으면 두 장 다 그 이름으로 간다.
    const tag = html.slice(html.lastIndexOf("<input", field), html.indexOf(">", field) + 1);
    assert.ok(tag.includes('value=""'), tag);
    assert.equal(tag.includes('value="외관.jpg"'), false, tag);
    // 🔴 **번호 규칙을 칸 아래에 미리 말한다** — 눌러 본 뒤에 알면 늦다.
    assert.ok(html.includes(SHARE_DOC_FOLDER_PICKER_FILE_NAME_MANY_HINT), html);
    assert.ok(SHARE_DOC_FOLDER_PICKER_FILE_NAME_MANY_HINT.includes("(1) (2)"), SHARE_DOC_FOLDER_PICKER_FILE_NAME_MANY_HINT);
    // 🔴 **2026-12-10 오후에 거짓이 된 글**이 남아 있지 않다 — 첫 장부터 번호가 붙는다.
    assert.equal(
      SHARE_DOC_FOLDER_PICKER_FILE_NAME_MANY_HINT.includes("둘째 장부터"),
      false,
      "🔴 안내가 「둘째 장부터」라고 거짓말한다"
    );
    // 🔴 **한 장이면 안 붙는다**는 것도 같은 줄에서 알아볼 수 있어야 한다.
    assert.ok(
      SHARE_DOC_FOLDER_PICKER_FILE_NAME_MANY_HINT.includes("한 장일 때는 안 붙습니다"),
      SHARE_DOC_FOLDER_PICKER_FILE_NAME_MANY_HINT
    );
    // 반대쪽 — 한 장짜리 곁말은 여기 없다(두 글귀가 섞여 뜨지 않는다).
    assert.equal(html.includes(SHARE_DOC_FOLDER_PICKER_FILE_NAME_HINT), false, html);
  });

  test("🔴 처음에는 꾸지람이 없다 — 열자마자 빨간 줄이 서 있지 않다", () => {
    const html = dialogMarkup();
    assert.equal(html.includes("data-share-doc-folder-picker-file-name-error"), false, html);
  });

  test("🔴 규칙도 **까닭 글귀도** 창이 들고 있지 않다 — domain 에서 온다", () => {
    const body = code(dialogSource);
    for (const used of [
      "contactFolderSaveFileNameDefault(",
      "checkContactFolderSaveFileName(",
      "contactFolderSaveFileNameToSend(",
    ]) {
      assert.ok(body.includes(used), `창이 ${used} 를 안 쓴다 — 규칙을 제 손으로 들었다`);
    }
    // 🔴 거절 까닭을 베껴 적지 않았다 — 베끼면 화면이 말하는 것과 서버가 말하는 것이 갈라진다.
    for (const reason of [CONTACT_FOLDER_SAVE_FILE_NAME_PATH_REASON, CONTACT_FOLDER_SAVE_FILE_NAME_HIDDEN_REASON]) {
      assert.equal(body.includes(reason), false, `창이 까닭을 베꼈다: ${reason}`);
    }
    // 다듬기 · 금지 글자 표도 창에 없다(통로와 꽂는 함수의 몫이다).
    for (const forbidden of ["sanitizeShareFolderNamePiece", "contactFolderCopyFileName", "normalize("]) {
      assert.equal(body.includes(forbidden), false, `창이 이름을 제 손으로 다듬는다: ${forbidden}`);
    }
  });

  test("🔴 쓸 수 없는 이름이면 **창이 안 닫힌다** — 저장 요청이 나가지 않는다", () => {
    const body = code(dialogSource);
    // [이 위치에 저장]은 곧바로 넘기지 않고 handleSave 를 지난다.
    assert.ok(body.includes("onClick={handleSave}"), "[이 위치에 저장]이 검사를 건너뛴다");
    const check = body.indexOf("checkContactFolderSaveFileName(");
    const hand = body.indexOf("onSave(place,");
    assert.ok(check >= 0 && hand >= 0, body);
    // 🔴 검사가 **먼저**이고, 걸리면 `return;` 으로 돌아선다 — 그 사이에 onSave 가 없다.
    assert.ok(check < hand, "검사보다 넘기기가 앞이다");
    assert.ok(/setFileNameError\(reason\);\s*return;/.test(body), "걸렸을 때 돌아서지 않는다");
    // 🔴 넘기는 자리가 **하나**뿐이다 — 검사를 비켜 가는 두 번째 길이 없다.
    assert.equal(body.match(/onSave\(/g)?.length, 1, body);
  });
});
