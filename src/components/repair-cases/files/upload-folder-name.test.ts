import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH } from "@/lib/domain/contact-folder-naming";

/**
 * ============================================================================
 * [파일 올리기] 의 **[폴더 이름 (선택)] 이 없어졌다** (2026-12-10) — 그 자리의 내력
 * ============================================================================
 * 🔴 **이 파일은 재던 것이 뒤집힌 파일이다.** 2026-11-18 의 `upload-file-name.test.ts` 가
 * 2026-11-26 에 이름을 바꿔 여기가 됐고, 2026-12-10 에 **그 칸 자체가 없어졌다.** 이름을
 * 또 바꾸지 않고 **같은 자리의 내력을 그대로 이어 적는다** — 이 파일을 여는 사람이 알아야
 * 하는 것은 「지금 그 칸이 없다」와 「왜 없앴나」다.
 *
 *   · ~2026-11-18  「설명 (선택)」
 *   · 2026-11-18   「파일 이름 (선택)」 — 「그 의미는 저장되는 파일의 이름을 설정하는
 *                  거고 거기에 작성되는 이름에 (1), (2) 로 번호가 붙도록 해줘.」
 *   · 2026-11-26   「폴더 이름 (선택)」 — 「파일 이름이 아니라 폴더 이름을 적는 자리로
 *                  바꿔서, 적힌 폴더 이름으로 분류 폴더 아래에 폴더를 만들고 파일은 그
 *                  안에 저장되도록 해줘. (안 적혀 있다면 그대로 분류 안에 저장되면 돼.)」
 *   · 2026-12-10   🔴 **없음** — 「파일올리기 할 때 폴더이름 칸을 없애줘.」
 *
 * ── 🔴 **왜 그 칸이 없어졌나 — 한 세트인 둘** ───────────────────────────────
 * 같은 날 **올린 파일을 공유폴더에 자동으로 복사하던 일**이 없어졌다(쓰는 분: 「[파일
 * 올리기]로 올린 파일들이 바로 공유폴더에 저장되지 않도록 해줘.」). 그 칸이 정하던 것은
 * **그 자동 복사가 어느 하위 폴더로 갈지**뿐이라, 복사가 없어지면 적어도 아무 일이 안
 * 일어난다 — **효과 없는 칸**을 화면에 두면 적은 사람이 속는다. 그래서 둘을 함께 거뒀다.
 *
 * ── 🔴 **없어진 기능과 함께 없어진 시험** ───────────────────────────────────
 * 2026-11-18 판에는 **이름 짓기 규칙**을 재는 절이 넷 있었다(번호 (1)(2)(3) · 확장자
 * 따라붙기 · 최종 이름의 길이 · 바뀐 이름 알림의 「→ 뒤」 갈아 끼우기). 🔴 **그 기능이
 * 없어져서 함께 없앴다** — 단언을 약하게 만든 것이 아니라, 재던 대상(`uploadFileNamesFor`
 * · `heicRenamesWithUploadNames` 가 든 upload-file-name.ts)이 **통째로 사라졌다.**
 *
 * 🔴 **2026-12-10 에 같은 일이 한 번 더 일어났다** — 거절형 검사자 한 벌
 * (`lib/domain/contact-folder-upload-folder-name.ts`)과 그 시험 파일이 사라졌다. 그
 * 사실을 아래 「없어진 두 한 벌」 절이 **값으로**(파일이 있는가) 못 박는다. 🔵 그 파일이
 * 재던 것 가운데 **살아 있는 코드의 울타리**(다듬기 · 경로 예산)는 버리지 않고
 * lib/domain/contact-folder-naming.test.ts 로 통째로 옮겼다.
 *
 * ── 🔴 이 파일이 가장 세게 지키는 넷 ────────────────────────────────────────
 *  · **그 칸이 없다 · 되살아나지 않았다.** 그리고 🔵 **반대쪽** — 분류 칸 · 파일 고르기 ·
 *    설명은 **그대로 있다**(함께 쓸려 나가면 올리기 자체가 망가진다).
 *  · **주소에 `folder` 가 안 실린다.** 🔵 `category` · `fileName` 은 그대로 실린다.
 *  · **파일 이름은 고른 그대로 올라간다.** 2026-11-18~11-26 사이에만 사람이 적은 이름이
 *    나갔고, 지금은 다시 `file.name` 이다.
 *  · **설명을 안 죽였다.** 2026-11-18 에 없앤 것은 **올릴 때 적는 칸 하나**뿐이었다.
 * ============================================================================
 */

const here = path.dirname(fileURLToPath(import.meta.url));

function read(...pieces: string[]): string {
  return readFileSync(path.join(here, ...pieces), "utf8").replace(/\r\n/g, "\n");
}

/** 주석을 뺀 코드 — 까닭을 적어 둔 머리말의 낱말에 셈이 걸리지 않게. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

describe("🔴 화면에 「폴더 이름 (선택)」 칸이 없다 — 그리고 나머지 칸은 그대로다", () => {
  const screen = read("FilesScreen.tsx");
  const screenCode = withoutComments(screen);
  /** 올리는 칸이 든 form — 아래 목록·뷰어 쪽 글자에 걸리지 않게 여기만 본다. */
  const form = screenCode.slice(
    screenCode.indexOf("onSubmit={handleUpload}"),
    screenCode.indexOf("</form>")
  );

  test("표본: 올리기 form 을 잘라 냈다", () => {
    assert.ok(form.length > 1000, `잘라 낸 것이 너무 짧다 — ${form.length}자`);
    assert.ok(form.includes(">분류<"), "분류 칸이 이 안에 없다");
  });

  test("🔴 그 칸이 없다 — 🔵 **같은 줄에서** 다른 칸들이 그대로 있는지도 센다", () => {
    // 🔵 **반대쪽 먼저.** 이것들이 없으면 form 을 잘못 잘라 낸 것이고, 아래 「없다」는
    //    공짜로 통과한다. 그리고 실제로 올리기에 꼭 필요한 것들이다.
    assert.ok(form.includes(">분류<"), "분류 이름표가 사라졌다");
    assert.ok(form.includes("value={category}"), "분류 칸이 state 에 안 묶였다");
    assert.ok(form.includes('type="file"'), "파일 고르는 칸이 사라졌다");
    assert.ok(form.includes("허용 형식"), "형식 안내가 사라졌다");
    assert.ok(form.includes('type="submit"'), "[올리기] 단추가 사라졌다");

    // 🔴 그리고 없어진 것 — 이름표 · state 묶음 · 안내 두 줄 · 흐린 글씨 넷 다.
    assert.equal(form.includes("폴더 이름 (선택)"), false, "🔴 이름표가 되살아났다");
    assert.equal(form.includes("value={uploadFolder}"), false, "🔴 칸이 되살아났다");
    assert.equal(form.includes("비워 두면 분류 폴더에 바로"), false, "흐린 글씨가 남았다");
    assert.equal(form.includes("분류 폴더에 바로</strong> 들어갑니다"), false, "안내 줄이 남았다");
    assert.equal(form.includes("분류 폴더 안에 그 이름의 폴더"), false, "안내 줄이 남았다");
    // state · 손잡이도 화면 어디에도 없다(form 바깥까지 본다).
    for (const gone of ["uploadFolder", "setUploadFolder"]) {
      assert.equal(screenCode.includes(gone), false, `🔴 화면이 아직 들고 있다: ${gone}`);
    }
  });

  test("🔴 글자 수 상한을 화면이 더 이상 안 쓴다 — 🔵 그 값 자체는 살아 있다", () => {
    assert.equal(
      screenCode.includes("CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH"),
      false,
      "🔴 없어진 칸의 상한을 화면이 아직 부른다"
    );
    // 🔵 **값은 안 죽였다.** 사람이 적은 폴더 한 겹은 storage 쪽(copyIntoContactFolder 의
    //    uploadFolderName)에 그대로 살아 있고, 그 경로 예산을 이 숫자가 들고 있다.
    assert.ok(CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH > 0);
  });

  test("🔴 **없어진 두 한 벌**이 저장소에 없다 — 되살아나면 여기서 걸린다", () => {
    const domain = path.join(here, "..", "..", "..", "lib", "domain");
    // 🔵 표본: 같은 폴더의 **살아 있는 이웃**이 보여야 길을 맞게 잡은 것이다.
    assert.equal(
      existsSync(path.join(domain, "contact-folder-naming.ts")),
      true,
      "domain 폴더를 잘못 가리켰다 — 아래 「없다」가 공짜로 통과한다"
    );
    for (const gone of ["contact-folder-upload-folder-name.ts", "contact-folder-upload-folder-name.test.ts"]) {
      assert.equal(
        existsSync(path.join(domain, gone)),
        false,
        `없어진 한 벌이 되살아났다: ${gone} — 2026-12-10 에 칸과 함께 거둔 것이다`
      );
    }
  });

  test("🔴 2026-11-18 의 [파일 이름 (선택)] 칸은 사라졌다 — (1)(2) 안내도 함께", () => {
    assert.ok(!form.includes("파일 이름 (선택)"), "파일 이름 칸이 그대로 있다");
    assert.ok(!form.includes("value={fileName}"), "파일 이름 state 가 칸에 묶인 채 남아 있다");
    assert.ok(!form.includes("(1) (2) 번호"), "없어진 번호 규칙을 아직 안내하고 있다");
    assert.ok(
      !screenCode.includes("한 장만 올리면 번호 없이"),
      "없어진 번호 규칙을 아직 안내하고 있다"
    );
  });

  test("🔴 올릴 때 적는 설명 칸은 (2026-11-18 에 없어진 채) 그대로 없다", () => {
    assert.ok(!form.includes("설명 (선택)"), "설명 칸이 돌아왔다");
    assert.ok(!form.includes("value={description}"), "설명 state 가 칸에 묶인 채 남아 있다");
    assert.ok(
      !form.includes("반입 당시 전면 패널 상태"),
      "설명 칸의 예시 글이 남아 있다 — 칸이 어딘가에 또 있다"
    );
  });
});

describe("🔴 파일 이름을 정하는 길이 **없어졌다** — 고른 이름 그대로 올라간다", () => {
  const screen = read("FilesScreen.tsx");
  const screenCode = withoutComments(screen);

  test("🔴 그 한 벌(upload-file-name.ts)이 저장소에 없다 — 되살아나면 여기서 걸린다", () => {
    assert.equal(
      existsSync(path.join(here, "upload-file-name.ts")),
      false,
      "없어진 모듈이 되살아났다 — 파일 이름을 정하는 기능은 2026-11-26 에 사용자가 거둔 것이다"
    );
    for (const gone of ["uploadFileNamesFor", "uploadFileNameError", "heicRenamesWithUploadNames"]) {
      assert.equal(screenCode.includes(gone), false, `화면이 없어진 것을 부른다: ${gone}`);
    }
  });

  test("🔴 통로로 가는 이름이 **고른 파일의 이름**이다", () => {
    assert.ok(
      screenCode.includes("new URLSearchParams({ category, fileName: file.name })"),
      "보내는 이름이 고른 파일의 것이 아니다"
    );
    // 🔴 보내기 고리는 파일만 넘긴다 — 이름을 따로 지어 넘기던 자리가 사라졌다.
    assert.ok(screenCode.includes("await uploadOne(file)"), "올리기 고리의 인자가 바뀌었다");
  });

  test("🔴 올린 뒤 한 장일 때의 알림도 **보낸 파일의 이름**이다 — 목록에 뜨는 그 이름", () => {
    assert.ok(
      screenCode.includes('`"${outgoing[0].name}"을(를) 올렸습니다.`'),
      "한 장일 때의 알림이 보낸 이름을 안 적는다"
    );
  });

  test("🔴 heic 바뀐 이름 알림은 **그대로 산다** — 갈아 끼우던 한 겹만 빠졌다", () => {
    assert.ok(
      screenCode.includes("heicNotice = heicConversionNotice(heicRenamed);"),
      "바뀐 이름을 사람에게 안 알린다"
    );
    assert.ok(screenCode.includes("heicRenamed = outcome.renamed"), "바뀐 이름을 안 모은다");
  });
});

describe("🔴 폴더 이름 배선이 통째로 없어졌다 — 🔵 올리기 배선은 그대로다", () => {
  const screen = read("FilesScreen.tsx");
  const screenCode = withoutComments(screen);
  /**
   * 🔴 **주석을 걷고 본다.** 통로 머리말이 「2026-12-10 에 무엇을 왜 걷어냈는가」를 적느라
   * 없어진 이름들(`checkContactFolderUploadFolderName` · `INVALID_UPLOAD_FOLDER`)을 그대로
   * 인용하고 있다 — 날것으로 세면 「아직 부른다」로 읽힌다.
   */
  const route = withoutComments(
    readFileSync(
      path.join(here, "..", "..", "..", "app", "api", "repair-cases", "[id]", "attachments", "route.ts"),
      "utf8"
    ).replace(/\r\n/g, "\n")
  );

  test("표본: 올리기 함수와 통로를 잘라 냈다", () => {
    assert.ok(screenCode.includes("async function handleUpload("), "handleUpload 를 못 찾았다");
    assert.ok(route.includes("export async function POST("), "통로를 못 읽었다");
    // 🔴 주석이 걷혔는가 — 머리말의 인용이 남아 있으면 아래 「없다」가 거짓으로 걸린다.
    assert.equal(route.includes("2026-12-10"), false, "주석이 안 걷혔다");
  });

  test("🔴 굽기 전에 폴더 이름을 보던 관문이 없다 — 🔵 **굽기 자체는 그대로다**", () => {
    const upload = screenCode.slice(screenCode.indexOf("async function handleUpload("));
    // 🔵 반대쪽 먼저 — 아이폰 사진 굽기가 사라지면 아래 「없다」는 뜻이 없다.
    assert.ok(upload.includes("convertPickedHeic(files"), "아이폰 사진 굽기가 함께 사라졌다");
    assert.ok(upload.includes("await uploadOne(file)"), "올리기 고리가 사라졌다");

    assert.equal(
      upload.includes("checkContactFolderUploadFolderName"),
      false,
      "🔴 없어진 검사자를 아직 부른다"
    );
  });

  test("🔴 화면도 통로도 그 검사자를 안 부른다 — 글귀를 지을 자리가 둘 다 없다", () => {
    assert.equal(
      screenCode.includes("contact-folder-upload-folder-name"),
      false,
      "🔴 화면이 없어진 모듈을 아직 들여온다"
    );
    // 🔵 통로를 제대로 읽고 있는가 — 이것이 없으면 아래 「없다」가 공짜다.
    assert.ok(route.includes('searchParams.get("fileName")'), "통로를 잘못 읽었다");
    assert.equal(
      route.includes("checkContactFolderUploadFolderName"),
      false,
      "🔴 통로가 없어진 검사자를 아직 부른다"
    );
    assert.equal(route.includes("INVALID_UPLOAD_FOLDER"), false, "🔴 통로에 그 실패 코드가 남았다");
  });

  test("🔴 통로로 가는 주소에 `folder` 가 없다 — 🔵 `category` · `fileName` 은 그대로", () => {
    // 🔵 반대쪽 먼저: 보내는 주소를 짓는 그 줄이 그대로 있어야 한다.
    assert.ok(
      screenCode.includes("new URLSearchParams({ category, fileName: file.name })"),
      "보내는 주소를 짓는 줄이 바뀌었다"
    );
    assert.ok(
      screenCode.includes("/api/repair-cases/${encodeURIComponent(resolved.id)}/attachments?${query.toString()}"),
      "보내는 주소가 바뀌었다"
    );

    assert.equal(screenCode.includes('query.set("folder"'), false, "🔴 폴더를 다시 싣는다");
    assert.equal(screenCode.includes("uploadFolder.trim()"), false, "🔴 없어진 칸을 아직 읽는다");
  });

  test("🔴 올린 뒤 폴더 칸을 비우는 줄도 없다 — 🔵 **고른 파일은 여전히 비운다**", () => {
    for (const gone of ['setUploadFolder("")', 'setFileName("")']) {
      assert.equal(screenCode.includes(gone), false, `없어진 칸을 비우는 줄이 남아 있다: ${gone}`);
    }
    // 🔴 **고른 파일은 꼭 비워야 한다** — 안 비우면 같은 파일이 두 번 올라간다.
    assert.ok(
      screenCode.includes("if (!fromCamera && fileInputRef.current) fileInputRef.current.value = \"\";"),
      "고른 파일을 안 비운다"
    );
  });
});

describe("🔴 올린 것이 공유폴더에 **바로 가지 않는다**는 사실을 화면이 말한다 (2026-12-10)", () => {
  const screen = read("FilesScreen.tsx");
  const screenCode = withoutComments(screen);
  const form = screenCode.slice(
    screenCode.indexOf("onSubmit={handleUpload}"),
    screenCode.indexOf("</form>")
  );

  test("🔴 올리기 칸 안에 그 한 줄이 선다 — 공유폴더 기능이 켜진 환경에서만", () => {
    assert.ok(form.includes("{contactFolderEnabled && ("), "🔴 안내 줄이 설정과 안 묶였다");
    assert.ok(form.includes("<strong>시스템에만</strong> 저장됩니다"), "올린 뒤 어디에 있는지 안 적었다");
    /*
      🔴 2026-12-10 — 단추 이름이 [DATA에 저장] → [연락서에 저장]으로 바뀌면서 이 줄을
      **더 단단하게** 뒤집었다. 예전에는 글자를 여기 적어 두고 「목록에도 그 글자가 있나」를
      따로 쟀는데, 그렇게 재면 **목록의 주석 한 줄**만으로 통과한다(실제로 그랬다 —
      이름을 바꾸고도 「DATA에 저장」이 주석에 남아 초록이었다).
      이제 둘이 **같은 상수 하나**를 쓰고, 아래 시험이 그 사실을 **값과 함께** 잰다.
    */
    assert.ok(
      form.includes("<strong>[{CONTACT_FOLDER_SAVE_BUTTON_TEXT}]</strong>"),
      "🔴 안내가 단추 글자를 **베껴 적고 있다** — 이름을 바꾸는 날 한쪽만 고쳐진다"
    );
  });

  test("🔴 가리키는 단추가 **실제로 서 있는 것**이다 — 같은 상수를 둘이 함께 쓴다", () => {
    /*
      🔴 「아직 없는 단추」를 안내하면 사람이 그것을 찾는다. 안내가 가리키는 단추는
      저장된 파일 목록의 각 줄에 지금 서 있고, 같은 설정(contactFolderEnabled)으로
      그려진다. 🔴 **글자를 원본에서 세지 않는다** — 주석에 적힌 낱말로 통과하기 때문이다.
      그려 본 결과(markup)와 상수 값으로 잰다.
    */
    const list = read("StoredAttachmentList.tsx");
    // 🔵 표본: 목록을 제대로 읽고 있는가.
    assert.ok(list.includes("파일명·설명 검색"), "목록을 잘못 읽었다");
    // ① 안내가 **그 상수를 들여온다**(글자를 베끼지 않는다).
    assert.ok(
      /import StoredAttachmentList, \{[^}]*CONTACT_FOLDER_SAVE_BUTTON_TEXT[^}]*\}/.test(screen),
      "🔴 안내가 단추 글자를 들여오지 않는다"
    );
    // ② 그 상수가 **실제로 단추에 적힌다** — 세 목록(표 · 카드 · 격자)이 같은 조각을 쓴다.
    assert.ok(
      list.includes("{CONTACT_FOLDER_SAVE_BUTTON_TEXT}\n    </button>"),
      "🔴 줄마다 서는 단추가 그 글자를 안 쓴다"
    );
    assert.ok(
      list.includes(": CONTACT_FOLDER_SAVE_BUTTON_TEXT}"),
      "🔴 묶음 조작의 단추가 그 글자를 안 쓴다"
    );
    assert.ok(
      screenCode.includes("contactFolderEnabled={contactFolderEnabled}"),
      "목록이 같은 설정을 안 받는다 — 안내와 단추가 서로 다른 때에 뜬다"
    );
  });

  test("🔴 줄마다 「공유폴더에 있는가」를 **표시하지 않는다** — 알 길이 없기 때문이다", () => {
    /*
      🔴 그 지식이 이 저장소에 없다. 「어느 공유폴더 파일이 어느 첨부의 사본인가」를 DB 에
      적지 않기로 한 결정(연락서 조각 6)이 그대로라, 아는 척하는 표시를 만들면 그것이
      거짓말이 된다. 되살아나면(= 그런 칸이 목록에 생기면) 여기서 걸린다.
    */
    const list = read("StoredAttachmentList.tsx");
    // 🔵 표본: 목록을 제대로 읽고 있는가.
    assert.ok(list.includes("파일명·설명 검색"), "목록을 잘못 읽었다");
    for (const invented of ["공유폴더에 있음", "공유폴더에 아직 없음", "inContactFolder", "contactFolderHasCopy"]) {
      assert.equal(list.includes(invented), false, `🔴 알 수 없는 것을 아는 척한다: ${invented}`);
    }
  });
});

describe("🔴 설명 기능은 **안 죽였다** — 없앤 것은 올릴 때 적는 칸 하나뿐이다", () => {
  const repoRoot = path.join(here, "..", "..", "..", "..");
  const readRepo = (relative: string) =>
    readFileSync(path.join(repoRoot, relative), "utf8").replace(/\r\n/g, "\n");

  test("통로는 지금도 `description` 을 받아 기록에 적는다", () => {
    const route = readRepo("src/app/api/repair-cases/[id]/attachments/route.ts");
    assert.ok(route.includes('searchParams.get("description")'), "통로가 설명을 안 받는다");
    assert.ok(route.includes("MAX_DESCRIPTION_LENGTH"), "설명 길이 상한이 사라졌다");
    assert.ok(/createAttachmentRecord\(\{[\s\S]*?\n\s*description,/.test(route), "기록에 안 적는다");
  });

  test("목록이 설명을 그대로 보여 주고, 설명으로 **찾기**도 그대로다", () => {
    const list = readRepo("src/components/repair-cases/files/StoredAttachmentList.tsx");
    assert.ok(list.includes("{item.description}"), "목록에서 설명이 사라졌다");
    assert.ok(list.includes("파일명·설명 검색"), "설명으로 찾는 길이 사라졌다");
  });

  test("뷰어가 설명을 그대로 보여 준다", () => {
    const viewer = readRepo("src/components/repair-cases/files/AttachmentViewer.tsx");
    assert.ok(viewer.includes("current.description"), "뷰어에서 설명이 사라졌다");
  });

  /**
   * 🔵 **「설명 수정」 창은 데모 화면(DemoFilesScreen)에만 서 있다** — 실제 저장 화면에는
   *    2026-11-18 **이전에도** 설명을 고치는 단추가 없었다(목록은 보여 주기만 한다).
   *    이 조각이 그것을 없앤 것이 아니라는 뜻이고, 그래서 재는 것도 「그대로 있는가」다.
   */
  test("「설명 수정」 창이 그대로 있다(데모 화면)", () => {
    const dialog = read("EditMetadataDialog.tsx");
    assert.ok(dialog.includes('description: { title: "설명 수정"'), "설명 수정 창이 사라졌다");
    const screen = read("FilesScreen.tsx");
    assert.ok(screen.includes('mode="description"'), "화면이 설명 수정 창을 안 세운다");
    assert.ok(screen.includes("updateDescription("), "설명 저장 길이 사라졌다");
  });
});

describe("🔴 2026-11-18 ① 없앤 안내 문구 셋 — 글자만 지웠다", () => {
  const screen = read("FilesScreen.tsx");
  const screenCode = withoutComments(screen);
  const camera = read("InAppCamera.tsx");
  const cameraCode = withoutComments(camera);

  test("🔴 앱 안 카메라의 「셔터를 누르는 만큼」 줄이 화면에서 사라졌다", () => {
    assert.ok(
      !cameraCode.includes("켜 두고 셔터를 누르는 만큼 계속 찍힙니다"),
      "안내 줄이 그대로 있다"
    );
    // 🔵 주석에는 **같은 말이 남아 있어야 한다** — 그 설계가 왜 그런지를 적은 머리말이고,
    //    이번에 바뀐 것은 화면이지 동작이 아니다. 주석까지 지우면 까닭이 사라진다.
    assert.ok(camera.includes("셔터를 누르는 만큼"), "머리말의 까닭까지 지웠다");
  });

  test("🔴 「각인·파형처럼」 줄이 사라졌다", () => {
    assert.ok(
      !screenCode.includes("각인·파형처럼 화질이 중요한 사진은"),
      "평소에 뜨던 화질 안내가 그대로 있다"
    );
    assert.ok(
      !screenCode.includes("앱 안 카메라는 미리보기 화질이라"),
      "평소에 뜨던 화질 안내가 그대로 있다"
    );
  });

  test("🔴 카메라를 **못 쓸 때**의 노란 줄은 남는다 — 그때는 그것이 유일한 길 안내다", () => {
    assert.ok(screenCode.includes("{cameraUnavailableReason && ("), "노란 줄까지 지웠다");
    assert.ok(
      screenCode.includes("폰 기본 카메라로 찍은 뒤 위의"),
      "카메라를 못 쓸 때의 대체 경로 안내가 사라졌다"
    );
  });

  test("🔴 카메라 기능 자체는 그대로다 — 켜는 단추 · 찍기 · 찍은 사진 고르기", () => {
    assert.ok(cameraCode.includes('"카메라 켜기"'), "카메라 켜는 단추가 사라졌다");
    assert.ok(cameraCode.includes("onCapture(file)"), "찍은 사진을 넘기는 길이 사라졌다");
    assert.ok(screenCode.includes("<InAppCamera"), "화면이 카메라를 안 세운다");
    assert.ok(screenCode.includes("onCapture={stagePhoto}"), "찍은 사진을 모으는 길이 사라졌다");
    assert.ok(screenCode.includes("찍은 사진 "), "찍어 둔 사진 수를 안 보여 준다");
  });
});
