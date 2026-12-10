import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

import type { RepairCaseAttachmentListItem } from "@/lib/db/queries/attachments";
import {
  CONTACT_FOLDER_SAVED_POPUP_MESSAGE,
  isContactFolderSaveFullySucceeded,
} from "./contact-folder-copy-notice";
import {
  CONTACT_FOLDER_SAVE_BUSY_TITLE,
  contactFolderDataSaveUrl,
  contactFolderSaveBusyText,
  saveEachToDataFolder,
  saveOneToDataFolder,
  type DataSaveFetch,
} from "./contact-folder-data-save";
import ShrinkDownloadDialog, {
  SHRINK_DIALOG_CONTACT_FOLDER_HEADING,
  SHRINK_DIALOG_DOWNLOAD_HEADING,
  SHRINK_DIALOG_NEXT_TEXT,
  SHRINK_DIALOG_NEXT_TITLE,
  type ShrinkDialogPurpose,
} from "./ShrinkDownloadDialog";
import StoredAttachmentList, {
  CONTACT_FOLDER_SAVE_BULK_TITLE,
  CONTACT_FOLDER_SAVE_BUTTON_TEXT,
  CONTACT_FOLDER_SAVE_ROW_TITLE,
} from "./StoredAttachmentList";

/**
 * ============================================================================
 * [DATA에 저장] — 화면 쪽 흐름과 자리 (연락서 조각 12)
 * ============================================================================
 * 꽂기 자체는 lib/storage/contact-folder-data-copy.test.ts 가, 통로의 규율은
 * app/api/attachments/*\/contact-folder/route-source.test.ts 가, 말하는 한 줄은
 * contact-folder-copy-notice.test.ts 가 본다. 여기서는 **어떻게 보내는가**와
 * **단추가 어디에 서는가**를 본다.
 *
 * 못 박는 것:
 *  · 🔴 **여러 개를 고르면 낱개로 각각** — ZIP 이 안 생긴다
 *  · 🔴 **한 건씩 차례로** — 몰아 보내지 않는다
 *  · 🔴 일부만 실패하면 **건마다** 사실대로 돌려준다 · 던지지 않는다
 *  · 🔴 **파일 이름을 보내지 않는다** — 서버가 짓는다
 *  · 🔴 기능이 꺼져 있으면 **단추가 없다**
 *  · 🔴 꽂은 뒤 **공유폴더 구역을 다시 읽는다**(조각 10 의 신호)
 *  · 🔴 **내려받기를 바꾸지 않았다** — 더한 것이다
 * ============================================================================
 */

const here = path.dirname(fileURLToPath(import.meta.url));

function read(...pieces: string[]): string {
  return readFileSync(path.join(here, ...pieces), "utf8").replace(/\r\n/g, "\n");
}

/** 주석을 뺀 코드 — 머리말이 까닭을 설명하느라 적은 낱말(ZIP …)에 걸리지 않게. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const flowSource = read("contact-folder-data-save.ts");
const flowCode = withoutComments(flowSource);
const listSource = read("StoredAttachmentList.tsx");
const dialogSource = read("ShrinkDownloadDialog.tsx");
const filesScreen = read("FilesScreen.tsx");
const filesPage = read("..", "..", "..", "app", "(app)", "repair-cases", "[id]", "files", "page.tsx");

/** 부른 자리를 적어 두는 가짜 fetch. 동시에 몇 개가 떠 있었는지도 센다. */
function recordingFetch(
  answer: (url: string, index: number) => { ok: boolean; status: number; payload: unknown }
): { fetchImpl: DataSaveFetch; urls: string[]; bodies: (Blob | undefined)[]; maxInFlight: number } {
  const urls: string[] = [];
  const bodies: (Blob | undefined)[] = [];
  let inFlight = 0;
  const state = { maxInFlight: 0 };
  const fetchImpl: DataSaveFetch = async (url, init) => {
    inFlight += 1;
    state.maxInFlight = Math.max(state.maxInFlight, inFlight);
    const index = urls.length;
    urls.push(url);
    bodies.push(init.body);
    // 한 틱 미뤄 둔다 — 몰아 보냈다면 여기서 겹친다.
    await new Promise((resolve) => setTimeout(resolve, 0));
    inFlight -= 1;
    const { ok, status, payload } = answer(url, index);
    return { ok, status, json: async () => payload };
  };
  return {
    fetchImpl,
    urls,
    bodies,
    get maxInFlight() {
      return state.maxInFlight;
    },
  };
}

const okCopied = (fileName: string) => ({
  ok: true,
  status: 200,
  payload: { contactFolderCopy: { status: "copied", fileName } },
});

describe("보내는 방식 — 낱개로, 한 건씩 차례로", () => {
  test("🔴 여러 개를 고르면 **낱개로 각각** 간다 — 묶지 않는다", async () => {
    const recorder = recordingFetch((_url, index) => okCopied(`f${index}.jpg`));

    const notes = await saveEachToDataFolder(
      [{ id: "a" }, { id: "b" }, { id: "c" }],
      async (item) => ({ attachmentId: item.id }),
      { fetchImpl: recorder.fetchImpl }
    );

    assert.equal(recorder.urls.length, 3, "한 번에 몰아 보냈다");
    assert.deepEqual(recorder.urls, [
      "/api/attachments/a/contact-folder",
      "/api/attachments/b/contact-folder",
      "/api/attachments/c/contact-folder",
    ]);
    assert.equal(notes.length, 3, "결과가 건마다 오지 않는다");
    // 🔴 보낸 것은 첨부 하나씩이다 — 묶음 · 본문이 없다.
    assert.deepEqual(recorder.bodies, [undefined, undefined, undefined]);
  });

  test("🔴 한 건씩 차례로 — 동시에 두 건이 뜨지 않는다", async () => {
    const recorder = recordingFetch((_url, index) => okCopied(`f${index}.jpg`));

    await saveEachToDataFolder([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }], async (item) => ({ attachmentId: item.id }), {
      fetchImpl: recorder.fetchImpl,
    });

    assert.equal(recorder.maxInFlight, 1, "몰아 보냈다");
  });

  test("몇 건째인지 알려 준다 — 1 부터 전체까지", async () => {
    const recorder = recordingFetch((_url, index) => okCopied(`f${index}.jpg`));
    const seen: string[] = [];

    await saveEachToDataFolder([{ id: "a" }, { id: "b" }], async (item) => ({ attachmentId: item.id }), {
      fetchImpl: recorder.fetchImpl,
      onProgress: (progress) => seen.push(`${progress.current}/${progress.total}`),
    });

    assert.deepEqual(seen, ["1/2", "2/2"]);
  });

  test("🔴 일부만 실패해도 나머지는 간다 — 결과는 **건마다** 사실대로", async () => {
    const recorder = recordingFetch((_url, index) =>
      index === 1
        ? { ok: false, status: 409, payload: { error: "휴지통에 있는 파일은 내려받을 수 없습니다.", code: "DELETED" } }
        : okCopied(`f${index}.jpg`)
    );

    const notes = await saveEachToDataFolder([{ id: "a" }, { id: "b" }, { id: "c" }], async (item) => ({ attachmentId: item.id }), {
      fetchImpl: recorder.fetchImpl,
    });

    assert.equal(recorder.urls.length, 3, "하나가 막혔다고 멈췄다");
    assert.deepEqual(notes, [
      { status: "copied", fileName: "f0.jpg" },
      { status: "failed", reason: "휴지통에 있는 파일은 내려받을 수 없습니다." },
      { status: "copied", fileName: "f2.jpg" },
    ]);
  });

  test("🔴 줄이기가 실패해도 그 건만 실패다 — 던지지 않는다", async () => {
    const recorder = recordingFetch((_url, index) => okCopied(`f${index}.jpg`));

    const notes = await saveEachToDataFolder(
      [{ id: "a" }, { id: "b" }],
      async (item) => {
        if (item.id === "a") throw new Error("사진을 줄이지 못했습니다.");
        return { attachmentId: item.id, shrunk: { label: "50pct", body: new Blob(["x"]) } };
      },
      { fetchImpl: recorder.fetchImpl }
    );

    assert.equal(notes.length, 2);
    assert.deepEqual(notes[0], { status: "failed", reason: "사진을 줄이지 못했습니다." });
    assert.equal(notes[1].status, "copied");
    // 줄이지 못한 건은 통로를 부르지도 않았다.
    assert.deepEqual(recorder.urls, ["/api/attachments/b/contact-folder?shrunk=50pct"]);
  });

  test("줄여서 꽂을 때는 **줄인 바이트**가 본문이고 이름표만 주소에 붙는다", async () => {
    const recorder = recordingFetch(() => okCopied("파형_50pct.jpg"));
    const blob = new Blob(["작아진 사진"]);

    await saveOneToDataFolder({ attachmentId: "a", shrunk: { label: "50pct", body: blob } }, recorder.fetchImpl);

    assert.deepEqual(recorder.urls, ["/api/attachments/a/contact-folder?shrunk=50pct"]);
    assert.equal(recorder.bodies[0], blob);
  });

  test("🔴 **안 고르고 안 적으면** 주소가 2026-10-05 과 한 글자도 다르지 않다", () => {
    /*
      🔴 2026-12-10 에 뒤집은 자리다. 예전 글은 「주소에 파일 이름이 없다 — 이름은 서버가
      짓는다」였고 흐름 모듈에 `fileName` 이라는 낱말 자체를 **금지**했다. 쓰는 분이
      「어떤 폴더에 저장할지 선택」과 그 창의 이름 칸을 바라면서 그 전제가 바뀌었다.

      🔴 **약해지지 않게 두 쪽을 함께 잰다**: 여기서는 「안 고르고 안 적은 길」이 예전
      주소 그대로임을, 바로 아래에서는 「고른 값이 실제로 실리는지」를 잰다. 그리고
      **이름의 줄기와 꼬리는 여전히 서버가 짓는다**(통로 쪽 route-source.test.ts 가
      shrunkFileName 을 못 박고, 확장자 되돌리기도 거기서 잰다).
    */
    assert.equal(contactFolderDataSaveUrl("a1"), "/api/attachments/a1/contact-folder");
    assert.equal(contactFolderDataSaveUrl("a1", "500KB"), "/api/attachments/a1/contact-folder?shrunk=500KB");
    // 🔴 `place` 를 **안 주거나 null** 이면 칸이 하나도 안 붙는다 — 그래야 통로가 `DATA` 다.
    assert.equal(contactFolderDataSaveUrl("a1", undefined, null), "/api/attachments/a1/contact-folder");
    // id 와 이름표는 둘 다 감싸서 넣는다.
    assert.ok(contactFolderDataSaveUrl("a/b").includes("a%2Fb"), "id 를 그대로 이었다");
  });

  test("🔴 고른 자리가 **주소에 실린다** — 맨 위도 빈 칸이 아니라 또렷한 값이다", () => {
    /*
      🔴 **2026-12-10 오후에 칸이 바뀐 자리다.** 아침까지는 `?category=` 하나였고 `공통` 을
      `COMMON` 이라는 또렷한 값으로 보냈다. 창이 탐색기 모양이 되면서 고른 값이 **자리**가
      됐고 칸 이름이 `?place=` 가 됐다 — 🔴 **지키는 규율은 한 글자도 안 바뀌었다**:
      「안 고르면 칸이 없다(= `DATA`) · 고르면 **빈 글자라도** 칸이 붙는다」.
    */
    // 🔴 맨 위(빈 배열)를 빈 칸으로 보내면 통로가 `DATA` 로 읽는다 — 이 길에서 「칸 없음」은
    //    맨 위가 아니라 `DATA` 이기 때문이다. 그래서 `place=` 가 **빈 값으로라도** 붙는다.
    assert.equal(
      contactFolderDataSaveUrl("a1", undefined, { path: [], fileName: null }),
      "/api/attachments/a1/contact-folder?place="
    );
    assert.equal(
      contactFolderDataSaveUrl("a1", undefined, { path: ["DATA"], fileName: null }),
      "/api/attachments/a1/contact-folder?place=DATA"
    );
    // 🔴 **두 겹은 `/` 로 이어 간다** — 통로가 같은 구분자로 다시 쪼갠다.
    assert.equal(
      contactFolderDataSaveUrl("a1", undefined, { path: ["DATA", "1차 측정"], fileName: null }),
      "/api/attachments/a1/contact-folder?place=DATA%2F1%EC%B0%A8+%EC%B8%A1%EC%A0%95"
    );
    // 적은 이름은 `&name=` 으로. 줄임 이름표가 있으면 **그 뒤**에 선다.
    assert.equal(
      contactFolderDataSaveUrl("a1", "50pct", { path: ["DATA"], fileName: "파형 측정.jpg" }),
      "/api/attachments/a1/contact-folder?shrunk=50pct&place=DATA&name=%ED%8C%8C%ED%98%95+%EC%B8%A1%EC%A0%95.jpg"
    );
    // 빈 글자는 「안 적었다」와 같다 — 칸을 안 붙인다.
    assert.equal(
      contactFolderDataSaveUrl("a1", undefined, { path: ["점검표"], fileName: "" }),
      "/api/attachments/a1/contact-folder?place=%EC%A0%90%EA%B2%80%ED%91%9C"
    );
    // 🔴 **반대쪽** — 옛 칸 이름이 남아 있으면 안 된다(통로는 받아 주지만 화면은 안 보낸다).
    assert.equal(
      contactFolderDataSaveUrl("a1", undefined, { path: ["DATA"], fileName: null }).includes("category="),
      false
    );
  });

  test("🔴 고른 자리가 **서버까지 간다** — 소스 글자가 아니라 실제로 나간 주소로 잰다", async () => {
    const recorder = recordingFetch(() => okCopied("점검표.xlsx"));

    await saveEachToDataFolder(
      [{ id: "a" }],
      async (item) => ({
        attachmentId: item.id,
        place: { path: ["검사 보고서"], fileName: "2026 점검표.xlsx" },
      }),
      { fetchImpl: recorder.fetchImpl }
    );

    assert.deepEqual(recorder.urls, [
      "/api/attachments/a/contact-folder?place=%EA%B2%80%EC%82%AC+%EB%B3%B4%EA%B3%A0%EC%84%9C&name=2026+%EC%A0%90%EA%B2%80%ED%91%9C.xlsx",
    ]);
    // 🔴 고른 자리를 실어도 **본문은 그대로**다 — 줄이지 않았으면 올릴 바이트가 없다.
    assert.deepEqual(recorder.bodies, [undefined]);
  });

  test("던지지 않는다 — 네트워크가 끊겨도, 응답을 못 읽어도 note 하나로 끝난다", async () => {
    const broken: DataSaveFetch = async () => {
      throw new Error("offline");
    };
    const note = await saveOneToDataFolder({ attachmentId: "a" }, broken);
    assert.equal(note.status, "failed");

    const unreadable: DataSaveFetch = async () => ({ ok: true, status: 200, json: async () => ({ hello: 1 }) });
    const second = await saveOneToDataFolder({ attachmentId: "a" }, unreadable);
    assert.equal(second.status, "failed");
    if (second.status !== "failed") throw new Error("unreachable");
    assert.ok(second.reason.length > 0);
  });
});

describe("🔴 묶지 않는다 — ZIP 과 닿는 자리가 없다", () => {
  test("흐름 모듈이 zip-store 를 가져오지 않는다", () => {
    assert.equal(flowCode.includes("zip-store"), false, "묶는 모듈을 가져왔다");
    assert.equal(/\bzip\b/i.test(flowCode), false, "묶는 흔적이 있다");
  });

  test("🔴 목록의 [연락서에 저장]은 묶지도 내려받지도 않는다", () => {
    // 🔴 2026-12-10 오후 — 재는 대상이 `saveToDataFolder` 에서 `saveToPickedFolder` 로
    //    바뀌었다(「묻지 않고 `DATA`」 갈림길이 없어지면서 앞엣것이 사라졌다). 🔴 **재는
    //    것은 한 글자도 안 바뀌었다** — 이 길이 ZIP 도 내려받기도 안 한다는 사실이다.
    const start = listSource.indexOf("async function saveToPickedFolder(");
    const save = listSource.slice(start, listSource.indexOf("const filterBar =", start));
    assert.ok(save.length > 0, "저장 함수를 못 찾았다");
    for (const forbidden of ["createStoredZip", "uniqueEntryNames", "saveBlobAs", "downloadUrlOf", "document.createElement"]) {
      assert.equal(save.includes(forbidden), false, `내려받기 · 묶기 흔적: ${forbidden}`);
    }
    assert.ok(save.includes("saveEachToDataFolder("), "한 건씩 보내는 길을 안 쓴다");
  });

  test("🔴 줄여받기 창의 [DATA에 저장]도 묶지 않는다", () => {
    const start = dialogSource.indexOf("async function saveToDataFolder(");
    const save = dialogSource.slice(start, dialogSource.indexOf("return (", start));
    assert.ok(save.length > 0, "저장 함수를 못 찾았다");
    for (const forbidden of ["createStoredZip", "uniqueEntryNames", "saveBlobAs"]) {
      assert.equal(save.includes(forbidden), false, `묶기 · 내려받기 흔적: ${forbidden}`);
    }
    assert.ok(save.includes("saveEachToDataFolder("), "한 건씩 보내는 길을 안 쓴다");
    // 🔴 줄이는 쪽은 여전히 브라우저다 — 원본을 서버에서 줄이지 않는다.
    assert.ok(save.includes("shrinkImageBlob("), "브라우저가 줄이지 않는다");
  });

  test("🔴 **내려받기를 바꾸지 않았다** — 여럿이면 여전히 ZIP 하나다", () => {
    const start = listSource.indexOf("async function downloadSelected(");
    const download = listSource.slice(start, listSource.indexOf("async function saveToDataFolder(", start));
    assert.ok(download.includes("createStoredZip(entries)"), "묶어서 받기가 사라졌다");
    assert.ok(download.includes("첨부파일_"), "묶음 이름이 달라졌다");
    // 줄여받기 쪽도 그대로다.
    assert.ok(dialogSource.includes("saveBlobAs(createStoredZip(entries), `줄인사진_${entries.length}건.zip`);"));
  });
});

describe("단추가 서는 자리", () => {
  test("🔴 기능이 꺼져 있으면 단추가 **아예 없다** — 목록 · 묶음 조작 · 줄여받기 창 모두", () => {
    // 그리는 자리가 네 곳이고(표 · 카드 · 격자 · 묶음 조작) 전부 같은 깃발에 묶여 있다.
    assert.equal(
      listSource.match(/\{contactFolderEnabled && \(/g)?.length,
      4,
      "깃발에 안 묶인 자리가 있다(표 · 카드 · 격자 · 묶음 조작)"
    );
    assert.ok(dialogSource.includes("{contactFolderEnabled && ("), "줄여받기 창의 단추가 깃발에 안 묶였다");
    // 기본값은 **꺼짐**이다 — 깃발을 안 넘기면 안 보인다.
    assert.ok(listSource.includes("contactFolderEnabled = false,"), "기본값이 켜짐이다");
    assert.ok(dialogSource.includes("contactFolderEnabled = false,"), "기본값이 켜짐이다");
  });

  test("🔴 Windows 가 아니어도 보인다 — 도우미와 무관하다", () => {
    // 공유폴더 줄의 [열기]는 도우미(dss-folder://)를 쓰지만 이 단추는 서버가 꽂는다.
    for (const forbidden of ["dss-folder", "isWindows", "navigator.userAgent"]) {
      assert.equal(listSource.includes(forbidden), false, `도우미에 묶였다: ${forbidden}`);
      assert.equal(dialogSource.includes(forbidden), false, `도우미에 묶였다: ${forbidden}`);
    }
  });

  test("🔴 인쇄에 찍히지 않는다", () => {
    assert.ok(listSource.includes('className={`print:hidden ${className}`}'), "줄의 단추가 인쇄에 찍힌다");
    const bulk = listSource.slice(listSource.indexOf("{contactFolderEnabled && ("));
    assert.ok(bulk.slice(0, 900).includes("print:hidden"), "묶음 조작의 단추가 인쇄에 찍힌다");
  });

  test("🔴 **결과 문장**은 화면에 남는 알림이다 — 저장 팝업에 싣지 않는다", () => {
    /*
      🔴 2026-12-10 에 뒤집은 자리다. 예전 글은 「저장 팝업이 이 길에 **아예 없다**」였고
      `showSavePopup` 이라는 낱말을 금지했다. 쓰는 분이 「최종적으로 [저장]을 누르면
      팝업들이 닫히고 [저장 되었습니다.] 팝업이 뜨도록」을 바라면서 그 전제가 바뀌었다.

      🔴 **약해진 것이 아니다.** 저장 팝업에 가는 것은 **한 줄짜리 성공 알림**뿐이고,
      읽어야 하는 것(어느 파일이 어디에 들어갔나 · 못 들어간 건 · 자리가 밀렸다)은
      여전히 화면에 남는 알림이 말한다. 그 갈림은 바로 아래 ⑦ 블록이 값으로 잰다.
    */
    // 🔴 2026-12-10 오후 — 목록 쪽이 모으는 함수가 `contactFolderDataSaveNotice` 에서
    //    `contactFolderPickedSaveNotice` 로 바뀌었다(고른 자리를 말해야 하기 때문이다).
    //    🔵 줄여받기 창의 [DATA에 저장]은 **그대로** 앞엣것을 쓴다 — 그 길은 자리를 고르지
    //    않으므로 말할 자리 이름이 없다. 두 길을 **같은 줄에서** 센다.
    assert.ok(listSource.includes("contactFolderPickedSaveNotice(notes,"), "결과를 한 줄로 모으지 않는다");
    assert.ok(dialogSource.includes("contactFolderDataSaveNotice(notes)"), "줄여받기 창의 옛 길이 사라졌다");
    assert.ok(listSource.includes("data-contact-folder-data-save-notice"), "알림 칸이 없다");
    assert.ok(dialogSource.includes("data-contact-folder-data-save-notice"), "창에 알림 칸이 없다");
    // 🔴 저장 팝업에 실리는 것은 **그 한 줄 상수**뿐이다 — 결과 문장이 아니다.
    for (const source of [listSource, dialogSource]) {
      const calls = source.match(/showSavePopup\(\{[^}]*\}\)/g) ?? [];
      assert.equal(calls.length, 1, "저장 팝업을 부르는 자리가 하나가 아니다");
      assert.equal(
        calls[0],
        "showSavePopup({ message: CONTACT_FOLDER_SAVED_POPUP_MESSAGE, redirectTo: null })",
        "🔴 저장 팝업에 결과 문장을 실었다(0.5 초 뒤 사라진다)"
      );
    }
  });

  test("🔴 꽂은 뒤 공유폴더 구역을 **다시 읽는다** — 조각 10 이 만든 신호를 쓴다", () => {
    assert.ok(listSource.includes("onSavedToContactFolder?.();"), "목록이 다시 읽으라고 알리지 않는다");
    assert.ok(dialogSource.includes("onSavedToContactFolder?.();"), "창이 다시 읽으라고 알리지 않는다");
    // 파일 관리 화면이 그 신호를 올리기와 **같은 칸**에 꽂는다.
    assert.ok(
      filesScreen.includes("onSavedToContactFolder={() => setContactFolderReloadToken((token) => token + 1)}"),
      "신호를 공유폴더 구역으로 잇지 않았다"
    );
    assert.ok(filesScreen.includes("reloadToken={contactFolderReloadToken}"), "구역이 그 신호를 안 받는다");
  });

  test("깃발은 **서버가** 정한다 — 화면이 설정을 읽지 않는다", () => {
    assert.ok(filesPage.includes("resolveContactFolderArchiveRoot() !== null"), "서버가 깃발을 안 만든다");
    assert.ok(filesPage.includes("contactFolderEnabled={contactFolderEnabled}"), "깃발을 안 내려 준다");
    // 🔴 루트 값(.env)은 화면으로 가지 않는다 — 참/거짓 하나뿐이다.
    assert.equal(filesPage.includes("CONTACT_FOLDER_ARCHIVE_DIR"), false, "루트 설정 이름이 페이지에 있다");
    assert.equal(listSource.includes("CONTACT_FOLDER_ARCHIVE_DIR"), false, "화면이 설정을 읽는다");
  });
});

/**
 * ============================================================================
 * 🔴 [연락서에 저장] — 이름 · 차례 · 끝맺음 (2026-12-10)
 * ============================================================================
 * 쓰는 분의 말 그대로의 흐름이다:
 *
 *   [연락서에 저장] → [줄여서 내려받기](취소/다음) → [연락서 폴더에 저장](취소/저장)
 *                                                       ↓ 저장
 *                                      팝업 **둘 다** 닫히고 「저장되었습니다.」
 *
 * ⚠️ 이 저장소의 화면 시험에는 DOM 이 없다(renderToStaticMarkup 뿐이고 jsdom 이 없다) —
 * **누를 수가 없다.** 그래서 「눌렀을 때 무엇이 일어나는가」는 **그려진 결과**와 원본
 * 글자로 가른다(이웃 share-doc-folder-picker-dialog.test.tsx 가 같은 까닭으로 같은 길을
 * 쓴다). 보내는 값은 위 블록들이 **값으로** 잰다.
 * ============================================================================
 */

const noopRouter = {
  refresh: () => {},
  push: () => {},
  replace: () => {},
  back: () => {},
  forward: () => {},
  prefetch: () => {},
} as unknown as AppRouterInstance;

function attachment(overrides: Partial<RepairCaseAttachmentListItem> = {}): RepairCaseAttachmentListItem {
  return {
    id: "att-1",
    category: "INTAKE_PHOTO",
    originalFileName: "외관.jpg",
    storedPath: "2026/12/att-1.jpg",
    previewPath: "2026/12/att-1.thumb.jpg",
    mimeType: "image/jpeg",
    fileSize: 3 * 1024 * 1024,
    checksumSha256: "0".repeat(64),
    malwareScanStatus: "CLEAN",
    description: null,
    uploadedById: "user-1",
    uploadedByName: "홍길동",
    uploadedAt: "2026-12-10T01:02:03.000Z",
    ...overrides,
  };
}

/** 저장된 파일 목록을 그린다 — 공유폴더 기능의 켜짐/꺼짐을 받아서. */
function listMarkup(contactFolderEnabled: boolean): string {
  return renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: noopRouter },
      createElement(StoredAttachmentList, {
        attachments: [attachment()],
        // 🔴 2026-12-10 — 고르기 창이 **그 건의 연락서 폴더 안**을 읽어야 해서 늘었다.
        repairCaseId: "99999999-9999-4999-8999-999999999999",
        canManage: true,
        onDeleteMany: () => {},
        isBusy: false,
        contactFolderEnabled,
      })
    )
  );
}

/** 줄여받기 창을 **그 쓰임으로** 그린다. */
function dialogMarkup(purpose: ShrinkDialogPurpose): string {
  return renderToStaticMarkup(
    createElement(ShrinkDownloadDialog, {
      items: [attachment()],
      // 🔴 2026-12-10 — [다음]으로 띄우는 고르기 창이 그 건의 폴더 안을 읽는다.
      repairCaseId: "99999999-9999-4999-8999-999999999999",
      onClose: () => {},
      purpose,
      contactFolderEnabled: true,
    })
  );
}

describe("⑥ 🔴 단추 이름과 툴팁 — 그리고 **안내가 같은 이름을 가리키는가**", () => {
  test("🔴 줄마다 서는 단추가 [연락서에 저장]이다 — 옛 이름이 화면에 없다", () => {
    const html = listMarkup(true);
    // 🔵 표본: 목록이 실제로 그려졌는가(단추를 못 찾아 공짜로 통과하지 않게).
    assert.ok(html.includes("외관.jpg"), html.slice(0, 400));
    assert.ok(html.includes(">내려받기</a>"), "목록을 잘못 그렸다");

    assert.equal(CONTACT_FOLDER_SAVE_BUTTON_TEXT, "연락서에 저장");
    assert.ok(html.includes(`>${CONTACT_FOLDER_SAVE_BUTTON_TEXT}</button>`), "단추 글자가 바뀌지 않았다");
    // 🔴 **그려진 화면**에 옛 이름이 한 글자도 없다. 원본 글자로 재면 주석에 남은 낱말로
    //    통과한다 — 실제로 그런 일이 있었다(upload-folder-name.test.ts 의 뒤집힌 줄).
    assert.equal(html.includes("DATA에 저장"), false, "화면에 옛 이름이 남아 있다");
  });

  test("🔴 툴팁이 **지금 하는 일**을 말한다 — 줄마다와 묶음 조작이 서로 다르다", () => {
    const html = listMarkup(true);
    // 줄마다: 늘 한 장이라 폴더를 고를 수 있다.
    assert.ok(html.includes(CONTACT_FOLDER_SAVE_ROW_TITLE), "줄의 툴팁이 없다");
    assert.ok(CONTACT_FOLDER_SAVE_ROW_TITLE.includes("넣을 폴더를 고를 수 있고"), CONTACT_FOLDER_SAVE_ROW_TITLE);
    /*
      🔴 **2026-12-10 오후에 뒤집은 줄이다.** 예전 글은 「여러 장이면 DATA 폴더로」였고,
      그것은 고르기 창이 **파일 하나 전용**이라 여러 장을 고른 사람이 **뜨지 않는 창**을
      기다리지 않게 미리 말해 두는 문장이었다. 그날 창이 탐색기 모양이 되면서 여러 장도
      창을 지나므로 그 말이 **거짓**이 됐다 — 실측과 어긋난 안내는 지우지 않고 맞게 고친다.
      🔴 **옛 글이 남아 있지 않은지**를 같은 줄에서 함께 센다(아래 반대쪽).
    */
    assert.ok(html.includes(CONTACT_FOLDER_SAVE_BULK_TITLE), "묶음 조작의 툴팁이 없다");
    assert.ok(CONTACT_FOLDER_SAVE_BULK_TITLE.includes("넣을 폴더를 고를 수 있고"), CONTACT_FOLDER_SAVE_BULK_TITLE);
    assert.equal(
      CONTACT_FOLDER_SAVE_BULK_TITLE.includes("여러 장이면 DATA 폴더로"),
      false,
      "🔴 없어진 갈림길을 아직 안내가 말하고 있다"
    );
    // 🔴 옛 툴팁(「… 공유폴더 DATA 에 넣습니다」)은 목록 화면에서 사라졌다.
    assert.equal(html.includes("연락서 공유폴더 DATA 에 넣습니다"), false, "옛 툴팁이 남아 있다");
    // 🔴 누르면 창이 뜬다는 사실을 보조기기에도 알린다.
    assert.ok(html.includes('aria-haspopup="dialog"'), "창이 뜬다는 것을 안 알린다");
  });

  test("🔴 올리기 칸의 안내와 단추가 **한 상수**를 쓴다 — 둘을 같은 줄에서 센다", () => {
    const html = listMarkup(true);
    // 🔵 표본: 안내 줄을 제대로 집었는가.
    assert.ok(filesScreen.includes("<strong>시스템에만</strong> 저장됩니다"), "안내 줄을 못 찾았다");
    // 🔴 안내가 글자를 **베끼지 않고** 단추의 상수를 들여온다.
    assert.ok(
      filesScreen.includes("<strong>[{CONTACT_FOLDER_SAVE_BUTTON_TEXT}]</strong>"),
      "🔴 안내가 단추 이름을 베껴 적는다 — 이름을 바꾸는 날 없는 단추를 가리킨다"
    );
    // 🔴 그 상수가 **실제로 그려지는 단추의 글자**다(같은 줄에서 둘을 함께 센다).
    assert.ok(html.includes(`>${CONTACT_FOLDER_SAVE_BUTTON_TEXT}</button>`), "상수가 단추에 안 적힌다");
  });

  test("🔴 기능이 꺼져 있으면 그 단추가 **아예 없다**", () => {
    const html = listMarkup(false);
    assert.ok(html.includes("외관.jpg"), "목록을 잘못 그렸다");
    assert.equal(html.includes(CONTACT_FOLDER_SAVE_BUTTON_TEXT), false, "꺼졌는데 단추가 있다");
  });
});

describe("⑦ 🔴 차례 — 단추 → 줄여받기(취소/다음) → 폴더 고르기", () => {
  test("🔴 그리자마자 **아무 창도 떠 있지 않다** — 단추를 눌러야 뜬다", () => {
    const html = listMarkup(true);
    assert.ok(html.includes("외관.jpg"), "목록을 잘못 그렸다");
    assert.equal(html.includes('role="dialog"'), false, "창이 처음부터 떠 있다");
    assert.equal(html.includes("data-share-doc-folder-picker"), false, "고르기 창이 처음부터 떠 있다");
  });

  test("🔴 [연락서에 저장]으로 연 창은 [취소] / [다음] 이다", () => {
    const html = dialogMarkup("contact-folder");
    // 🔵 표본: 창이 그려졌는가 · 고를 거리가 그대로인가.
    assert.ok(html.includes(`>${SHRINK_DIALOG_CONTACT_FOLDER_HEADING}</h2>`), html.slice(0, 400));
    assert.ok(html.includes("원본의 이 비율로 줄입니다"), "고를 거리가 사라졌다");

    assert.ok(html.includes(">취소</button>"), "[취소]가 없다");
    assert.ok(html.includes(`>${SHRINK_DIALOG_NEXT_TEXT}</button>`), "[다음]이 없다");
    assert.ok(html.includes(SHRINK_DIALOG_NEXT_TITLE), "[다음]의 툴팁이 없다");
    // 🔴 내려받기로 가는 단추가 **없다** — [연락서에 저장]을 누른 사람이 바란 것이 아니다.
    assert.equal(html.includes(">줄여서 내려받기</button>"), false, "내려받기 단추가 섞였다");
    assert.equal(html.includes(">DATA에 저장</button>"), false, "옛 단추가 섞였다");
    // 🔴 창 이름도 「내려받기」가 아니다 — 안 내려받으면서 그렇게 적으면 거짓말이다.
    assert.equal(html.includes(SHRINK_DIALOG_DOWNLOAD_HEADING), false, "창 이름이 내려받기로 남아 있다");
    assert.equal(html.includes("내려받습니다"), false, "안내가 「내려받는다」고 말한다");
    // 🔴 고르기 창은 **[다음]을 누른 뒤**에 뜬다 — 지금은 없다.
    assert.equal(html.includes("data-share-doc-folder-picker"), false, "고르기 창이 처음부터 떠 있다");
  });

  test("🔵 [줄여서 받기]로 연 창은 **한 글자도 안 바뀌었다** — 두 길을 다 살린다", () => {
    const html = dialogMarkup("download");
    assert.ok(html.includes(`>${SHRINK_DIALOG_DOWNLOAD_HEADING}</h2>`), html.slice(0, 400));
    assert.ok(html.includes(">줄여서 내려받기</button>"), "내려받기 단추가 사라졌다");
    assert.ok(html.includes(">DATA에 저장</button>"), "여러 장을 줄여서 DATA 에 넣는 길이 사라졌다");
    assert.ok(html.includes("연락서 공유폴더 DATA 에 넣습니다"), "그 단추의 툴팁이 바뀌었다");
    assert.ok(html.includes("내려받는 것만</strong> 줄입니다"), "안내가 바뀌었다");
    // 🔴 이쪽에는 [다음]이 없다 — 쓰임이 섞이면 안 된다.
    assert.equal(html.includes(`>${SHRINK_DIALOG_NEXT_TEXT}</button>`), false, "[다음]이 섞였다");
  });

  test("🔴 [다음]은 **보내지 않는다** — 같은 창의 둘째 단계로 넘어갈 뿐이다", () => {
    /*
      🔴 **2026-12-10 오후에 바뀐 자리다.** 그 전에는 [다음]이 고르기 **창을 하나 더**
      띄웠다. 쓰는 분이 띄워 보고 「새 팝업이 겹쳐서 뜨는 게 아니라 폴더를 고르는 단계로
      넘어가는 느낌으로」를 바라면서 **판만 끼워 넣는** 모양이 됐다.
      🔴 **재는 것은 한 글자도 안 바뀌었다** — 여기서 꽂지 않는다 · 되돌아가면 요청이 한
      번도 안 나간다. 바뀐 것은 「무엇이 뜨는가」뿐이다.
    */
    // 넘어가는 자리와 보내는 자리가 **다른 함수**다(원본으로 잰다 — 누를 수가 없다).
    assert.ok(dialogSource.includes("onClick={() => setPicking(true)}"), "[다음]이 단계를 안 넘긴다");
    assert.ok(dialogSource.includes("<ShareDocFolderPickerPanel"), "줄여받기 창이 고르기 판을 안 끼운다");
    // 🔴 **창을 하나 더 띄우지 않는다** — 겹쳐 뜨던 그 길이 한 글자도 남아 있지 않다.
    assert.equal(dialogSource.includes("<ShareDocFolderPickerDialog"), false, "창이 겹쳐 뜬다");
    assert.ok(dialogSource.includes('variant="step"'), "단계로 선다는 표시가 없다");
    assert.ok(
      dialogSource.includes("void saveToContactFolder(place, fileName);"),
      "고른 값을 받아 보내는 자리가 없다"
    );
    // 🔴 [뒤로]는 **되돌아가기만** 한다 — 요청이 한 번도 나가지 않는다.
    assert.ok(dialogSource.includes("onCancel={() => setPicking(false)}"), "[뒤로]가 다른 일을 한다");
  });

  test("🔴 사진이 아닌 것이 섞이면 줄여받기 창을 **건너뛴다** — 그 창은 JPG·PNG 전용이다", () => {
    const flow = withoutComments(listSource);
    const start = flow.indexOf("function startContactFolderSave(");
    const body = flow.slice(start, flow.indexOf("async function saveToPickedFolder(", start));
    assert.ok(body.length > 0, "시작 함수를 못 찾았다");
    // 🔴 2026-12-10 오후 — 한 장이 아니라 **고른 것 전부**를 본다. 하나라도 사진이 아니면
    //    다 같이 원본으로 간다(사진만 골라 줄이면 사람이 「내가 고른 것이 다 갔나」를 모른다).
    assert.ok(body.includes("items.every((item) => isViewableImage(item.mimeType))"), "사진인지 안 가린다");
    assert.ok(body.includes('setShrinkPurpose("contact-folder")'), "사진이 줄여받기 창으로 안 간다");
    assert.ok(body.includes("setShrinkTargets(items)"), "🔴 고른 것 전부가 줄여받기 창으로 안 간다");
    assert.ok(body.includes("setFolderPickTargets(items)"), "사진이 아닌 것이 고르기 창으로 안 간다");
    // 목록 쪽에도 고르기 창이 **눌러야** 선다.
    assert.ok(listSource.includes("{folderPickTargets.length > 0 && ("), "고르기 창을 안 띄운다");
  });

  test("🔴 **여러 장도 창을 지난다** — 「묻지 않고 `DATA`」 갈림길이 없어졌다 (2026-12-10 오후)", () => {
    /*
      🔴 **뒤집은 시험이다.** 예전 글은 「여러 장이면 지금까지의 `DATA` 길 그대로다」였고,
      그 길은 창이 **파일 하나 전용**이라는 사실 하나에서 나온 것이었다. 쓰는 분이 같은 날
      「[공유 폴더]모양으로」와 「여러파일 … (1), (2)처럼」을 함께 바라면서 그 전제가 깨졌다.

      🔴 **약해지지 않게 두 쪽을 함께 잰다** — ① 장수로 가르는 줄이 한 글자도 남지 않았고
      ② 묻지 않고 꽂던 함수도 없어졌으며 ③ **그래도 두 길 다 창으로 간다**(바로 위 시험이
      ①②③ 의 반대쪽인 「창이 실제로 선다」를 잰다).
    */
    const flow = withoutComments(listSource);
    const start = flow.indexOf("function startContactFolderSave(");
    const body = flow.slice(start, flow.indexOf("async function saveToPickedFolder(", start));
    assert.ok(body.length > 0, "시작 함수를 못 찾았다");
    assert.equal(body.includes("items.length > 1"), false, "🔴 아직 장수로 길을 가른다");
    // 🔴 묻지 않고 꽂던 함수가 **코드에서 사라졌다**(주석의 「걷어낸 것」은 남는다).
    assert.equal(flow.includes("saveToDataFolder"), false, "🔴 묻지 않고 꽂는 길이 남아 있다");
    // 🔴 반대쪽 — **두 갈래가 둘 다 창으로 간다**(한쪽만 재면 기능이 통째로 죽어도 통과한다).
    assert.equal(body.match(/setShrinkTargets\(items\)|setFolderPickTargets\(items\)/g)?.length, 2, body);
  });
});

describe("⑧ 🔴 끝맺음 — 저장 팝업은 **온전히 성공했을 때만**", () => {
  test("🔴 무엇을 성공으로 보는가 — 빈 목록 · 실패 · **자리 밀림**은 아니다", () => {
    // 🔵 표본: 참이 되는 경우가 실제로 있는가.
    assert.equal(isContactFolderSaveFullySucceeded([{ status: "copied", fileName: "a.jpg" }]), true);
    assert.equal(
      isContactFolderSaveFullySucceeded([
        { status: "copied", fileName: "a.jpg" },
        { status: "unchanged", fileName: "b.jpg" },
      ]),
      true
    );
    // 🔴 아무 일도 안 일어났는데 「저장되었습니다」가 뜨면 제일 나쁜 거짓말이다.
    assert.equal(isContactFolderSaveFullySucceeded([]), false, "빈 목록이 성공이다");
    // 🔴 일부만 성공 — 잃어버린 장을 0.5 초짜리 팝업으로 덮으면 아무도 모른다.
    assert.equal(
      isContactFolderSaveFullySucceeded([
        { status: "copied", fileName: "a.jpg" },
        { status: "failed", reason: "공유폴더가 느립니다" },
      ]),
      false,
      "일부만 성공인데 성공이다"
    );
    for (const note of [
      { status: "no-folder" } as const,
      { status: "multiple" } as const,
      { status: "failed", reason: "x" } as const,
    ]) {
      assert.equal(isContactFolderSaveFullySucceeded([note]), false, `실패가 성공이다: ${note.status}`);
    }
    // 🔴 **넣기는 넣었지만 고른 자리가 아니다** — 탐색기에서 치워야 풀리는 읽을 거리다.
    assert.equal(
      isContactFolderSaveFullySucceeded([
        { status: "copied", fileName: "a.jpg", categoryFolderBlockedByFile: true },
      ]),
      false,
      "자리가 밀렸는데 성공이다"
    );
  });

  test("🔴 성공하면 **두 창이 다 닫히고** 저장 팝업이 뜬다 — 하나만 닫히면 더 나쁘다", () => {
    const flow = withoutComments(dialogSource);
    // ① 고르기 창은 [저장]을 누른 그 자리에서 닫힌다.
    assert.ok(
      /onSave=\{\(place, fileName\) => \{\s*setPicking\(false\);/.test(flow),
      "🔴 고르기 창이 안 닫힌다"
    );
    // ② 줄여받기 창은 **온전히 성공했을 때** 닫힌다 — 같은 가지에서 팝업이 뜬다.
    const ending = flow.slice(flow.indexOf("if (fullySucceeded) {"), flow.indexOf("const heading ="));
    assert.ok(ending.length > 0, "성공 가지를 못 찾았다");
    assert.ok(ending.includes("showSavePopup("), "🔴 성공 가지에 저장 팝업이 없다");
    assert.ok(ending.includes("onClose();"), "🔴 성공 가지가 줄여받기 창을 안 닫는다");
    // ③ 🔴 실패하면 창을 **안 닫는다** — 결과 한 줄을 읽고 다시 누를 수 있어야 한다.
    assert.ok(flow.includes("if (!fullySucceeded) {"), "실패 가지가 없다");
    assert.ok(
      flow.indexOf("setDataSaveNotice(contactFolderPickedSaveNotice(") > flow.indexOf("if (!fullySucceeded) {"),
      "🔴 결과 문장이 실패 가지 밖에 있다"
    );
  });

  test("🔴 [취소]로 닫은 길과 **섞이지 않는다** — 둘을 같은 줄에서 센다", () => {
    const flow = withoutComments(dialogSource);
    // 🔵 표본: 닫는 길이 셋이다(× · [취소] · 고르기 창의 [취소]).
    assert.equal((flow.match(/onClick=\{onClose\}/g) ?? []).length, 2, "닫는 단추가 둘이 아니다");
    assert.ok(flow.includes("onCancel={() => setPicking(false)}"), "고르기 창의 [취소]가 없다");
    // 🔴 그 세 길 어디에도 저장 팝업이 없다 — 팝업은 `fullySucceeded` 가지에만 있다.
    assert.equal((flow.match(/showSavePopup\(/g) ?? []).length, 1, "저장 팝업을 부르는 자리가 둘 이상이다");
    assert.ok(
      flow.indexOf("showSavePopup(") > flow.indexOf("if (fullySucceeded) {"),
      "🔴 저장 팝업이 성공 가지 밖에 있다"
    );
    // 목록 쪽(사진이 아닌 길)도 같다 — 성공일 때만, 아니면 화면에 남는 알림이다.
    const listFlow = withoutComments(listSource);
    assert.ok(listFlow.includes("if (isContactFolderSaveFullySucceeded(notes)) {"), "목록 쪽 갈림이 없다");
    assert.equal((listFlow.match(/showSavePopup\(/g) ?? []).length, 1, "목록 쪽 팝업이 둘 이상이다");
    assert.ok(listFlow.includes("onCancel={() => setFolderPickTargets([])}"), "목록 쪽 [취소]가 다른 일을 한다");
  });

  test("🔴 팝업에 적히는 글자는 **한 줄짜리 상수** 하나다", () => {
    assert.equal(CONTACT_FOLDER_SAVED_POPUP_MESSAGE, "저장되었습니다.");
    // 🔴 결과 문장(파일 이름 · 사유가 든 것)은 그리로 가지 않는다.
    assert.equal(CONTACT_FOLDER_SAVED_POPUP_MESSAGE.includes("폴더"), false, "팝업에 폴더 이름을 실었다");
  });
});

describe("⑨ 🔴 **「저장 중」 알림** — 도는 동안 또렷하게 (2026-12-10 오후 쓰는 분)", () => {
  /*
    쓰는 분: 「여러건을 한번에 저장할 경우 **이렇게 어정쩡한 화면이 지속**되는데, 이러지
    말고 **[저장 중] 팝업**을 띄우면 좋을 것 같아.」 그때 화면은 고르던 창이 흐려진 채 맨
    아래에 작은 글씨가 뜨고 **누를 수 없는 단추 둘이 그대로** 남아 있었다.
  */
  test("🔴 **단계마다 다른 말**을 하고, 여러 장일 때만 몇 장째인지 붙는다", () => {
    assert.equal(CONTACT_FOLDER_SAVE_BUSY_TITLE, "저장 중");
    assert.equal(
      contactFolderSaveBusyText("shrink", { current: 6, total: 13 }),
      "사진을 줄이는 중… 13장 중 6장째"
    );
    assert.equal(
      contactFolderSaveBusyText("put", { current: 6, total: 13 }),
      "연락서 폴더에 넣는 중… 13장 중 6장째"
    );
    // 🔴 **두 단계가 서로 다른 말**이다 — 13 장이면 둘 다 꽤 걸려 지금 무엇을 하는지가 알맹이다.
    assert.notEqual(
      contactFolderSaveBusyText("shrink", { current: 1, total: 2 }),
      contactFolderSaveBusyText("put", { current: 1, total: 2 })
    );
    // 🔵 한 장이면 수를 안 붙인다 — 「1장 중 1장째」는 읽을 거리만 늘린다.
    assert.equal(contactFolderSaveBusyText("put", { current: 1, total: 1 }), "연락서 폴더에 넣는 중…");
    assert.equal(contactFolderSaveBusyText("put", null), "연락서 폴더에 넣는 중…");
  });

  test("🔴 **저절로 닫히는 저장 팝업을 진행 알림으로 쓰지 않는다** — 둘을 같은 줄에서 센다", () => {
    for (const [name, source] of [
      ["StoredAttachmentList", listSource],
      ["ShrinkDownloadDialog", dialogSource],
    ] as const) {
      const body = withoutComments(source);
      // 🔵 표본: 진행 알림을 실제로 띄운다(안 띄우면 아래가 공짜로 통과한다).
      assert.ok(body.includes("<BusyPopup"), `${name}: 진행 알림을 안 띄운다`);
      assert.ok(body.includes("CONTACT_FOLDER_SAVE_BUSY_TITLE"), `${name}: 제목을 베꼈다`);
      assert.ok(body.includes("contactFolderSaveBusyText("), `${name}: 글자를 제 손으로 짓는다`);
      // 🔴 저장 팝업은 **성공 뒤 한 번**뿐이다 — 진행에 쓰면 일이 끝나기 전에 사라진다.
      assert.equal((body.match(/showSavePopup\(/g) ?? []).length, 1, `${name}: 저장 팝업이 둘 이상이다`);
    }
  });

  test("🔴 **끝나면 반드시 꺼진다** — 끄는 자리가 `finally` 안이다", () => {
    for (const [name, source, offSites] of [
      ["StoredAttachmentList", listSource, 1],
      ["ShrinkDownloadDialog", dialogSource, 2],
    ] as const) {
      const body = withoutComments(source);
      // 목록 쪽은 `dataSaveProgress` 를, 줄여받기 창은 `saveStage` 를 끈다.
      const off = name === "StoredAttachmentList" ? "setDataSaveProgress(null);" : "setSaveStage(null);";
      const places = [...body.matchAll(new RegExp(off.replace(/[()]/g, "\\$&"), "g"))].map((m) => m.index ?? -1);
      assert.equal(places.length, offSites, `${name}: 끄는 자리가 ${offSites} 가 아니다`);
      for (const at of places) {
        assert.ok(
          body.slice(Math.max(0, at - 400), at).includes("} finally {"),
          `${name}: 끄는 자리가 finally 가 아니다`
        );
      }
    }
  });

  test("🔴 도는 동안 **누를 수 없는 단추를 남겨 두지 않는다** — 멈출 수 없기 때문이다", () => {
    /*
      🔴 멈출 길이 없고, 멈춰도 **이미 들어간 장은 남는다**(이 저장소는 공유폴더의 파일을
      지우지 않는다). 흐려진 단추를 남겨 두면 사람이 누르고 기다린다 — 쓰는 분이 겪은 그
      일이다. 그래서 그 줄을 **아예 안 그린다.**
    */
    const body = withoutComments(dialogSource);
    assert.ok(
      body.includes('${saveStage === null ? "" : "hidden"}'),
      "🔴 도는 동안에도 단추 줄이 그대로 있다"
    );
    // 🔴 작은 진행 글씨도 함께 치운다 — 같은 사실이 두 곳에 적히면 하나가 옛말로 남는다.
    assert.ok(body.includes("{progress && saveStage === null && ("), "🔴 작은 진행 줄이 그대로 남아 있다");
    // 🔵 **반대쪽** — 내려받기 길에는 팝업이 안 뜨고 그 줄이 그대로 그 일을 한다.
    assert.ok(body.includes('purpose === "contact-folder"'), "쓰임을 가르지 않는다");
  });
});
