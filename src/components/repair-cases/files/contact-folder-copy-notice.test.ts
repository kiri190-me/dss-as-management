import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import DeleteAttachmentDialog from "./DeleteAttachmentDialog";
import {
  CONTACT_FOLDER_COPY_CATEGORY_BLOCKED_TEXT,
  CONTACT_FOLDER_COPY_MULTIPLE_TEXT,
  CONTACT_FOLDER_COPY_NO_FOLDER_TEXT,
  CONTACT_FOLDER_DATA_BLOCKED_TEXT,
  CONTACT_FOLDER_UPLOAD_FOLDER_BLOCKED_TEXT,
  contactFolderCopyNotice,
  contactFolderDataSaveNotice,
  readContactFolderCopyNote,
  type ContactFolderCopyNote,
} from "./contact-folder-copy-notice";

/**
 * ============================================================================
 * 올린 결과를 **사실대로** 말한다 + 휴지통 확인창의 한 줄 (연락서 조각 6)
 * ============================================================================
 * 꽂기 자체는 lib/storage/contact-folder-copy.test.ts 가, 통로의 차례는
 * app/api/repair-cases/*\/attachments/route-source.test.ts 가 본다. 여기서는 **화면이
 * 무엇을 말하는가**를 본다.
 *
 * 못 박는 것:
 *  · 셋을 **갈라** 말한다 — 넣었다 / 폴더가 없다 / 못 넣었다
 *  · 이름이 바뀌었으면 **그 이름**이 문장에 있다
 *  · 설정이 꺼진 환경(응답에 그 칸이 없다)에서는 **아무 말도 하지 않는다**
 *  · 🔴 공유폴더 줄을 **저장 팝업에 싣지 않는다**(0.5 초 뒤 닫힌다)
 *  · 🔴 휴지통 확인창에 「사본은 그대로 남습니다」가 있다
 *  · 🔴 **사람이 적은 폴더**가 파일에 막혔을 때도 말한다(2026-11-26) — 분류 폴더가 막혔을
 *    때와 **비켜 간 자리가 달라** 글귀를 돌려 쓰지 않는다. 안 적은 응답에는 그 칸이 아예
 *    없고, 그때 문장이 한 글자도 안 달라진다.
 * ============================================================================
 */

const filesScreen = readFileSync(new URL("./FilesScreen.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

/**
 * 주석을 뺀 코드 — 🔴 **2026-12-10 뒤로는 꼭 필요하다.** 그날 걷어낸 것들의 이름
 * (`contactFolderCopy` · `copyNotice` · `contactFolderCopies`)이 **왜 걷어냈는지를 적은
 * 주석에 그대로 인용돼 있어서**, 날것으로 세면 「아직 쓴다」로 읽힌다.
 */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const filesScreenCode = withoutComments(filesScreen);

const copied = (fileName: string): ContactFolderCopyNote => ({ status: "copied", fileName });

describe("공유폴더 사본 — 올린 결과를 사실대로 말한다", () => {
  test("넣었다 — 디스크에 쓴 이름을 그대로 보여 준다(번호가 붙었으면 그 이름)", () => {
    assert.deepEqual(contactFolderCopyNotice([copied("IMG_2847.jpg")]), {
      tone: "success",
      text: "공유폴더에도 넣었습니다 — IMG_2847.jpg",
    });
    // 같은 이름이 있어 비켜 간 경우 — 사람이 그 이름으로 찾아야 하므로 반드시 보여 준다.
    const renamed = contactFolderCopyNotice([copied("IMG_2847 (2).jpg")]);
    assert.equal(renamed?.tone, "success");
    assert.ok(renamed?.text.includes("IMG_2847 (2).jpg"), renamed?.text);
  });

  test("이미 같은 파일이 있었다 — 넣었다고 말하지 않는다", () => {
    const notice = contactFolderCopyNotice([{ status: "unchanged", fileName: "IMG_2847.jpg" }]);
    assert.equal(notice?.tone, "success");
    assert.ok(notice?.text.includes("이미 있어"), notice?.text);
    assert.ok(notice?.text.includes("IMG_2847.jpg"), notice?.text);
  });

  test("🔴 폴더가 없다 — [폴더 만들고 열기]로 이끈다", () => {
    const notice = contactFolderCopyNotice([{ status: "no-folder" }]);
    assert.equal(notice?.tone, "error");
    assert.ok(notice?.text.includes("시스템에는 저장했지만"), notice?.text);
    assert.ok(notice?.text.includes(CONTACT_FOLDER_COPY_NO_FOLDER_TEXT), notice?.text);
    assert.ok(CONTACT_FOLDER_COPY_NO_FOLDER_TEXT.includes("[폴더 만들고 열기]"));
  });

  test("🔴 못 넣었다 — 사유를 그대로 전한다(권한 · 연결 · 폴더가 여럿)", () => {
    const failed = contactFolderCopyNotice([{ status: "failed", reason: "공유폴더에 쓸 권한이 없습니다." }]);
    assert.equal(failed?.tone, "error");
    assert.ok(failed?.text.includes("공유폴더에 쓸 권한이 없습니다."), failed?.text);

    const multiple = contactFolderCopyNotice([{ status: "multiple" }]);
    assert.equal(multiple?.tone, "error");
    assert.ok(multiple?.text.includes(CONTACT_FOLDER_COPY_MULTIPLE_TEXT), multiple?.text);
  });

  test("여러 장 — 같은 사유를 한 번만 적고 몇 장이 빠졌는지 센다", () => {
    const notice = contactFolderCopyNotice([
      copied("a.jpg"),
      { status: "no-folder" },
      { status: "no-folder" },
      { status: "failed", reason: "공유폴더에 남은 공간이 없습니다." },
    ]);
    assert.equal(notice?.tone, "error");
    assert.ok(notice?.text.includes("3장은 공유폴더에 넣지 못했습니다"), notice?.text);
    assert.equal(notice?.text.match(/연락서 폴더가 아직 없습니다/g)?.length, 1, notice?.text);
    assert.ok(notice?.text.includes("공유폴더에 남은 공간이 없습니다."), notice?.text);
  });

  test("🔴 설정이 꺼진 환경에서는 아무 말도 하지 않는다 — 올리기 화면이 예전 그대로다", () => {
    assert.equal(contactFolderCopyNotice([]), null);
    // 응답에 그 칸이 없다 · 모르는 모양이다 → null(「넣었습니다」를 지어내지 않는다).
    assert.equal(readContactFolderCopyNote({ id: "a1" }), null);
    assert.equal(readContactFolderCopyNote(null), null);
    assert.equal(readContactFolderCopyNote({ contactFolderCopy: { status: "???" } }), null);
    assert.equal(readContactFolderCopyNote({ contactFolderCopy: { status: "copied" } }), null, "이름 없이 믿었다");
    assert.equal(readContactFolderCopyNote({ contactFolderCopy: { status: "failed" } }), null, "사유 없이 믿었다");
  });

  test("서버가 보낸 칸을 그대로 읽는다", () => {
    assert.deepEqual(readContactFolderCopyNote({ contactFolderCopy: { status: "copied", fileName: "a.jpg" } }), {
      status: "copied",
      fileName: "a.jpg",
    });
    assert.deepEqual(readContactFolderCopyNote({ contactFolderCopy: { status: "no-folder" } }), {
      status: "no-folder",
    });
    assert.deepEqual(readContactFolderCopyNote({ contactFolderCopy: { status: "failed", reason: "느립니다." } }), {
      status: "failed",
      reason: "느립니다.",
    });
  });
});

describe("🔴 조각 11 이 남긴 구멍 — 「파일이 자리를 막았다」가 화면에 뜬다 (조각 12)", () => {
  test("서버가 실은 그 칸을 읽는다 — 참일 때만 싣는다", () => {
    assert.deepEqual(
      readContactFolderCopyNote({
        contactFolderCopy: { status: "copied", fileName: "a.jpg", categoryFolderBlockedByFile: true },
      }),
      { status: "copied", fileName: "a.jpg", categoryFolderBlockedByFile: true }
    );
    // 🔴 칸이 없거나 거짓이면 싣지 않는다 — 예전 응답을 「막혔다」로 읽지 않는다.
    assert.deepEqual(
      readContactFolderCopyNote({
        contactFolderCopy: { status: "copied", fileName: "a.jpg", categoryFolderBlockedByFile: false },
      }),
      { status: "copied", fileName: "a.jpg" }
    );
    assert.deepEqual(readContactFolderCopyNote({ contactFolderCopy: { status: "copied", fileName: "a.jpg" } }), {
      status: "copied",
      fileName: "a.jpg",
    });
  });

  test("🔴 넣기는 넣었어도 **자리가 밀렸으면 말한다** — 안 그러면 사람이 분류 폴더를 열고 못 찾는다", () => {
    const notice = contactFolderCopyNotice([
      { status: "copied", fileName: "견적서.xlsx", categoryFolderBlockedByFile: true },
    ]);
    assert.equal(notice?.tone, "success");
    assert.ok(notice?.text.includes("견적서.xlsx"), notice?.text);
    assert.ok(notice?.text.includes(CONTACT_FOLDER_COPY_CATEGORY_BLOCKED_TEXT), notice?.text);
    // 🔴 사람이 다음에 할 일이 적혀 있다(앱은 그 파일을 지우지 않는다).
    assert.ok(CONTACT_FOLDER_COPY_CATEGORY_BLOCKED_TEXT.includes("탐색기"));
  });

  test("막히지 않았으면 그 줄이 없다 — 예전 문장이 한 글자도 달라지지 않는다", () => {
    assert.deepEqual(contactFolderCopyNotice([{ status: "copied", fileName: "IMG_2847.jpg" }]), {
      tone: "success",
      text: "공유폴더에도 넣었습니다 — IMG_2847.jpg",
    });
  });

  test("일부가 실패한 줄에도 그 사실이 함께 붙는다", () => {
    const notice = contactFolderCopyNotice([
      { status: "copied", fileName: "a.jpg", categoryFolderBlockedByFile: true },
      { status: "no-folder" },
    ]);
    assert.equal(notice?.tone, "error");
    assert.ok(notice?.text.includes(CONTACT_FOLDER_COPY_NO_FOLDER_TEXT), notice?.text);
    assert.ok(notice?.text.includes(CONTACT_FOLDER_COPY_CATEGORY_BLOCKED_TEXT), notice?.text);
  });
});

describe("🔴 **사람이 적은 폴더**가 막혔을 때도 말한다 (2026-11-26)", () => {
  test("서버가 실은 그 칸을 읽는다 — 참일 때만 싣는다", () => {
    assert.deepEqual(
      readContactFolderCopyNote({
        contactFolderCopy: { status: "copied", fileName: "a.jpg", uploadFolderBlockedByFile: true },
      }),
      { status: "copied", fileName: "a.jpg", uploadFolderBlockedByFile: true }
    );
    // 🔴 칸이 없거나 거짓이면 싣지 않는다 — 폴더를 **안 적은** 응답에는 칸이 아예 없다.
    assert.deepEqual(
      readContactFolderCopyNote({
        contactFolderCopy: { status: "copied", fileName: "a.jpg", uploadFolderBlockedByFile: false },
      }),
      { status: "copied", fileName: "a.jpg" }
    );
  });

  test("🔴 **분류 폴더에 넣었다**고 말한다 — 분류 폴더가 막혔을 때와 비켜 간 자리가 다르다", () => {
    const notice = contactFolderCopyNotice([
      { status: "copied", fileName: "IMG_2847.jpg", uploadFolderBlockedByFile: true },
    ]);
    assert.equal(notice?.tone, "success");
    assert.ok(notice?.text.includes("IMG_2847.jpg"), notice?.text);
    assert.ok(notice?.text.includes(CONTACT_FOLDER_UPLOAD_FOLDER_BLOCKED_TEXT), notice?.text);
    // 🔴 두 줄이 **다른 자리**를 가리킨다 — 글귀를 돌려 쓰지 않았다.
    assert.notEqual(CONTACT_FOLDER_UPLOAD_FOLDER_BLOCKED_TEXT, CONTACT_FOLDER_COPY_CATEGORY_BLOCKED_TEXT);
    assert.ok(CONTACT_FOLDER_UPLOAD_FOLDER_BLOCKED_TEXT.includes("분류 폴더에 넣었습니다"));
    assert.ok(CONTACT_FOLDER_COPY_CATEGORY_BLOCKED_TEXT.includes("연락서 폴더 바로 아래에 넣었습니다"));
    // 🔴 사람이 다음에 할 일이 적혀 있다(앱은 그 파일을 지우지 않는다).
    assert.ok(CONTACT_FOLDER_UPLOAD_FOLDER_BLOCKED_TEXT.includes("탐색기"));
  });

  test("🔴 두 겹이 **함께** 막히면 두 줄이 다 나간다 — 서로 다른 두 가지가 막힌 것이다", () => {
    const notice = contactFolderCopyNotice([
      {
        status: "copied",
        fileName: "IMG_2847.jpg",
        categoryFolderBlockedByFile: true,
        uploadFolderBlockedByFile: true,
      },
    ]);
    assert.ok(notice?.text.includes(CONTACT_FOLDER_COPY_CATEGORY_BLOCKED_TEXT), notice?.text);
    assert.ok(notice?.text.includes(CONTACT_FOLDER_UPLOAD_FOLDER_BLOCKED_TEXT), notice?.text);
  });

  test("🔴 안 적었거나 안 막혔으면 **예전 문장이 한 글자도 안 달라진다**", () => {
    assert.deepEqual(contactFolderCopyNotice([{ status: "copied", fileName: "IMG_2847.jpg" }]), {
      tone: "success",
      text: "공유폴더에도 넣었습니다 — IMG_2847.jpg",
    });
    // 🔵 옆 세 길은 이 칸을 아예 못 받는다(통로가 안 싣는다) — 글귀가 안 바뀐다.
    assert.deepEqual(contactFolderDataSaveNotice([{ status: "copied", fileName: "파형.csv" }]), {
      tone: "success",
      text: "DATA 폴더에 넣었습니다 — 파형.csv",
    });
  });
});

describe("[DATA에 저장] — 말이 갈린다 (조각 12)", () => {
  test("🔴 올리기와 다른 말을 쓴다 — 어디를 열어야 하는지 사람이 알아야 한다", () => {
    const notice = contactFolderDataSaveNotice([{ status: "copied", fileName: "파형.csv" }]);
    assert.deepEqual(notice, { tone: "success", text: "DATA 폴더에 넣었습니다 — 파형.csv" });
    // 올리기 쪽 문장과 섞이지 않는다.
    assert.equal(notice?.text.includes("공유폴더에도"), false, notice?.text);
  });

  test("이미 같은 파일이 있었다 — 넣었다고 말하지 않는다", () => {
    const notice = contactFolderDataSaveNotice([{ status: "unchanged", fileName: "파형.csv" }]);
    assert.equal(notice?.tone, "success");
    assert.ok(notice?.text.includes("이미 있어"), notice?.text);
    assert.ok(notice?.text.includes("DATA"), notice?.text);
  });

  test("🔴 폴더가 없으면 **만들지 않고** [폴더 만들고 열기]로 이끈다", () => {
    const notice = contactFolderDataSaveNotice([{ status: "no-folder" }]);
    assert.equal(notice?.tone, "error");
    assert.ok(notice?.text.includes(CONTACT_FOLDER_COPY_NO_FOLDER_TEXT), notice?.text);
  });

  test("🔴 일부만 실패하면 **건마다** 사실대로 — 몇 건이 빠졌는지 센다", () => {
    const notice = contactFolderDataSaveNotice([
      { status: "copied", fileName: "a.csv" },
      { status: "unchanged", fileName: "b.csv" },
      { status: "failed", reason: "공유폴더가 느려 응답이 없습니다." },
      { status: "failed", reason: "공유폴더가 느려 응답이 없습니다." },
    ]);
    assert.equal(notice?.tone, "error");
    assert.ok(notice?.text.includes("2건은 DATA 폴더에 넣지 못했습니다"), notice?.text);
    // 같은 사유는 한 번만 적는다.
    assert.equal(notice?.text.match(/공유폴더가 느려/g)?.length, 1, notice?.text);
  });

  test("🔴 `DATA` 자리를 파일이 막았으면 그것도 말한다", () => {
    const notice = contactFolderDataSaveNotice([
      { status: "copied", fileName: "파형.csv", categoryFolderBlockedByFile: true },
    ]);
    assert.equal(notice?.tone, "success");
    assert.ok(notice?.text.includes(CONTACT_FOLDER_DATA_BLOCKED_TEXT), notice?.text);
    assert.ok(CONTACT_FOLDER_DATA_BLOCKED_TEXT.includes("DATA"));
  });

  test("할 말이 없으면 null — 아무 알림도 뜨지 않는다", () => {
    assert.equal(contactFolderDataSaveNotice([]), null);
  });
});

/**
 * ============================================================================
 * 🔴 **2026-12-10 — 올리기 길이 이 모듈을 더 이상 안 쓴다** (뒤집힌 절)
 * ============================================================================
 * 이 자리에는 「올린 결과의 공유폴더 줄을 저장 팝업이 아니라 화면 알림 칸으로 보낸다」와
 * 「사본이 실패해도 올리기는 성공으로 센다」 두 시험이 있었다. 🔴 **잴 것이 사라졌다** —
 * 쓰는 분이 올리기의 공유폴더 **자동 사본**을 거뒀고(「[파일 올리기]로 올린 파일들이
 * 바로 공유폴더에 저장되지 않도록 해줘.」), 통로가 `contactFolderCopy` 칸을 아예 안
 * 보낸다. 받을 것이 없으니 화면도 읽지 않고 말하지도 않는다.
 *
 * 🔴 **단언을 약하게 만든 것이 아니라 반대로 뒤집었다** — 아래 두 시험이 「안 읽는다 ·
 * 안 말한다」를 재고, 🔵 **반대쪽**(저장 팝업 · 아이폰 사진 줄 · 실패 셈)이 그대로인지를
 * 같은 줄에서 함께 센다. 그것들까지 쓸려 나가면 올리기 알림이 통째로 망가진다.
 *
 * 🔵 **이 모듈의 `contactFolderCopyNotice` 는 안 지웠다.** 2026-12-10 현재 부르는 화면이
 * 없지만, 분류 폴더로 꽂는 말(「공유폴더에도 넣었습니다」)은 storage 쪽
 * `copyIntoContactFolder` 의 짝이고 그 함수는 지금도 통로 셋이 쓴다. 위 절들이 그 말의
 * 규율을 계속 잰다.
 * ============================================================================
 */
describe("🔴 올리기 길 — 공유폴더 줄을 **안 읽고 안 말한다** (2026-12-10)", () => {
  test("🔴 올린 결과에 공유폴더 줄이 없다 — 🔵 저장 팝업과 아이폰 사진 줄은 그대로다", () => {
    const upload = filesScreenCode.slice(filesScreenCode.indexOf("async function handleUpload("));
    // 🔵 **반대쪽 먼저.** 이것들이 없으면 함수를 잘못 잘라 낸 것이고 아래 「없다」가 공짜다.
    assert.ok(upload.length > 1000, `잘라 낸 것이 너무 짧다 — ${upload.length}자`);
    assert.ok(upload.includes("showSavePopup({ message, redirectTo: null });"), "저장 팝업이 사라졌다");
    assert.ok(upload.includes("const extraNotices = ["), "알림 칸으로 보낼 줄을 모으는 자리가 사라졌다");
    assert.ok(upload.includes("uploaded > 0 ? heicNotice : null"), "아이폰 사진 줄이 함께 사라졌다");
    assert.ok(
      upload.includes('if (extraText) setStatusMessage({ type: "success", text: extraText });'),
      "알림 칸으로 보내지 않는다"
    );

    // 🔴 그리고 없어진 것 — 모으던 배열 · 만들던 줄 · 그 줄이 정하던 색까지.
    for (const gone of ["contactFolderCopies", "contactFolderCopyNotice(", "copyNotice"]) {
      assert.equal(upload.includes(gone), false, `🔴 올리기가 공유폴더 줄을 다시 만든다: ${gone}`);
    }
  });

  test("🔴 올리기 응답에서 그 칸을 안 읽는다 — 🔵 썸네일 매달기와 실패 셈은 그대로다", () => {
    const uploadOne = filesScreenCode.slice(
      filesScreenCode.indexOf("async function uploadOne("),
      filesScreenCode.indexOf("function notePickedFiles(")
    );
    // 🔵 반대쪽 먼저 — 응답을 읽어 썸네일을 매다는 길은 그대로 있어야 한다.
    assert.ok(uploadOne.includes("const created ="), "응답을 안 읽는다");
    assert.ok(uploadOne.includes("uploadPreview(created.id, file)"), "썸네일 매달기가 사라졌다");
    assert.ok(uploadOne.includes("return { ok: true, previewUpload };"), "성공 모양이 바뀌었다");
    assert.ok(uploadOne.includes('return { ok: false, reason: "네트워크 문제" };'), "실패 셈이 사라졌다");

    // 🔴 공유폴더 칸을 읽던 자리가 없다.
    for (const gone of ["readContactFolderCopyNote", "contactFolderCopy"]) {
      assert.equal(uploadOne.includes(gone), false, `🔴 올리기가 그 칸을 다시 읽는다: ${gone}`);
    }
  });

  test("🔴 화면이 이 모듈에서 들여오는 것이 하나도 없다 — 🔵 다른 화면 넷은 그대로 쓴다", () => {
    assert.equal(
      /from "\.\/contact-folder-copy-notice"/.test(filesScreenCode),
      false,
      "🔴 FilesScreen 이 아직 이 모듈을 들여온다"
    );
    // 🔵 **모듈을 죽인 것이 아니다** — [DATA에 저장] · 가리킨 서류 저장 · 줄여받기가 쓴다.
    for (const user of [
      "StoredAttachmentList.tsx",
      "ShareDocContactFolderButton.tsx",
      "ShrinkDownloadDialog.tsx",
      "share-doc-contact-folder-save.ts",
    ]) {
      const source = readFileSync(new URL(`./${user}`, import.meta.url), "utf8");
      assert.ok(
        source.includes("contact-folder-copy-notice"),
        `🔴 쓰는 쪽이 함께 사라졌다: ${user}`
      );
    }
  });
});

describe("휴지통 확인창 — 공유폴더 사본은 그대로 남는다", () => {
  test("🔴 그 한 줄이 늘 보인다 — 앱은 공유폴더의 파일을 지우지 않는다", () => {
    const html = renderToStaticMarkup(
      createElement(DeleteAttachmentDialog, {
        isOpen: true,
        displayName: "IMG_2847.jpg",
        isSubmitting: false,
        onConfirm: () => undefined,
        onCancel: () => undefined,
      })
    );
    assert.ok(
      html.includes("공유폴더에 넣어 둔 사본은 그대로 남습니다 — 필요하면 탐색기에서 직접 지워 주세요."),
      html
    );
    // 예전 문장(되살릴 수 있다)도 그대로 있다 — 더한 것이지 바꾼 것이 아니다.
    assert.ok(html.includes("언제든 복원할 수 있습니다."), html);
  });
});
