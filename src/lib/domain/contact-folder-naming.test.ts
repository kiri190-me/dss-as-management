import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  CONTACT_FOLDER_ARCHIVE_ROOT_NAME_LENGTH,
  CONTACT_FOLDER_CATEGORY_MAX_NAME_LENGTH,
  CONTACT_FOLDER_FILE_MAX_NAME_LENGTH,
  CONTACT_FOLDER_FILE_MAX_NAME_LENGTH_IN_UPLOAD_FOLDER,
  CONTACT_FOLDER_MAX_NAME_LENGTH,
  CONTACT_FOLDER_MAX_PATH_LENGTH,
  CONTACT_FOLDER_MAX_SYMPTOM_LENGTH,
  CONTACT_FOLDER_PATH_BUDGET_FOR_FILE_NAME,
  CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH,
  contactFolderCopyFileName,
  contactFolderFileMaxNameLengthAtDepth,
  contactFolderName,
  contactFolderUploadFolderName,
  matchesContactFolder,
  pickContactFolder,
  type ContactFolderNamingInput,
} from "./contact-folder-naming";

/*
 * 고객사 · 모델 · S/N 은 가짜다(저장소가 공개다). 디스크를 보지 않는 순수 시험이다.
 *
 * 🔴 `\u` 이스케이프를 쓰지 않는다 — 이 저장소의 도구를 거치면 한 겹이 조용히
 * 삼켜져 진짜 제어문자가 파일에 박힌 적이 있다. 보이지 않는 글자는 전부
 * String.fromCodePoint 로 만든다.
 */
const FULLWIDTH_SPACE = String.fromCodePoint(0x3000);
const NUL = String.fromCodePoint(0x0000);

const CASE: ContactFolderNamingInput = {
  intakeNumber: "D260908",
  customerName: "INVENIA",
  modelName: "T2RCONT-AD2",
  lotNumber: "WN3947",
  serialNumber: "1802034",
  reportedSymptom: "점검요청",
};

const NAME = "D260908 INVENIA T2RCONT-AD2 WN3947 1802034 점검요청";

const FORBIDDEN = ["\\", "/", ":", "*", "?", '"', "<", ">", "|"];

function assertCleanName(name: string): void {
  for (const forbidden of FORBIDDEN) {
    assert.ok(!name.includes(forbidden), `${forbidden} 가 남아 있다: ${name}`);
  }
  assert.ok(!/[\p{Cc}\p{Cf}]/u.test(name), `제어문자가 남았다: ${JSON.stringify(name)}`);
  assert.ok(name.length <= CONTACT_FOLDER_MAX_NAME_LENGTH, `이름이 길다(${name.length}): ${name}`);
  assert.equal(name, name.normalize("NFC"));
  assert.equal(name.trim(), name);
}

test("폴더 이름 — 인수번호 고객사 모델명 L/N S/N 신고증상 을 공백으로 잇는다", () => {
  assert.equal(contactFolderName(CASE), NAME);
  assertCleanName(contactFolderName(CASE));
  // 인수번호가 비면 이름을 만들 수 없다.
  assert.throws(() => contactFolderName({ ...CASE, intakeNumber: "   " }));
  assert.throws(() => contactFolderName({ ...CASE, intakeNumber: "" }));
});

test("🔴 빈 조각은 뺀다 — L/N 없음 · S/N 없음 · 둘 다 없음, 화면의 `-` 도 안 들어간다", () => {
  assert.equal(
    contactFolderName({ ...CASE, lotNumber: null }),
    "D260908 INVENIA T2RCONT-AD2 1802034 점검요청"
  );
  assert.equal(
    contactFolderName({ ...CASE, serialNumber: undefined }),
    "D260908 INVENIA T2RCONT-AD2 WN3947 점검요청"
  );
  assert.equal(
    contactFolderName({ ...CASE, lotNumber: "", serialNumber: "   " }),
    "D260908 INVENIA T2RCONT-AD2 점검요청"
  );

  // 🔴 db/mappers/repair-case.ts 가 화면에 내보내는 `-` 자리표시가 흘러들어와도 빠진다.
  const withPlaceholders = contactFolderName({ ...CASE, lotNumber: "-", serialNumber: "-" });
  assert.equal(withPlaceholders, "D260908 INVENIA T2RCONT-AD2 점검요청");
  assert.ok(!withPlaceholders.includes(" - "), withPlaceholders);

  // 조각이 모두 비면 인수번호만 남는다.
  assert.equal(
    contactFolderName({
      intakeNumber: "D260908",
      customerName: null,
      modelName: null,
      lotNumber: null,
      serialNumber: null,
      reportedSymptom: null,
    }),
    "D260908"
  );
});

test("신고증상 — 자유 입력 4000 자가 와도 제 상한까지만 쓴다", () => {
  const name = contactFolderName({ ...CASE, reportedSymptom: "증".repeat(4000) });

  assertCleanName(name);
  assert.equal(name, `D260908 INVENIA T2RCONT-AD2 WN3947 1802034 ${"증".repeat(CONTACT_FOLDER_MAX_SYMPTOM_LENGTH)}`);
  // 다른 조각은 하나도 줄지 않았다 — 신고증상이 먼저 잘려 전체 상한에 닿지 않았다.
  assert.ok(name.includes(" INVENIA T2RCONT-AD2 WN3947 1802034 "), name);
});

test("신고증상 — 줄바꿈 · 탭 · 일본어 · 금지 글자 · 빈 값", () => {
  // 실제로 흔한 모양: 「출력 저하/노이즈」의 슬래시는 폴더 이름에 쓸 수 없는 글자다.
  assert.equal(
    contactFolderName({ ...CASE, reportedSymptom: "출력 저하/노이즈" }),
    "D260908 INVENIA T2RCONT-AD2 WN3947 1802034 출력 저하 노이즈"
  );
  // 줄바꿈 · 탭은 제어문자라 공백이 되고, 연속 공백은 한 칸으로 접힌다.
  assert.equal(
    contactFolderName({ ...CASE, reportedSymptom: "출력 저하\r\n\t노이즈" }),
    "D260908 INVENIA T2RCONT-AD2 WN3947 1802034 출력 저하 노이즈"
  );
  // 일본어(연락서는 교산에서 온다).
  assert.equal(
    contactFolderName({ ...CASE, reportedSymptom: "出力低下・ノイズ" }),
    "D260908 INVENIA T2RCONT-AD2 WN3947 1802034 出力低下・ノイズ"
  );
  // 빈 값이면 그 조각만 빠진다.
  assert.equal(
    contactFolderName({ ...CASE, reportedSymptom: "" }),
    "D260908 INVENIA T2RCONT-AD2 WN3947 1802034"
  );
  assert.equal(
    contactFolderName({ ...CASE, reportedSymptom: `${FULLWIDTH_SPACE} \t ` }),
    "D260908 INVENIA T2RCONT-AD2 WN3947 1802034"
  );

  for (const symptom of ["출력 저하/노이즈", "出力低下・ノイズ", "증".repeat(4000), `a${NUL}b`]) {
    assertCleanName(contactFolderName({ ...CASE, reportedSymptom: symptom }));
  }
});

test("결과 이름에 금지 글자가 하나도 없다 — 모든 조각에 섞어 넣어도", () => {
  const name = contactFolderName({
    intakeNumber: "D260908",
    customerName: '가나/상사:본사*"<>|?\\',
    modelName: `MODEL${NUL}X1`,
    lotNumber: "..",
    serialNumber: "S456...",
    reportedSymptom: "출력 저하/노이즈",
  });

  assert.equal(name, "D260908 가나 상사 본사 MODEL X1 S456 출력 저하 노이즈");
  assertCleanName(name);
});

test("🔴 길이 상한 — 가장 긴 조각부터 줄고 인수번호는 안 잘린다", () => {
  const long: ContactFolderNamingInput = {
    intakeNumber: "D260908",
    // 모두 한글 — UTF-8 바이트로 가장 무거운 경우.
    customerName: "가".repeat(200),
    modelName: "모".repeat(150),
    lotNumber: "L123",
    serialNumber: "시".repeat(100),
    reportedSymptom: "증".repeat(4000),
  };

  const name = contactFolderName(long);

  assert.equal(name.length, CONTACT_FOLDER_MAX_NAME_LENGTH);
  // 🔴 인수번호는 한 글자도 잘리지 않는다 — 다음에 이 폴더를 찾는 열쇠다.
  assert.ok(name.startsWith("D260908 "), name);
  // 짧은 조각은 살아남는다 — 가장 긴 조각부터 줄이기 때문이다.
  assert.ok(name.includes(" L123 "), name);
  assertCleanName(name);

  // NAS(Linux) 한도 — 이 이름으로 만든 폴더 안에 같은 이름의 파일을 둬도 255 바이트 안.
  assert.ok(Buffer.byteLength(`${name} (99).xlsx`) <= 255, String(Buffer.byteLength(`${name} (99).xlsx`)));

  // 자른 자리에 공백 · 점이 남지 않는다.
  const cut = contactFolderName({
    ...CASE,
    reportedSymptom: undefined,
    customerName: `${"가".repeat(40)}. ${"나".repeat(40)}`,
  });
  assert.equal(cut.trim(), cut);
  assert.ok(!/[.\s]\s/.test(cut), cut);
  assertCleanName(cut);

  // 인수번호가 비정상적으로 길어도 인수번호는 자르지 않는다(조각만 모두 빠진다).
  const longNumber = `D${"9".repeat(80)}`;
  assert.equal(contactFolderName({ ...CASE, intakeNumber: longNumber }), longNumber);
});

test("폴더 대조 — 인수번호로 시작하고 바로 뒤가 공백", () => {
  assert.equal(matchesContactFolder(NAME, "D260908"), true);
  // 이름이 인수번호 그 자체인 폴더도 맞다.
  assert.equal(matchesContactFolder("D260908", "D260908"), true);

  // 🔴 번호가 이어지는 다른 수리 건은 맞지 않는다 — 걸리면 남의 건에 이번 자료를 넣는다.
  assert.equal(matchesContactFolder("D2609081 다른상사 점검", "D260908"), false);
  assert.equal(matchesContactFolder("D260908X 다른상사 점검", "D260908"), false);
  assert.equal(matchesContactFolder("D260909 다른상사 점검", "D260908"), false);
  // 가운데에 있는 번호는 맞지 않는다(접두어만 본다).
  assert.equal(matchesContactFolder("백업 D260908 INVENIA", "D260908"), false);
  // 번호가 비면 어느 폴더와도 맞지 않는다.
  assert.equal(matchesContactFolder(NAME, "   "), false);
  assert.equal(matchesContactFolder(NAME, ""), false);
});

test("🔴 폴더 대조 — 대소문자를 접는다(리눅스에서 d260908 은 다른 이름이다)", () => {
  assert.equal(matchesContactFolder("d260908 INVENIA 점검요청", "D260908"), true);
  assert.equal(matchesContactFolder("D260908 INVENIA 점검요청", "d260908"), true);
  assert.equal(matchesContactFolder("d260908", "D260908"), true);
  // 접어도 경계는 그대로 본다.
  assert.equal(matchesContactFolder("d2609081 다른상사", "D260908"), false);
});

test("폴더 대조 — 사람이 적은 공백 두 칸 · 전각 공백 · 탭 · 풀어쓴(NFD) 한글", () => {
  assert.equal(matchesContactFolder("D260908  INVENIA  점검요청", "D260908"), true);
  assert.equal(matchesContactFolder(`D260908${FULLWIDTH_SPACE}INVENIA 점검요청`, "D260908"), true);
  assert.equal(matchesContactFolder("D260908\tINVENIA 점검요청", "D260908"), true);
  // 이름 뒤가 전각 공백 · 탭뿐이어도 걸린다(정규화가 접는다).
  assert.equal(matchesContactFolder(`D260908${FULLWIDTH_SPACE}`, "D260908"), true);
  assert.equal(matchesContactFolder("D260908\t", "D260908"), true);
  assert.equal(matchesContactFolder(" D260908 INVENIA ", "D260908"), true);
  // 풀어쓴 한글로 적힌 이름.
  assert.equal(matchesContactFolder(NAME.normalize("NFD"), "D260908"), true);
});

test("찾기 판정 — 하나면 found, 여럿이면 multiple, 없으면 not-found", () => {
  const names = [
    "D260907 다른상사 점검",
    NAME,
    "D2609081 번호가 이어지는 남의 폴더",
    "메모",
  ];

  assert.deepEqual(pickContactFolder("D260908", names), { status: "found", folderName: NAME });
  assert.deepEqual(pickContactFolder("D260907", names), {
    status: "found",
    folderName: "D260907 다른상사 점검",
  });
  assert.deepEqual(pickContactFolder("D260999", names), { status: "not-found" });
  assert.deepEqual(pickContactFolder("D260908", []), { status: "not-found" });
  // 번호가 비면 아무것도 고르지 않는다.
  assert.deepEqual(pickContactFolder("  ", names), { status: "not-found" });

  // 🔴 여럿이면 앱이 고르지 않는다 — 사람이 폴더를 둘 만들어 두었다는 뜻이다.
  const twice = ["D260908 나중에 만든 폴더", NAME];
  const picked = pickContactFolder("D260908", twice);
  assert.equal(picked.status, "multiple");
  if (picked.status !== "multiple") throw new Error("unreachable");
  assert.deepEqual(picked.folderNames.slice().sort(), twice.slice().sort());
});

test("🔴 찾기 판정이 돌려주는 이름은 디스크의 실제 이름이다 — 다듬은 이름이 아니다", () => {
  // 사람이 적은 이름: 풀어쓴(NFD) 한글 + 공백 두 칸. 이 글자 그대로 돌아와야
  // 경로를 이을 수 있다 — 다듬은 이름으로 이으면 없는 폴더가 된다.
  const human = "d260908  INVENIA  점검요청".normalize("NFD");
  const picked = pickContactFolder("D260908", [human]);

  assert.deepEqual(picked, { status: "found", folderName: human });
  if (picked.status !== "found") throw new Error("unreachable");
  assert.equal(picked.folderName, human);
  assert.notEqual(picked.folderName, NAME);
});

/*
 * ────────────────────────────────────────────────────────────────────────────
 * 🔴 가르는 기준은 **인수번호 하나뿐**이다 (조각 8 — S/N 훑기를 걷어낸 뒤)
 * ────────────────────────────────────────────────────────────────────────────
 * 조각 5 는 만들기 직전에 그 건의 S/N 을 품은 폴더를 훑어, 걸리면 만들지 않았다.
 * 2026-10-05 사용자 결정으로 걷어냈다 — 같은 장비가 다시 수리를 오면 S/N · 모델 · L/N 이
 * 같은 폴더가 이미 있는 것이 정상이고, 그때 **새 인수번호로 새 폴더가 생겨야** 한다.
 * 아래 둘이 그 결정을 값으로 못 박는다.
 */

test("🔴 S/N · 모델 · L/N 이 다 같아도 인수번호가 다르면 못 찾는다 — 새로 만들어야 할 건이다", () => {
  // 같은 장비의 지난번 수리 건. 이름의 나머지 조각이 전부 같다.
  const lastTime = "D250101 INVENIA T2RCONT-AD2 WN3947 1802034 점검요청";
  // 사람이 인수번호 없이 만들어 둔 폴더도 마찬가지로 **이 건의 폴더가 아니다.**
  const noNumber = "INVENIA T2RCONT-AD2 WN3947 1802034 점검요청";

  assert.deepEqual(pickContactFolder("D260908", [lastTime, noNumber]), { status: "not-found" });
  assert.equal(matchesContactFolder(lastTime, "D260908"), false);
  assert.equal(matchesContactFolder(noNumber, "D260908"), false);
});

test("🔴 이름의 나머지가 다 달라도 인수번호가 같으면 그 폴더다 — 열쇠는 번호뿐이다", () => {
  const human = "D260908 전혀 다른 고객사 다른모델 메모";

  assert.deepEqual(pickContactFolder("D260908", [human]), { status: "found", folderName: human });
});

/*
 * ============================================================================
 * 🔴 **아래 두 절은 2026-12-10 에 이사 온 것**이다
 * ============================================================================
 * 원래 자리는 `contact-folder-upload-folder-name.test.ts` 였고, 그 파일은 같은 날
 * **재던 대상과 함께 없어졌다** — [파일 올리기]의 「폴더 이름 (선택)」 칸과 그 칸을 막던
 * 거절형 검사자(`checkContactFolderUploadFolderName`)다. 쓰는 분이 공유폴더 자동 사본을
 * 거두면서 그 칸도 함께 없앴다(api/repair-cases/[id]/attachments/route.ts 머리말 6절).
 *
 * 🔴 **그런데 여기 두 절이 재는 것은 살아 있다.** `contactFolderUploadFolderName` 과
 * 그 길이 예산은 storage 쪽(copyIntoContactFolder 의 `uploadFolderName`)이 그대로 쓰고,
 * 그 길은 지금도 세 통로가 부른다. 🔴 **없어진 칸과 함께 지웠으면 살아 있는 코드의 울타리가
 * 조용히 사라졌을 것**이다 — 그래서 단언을 한 줄도 약하게 하지 않고 통째로 옮겼다.
 *
 * 🔴 **빠진 것은 거절형 쪽뿐**이다(경로 글자 · 감추는 이름 · 길이 · 다듬으면 빈 글자를
 * **까닭 글귀로 돌려주던** 다섯 시험). 그 함수가 저장소에 없다. 다만 **같은 울타리가
 * 치환형으로 한 겹 더 서 있고**, 아래 「거절 두 겹이 다 빠져도」 절이 바로 그것을 잰다 —
 * 상한을 넘으면 자르고, 감추는 이름이면 폴더를 아예 짓지 않는다.
 * ============================================================================
 */

describe("🔴 적은 폴더 이름의 다듬기 — 거절 두 겹이 다 빠져도 디스크가 지켜진다", () => {
  test("🔵 안 적으면 폴더 이름이 없다 — 분류 폴더에 바로(2026-11-26 전과 같다)", () => {
    for (const blank of ["", " ", "   ", "\t", FULLWIDTH_SPACE, null, undefined]) {
      assert.equal(
        contactFolderUploadFolderName(blank),
        null,
        `「${JSON.stringify(blank)}」로 폴더를 만들려 든다`
      );
    }
  });

  test("🔵 가운데 **보통 공백**은 막지 않는다 — 「1차 측정」은 멀쩡한 폴더 이름이다", () => {
    assert.equal(contactFolderUploadFolderName("1차 측정"), "1차 측정");
  });

  test("🔵 앞뒤 공백은 걷는다 — 적다가 남긴 공백이 폴더 이름에 박히지 않는다", () => {
    assert.equal(contactFolderUploadFolderName("  1차 측정  "), "1차 측정");
  });

  test("경로를 깨지 않는 금지 글자는 공백이 된다 — 막지 않고 다듬는다", () => {
    assert.equal(contactFolderUploadFolderName("2026:11 점검"), "2026 11 점검");
    assert.equal(contactFolderUploadFolderName("1차*측정?"), "1차 측정");
  });

  test("끝의 점은 걷힌다 — 윈도우가 받지 않는 이름이다", () => {
    assert.equal(contactFolderUploadFolderName("1차 측정."), "1차 측정");
    assert.equal(contactFolderUploadFolderName("1차 측정 . "), "1차 측정");
  });

  test("🔴 마지막 자리는 **자른다 · 던지지 않는다** — 거절 두 겹이 다 빠져도 예산이 지켜진다", () => {
    const tooLong = "가".repeat(CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH + 10);
    const made = contactFolderUploadFolderName(tooLong);
    assert.equal(made?.length, CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH, "상한을 넘는 폴더가 선다");
  });

  test("🔴 **감추는 이름은 폴더로도 안 짓는다** — 거절 한 겹이 빠져도 숨은 폴더가 안 선다", () => {
    for (const hidden of [".측정", "~$측정", "Thumbs.db", "desktop.ini"]) {
      assert.equal(
        contactFolderUploadFolderName(hidden),
        null,
        `「${hidden}」로 폴더를 짓는다 — 만들어도 목록에 안 뜬다`
      );
    }
  });

  test("한글은 모아쓴(NFC) 모양으로 나온다 — 디스크에 두 모양이 섞이지 않게", () => {
    const decomposed = "측정".normalize("NFD");
    assert.notEqual(decomposed, "측정", "표본: NFD 로 안 풀렸다");
    assert.equal(contactFolderUploadFolderName(decomposed), "측정");
  });
});

describe("🔴 경로 예산 — 한 겹이 늘면 파일 이름 상한이 내려간다", () => {
  test("🔴 폴더를 적었을 때의 가장 긴 경로가 엑셀의 218 자 안이다", () => {
    // 루트(49) + `\` + 폴더 이름(72) + `\` + 분류 폴더(10) + `\` + **적은 폴더(20)** +
    // `\` + 파일 이름(63). 🔴 넷을 **동시에** 가정한 최악이다(조각 11 과 같은 보수성).
    const worst =
      49 +
      1 +
      CONTACT_FOLDER_MAX_NAME_LENGTH +
      1 +
      CONTACT_FOLDER_CATEGORY_MAX_NAME_LENGTH +
      1 +
      CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH +
      1 +
      CONTACT_FOLDER_FILE_MAX_NAME_LENGTH_IN_UPLOAD_FOLDER;

    assert.equal(worst, 218, "계산이 달라졌다 — 상한을 다시 뽑고 주석의 근거를 고칠 것");
    assert.ok(worst <= 218, `엑셀이 열지 못하는 길이다: ${worst} 자`);
    assert.ok(worst <= 260, `탐색기 한도를 넘는다: ${worst} 자`);
    // 🔴 한 겹이 늘어난 만큼 **정확히** 내려갔다 — 폴더 이름 + 구분자 하나.
    assert.equal(
      CONTACT_FOLDER_FILE_MAX_NAME_LENGTH - CONTACT_FOLDER_FILE_MAX_NAME_LENGTH_IN_UPLOAD_FOLDER,
      CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH + 1
    );
    assert.equal(CONTACT_FOLDER_FILE_MAX_NAME_LENGTH_IN_UPLOAD_FOLDER, 63);
  });

  test("🔴 폴더를 **안 적으면** 파일 이름 상한이 한 글자도 안 달라진다", () => {
    // 2026-11-26 전의 모든 부르는 쪽이 이 길이다 — 인자를 안 준다.
    const long = `${"가".repeat(200)}.jpg`;
    const before = contactFolderCopyFileName(long);
    assert.ok(before !== null);
    assert.equal(before.length, CONTACT_FOLDER_FILE_MAX_NAME_LENGTH - " (999)".length);
  });

  test("🔴 폴더를 적으면 줄기가 그만큼 더 잘린다 — 확장자는 그대로다", () => {
    const long = `${"가".repeat(200)}.jpg`;
    const inFolder = contactFolderCopyFileName(long, CONTACT_FOLDER_FILE_MAX_NAME_LENGTH_IN_UPLOAD_FOLDER);
    assert.ok(inFolder !== null);
    assert.equal(inFolder.length, CONTACT_FOLDER_FILE_MAX_NAME_LENGTH_IN_UPLOAD_FOLDER - " (999)".length);
    assert.ok(inFolder.endsWith(".jpg"), `확장자가 잘렸다: ${inFolder}`);
  });

  test("🔵 짧은 이름은 **둘 다에서 한 글자도 안 달라진다** — 늘 자르는 것이 아니다", () => {
    for (const name of ["IMG_2847.jpg", "점검표.xlsx", "파형.csv"]) {
      assert.equal(contactFolderCopyFileName(name), name);
      assert.equal(
        contactFolderCopyFileName(name, CONTACT_FOLDER_FILE_MAX_NAME_LENGTH_IN_UPLOAD_FOLDER),
        name
      );
    }
  });
});

describe("🔴 **경로 예산을 다시 역산한다** — 탐색기형 고르기 창 (2026-12-10)", () => {
  /*
    위 두 상한(84 · 63)은 **첫 겹이 분류 폴더**라는 전제에서 나왔다 — 그 이름은 이름표 표에서
    오므로 10 자 아래로 묶여 있다. 탐색기형 창이 생기면서 **두 겹 다 사람이 만든 폴더**일 수
    있게 됐고(상한 20 자), 그래서 숫자를 처음부터 다시 뽑았다.

      고정 자리 = 루트(49) + `\`(1) + 연락서 폴더 이름(최대 72) + `\`(1) = 123
      엑셀이 여는 전체 경로 한도 218 에서 빼면 겹 0 에 **95** 가 남고,
      겹이 하나 늘 때마다 폴더 이름 20 + 구분자 1 = **21** 씩 줄어든다.

    🔴 **숫자를 베끼지 않고 한도와 두 상한에서 뽑는지**를 여기서 못 박는다 — 루트가 깊어지는
    날(또는 폴더 이름 상한이 바뀌는 날) 값이 **따라 움직여야** 한다.
  */
  test("겹 0 · 1 · 2 가 95 · 74 · 53 이다", () => {
    assert.equal(contactFolderFileMaxNameLengthAtDepth(0), 95);
    assert.equal(contactFolderFileMaxNameLengthAtDepth(1), 74);
    assert.equal(contactFolderFileMaxNameLengthAtDepth(2), 53);
  });

  test("🔴 그 숫자가 **한도와 상한에서 나온다** — 글에 적힌 값을 베낀 것이 아니다", () => {
    assert.equal(CONTACT_FOLDER_MAX_PATH_LENGTH, 218);
    assert.equal(CONTACT_FOLDER_ARCHIVE_ROOT_NAME_LENGTH, 49);
    // 고정 자리 = 루트 + `\` + 폴더 이름 + `\`
    const fixed = CONTACT_FOLDER_ARCHIVE_ROOT_NAME_LENGTH + 1 + CONTACT_FOLDER_MAX_NAME_LENGTH + 1;
    assert.equal(CONTACT_FOLDER_PATH_BUDGET_FOR_FILE_NAME, CONTACT_FOLDER_MAX_PATH_LENGTH - fixed);
    for (const depth of [0, 1, 2, 3]) {
      assert.equal(
        contactFolderFileMaxNameLengthAtDepth(depth),
        CONTACT_FOLDER_PATH_BUDGET_FOR_FILE_NAME - depth * (CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH + 1),
        `겹 ${depth}`
      );
    }
  });

  test("🔵 **같은 식이 옛 두 숫자도 낸다** — 식을 바꾼 것이 아니라 첫 겹의 상한이 달라졌다", () => {
    // 첫 겹을 분류 폴더(10 자)로 두면 95 − 11 = 84 이고, 거기에 20 자 한 겹을 더하면 63 이다.
    assert.equal(
      CONTACT_FOLDER_PATH_BUDGET_FOR_FILE_NAME - (CONTACT_FOLDER_CATEGORY_MAX_NAME_LENGTH + 1),
      CONTACT_FOLDER_FILE_MAX_NAME_LENGTH
    );
    assert.equal(
      CONTACT_FOLDER_FILE_MAX_NAME_LENGTH - (CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH + 1),
      CONTACT_FOLDER_FILE_MAX_NAME_LENGTH_IN_UPLOAD_FOLDER
    );
    // 🔴 **옛 두 상한은 그대로다** — 분류 폴더로 꽂는 길 셋이 지금도 그 길이다.
    assert.equal(CONTACT_FOLDER_FILE_MAX_NAME_LENGTH, 84);
    assert.equal(CONTACT_FOLDER_FILE_MAX_NAME_LENGTH_IN_UPLOAD_FOLDER, 63);
  });

  test("🔴 **가장 긴 경로가 한도 안에 들어온다** — 겹마다 맞대어 센다", () => {
    for (const depth of [0, 1, 2]) {
      const longest =
        CONTACT_FOLDER_ARCHIVE_ROOT_NAME_LENGTH +
        1 +
        CONTACT_FOLDER_MAX_NAME_LENGTH +
        depth * (1 + CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH) +
        1 +
        contactFolderFileMaxNameLengthAtDepth(depth);
      assert.equal(longest, CONTACT_FOLDER_MAX_PATH_LENGTH, `겹 ${depth}`);
    }
  });

  test("이상한 깊이는 0 으로 친다 — 던지지 않는다", () => {
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(contactFolderFileMaxNameLengthAtDepth(bad), CONTACT_FOLDER_PATH_BUDGET_FOR_FILE_NAME, String(bad));
    }
  });
});
