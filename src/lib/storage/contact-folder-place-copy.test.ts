import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import {
  CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH,
  contactFolderFileMaxNameLengthAtDepth,
} from "@/lib/domain/contact-folder-naming";
import { copyIntoContactFolderPlace, createContactFolderSubfolder } from "./contact-folder-archive";

/*
 * ============================================================================
 * 🔴 **사람이 고른 자리** — 탐색기형 창이 쓰는 두 길 (2026-12-10)
 * ============================================================================
 * 🔴 모든 시험은 OS 임시 폴더(mkdtemp)에서만 돈다 — 실제 공유폴더
 * (`\\192.168.0.222\…`)에 닿지 않는다. 끝나면 만든 임시 폴더를 통째로 지운다.
 * 고객사 · 모델 · S/N 은 가짜다(저장소가 공개다).
 *
 * 쓰는 분 요청: 「기존의 [분류 목록]중에서 선택하는 방식에서 **[공유 폴더]모양으로 해서
 * 폴더를 만들기도 하고, 폴더 속에 폴더를 만들 수도 있도록** 해줘.」
 *
 * 🔴 **이 저장소가 공유폴더에 임의 이름 · 임의 자리로 폴더를 만드는 첫 길이다.** 그래서
 * 울타리를 **값으로** 못 박는다 — 화면도 통로도 빠졌다고 가정하고 저장 모듈만 때린다:
 *
 *  · 🔴 **경로 탈출** — `..` · 절대 경로 · 구분자 섞기로는 **루트 위에도 옆 건에도** 아무
 *    것도 안 생긴다. 🔴 `assertInsideShareFolderRoot` 만으로는 못 막는 자리다(그 함수가
 *    보는 것은 「공유폴더 **루트** 안인가」이고 `…/../옆건` 은 루트 안이다).
 *  · 🔴 **세 겹째가 막힌다** — 꽂기도 만들기도.
 *  · 🔴 **이미 있으면 오류가 아니다** — 그 폴더를 그대로 쓴다(안에 든 것은 안 건드린다).
 *  · 🔴 같은 이름의 **파일**이 막으면 만들지 않고 사유를 돌려준다 — **지우지 않는다.**
 *  · 🔴 **연락서 폴더는 만들지 않는다** — 없으면 `no-folder`.
 *  · 🔴 겹이 는 만큼 **파일 이름 상한이 내려간다**(경로 예산 — 95 · 74 · 53).
 *  · 🔵 **반대쪽을 늘 함께 잰다** — 막히는 값 옆에 **되는 값**을 나란히 둔다.
 * ============================================================================
 */

const createdRoots: string[] = [];

async function makeRoot(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "contact-folder-place-test-"));
  createdRoots.push(root);
  return root;
}

after(async () => {
  for (const root of createdRoots) {
    await rm(root, { recursive: true, force: true });
  }
});

const INTAKE = "D260908";
const FOLDER = "D260908 INVENIA T2RCONT-AD2 WN3947 1802034 점검요청";
/** 같은 루트 안의 **옆 수리 건** — `..` 로 여기까지 넘어오면 남의 서류함이다. */
const NEIGHBOUR = "D260911 INVENIA T2RCONT-AD2 WN3948 1802035 점검요청";

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** 루트 하나와 그 안의 연락서 폴더 둘(이 길은 연락서 폴더를 만들지 않는다). */
async function makeRootWithFolders(): Promise<string> {
  const root = await makeRoot();
  await mkdir(path.join(root, FOLDER));
  await mkdir(path.join(root, NEIGHBOUR));
  return root;
}

/** 하위 폴더까지 걸어서 모은 한 벌 — 폴더는 뒤에 `/` 를 붙인다. */
async function snapshot(root: string): Promise<string[]> {
  const found: string[] = [];
  async function walk(directory: string, prefix: string): Promise<void> {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      found.push(entry.isDirectory() ? `${relative}/` : relative);
      if (entry.isDirectory()) await walk(path.join(directory, entry.name), relative);
    }
  }
  await walk(root, "");
  return found.sort();
}

function copyAt(root: string, placeSegments: readonly string[], originalFileName = "측정.csv", content = "값") {
  return copyIntoContactFolderPlace({
    root,
    intakeNumber: INTAKE,
    placeSegments,
    originalFileName,
    bytes: bytes(content),
  });
}

function makeAt(root: string, parentSegments: readonly string[], folderName: string) {
  return createContactFolderSubfolder({ root, intakeNumber: INTAKE, parentSegments, folderName });
}

// ── ① 되는 것부터 ───────────────────────────────────────────────────────────

test("🔵 **표본** — 맨 위 · 한 겹 · 두 겹에 실제로 꽂힌다(막기만 하면 기능이 죽는다)", async () => {
  const root = await makeRootWithFolders();

  // 맨 위(겹 0) — 연락서 폴더 바로 아래다.
  const top = await copyAt(root, [], "맨위.csv");
  assert.equal(top.status, "copied");
  assert.equal(await readFile(path.join(root, FOLDER, "맨위.csv"), "utf8"), "값");

  // 한 겹 — 없으면 **그때 만든다**.
  const one = await copyAt(root, ["DATA"], "한겹.csv");
  assert.equal(one.status, "copied");
  assert.equal(await readFile(path.join(root, FOLDER, "DATA", "한겹.csv"), "utf8"), "값");

  // 두 겹 — 차례대로 둘 다 만든다(`recursive` 를 안 쓰므로 차례가 곧 규율이다).
  const two = await copyAt(root, ["DATA", "1차 측정"], "두겹.csv");
  assert.equal(two.status, "copied");
  assert.equal(await readFile(path.join(root, FOLDER, "DATA", "1차 측정", "두겹.csv"), "utf8"), "값");

  // 🔴 **어디에 섰는지**가 결과에 실린다 — 감사가 그 값을 적는다.
  assert.equal(two.status === "copied" ? two.categoryFolderName : null, "DATA");
  assert.equal(two.status === "copied" ? two.uploadFolderName : null, "1차 측정");
});

test("🔵 **표본** — [새 폴더]가 맨 위에도 한 겹 안에도 선다", async () => {
  const root = await makeRootWithFolders();

  const first = await makeAt(root, [], "측정");
  assert.deepEqual(first, { status: "created", folderName: "측정" });
  const second = await makeAt(root, ["측정"], "1차");
  assert.deepEqual(second, { status: "created", folderName: "1차" });

  assert.deepEqual(await snapshot(path.join(root, FOLDER)), ["측정/", "측정/1차/"]);
  // 🔴 **옆 건은 한 글자도 안 달라졌다.**
  assert.deepEqual(await snapshot(path.join(root, NEIGHBOUR)), []);
});

// ── ② 경로 탈출 ─────────────────────────────────────────────────────────────

test("🔴 `..` 로는 **옆 건에도 루트 위에도** 아무것도 안 생긴다 — 꽂기", async () => {
  const root = await makeRootWithFolders();
  const before = await snapshot(root);

  for (const escape of [[".."], ["..", ".."], ["DATA", ".."], ["..", NEIGHBOUR], ["."], ["", "DATA"]]) {
    const result = await copyAt(root, escape);
    assert.equal(result.status, "failed", `빠져나갔다: ${escape.join("/")}`);
  }
  // 🔴 **디스크가 한 글자도 안 달라졌다** — 사유만 돌려준 것이 아니라 정말로 안 썼다.
  assert.deepEqual(await snapshot(root), before);
});

test("🔴 구분자 · 절대 경로가 섞인 마디도 막힌다 — 만들기", async () => {
  const root = await makeRootWithFolders();
  const before = await snapshot(root);

  // 자리 쪽(부모 마디)
  for (const escape of [[".."], ["a/b"], ["a\\b"], ["C:"], ["."]]) {
    const result = await makeAt(root, escape, "측정");
    assert.equal(result.status, "failed", `자리가 빠져나갔다: ${escape.join("/")}`);
  }
  // 이름 쪽
  for (const bad of ["..", "../측정", "a/b", "a\\b", "/측정", "C:\\측정", ".숨김", "~$측정", "측정:1"]) {
    const result = await makeAt(root, [], bad);
    assert.equal(result.status, "failed", `이름이 빠져나갔다: ${bad}`);
  }
  assert.deepEqual(await snapshot(root), before);
});

test("🔴 **`assertInsideShareFolderRoot` 로는 못 막는 자리**를 값으로 못 박는다", async () => {
  /*
    `D260908 …/../D260911 …` 은 **공유폴더 루트 안**이라 그 함수가 통과시킨다. 그러나
    그것은 **남의 수리 건 폴더**다. 그래서 `..` 를 디스크를 보기 전에 끊는다.
  */
  const root = await makeRootWithFolders();
  // 🔵 표본: 옆 건이 실제로 있고 비어 있다(없으면 아래가 공짜로 통과한다).
  assert.deepEqual(await snapshot(path.join(root, NEIGHBOUR)), []);

  const copied = await copyAt(root, ["..", NEIGHBOUR], "남의것.csv");
  assert.equal(copied.status, "failed");
  const made = await makeAt(root, ["..", NEIGHBOUR], "남의폴더");
  assert.equal(made.status, "failed");

  assert.deepEqual(await snapshot(path.join(root, NEIGHBOUR)), [], "🔴 남의 수리 건 폴더에 생겼다");
});

test("🔴 **없는 자리로는 못 만든다** — 걸어서만 내려간다", async () => {
  const root = await makeRootWithFolders();
  // 없는 폴더 안에 만들려 들면 실패다(`recursive` 로 조용히 파지 않는다).
  const result = await makeAt(root, ["없는폴더"], "측정");
  assert.equal(result.status, "failed");
  assert.deepEqual(await snapshot(path.join(root, FOLDER)), []);

  // 🔵 **반대쪽** — 있는 폴더 안에는 선다.
  await mkdir(path.join(root, FOLDER, "있는폴더"));
  assert.deepEqual(await makeAt(root, ["있는폴더"], "측정"), { status: "created", folderName: "측정" });
});

// ── ③ 깊이 두 겹 ───────────────────────────────────────────────────────────

test("🔴 **세 겹째가 막힌다** — 꽂기도 만들기도(화면이 빠져도 서버가 막는다)", async () => {
  const root = await makeRootWithFolders();
  await mkdir(path.join(root, FOLDER, "DATA"));
  await mkdir(path.join(root, FOLDER, "DATA", "1차"));
  const before = await snapshot(path.join(root, FOLDER));

  // 🔵 표본: 두 겹은 **된다**(막기만 하면 기능이 죽는다).
  assert.equal((await copyAt(root, ["DATA", "1차"], "두겹.csv")).status, "copied");

  // 🔴 세 겹째 — 꽂기
  assert.equal((await copyAt(root, ["DATA", "1차", "2026"], "세겹.csv")).status, "failed");
  // 🔴 세 겹째 — 만들기(두 겹에 서서 하나 더 만들면 셋이 된다)
  assert.equal((await makeAt(root, ["DATA", "1차"], "2026")).status, "failed");
  assert.equal((await makeAt(root, ["DATA", "1차", "2026"], "a")).status, "failed");

  // 늘어난 것은 두 겹에 꽂은 파일 하나뿐이다.
  assert.deepEqual(await snapshot(path.join(root, FOLDER)), [...before, "DATA/1차/두겹.csv"].sort());
});

// ── ④ 이미 있을 때 · 파일이 막을 때 ────────────────────────────────────────

test("🔴 **이미 있으면 오류가 아니다** — 그 폴더를 그대로 쓰고 안을 안 건드린다", async () => {
  const root = await makeRootWithFolders();
  await mkdir(path.join(root, FOLDER, "DATA"));
  await writeFile(path.join(root, FOLDER, "DATA", "사람이 넣은 것.txt"), "손대지 마시오");

  // 🔴 `found` 다 — 만들지 않았다는 뜻이고, 창은 그 폴더로 들어가면 된다.
  assert.deepEqual(await makeAt(root, [], "DATA"), { status: "found", folderName: "DATA" });
  // 🔴 안에 든 사람의 파일이 그대로다.
  assert.equal(await readFile(path.join(root, FOLDER, "DATA", "사람이 넣은 것.txt"), "utf8"), "손대지 마시오");
});

test("🔴 같은 이름의 **파일**이 막으면 — 만들기는 실패, 꽂기는 한 겹 위로 비켜 간다", async () => {
  const root = await makeRootWithFolders();
  // 사람이 손으로 넣은 `견적서` 라는 **파일**이 실제로 있을 수 있다.
  await writeFile(path.join(root, FOLDER, "견적서"), "파일이다");

  // 🔴 만들기는 실패다 — **그 파일을 지우지도 옮기지도 않는다.**
  const made = await makeAt(root, [], "견적서");
  assert.equal(made.status, "failed");
  assert.equal(await readFile(path.join(root, FOLDER, "견적서"), "utf8"), "파일이다");

  // 🔴 꽂기는 **한 겹 위로 비켜 가고 그 사실을 결과에 싣는다**(2026-11-26 의 규율 그대로).
  const copied = await copyAt(root, ["견적서"], "밀린것.csv");
  assert.equal(copied.status, "copied");
  assert.equal(copied.status === "copied" ? copied.categoryFolderName : "x", null);
  assert.equal(copied.status === "copied" ? copied.categoryFolderBlockedByFile : false, true);
  assert.equal(await readFile(path.join(root, FOLDER, "밀린것.csv"), "utf8"), "값");
  // 막은 파일은 그대로다.
  assert.equal(await readFile(path.join(root, FOLDER, "견적서"), "utf8"), "파일이다");
});

test("🔴 **연락서 폴더는 만들지 않는다** — 없으면 `no-folder`", async () => {
  const root = await makeRoot();
  assert.deepEqual(await copyAt(root, ["DATA"]), { status: "no-folder" });
  assert.deepEqual(await makeAt(root, [], "DATA"), { status: "no-folder" });
  // 🔴 루트에 아무것도 안 생겼다.
  assert.deepEqual(await snapshot(root), []);
});

// ── ⑤ 번호가 겹칠 때 ───────────────────────────────────────────────────────

test("🔴 **번호를 붙인 이름이 이미 있으면** 그 위에서 비켜 가기가 한 번 더 돈다", async () => {
  /*
    쓰는 분의 규칙대로 「연습」 + 네 장이면 `연습 (1)` … `연습 (4)` 가 간다. 그런데 공유폴더에
    이미 `연습 (1).jpg` 가 있으면? 🔴 **덮어쓰지 않는다** — 꽂는 함수가 「비켜 가기」를 한 번
    더 돌려 `연습 (1) (2).jpg` 를 쓴다. 🔴 **값으로 확인해 둔다**: 창에서 붙이는 번호와
    디스크에서 붙이는 번호가 **합쳐지는 자리**이고, 둘 중 하나가 바뀌면 여기서 걸린다.
  */
  const root = await makeRootWithFolders();
  await mkdir(path.join(root, FOLDER, "DATA"));
  // 사람이 손으로 넣어 둔 같은 이름의 파일(= 남의 파일이다).
  await writeFile(path.join(root, FOLDER, "DATA", "연습 (1).jpg"), "먼저 있던 것");

  const first = await copyIntoContactFolderPlace({
    root,
    intakeNumber: INTAKE,
    placeSegments: ["DATA"],
    // 창이 이미 번호를 붙여 넘긴 이름이다(domain 의 contactFolderSaveFileNameForIndex).
    originalFileName: "연습 (1).jpg",
    bytes: bytes("새로 넣는 것"),
  });

  assert.equal(first.status, "copied");
  assert.equal(first.status === "copied" ? first.fileName : "", "연습 (1) (2).jpg");
  // 🔴 먼저 있던 파일은 **한 글자도 안 달라졌다.**
  assert.equal(await readFile(path.join(root, FOLDER, "DATA", "연습 (1).jpg"), "utf8"), "먼저 있던 것");
  assert.equal(await readFile(path.join(root, FOLDER, "DATA", "연습 (1) (2).jpg"), "utf8"), "새로 넣는 것");

  // 🔵 **반대쪽** — 겹치지 않는 번호는 한 글자도 안 더 붙는다(늘 두 번 붙는 것이 아니다).
  const second = await copyIntoContactFolderPlace({
    root,
    intakeNumber: INTAKE,
    placeSegments: ["DATA"],
    originalFileName: "연습 (2).jpg",
    bytes: bytes("둘째 장"),
  });
  assert.equal(second.status === "copied" ? second.fileName : "", "연습 (2).jpg");
});

// ── ⑥ 경로 예산 ─────────────────────────────────────────────────────────────

test("🔴 겹이 늘면 **파일 이름이 더 짧게 잘린다** — 95 · 74 · 53", async () => {
  const root = await makeRootWithFolders();
  await mkdir(path.join(root, FOLDER, "DATA"));
  await mkdir(path.join(root, FOLDER, "DATA", "1차"));

  // 🔵 표본: 식이 내놓는 세 숫자를 먼저 못 박는다(화면도 통로도 이 값을 쓴다).
  assert.equal(contactFolderFileMaxNameLengthAtDepth(0), 95);
  assert.equal(contactFolderFileMaxNameLengthAtDepth(1), 74);
  assert.equal(contactFolderFileMaxNameLengthAtDepth(2), 53);
  assert.equal(CONTACT_FOLDER_UPLOAD_FOLDER_MAX_NAME_LENGTH, 20);

  // 🔴 **글자 수 상한만 보려고 ASCII 로 잰다.** 한글은 한 자가 3 바이트라 겹 0 에서는
  //    바이트 상한(255)이 **먼저** 걸린다 — 아래 마지막 토막이 그 사실도 함께 잰다.
  const long = `${"a".repeat(200)}.csv`;
  for (const [place, depth] of [
    [[], 0],
    [["DATA"], 1],
    [["DATA", "1차"], 2],
  ] as const) {
    const result = await copyAt(root, place, long, `깊이${depth}`);
    assert.equal(result.status, "copied", `겹 ${depth}`);
    const written = result.status === "copied" ? result.fileName : "";
    // 🔴 번호 꼬리 ` (999)` 자리를 미리 빼 두므로 **상한보다 6 자 짧다** — 번호가 붙어도
    //    상한 안에 들어온다는 그 규율이 겹마다 그대로 돈다.
    assert.equal(written.length, contactFolderFileMaxNameLengthAtDepth(depth) - 6, `겹 ${depth}: ${written}`);
    assert.ok(written.endsWith(".csv"), written);
  }

  /*
    🔴 **한글은 겹 0 에서 바이트 상한이 먼저 걸린다.** 리눅스(NAS)의 이름 한 조각 한도는
    255 바이트이고 꼬리 자리 6 을 빼면 249 다 — 한글 81 자(243) + `.csv`(4) = 247 이 들어가고
    82 자면 넘는다. 🔴 그 상한은 **겹이 몇이든 안 내려간다**(길어지는 것은 경로이고, 이름
    한 조각은 그대로다). 그래서 겹 0 에서만 글자 수 상한(95)보다 먼저 걸린다.
  */
  const korean = `${"가".repeat(200)}.csv`;
  const atTop = await copyAt(root, [], korean, "한글겹0");
  assert.equal(atTop.status === "copied" ? atTop.fileName.length : 0, 85, "바이트 상한이 안 걸렸다");
  const atTwo = await copyAt(root, ["DATA", "1차"], korean, "한글겹2");
  // 겹 2 에서는 글자 수 상한(53 − 6 = 47)이 먼저 걸린다.
  assert.equal(atTwo.status === "copied" ? atTwo.fileName.length : 0, 47, "글자 수 상한이 안 걸렸다");
});
