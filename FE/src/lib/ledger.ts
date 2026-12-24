import type {
  Ledger,
  LedgerEntry,
  LedgerItem,
  LedgerKind,
  LedgerMonth,
  LedgerWageSource,
  WorkPlan,
} from "@/types/domain";
import { addMonth, DEFAULT_WAGE, monthSummary } from "./work-plan";

export const LEDGER_KINDS: Record<LedgerKind, string> = {
  income: "수입",
  expense: "지출",
  asset: "따로 둔 돈",
};

export const WAGE_SOURCES: Record<LedgerWageSource, string> = {
  previous: "지난달 근로장학",
  current: "이번 달 근로장학",
  manual: "직접 입력",
};

/** 서버(Ledger)가 받는 상한. */
export const MAX_MONTHS = 120;
export const MAX_ENTRIES = 50;
export const MAX_ITEMS = 100;
const MAX_AMOUNT = 1_000_000_000_000;

export const isBalance = (n: number) => Number.isInteger(n) && Math.abs(n) <= MAX_AMOUNT;
export const isAmount = (n: number) => isBalance(n) && n >= 0;
export const isWage = (n: number) => Number.isInteger(n) && n >= 1 && n <= 1_000_000;
export const isWorkHours = (n: number) => n >= 0 && n <= 744 && Number.isInteger(n * 2);

const sum = (entries: LedgerEntry[]) => entries.reduce((total, e) => total + e.amount, 0);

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
    hours: parts.reduce((total, p) => total + p.counted, 0),
    pay: Math.round(parts.reduce((total, p) => total + p.pay, 0)),
  };
}

export interface LedgerRow {
  id: string;
  name: string;
  /** 들어오면 +, 나가면 −. */
  amount: number;
  done: boolean;
  /** 이 행까지 더하고 뺀 예상 잔액. 처리한 행은 더하지 않는다. */
  balance: number;
  item?: LedgerItem;
}

/**
 * 현재 잔액에서 아직 처리하지 않은 행을 차례로 더하고 뺀다. 공동 요금은 내가 전액 내고 절반을
 * 형에게 받는 것으로 계산한다. 둘 다 처리하지 않았으면 절반만 내는 것과 같다.
 */
export function ledgerSummary(m: LedgerMonth, plans: WorkPlan[]) {
  const wage = ledgerWage(m, plans);
  const billsTotal = sum(m.bills);
  const share = Math.floor(billsTotal / 2);
  const unpaidBills = sum(m.bills.filter((b) => !b.done));
  const subscriptionsTotal = sum(m.subscriptions);
  const unpaidSubscriptions = sum(m.subscriptions.filter((s) => !s.done));

  let balance = m.balance;
  let income = 0;
  let expense = 0;
  let assets = 0;
  const rows: LedgerRow[] = [];
  const add = (row: Omit<LedgerRow, "balance">) => {
    if (!row.done) {
      balance += row.amount;
      if (row.item?.kind === "asset") assets += row.amount;
      else if (row.amount > 0) income += row.amount;
      else expense -= row.amount;
    }
    rows.push({ ...row, balance });
  };
  add({ id: "wage", name: "월급", amount: wage.pay, done: m.wageReceived });
  // 요금·구독은 항목별로 처리하므로 남은 금액만 뺀다.
  add({ id: "bills", name: "월세·공과금", amount: 0 - unpaidBills, done: false });
  add({ id: "share", name: "형에게 받을 돈", amount: share, done: m.shareReceived });
  add({ id: "subscriptions", name: "구독", amount: 0 - unpaidSubscriptions, done: false });
  for (const item of m.items)
    add({
      id: item.id,
      name: item.name,
      amount: item.kind === "expense" ? 0 - item.amount : item.amount,
      done: item.done,
      item,
    });

  return {
    rows,
    wage,
    billsTotal,
    share,
    subscriptionsTotal,
    unpaidSubscriptions,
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

/** 앞 달의 항목과 금액을 이어받고 처리 표시는 모두 지운다. 잔액은 앞 달의 예상 잔액으로 시작한다. */
export function newLedgerMonth(
  month: string,
  prev: LedgerMonth | undefined,
  plans: WorkPlan[],
): LedgerMonth {
  const reset = <T extends LedgerEntry>(entries: T[]) =>
    entries.map((e) => ({ ...e, done: false }));
  return {
    month,
    // 따로 둔 돈은 항목으로 다시 더하므로 시작 잔액에서 뺀다.
    balance: prev ? ledgerSummary(prev, plans).withoutAssets : 0,
    wageSource: prev?.wageSource ?? "previous",
    hourlyWage: prev?.hourlyWage ?? DEFAULT_WAGE,
    workHours: prev?.workHours ?? 0,
    wageReceived: false,
    bills: reset(prev?.bills ?? []),
    shareReceived: false,
    subscriptions: reset(prev?.subscriptions ?? []),
    items: reset(prev?.items ?? []),
  };
}

/** 서버(LedgerService)와 같은 규칙. 목업에서 쓴다. */
export function validateLedger(input: Ledger): string | null {
  if (input.months.length > MAX_MONTHS) return `가계부는 ${MAX_MONTHS}개월까지 저장할 수 있습니다.`;
  for (const [i, m] of input.months.entries()) {
    if (
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(m.month) ||
      (i > 0 && input.months[i - 1]!.month >= m.month)
    )
      return "가계부 달은 겹치지 않게 순서대로 저장해야 합니다.";
    if (!isBalance(m.balance) || !isWage(m.hourlyWage)) return "잔액과 시급을 확인하세요.";
    if (!Object.hasOwn(WAGE_SOURCES, m.wageSource)) return "월급 계산 방식을 확인하세요.";
    if (!isWorkHours(m.workHours)) return "근로 시간은 0~744시간, 30분 단위로 입력하세요.";
    if (
      m.bills.length > MAX_ENTRIES ||
      m.subscriptions.length > MAX_ENTRIES ||
      m.items.length > MAX_ITEMS
    )
      return "항목이 너무 많습니다.";
    const entries = [...m.bills, ...m.subscriptions, ...m.items];
    if (new Set(entries.map((e) => e.id)).size !== entries.length)
      return "항목 식별자가 중복됩니다.";
    if (!entries.every((e) => e.name.length <= 40 && isAmount(e.amount)))
      return "항목 이름과 금액을 확인하세요.";
    if (!m.items.every((e) => Object.hasOwn(LEDGER_KINDS, e.kind)))
      return "항목 종류를 확인하세요.";
  }
  return null;
}
