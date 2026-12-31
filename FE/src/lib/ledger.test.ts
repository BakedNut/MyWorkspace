import { describe, expect, it } from "vitest";
import { seedLedger, seedWorkPlan } from "@/api/mock/seed";
import type { LedgerCurrency, LedgerMonth } from "@/types/domain";
import {
  isCurrencyAmount,
  ledgerSummary,
  ledgerWage,
  needsRates,
  newLedgerMonth,
  nextLedgerMonth,
  normalizeLedger,
  roundCurrency,
  validateLedger,
  type LedgerContext,
} from "./ledger";

const month = (patch: Partial<LedgerMonth> = {}): LedgerMonth => ({
  ...seedLedger().months[0]!,
  month: "2026-11",
  ...patch,
});

const NONE: LedgerContext = { plans: [], rates: undefined };
const DEFAULTS = { defaultAllowance: 450_000, defaultRent: 0 };
const RATES = { JPY: 9.1, USD: 1_400.5, INR: 16, ARS: 1 };

describe("ledgerSummary", () => {
  it("현재 잔액에서 처리하지 않은 행을 차례로 더하고 뺀다", () => {
    const s = ledgerSummary(month(), NONE);
    expect(s.rows.map((r) => [r.name, r.amount, r.balance])).toEqual([
      ["월급", 400_000, 1_400_000],
      ["용돈", 200_000, 1_600_000],
      ["월세·공과금", -380_001, 1_219_999],
      ["구독", -10_000, 1_209_999],
      ["식비+생활비", 0, 1_209_999],
      ["중고 판매", 30_000, 1_239_999],
      ["식비", -150_000, 1_089_999],
      ["외화", 100_000, 1_189_999],
    ]);
    expect(s).toMatchObject({
      income: 630_000,
      expense: 540_001,
      assets: 100_000,
      expected: 1_189_999,
      withoutAssets: 1_089_999,
      subscriptionsTotal: 15_000,
    });
  });

  it("처리한 항목은 계산에서 뺀다", () => {
    const base = month();
    const paid = {
      ...base,
      wageReceived: true,
      bills: base.bills.map((b) => ({ ...b, done: true })),
    };
    expect(ledgerSummary(paid, NONE).expected).toBe(1_170_000);
  });
});

it("처리한 따로 둔 돈도 제외 잔액에서 빼 새 달에 두 번 더하지 않는다", () => {
  const items = [
    { id: "a", name: "외화", kind: "asset" as const, amount: 100_000, done: true },
    { id: "b", name: "저금", kind: "asset" as const, amount: 50_000, done: false },
  ];
  const prev = month({
    balance: 1_000_000,
    items,
    bills: [],
    subscriptions: [],
    wageReceived: true,
    allowanceReceived: true,
  });
  expect(ledgerSummary(prev, NONE)).toMatchObject({
    expected: 1_050_000,
    assets: 150_000,
    withoutAssets: 900_000,
  });
  const next = newLedgerMonth("2026-12", prev, NONE, DEFAULTS);
  expect(next.balance).toBe(900_000);
  expect(
    ledgerSummary({ ...next, wageReceived: true, allowanceReceived: true }, NONE).expected,
  ).toBe(1_050_000);
});

describe("식비+생활비", () => {
  const spendings = [
    { id: "p1", name: "시장", amount: 12_000 },
    { id: "p2", name: "", amount: 3_500 },
  ];
  const living = (patch: Partial<LedgerMonth>) => {
    const s = ledgerSummary(month(patch), NONE);
    const base = ledgerSummary(month(), NONE).expected;
    const { amount, done } = s.rows.find((r) => r.id === "living")!;
    return { amount, done, left: s.livingLeft, change: s.expected - base };
  };

  it("쓴 돈을 뺀 나머지만 지출로 빼고, 처리하면 빼지 않는다", () => {
    const patch = { livingBudget: 400_000, spendings };
    const left = { amount: -384_500, left: 384_500 };
    expect(living(patch)).toEqual({ ...left, done: false, change: -384_500 });
    expect(living({ ...patch, livingDone: true })).toEqual({ ...left, done: true, change: 0 });
  });

  it("기본 금액을 넘겨 써도 예상 잔액이 늘지 않는다", () => {
    expect(living({ livingBudget: 10_000, spendings })).toMatchObject({ left: -5_500, change: 0 });
  });

  it("새 달은 기본 금액만 이어받고 쓴 돈과 처리 표시를 지운다", () => {
    const prev = month({ livingBudget: 400_000, livingDone: true, spendings });
    expect(newLedgerMonth("2026-12", prev, NONE, DEFAULTS)).toMatchObject({
      livingBudget: 400_000,
      livingDone: false,
      spendings: [],
    });
  });
});

describe("기본 월세", () => {
  const bills = (prev: LedgerMonth | undefined, defaultRent: number) =>
    newLedgerMonth("2026-12", prev, NONE, { ...DEFAULTS, defaultRent }).bills.map((b) => [
      b.name,
      b.amount,
      b.done,
    ]);

  it("새 달의 월세를 기본값으로 바꾸고 다른 요금은 이어받는다", () => {
    const paid = month().bills.map((b) => ({ ...b, done: true }));
    expect(bills(month({ bills: paid }), 310_000)).toEqual([
      ["월세", 310_000, false],
      ["관리비", 80_001, false],
    ]);
    expect(bills(month(), 0)[0]).toEqual(["월세", 300_000, false]);
  });

  it("월세가 없으면 맨 앞에 만들고, 0원이면 만들지 않는다", () => {
    const noRent = month({ bills: month().bills.slice(1) });
    expect(bills(noRent, 310_000).map(([name]) => name)).toEqual(["월세", "관리비"]);
    expect(bills(undefined, 310_000)).toEqual([["월세", 310_000, false]]);
    expect(bills(undefined, 0)).toEqual([]);
  });
});

describe("행 순서", () => {
  it("옮긴 순서로 잔액을 쌓고, 순서에 없는 행은 기본 순서로 뒤에 둔다", () => {
    const base = ledgerSummary(month(), NONE);
    const s = ledgerSummary(month({ rowOrder: ["i2", "지운 항목", "bills"] }), NONE);
    expect(s.rows.map((r) => [r.id, r.balance]).slice(0, 4)).toEqual([
      ["i2", 850_000],
      ["bills", 469_999],
      ["wage", 869_999],
      ["allowance", 1_069_999],
    ]);
    expect(s.rows).toHaveLength(base.rows.length);
    expect(s.expected).toBe(base.expected);
    expect(s.withoutAssets).toBe(base.withoutAssets);
  });

  it("새 달이 앞 달 순서를 이어받는다", () => {
    const prev = month({ rowOrder: ["i2", "wage"] });
    expect(newLedgerMonth("2026-12", prev, NONE, DEFAULTS).rowOrder).toEqual(["i2", "wage"]);
  });
});

describe("구독 통화", () => {
  const sub = (currency: LedgerCurrency, amount: number) => ({
    id: currency,
    name: currency,
    currency,
    amount,
    done: false,
  });

  it("외화를 환율로 바꿔 원 단위로 반올림해 더한다", () => {
    const m = month({
      subscriptions: [
        sub("KRW", 5_000),
        sub("JPY", 980), // 8,918
        sub("USD", 9.99), // 13,990.995
        sub("INR", 149.5), // 2,392
        sub("ARS", 100.01), // 100.01
      ],
    });
    const s = ledgerSummary(m, { plans: [], rates: RATES });
    expect(s.subscriptionsTotal).toBe(5_000 + 8_918 + 13_991 + 2_392 + 100);
    expect(s.rows.find((r) => r.id === "subscriptions")!.amount).toBe(-30_401);
  });

  it("아직 내지 않은 외화 구독이 있을 때만 환율이 필요하다", () => {
    expect(needsRates(month())).toBe(false);
    expect(needsRates(month({ subscriptions: [sub("USD", 20)] }))).toBe(true);
    expect(needsRates(month({ subscriptions: [{ ...sub("USD", 20), done: true }] }))).toBe(false);
  });

  it("통화마다 허용하는 소수 자릿수가 다르다", () => {
    expect(isCurrencyAmount(9.99, "USD")).toBe(true);
    expect(isCurrencyAmount(9.999, "USD")).toBe(false);
    expect(isCurrencyAmount(9.5, "JPY")).toBe(false);
    expect(isCurrencyAmount(Number.NaN, "USD")).toBe(false);
    expect(roundCurrency(9.99, "KRW")).toBe(10);
  });
});

it("용돈·통화·행 순서·생활비가 생기기 전에 저장한 가계부를 채운다", () => {
  const { allowance: _a, allowanceReceived: _r, rowOrder: _o, subscriptions, ...rest } = month();
  const { livingBudget: _b, livingDone: _d, spendings: _s, ...old } = rest;
  const stored = {
    months: [{ ...old, subscriptions: subscriptions.map(({ currency: _c, ...s }) => s) }],
  };
  const ledger = normalizeLedger(stored);
  expect(ledger.defaultAllowance).toBe(500_000);
  expect(ledger.months[0]).toEqual(month({ allowance: 500_000 }));
  expect(normalizeLedger(ledger)).toEqual(ledger);
  expect(normalizeLedger({ months: [] })).toEqual({
    defaultAllowance: 500_000,
    defaultRent: 0,
    months: [],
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
    const prev = month({ wageReceived: true });
    const next = newLedgerMonth("2026-12", prev, NONE, DEFAULTS);
    expect(next.balance).toBe(ledgerSummary(prev, NONE).withoutAssets);
    expect(next.allowance).toBe(450_000);
    expect(next).toMatchObject({
      month: "2026-12",
      allowanceReceived: false,
      wageReceived: false,
    });
    expect(next.subscriptions.map((s) => [s.amount, s.done])).toEqual([
      [10_000, false],
      [5_000, false],
    ]);
    expect(prev.subscriptions[1]!.done).toBe(true);
    expect(
      validateLedger({ defaultAllowance: 0, defaultRent: 0, months: [prev, next] }),
    ).toBeNull();
  });

  it("요금·구독 묶음은 일부만 처리하면 남은 금액, 모두 처리하면 전체 금액을 처리한 행으로 보여 준다", () => {
    const [first, second] = month().subscriptions;
    const row = (subscriptions: LedgerMonth["subscriptions"]) =>
      ledgerSummary(month({ subscriptions }), NONE).rows.find((r) => r.id === "subscriptions")!;
    expect(row([first!, second!])).toMatchObject({ amount: -10_000, done: false, mixed: true });
    expect(row([{ ...first!, done: true }, second!])).toMatchObject({
      amount: -15_000,
      done: true,
      mixed: false,
      balance: 1_219_999,
    });
    expect(row([])).toMatchObject({ amount: 0, done: false, mixed: false });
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
    [month({ livingBudget: -1 })],
    [month({ spendings: [{ id: "p", name: "", amount: 0.5 }] })],
    [month({ spendings: [{ id: "b1", name: "", amount: 0 }] })],
    [month({ allowance: -1 })],
    [month({ subscriptions: [{ ...entry, currency: "JPY", amount: 0.5 }] })],
    [month({ subscriptions: [{ ...entry, currency: "USD", amount: 9.999 }] })],
    [month({ subscriptions: [{ ...entry, currency: "EUR" as "USD" }] })],
    [month({ wageSource: "next" as "manual" })],
    [month({ bills: [entry], subscriptions: [{ ...entry, currency: "KRW" }] })],
    [month({ bills: [{ ...entry, amount: -1 }] })],
    [month({ bills: [{ ...entry, name: "가".repeat(41) }] })],
    [month({ items: [{ ...entry, kind: "toString" as "asset" }] })],
  ])
    expect(validateLedger({ defaultAllowance: 0, defaultRent: 0, months })).not.toBeNull();
});
