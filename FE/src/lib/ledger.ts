import type {
  ExchangeRates,
  Ledger,
  LedgerCurrency,
  LedgerEntry,
  LedgerItem,
  LedgerKind,
  LedgerMonth,
  LedgerSubscription,
  LedgerWageSource,
  WorkPlan,
} from "@/types/domain";
import { addMonth, DEFAULT_WAGE, monthSummary } from "./work-plan";

export const LEDGER_KINDS: Record<LedgerKind, string> = {
  income: "수입",
  expense: "지출",
  asset: "따로 둔 돈",
};

/** unit은 환율을 보여 줄 때의 기준 수량, decimals는 입력할 수 있는 소수 자릿수. */
export const CURRENCIES: Record<LedgerCurrency, { label: string; unit: number; decimals: 0 | 2 }> =
  {
    KRW: { label: "원", unit: 1, decimals: 0 },
    JPY: { label: "엔", unit: 100, decimals: 0 },
    USD: { label: "달러", unit: 1, decimals: 2 },
    INR: { label: "루피", unit: 1, decimals: 2 },
    ARS: { label: "페소", unit: 1, decimals: 2 },
  };

export const DEFAULT_ALLOWANCE = 500_000;

export const WAGE_SOURCES: Record<LedgerWageSource, string> = {
  previous: "지난달 근로장학",
  current: "이번 달 근로장학",
  manual: "직접 입력",
};

/** 서버(Ledger)가 받는 상한. */
export const MAX_MONTHS = 120;
export const MAX_ENTRIES = 50;
export const MAX_ITEMS = 100;
export const MAX_SPENDINGS = 200;
/** 항목과 고정 행 5개. */
const MAX_ROWS = MAX_ITEMS + 5;
const MAX_AMOUNT = 1_000_000_000_000;

export const isBalance = (n: number) => Number.isInteger(n) && Math.abs(n) <= MAX_AMOUNT;
export const isAmount = (n: number) => isBalance(n) && n >= 0;
export const isWage = (n: number) => Number.isInteger(n) && n >= 1 && n <= 1_000_000;
export const isWorkHours = (n: number) => n >= 0 && n <= 744 && Number.isInteger(n * 2);

/** 통화가 허용하는 소수 자릿수로 맞춘다. */
export const roundCurrency = (n: number, currency: LedgerCurrency) =>
  CURRENCIES[currency].decimals ? Math.round(n * 100) / 100 : Math.round(n);
export const isCurrencyAmount = (n: number, currency: LedgerCurrency) =>
  n >= 0 && n <= MAX_AMOUNT && roundCurrency(n, currency) === n;

const total = (amounts: number[]) => amounts.reduce((a, b) => a + b, 0);

/** 예상 잔액 계산에 쓰는 가계부 밖의 값. 환율을 아직 못 받았으면 rates가 없다. */
export interface LedgerContext {
  plans: WorkPlan[];
  rates: ExchangeRates["rates"] | undefined;
}

/** 구독의 원화 금액. 환율이 없으면 0이다. */
export const subscriptionWon = (
  s: Pick<LedgerSubscription, "amount" | "currency">,
  rates: LedgerContext["rates"],
) => (s.currency === "KRW" ? s.amount : Math.round(s.amount * (rates?.[s.currency] ?? 0)));

/** 아직 내지 않은 외화 구독이 있어 환율이 있어야 예상 잔액이 맞는지. */
export const needsRates = (m: LedgerMonth) =>
  m.subscriptions.some((s) => !s.done && s.currency !== "KRW" && s.amount > 0);

/** 월급. 근로장학에서 가져오면 그 근무 달이 든 계획의 인정 시간과 급여를 더한다. */
export function ledgerWage(m: LedgerMonth, plans: WorkPlan[]) {
  if (m.wageSource === "manual")
    return { workMonth: null, hours: m.workHours, pay: Math.round(m.hourlyWage * m.workHours) };
  const workMonth = m.wageSource === "previous" ? addMonth(m.month, -1) : m.month;
  // 학기가 바뀌는 달은 두 계획에 나뉘어 있을 수 있다.
  const parts = plans.flatMap((plan) =>
    plan.months.filter((x) => x.month === workMonth).map((x) => monthSummary(plan, x)),
  );
  return {
    workMonth,
    hours: total(parts.map((p) => p.counted)),
    pay: Math.round(total(parts.map((p) => p.pay))),
  };
}

export interface LedgerRow {
  id: string;
  name: string;
  /** 들어오면 +, 나가면 −. */
  amount: number;
  done: boolean;
  /** 묶음 행(요금·구독)에서 일부만 처리했는지. */
  mixed?: boolean;
  /** 이 행까지 더하고 뺀 예상 잔액. 처리한 행은 더하지 않는다. */
  balance: number;
  item?: LedgerItem;
}

/**
 * 현재 잔액에서 아직 처리하지 않은 행을 차례로 더하고 뺀다.
 */
export function ledgerSummary(m: LedgerMonth, { plans, rates }: LedgerContext) {
  const wage = ledgerWage(m, plans);
  const bills = m.bills.map((b) => ({ won: b.amount, done: b.done }));
  const subscriptions = m.subscriptions.map((s) => ({
    won: subscriptionWon(s, rates),
    done: s.done,
  }));
  const billsTotal = total(bills.map((b) => b.won));

  const unordered: Omit<LedgerRow, "balance">[] = [];
  const add = (row: Omit<LedgerRow, "balance">) => unordered.push(row);
  // 요금·구독은 항목별로도 처리하므로 남은 금액만 뺀다. 모두 처리하면 전체 금액을 처리한 행으로 둔다.
  const addGroup = (id: string, name: string, entries: { won: number; done: boolean }[]) => {
    const unpaid = entries.filter((e) => !e.done);
    const done = entries.length > 0 && unpaid.length === 0;
    add({
      id,
      name,
      amount: 0 - total((done ? entries : unpaid).map((e) => e.won)),
      done,
      mixed: !done && unpaid.length < entries.length,
    });
  };
  add({ id: "wage", name: "월급", amount: wage.pay, done: m.wageReceived });
  add({ id: "allowance", name: "용돈", amount: m.allowance, done: m.allowanceReceived });
  addGroup("bills", "월세·공과금", bills);
  addGroup("subscriptions", "구독", subscriptions);
  // 쓴 돈은 이미 현재 잔액에서 빠졌으므로 남은 금액만 뺀다. 넘겨 썼으면 더 뺄 돈이 없다.
  const spent = total(m.spendings.map((x) => x.amount));
  const livingLeft = m.livingBudget - spent;
  add({
    id: "living",
    name: "식비+생활비",
    amount: 0 - Math.max(livingLeft, 0),
    done: m.livingDone,
  });
  for (const item of m.items)
    add({
      id: item.id,
      name: item.name,
      amount: item.kind === "expense" ? 0 - item.amount : item.amount,
      done: item.done,
      item,
    });

  let balance = m.balance;
  let income = 0;
  let expense = 0;
  const position = new Map(m.rowOrder.map((id, i) => [id, i]));
  const at = (row: { id: string }) => position.get(row.id) ?? position.size;
  const rows = unordered
    .sort((a, b) => at(a) - at(b))
    .map((row): LedgerRow => {
      if (!row.done) {
        balance += row.amount;
        if (row.item?.kind === "asset") return { ...row, balance };
        if (row.amount > 0) income += row.amount;
        else expense -= row.amount;
      }
      return { ...row, balance };
    });

  // 처리한 따로 둔 돈은 현재 잔액에 들어 있으므로, 뺄 때는 처리 여부와 관계없이 모두 뺀다.
  const assets = total(m.items.filter((i) => i.kind === "asset").map((i) => i.amount));
  return {
    rows,
    wage,
    billsTotal,
    spent,
    livingLeft,
    subscriptionsTotal: total(subscriptions.map((x) => x.won)),
    unpaidSubscriptions: total(subscriptions.filter((x) => !x.done).map((x) => x.won)),
    income,
    expense,
    assets,
    expected: balance,
    withoutAssets: balance - assets,
  };
}

/** 다음에 만들 달. 마지막 달 다음이며, 몇 달 비웠으면 이번 달이다. */
export function nextLedgerMonth(months: LedgerMonth[], current: string) {
  const last = months.at(-1);
  if (!last) return current;
  const next = addMonth(last.month, 1);
  return next > current ? next : current;
}

/** 기본 월세를 ‘월세’ 요금에 넣는다. 그 요금이 없으면 맨 앞에 만든다. */
function withRent(bills: LedgerEntry[], amount: number, month: string): LedgerEntry[] {
  const isRent = (b: LedgerEntry) => b.name.trim() === "월세";
  if (!amount) return bills;
  if (bills.some(isRent)) return bills.map((b) => (isRent(b) ? { ...b, amount } : b));
  if (bills.length >= MAX_ENTRIES) return bills;
  return [{ id: `rent-${month}`, name: "월세", amount, done: false }, ...bills];
}

/** 앞 달의 항목과 금액, 행 순서를 이어받고 처리 표시와 생활비에서 쓴 돈은 모두 지운다. 잔액은 앞 달 예상 잔액, 용돈과 월세는 기본값으로 시작한다. */
export function newLedgerMonth(
  month: string,
  prev: LedgerMonth | undefined,
  context: LedgerContext,
  defaults: Pick<Ledger, "defaultAllowance" | "defaultRent">,
): LedgerMonth {
  const reset = <T extends LedgerEntry>(entries: T[]) =>
    entries.map((e) => ({ ...e, done: false }));
  return {
    month,
    // 따로 둔 돈은 항목으로 다시 더하므로 시작 잔액에서 뺀다.
    balance: prev ? ledgerSummary(prev, context).withoutAssets : 0,
    wageSource: prev?.wageSource ?? "previous",
    hourlyWage: prev?.hourlyWage ?? DEFAULT_WAGE,
    workHours: prev?.workHours ?? 0,
    wageReceived: false,
    allowance: defaults.defaultAllowance,
    allowanceReceived: false,
    bills: withRent(reset(prev?.bills ?? []), defaults.defaultRent, month),
    subscriptions: reset(prev?.subscriptions ?? []),
    items: reset(prev?.items ?? []),
    rowOrder: prev?.rowOrder ?? [],
    livingBudget: prev?.livingBudget ?? 0,
    livingDone: false,
    spendings: [],
  };
}

type Stored<T, K extends keyof T> = Omit<T, K> & { [P in K]?: T[P] | null };
type StoredMonth = Stored<
  Omit<LedgerMonth, "subscriptions"> & { subscriptions: Stored<LedgerSubscription, "currency">[] },
  "allowance" | "allowanceReceived" | "rowOrder" | "livingBudget" | "livingDone" | "spendings"
>;

/** 첫 문서(V11)와 용돈·통화·행 순서·생활비가 생기기 전에 저장한 달의 빈 필드를 채운다. */
export function normalizeLedger(
  input: Stored<
    Omit<Ledger, "months"> & { months: StoredMonth[] },
    "defaultAllowance" | "defaultRent"
  >,
): Ledger {
  const defaultAllowance = input.defaultAllowance ?? DEFAULT_ALLOWANCE;
  return {
    defaultAllowance,
    defaultRent: input.defaultRent ?? 0,
    months: input.months.map((m) => ({
      ...m,
      allowance: m.allowance ?? defaultAllowance,
      allowanceReceived: m.allowanceReceived ?? false,
      rowOrder: m.rowOrder ?? [],
      livingBudget: m.livingBudget ?? 0,
      livingDone: m.livingDone ?? false,
      spendings: m.spendings ?? [],
      subscriptions: m.subscriptions.map((s) => ({ ...s, currency: s.currency ?? "KRW" })),
    })),
  };
}

/** 서버(LedgerService)와 같은 규칙. 목업에서 쓴다. */
export function validateLedger(input: Ledger): string | null {
  if (input.months.length > MAX_MONTHS) return `가계부는 ${MAX_MONTHS}개월까지 저장할 수 있습니다.`;
  if (!isAmount(input.defaultAllowance) || !isAmount(input.defaultRent))
    return "기본 용돈과 기본 월세를 확인하세요.";
  for (const [i, m] of input.months.entries()) {
    if (
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(m.month) ||
      (i > 0 && input.months[i - 1]!.month >= m.month)
    )
      return "가계부 달은 겹치지 않게 순서대로 저장해야 합니다.";
    if (!isBalance(m.balance) || !isWage(m.hourlyWage)) return "잔액과 시급을 확인하세요.";
    if (!isAmount(m.allowance) || !isAmount(m.livingBudget))
      return "용돈과 식비+생활비를 확인하세요.";
    if (!Object.hasOwn(WAGE_SOURCES, m.wageSource)) return "월급 계산 방식을 확인하세요.";
    if (!isWorkHours(m.workHours)) return "근로 시간은 0~744시간, 30분 단위로 입력하세요.";
    if (
      m.bills.length > MAX_ENTRIES ||
      m.subscriptions.length > MAX_ENTRIES ||
      m.items.length > MAX_ITEMS ||
      m.rowOrder.length > MAX_ROWS ||
      m.spendings.length > MAX_SPENDINGS
    )
      return "항목이 너무 많습니다.";
    const entries = [...m.bills, ...m.subscriptions, ...m.items, ...m.spendings];
    if (new Set(entries.map((e) => e.id)).size !== entries.length)
      return "항목 식별자가 중복됩니다.";
    if (
      !entries.every((e) => e.name.length <= 40) ||
      ![...m.bills, ...m.items, ...m.spendings].every((e) => isAmount(e.amount)) ||
      !m.subscriptions.every(
        (s) => Object.hasOwn(CURRENCIES, s.currency) && isCurrencyAmount(s.amount, s.currency),
      )
    )
      return "항목 이름과 금액을 확인하세요.";
    if (!m.items.every((e) => Object.hasOwn(LEDGER_KINDS, e.kind)))
      return "항목 종류를 확인하세요.";
  }
  return null;
}
