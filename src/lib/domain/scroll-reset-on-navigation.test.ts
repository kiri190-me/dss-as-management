import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { mayResetScrollOnNavigation } from "./scroll-reset-on-navigation";

test("해시가 없으면 맨 위로 되돌린다 — 목록에서 내려놓은 자리를 상세가 물려받지 않게", () => {
  assert.equal(mayResetScrollOnNavigation(""), true);
  assert.equal(mayResetScrollOnNavigation("   "), true);
});

test("🔴 갈 곳 없는 `#` 하나는 「해시가 없다」로 본다", () => {
  // href="#" 인 단추가 주소에 남기는 것이다 — 가리키는 자리가 없으므로
  // 빼앗을 자리도 없다.
  assert.equal(mayResetScrollOnNavigation("#"), true);
});

test("🔴 해시로 들어왔으면 손대지 않는다 — 그 자리를 빼앗으면 앵커가 안 듣는 것처럼 보인다", () => {
  assert.equal(mayResetScrollOnNavigation("#부품목록"), false);
  assert.equal(mayResetScrollOnNavigation("#section-2"), false);
});

/**
 * 🔴 **배선이 실제로 서 있는지 소스에서 센다.**
 *
 * 이 고침은 조각이 셋인데(판단 함수 · `<main>` 의 ref · 경로를 보는 effect)
 * **어느 하나가 빠져도 오류가 안 난다** — 그냥 스크롤이 안 되돌아갈 뿐이고,
 * 그것은 화면을 직접 눌러 보기 전에는 아무 데도 안 드러난다.
 *
 * 🔵 **주석을 세지 않으려고 코드 모양 그대로** 찾는다 — 이 저장소의 주석에는
 * `mainRef` 와 `usePathname` 이라는 낱말이 여러 번 나온다.
 */
test("🔴 AppShell 의 세 조각이 다 서 있다 — ref · effect · 판단 함수", () => {
  const source = readFileSync("src/components/layout/AppShell.tsx", "utf8");

  assert.match(
    source,
    /<main\s+ref=\{mainRef\}/,
    "`<main>` 에 ref 가 붙어 있어야 한다 — 이 앱의 진짜 스크롤 컨테이너다"
  );
  assert.match(
    source,
    /mainRef\.current\?\.scrollTo\(\{\s*top:\s*0/,
    "맨 위로 되돌리는 호출이 있어야 한다"
  );
  assert.match(
    source,
    /\}, \[pathname\]\);/,
    "되돌리기는 **경로**가 바뀔 때만 돈다 — 쿼리만 바뀌는 목록 쪽 넘김과 부딪히면 안 된다"
  );
  assert.match(
    source,
    /if \(!mayResetScrollOnNavigation\(window\.location\.hash\)\) return;/,
    "해시 판단을 거쳐야 한다 — 직접 비교로 베껴 적으면 두 벌이 된다"
  );
});
