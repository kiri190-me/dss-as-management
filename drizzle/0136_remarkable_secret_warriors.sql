ALTER TYPE "public"."repair_labor_scope" ADD VALUE 'OUTGOING_INSPECTION' BEFORE 'POWER_TEST';--> statement-breakpoint
ALTER TABLE "repair_labor_settings" ADD COLUMN "outgoing_inspection_hours" integer;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "outgoing_inspection_excluded" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "repair_labor_settings" ADD CONSTRAINT "repair_labor_settings_outgoing_inspection_hours_positive" CHECK ("repair_labor_settings"."outgoing_inspection_hours" > 0);--> statement-breakpoint
-- ============================================================================
-- 손으로 더한 곳 (2026-12-10) — 「조사」를 인수 검사 · 출하 검사로 가른다
-- ============================================================================
-- drizzle-kit 은 칸과 enum 값만 만들고 값은 옮기지 않는다. 아래 둘이 그 일이다.
--
-- 🔴 **새 enum 값('OUTGOING_INSPECTION')을 이 판에서 리터럴로 쓰지 않는다.**
-- drizzle 은 밀린 마이그레이션을 **한 트랜잭션**에 넣고, Postgres 는 같은
-- 트랜잭션에서 방금 더한 enum 값을 쓰지 못하게 막는다 — 쓰는 순간 적용이
-- 통째로 멈춘다. 그래서 power_test_tasks 에 출하 검사 씨앗 줄을 넣지 않는다.
-- 「출하 검사」 작업 목록은 **빈 채로 시작**하고 사람이 화면에서 채운다.
-- 같은 까닭으로 power_test_tasks 의 INVESTIGATION 줄은 **한 줄도 안 옮긴다** —
-- 그 줄들(살아 있는 9 + 소프트 삭제 6)이 그대로 인수 검사 목록이다.
--> statement-breakpoint
-- ── ① 공수시간: 세 장비 모두 인수 10 · 출하 3 ───────────────────────────
-- 🔴 **지금 값에서 계산하지 않고 못 박는다**(2026-12-10 사용자 결정 — 「어느 값이든
-- 10·3 이 되라」). 그래서 조건도 두지 않는다: repair_labor_settings 는 장비 종류마다
-- 한 줄이고 종류가 셋뿐이라, 조건 없는 UPDATE 가 곧 「세 장비 모두」다.
--
-- 적용 직전 개발 DB(dss_as)의 값과 달라지는 금액:
--   GENERATOR        조사 13 → 인수 10 + 출하 3  · 합계 35h 그대로 → ₩3,500,000 (안 바뀜)
--   MATCHER          조사 13 → 인수 10 + 출하 3  · 합계 35h 그대로 → ₩3,500,000 (안 바뀜)
--   TOTAL_CONTROLLER 조사 22 → 인수 10 + 출하 3  · 합계 22h → 13h  → ₩1,300,000 (−₩900,000)
--
-- 🔴 T/C 가 90만원 줄어드는 것은 **의도한 변화**다(2026-12-10 결정). 기본 작업비는
-- 네 몫의 합이므로(schema/repair-labor.ts), 통전·서류가 NULL 인 T/C 는 인수+출하만
-- 더해져 130만원이 된다.
UPDATE "repair_labor_settings"
SET "investigation_hours" = 10,
    "outgoing_inspection_hours" = 3;--> statement-breakpoint
-- ── ② 옛 견적서: 「조사작업 제외」를 켠 장은 출하 검사도 함께 뺀다 ───────
-- 🔴 **운영 자료를 바꾸는 UPDATE 다**(2026-12-10 사용자 승인). 갈라지기 전의 체크는
-- 「조사 전부를 뺀다」는 뜻이었다. 갈라진 뒤에 한쪽만 켜 두면 그 장의 작업비가
-- **출하 검사 몫만큼 늘어난 것처럼** 읽힌다 — 이미 보낸 견적서의 근거가 소리 없이
-- 달라지는 자리라, 옛 뜻을 글자 그대로 옮긴다.
--
-- 🔴 **is_deleted 를 보지 않는다.** 휴지통에 든 장도 되살릴 수 있고, 되살아난 장이
-- 옛 뜻을 잃으면 안 된다. 개발 DB 기준 대상은 2장(둘 다 소프트 삭제 상태)이다.
--
-- 반대 방향(지금 꺼져 있는 장)은 건드리지 않는다 — 켜지 않았다는 것도 사람의 결정이다.
UPDATE "quotes"
SET "outgoing_inspection_excluded" = true
WHERE "investigation_excluded" = true;
