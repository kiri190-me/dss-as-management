import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * ============================================================================
 * 접수 화면의 「이 장비의 과거 이력」 — 화면·조회·액션이 제자리를 지키는가
 * ============================================================================
 * 2026-12-04 사용자 요청. 값 판정은 domain/intake-product-history.test.ts 가
 * 본다. 여기서 지키는 것은 **셋이 각자 제 일만 하는가**다:
 *   · 🔴 조회가 「같은 장비인가」를 **SQL 로 다시 쓰지 않는다** — 기존
 *     classifyProductRelation 을 빌려 쓴다. 두 벌이 되면 수리 건 상세와 접수
 *     화면이 같은 물음에 다른 답을 한다.
 *   · 🔴 액션의 문지기가 `product-by-serial.ts` 와 **같은 넷**이다. 접수 화면은
 *     영역 가드로 막혀 있어서, 액션만 열려 있으면 가드를 우회해 장비 대장을
 *     긁어 갈 수 있다.
 *   · 🔴 화면이 「없다」와 「못 물었다」를 **다르게** 그린다.
 *
 * ── 왜 렌더하지 않고 원본을 읽는가 ──────────────────────────────────────
 * IntakeFormInner 는 서버 액션을 직접 import 하는 클라이언트 컴포넌트라, 그 사슬
 * 끝의 `server-only` 때문에 test:components 에서는 import 자체가 던진다. 이웃
 * 시험(quotes/quote-edit-work-scope-suppression.test.ts)과 같은 방법을 쓴다.
 * ============================================================================
 */

const repoUrl = new URL("../../../../", import.meta.url);
/** CRLF 로 받아 둔 저장소에서도 표지가 맞도록 LF 로 맞춘다. */
const read = (relativePath: string) =>
  readFileSync(new URL(relativePath, repoUrl), "utf8").replace(/\r\n/g, "\n");
/** 줄바꿈·들여쓰기 차이로 시험이 깨지지 않도록 공백을 하나로 접는다. */
const flat = (source: string) => source.replace(/\s+/g, " ");

const form = flat(read("src/components/repair-cases/new/IntakeFormInner.tsx"));
const panel = flat(read("src/components/repair-cases/new/ProductRepairHistoryPanel.tsx"));
const query = flat(read("src/lib/db/queries/repair-case-product-history.ts"));
const action = flat(read("src/lib/server/actions/repair-history-by-product.ts"));
const serialAction = flat(read("src/lib/server/actions/product-by-serial.ts"));

describe("조회 — 「같은 장비인가」를 도메인에서 빌려 쓴다", () => {
  test("🔴 판정 함수를 부른다 — 조회가 스스로 가르지 않는다", () => {
    assert.match(query, /isSameUnitForIntake\(identity, candidate\)/);
    assert.doesNotMatch(query, /classifyProductRelation\(/);
  });

  test("🔴 같은 모델의 남의 장비를 안 돌려준다 — 이 장비로 읽게 하면 안 된다", () => {
    assert.doesNotMatch(query, /SAME_MODEL_REFERENCE/);
  });

  test("🔴 S/N · L/N 가름을 SQL 에 두 벌째 적지 않는다 — 규칙이 바뀌면 고칠 자리가 둘이 된다", () => {
    for (const column of ["serial_number", "serialNumber", "lot_number", "lotNumber"]) {
      assert.doesNotMatch(query, new RegExp("sql`[^`]*" + column), `SQL 이 ${column} 을 가른다`);
    }
  });

  test("후보는 품명으로만 좁힌다 (그 함수의 첫 줄과 같은 눈금)", () => {
    assert.match(query, /upper\(btrim\(\$\{products\.modelName\}\)\) = upper\(btrim\(\$\{modelName\}\)\)/);
  });

  test("지운 건은 안 센다", () => {
    assert.match(query, /eq\(repairCases\.isDeleted, false\)/);
  });
});

describe("액션 — 문지기가 이웃과 같은 넷이다", () => {
  for (const gate of [
    'getRepairCaseReadSource() !== "database"',
    "const session = await readSession();",
    'actingUser.approvalStatus !== "APPROVED"',
    'await hasAreaAccess("repairCaseNew", actingUser)',
  ]) {
    test(`관문: ${gate}`, () => {
      assert.ok(action.includes(gate), `새 액션에 없다: ${gate}`);
      assert.ok(serialAction.includes(gate), `본보기에 없다 — 본보기가 바뀌었다: ${gate}`);
    });
  }

  test("🔴 읽기 전용이다 — 쓰는 말이 한 글자도 없다", () => {
    for (const write of ["insert(", "update(", "delete(", "revalidatePath"]) {
      assert.ok(!action.includes(write), `액션이 ${write} 를 쓴다`);
    }
  });

  test("🔴 못 물은 것은 null 이다 — 빈 배열(「온 적 없다」)과 다른 사실이다", () => {
    assert.match(action, /Promise<IntakeProductHistoryRow\[\] \| null>/);
    // 관문 넷이 전부 null 로 돌아선다.
    assert.equal(action.match(/return null;/g)?.length, 5); // 관문 4 + catch 1
  });

  test("물을 값인지는 도메인이 가른다 — 액션이 trim 을 다시 하지 않는다", () => {
    assert.match(action, /productHistoryQuestionFor\(fields\)/);
    assert.doesNotMatch(action, /\.trim\(\)/);
  });
});

describe("화면 — 칸 옆에서 묻고, 답을 칸과 맞댄다", () => {
  test("액션을 부른다", () => {
    assert.match(form, /findRepairHistoryByProductAction\(\{/);
  });

  test("🔴 한 글자마다 묻지 않는다 — 쉬었다 묻고, 칸이 바뀌면 그 예약을 지운다", () => {
    assert.match(form, /const timer = setTimeout\(\(\) => \{/);
    assert.match(form, /clearTimeout\(timer\)/);
  });

  test("🔴 답에 열쇠를 달아 두고 지금 칸과 맞댄다 (늦게 온 답이 안 섞인다)", () => {
    assert.match(form, /setProductHistory\(\{ key: asked, rows \}\)/);
    assert.match(form, /productHistory\.key === productHistoryKey/);
  });

  test("묻는 중에는 옛 답을 안 그린다", () => {
    assert.match(form, /loading=\{!productHistoryAnswered\}/);
    assert.match(form, /rows=\{productHistoryAnswered \? productHistory\.rows : null\}/);
  });

  test("판정을 화면이 다시 하지 않는다 — 열쇠도 물음도 도메인에서 온다", () => {
    assert.match(form, /productHistoryKeyFor\(productHistoryFields\)/);
    assert.doesNotMatch(form, /classifyProductRelation/);
  });
});

describe("상자 — 「없다」와 「못 물었다」가 다르게 생긴다", () => {
  test("🔴 못 물었을 때는 「확인하지 못한 것」이라고 적는다", () => {
    assert.match(panel, /if \(rows === null\)/);
    assert.match(panel, /확인하지 못한 것/);
  });

  test("정말 없을 때는 「처음 들어오는 장비」라고 적는다", () => {
    assert.match(panel, /if \(rows\.length === 0\)/);
    assert.match(panel, /처음 들어오는 장비/);
  });

  test("요청한 세 칸을 다 그린다 — 인수번호 · 접수일 · 출하일", () => {
    assert.match(panel, /\{row\.intakeNumber\}/);
    assert.match(panel, /접수 \{row\.receivedAt\}/);
    assert.match(panel, /출하 \{shipmentDateText\(row\.actualShipmentDate\)\}/);
  });

  test("🔴 무엇으로 찾았는지 적는다 — 셋을 다 맞춰 찾았다는 사실", () => {
    assert.match(panel, /품명 · S\/N · L\/N<\/b> 이 모두 같은 건입니다/);
    // 🔴 옛 문구(L/N 은 다를 수 있다)가 남아 있으면 화면이 규칙과 반대로 말한다.
    assert.doesNotMatch(panel, /다를 수 있습니다/);
  });

  test("간추리기를 화면이 다시 하지 않는다", () => {
    assert.match(panel, /summarizeIntakeProductHistory\(rows\)/);
    assert.doesNotMatch(panel, /\.slice\(|\.sort\(/);
  });

  test("🔵 지난 건은 새 창으로 연다 — 접수 중인 초안을 떠나게 하지 않는다", () => {
    assert.match(panel, /target="_blank"/);
    assert.match(panel, /rel="noopener noreferrer"/);
  });
});
