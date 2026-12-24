import { describe, expect, it } from "vitest";
import { seedLedger, seedWorkPlan } from "@/api/mock/seed";
import type { LedgerMonth } from "@/types/domain";
import {
  ledgerSummary,
  ledgerWage,
  newLedgerMonth,
  nextLedgerMonth,
  validateLedger,
} from "./ledger";

const month = (patch: Partial<LedgerMonth> = {}): LedgerMonth => ({
  ...seedLedger().months[0]!,
  month: "2026-11",
  ...patch,
});

describe("ledgerSummary", () => {
  it("현재 잔액에서 처리하지 않은 행을 차례로 더하고 뺀다", () => {
    const s = ledgerSummary(month(), []);
    expect(s.rows.map((r) => [r.name, r.amount, r.balance])).toEqual([
      ["월급", 400_000, 1_400_000],
      ["월세·공과금", -380_001, 1_019_999],
      ["형에게 받을 돈", 190_000, 1_209_999],
      ["구독", -10_000, 1_199_999],
      ["용돈", 200_000, 1_399_999],
      ["식비", -150_000, 1_249_999],
      ["외화", 100_000, 1_349_999],
    ]);
    expect(s).toMatchObject({
      income: 790_000,
      expense: 540_001,
      assets: 100_000,
      expected: 1_349_999,
      withoutAssets: 1_249_999,
      subscriptionsTotal: 15_000,
    });
  });

  it("처리한 항목은 계산에서 빼고, 요금을 냈어도 형에게 받을 돈은 받을 때까지 남긴다", () => {
    const base = month();
    const paid = {
      ...base,
      wageReceived: true,
      bills: base.bills.map((b) => ({ ...b, done: true })),
    };
    expect(ledgerSummary(paid, [])).toMatchObject({ share: 190_000, expected: 1_330_000 });
    expect(ledgerSummary({ ...paid, shareReceived: true }, []).expected).toBe(1_140_000);
  });
});

describe("근로장학 월급", () => {
  const plan = seedWorkPlan();

  it("지난달 또는 이번 달 근무분을 월 상한을 적용한 급여로 가져온다", () => {
    // 10월 가계부: 지난달(9월)은 입력 82h에서 상한 80h만 인정한다.
    expect(ledgerWage(month({ month: "2026-10", wageSource: "previous" }), [plan])).toEqual({
      workMonth: "2026-09",
      hours: 80,
      pay: 825_600,
    });
    expect(ledgerWage(month({ month: "2027-01", wageSource: "current" }), [plan])).toEqual({
      workMonth: "2027-01",
      hours: 112,
      pay: 1_155_840,
    });
  });

  it("계획에 없는 달은 0원이고, 두 계획에 나뉜 달은 더한다", () => {
    const m = month({ month: "2026-09", wageSource: "previous" });
    expect(ledgerWage(m, [plan])).toEqual({ workMonth: "2026-08", hours: 0, pay: 0 });
    const day = (id: string, date: string) => ({
      ...plan,
      id,
      start: date,
      end: date,
      vacationStart: "2026-12-31",
      months: [{ month: "2026-08", weekTags: Array(6).fill(null) }],
      hours: { [date]: 2 },
    });
    expect(ledgerWage(m, [day("a", "2026-08-03"), day("b", "2026-08-31")]).hours).toBe(4);
  });
});

describe("새 달", () => {
  it("항목과 금액을 이어받고 처리 표시를 지우며 따로 둔 돈을 뺀 예상 잔액으로 시작한다", () => {
    const prev = month({ wageReceived: true, shareReceived: true });
    const next = newLedgerMonth("2026-12", prev, []);
    expect(next.balance).toBe(ledgerSummary(prev, []).withoutAssets);
    expect(next).toMatchObject({ month: "2026-12", wageReceived: false, shareReceived: false });
    expect(next.subscriptions.map((s) => [s.amount, s.done])).toEqual([
      [10_000, false],
      [5_000, false],
    ]);
    expect(prev.subscriptions[1]!.done).toBe(true);
    expect(validateLedger({ months: [prev, next] })).toBeNull();
  });

  it("마지막 달 다음을 만들되 비운 달은 건너뛴다", () => {
    expect(nextLedgerMonth([], "2026-12")).toBe("2026-12");
    expect(nextLedgerMonth([month({ month: "2026-12" })], "2026-12")).toBe("2027-01");
    expect(nextLedgerMonth([month({ month: "2026-08" })], "2026-12")).toBe("2026-12");
  });
});

it("서버가 거부하는 값을 거부한다", () => {
  const entry = { id: "x", name: "", amount: 0, done: false };
  for (const months of [
    [month(), month()],
    [month({ month: "2026-13" })],
    [month({ balance: 0.5 })],
    [month({ hourlyWage: 0 })],
    [month({ workHours: 1.2 })],
    [month({ wageSource: "next" as "manual" })],
    [month({ bills: [entry], subscriptions: [entry] })],
    [month({ bills: [{ ...entry, amount: -1 }] })],
    [month({ bills: [{ ...entry, name: "가".repeat(41) }] })],
    [month({ items: [{ ...entry, kind: "toString" as "asset" }] })],
  ])
    expect(validateLedger({ months })).not.toBeNull();
});
