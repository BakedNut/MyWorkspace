import type { DateKey, WorkMonth, WorkPlan, WorkPlans, WorkWeekTag } from "@/types/domain";
import { addDays, makeKey, weekday } from "./time";

export const WEEK_TAGS: Record<WorkWeekTag, { label: string; className: string }> = {
  "mon-thu": { label: "월 - 목 근로 주", className: "bg-background" },
  "mon-fri": { label: "월 - 금 근로 주", className: "bg-warning/25" },
  semester: { label: "학기 중 근로 주", className: "bg-muted" },
};

export const VACATION_DEFAULTS = [7, 7, 7, 7, 7, 0, 0];

export const isDayHours = (h: number) =>
  Number.isFinite(h) && h >= 0 && h <= 24 && Number.isInteger(h * 2);

export function addMonth(month: string, delta: number) {
  const [y = NaN, m = NaN] = month.split("-").map(Number);
  return makeKey(y, m + delta, 1).slice(0, 7);
}

/** 월요일 시작 주 행. 다른 달 날짜는 null. */
export function monthWeeks(month: string): (DateKey | null)[][] {
  const first = `${month}-01`;
  const start = addDays(first, -((weekday(first) + 6) % 7));
  const rows: (DateKey | null)[][] = [];
  for (let day = start; day.startsWith(month) || day < first;) {
    const row: (DateKey | null)[] = [];
    for (let i = 0; i < 7; i++, day = addDays(day, 1)) row.push(day.startsWith(month) ? day : null);
    rows.push(row);
  }
  return rows;
}

export const DEFAULT_WAGE = 10320;

export const inPlan = (plan: Pick<WorkPlan, "start" | "end">, key: DateKey) =>
  key >= plan.start && key <= plan.end;

/** 그 달 N째 주(0부터)의 첫날·끝날. 다른 달 날짜는 제외한다. */
export function weekRange(month: string, index: number) {
  const row = (monthWeeks(month)[index] ?? []).filter((k): k is DateKey => k !== null);
  return { first: row[0], last: row.at(-1) };
}

/** 날짜가 그 달의 몇째 주(0부터)인지. */
export const weekIndexOf = (key: DateKey) =>
  monthWeeks(key.slice(0, 7)).findIndex((row) => row.includes(key));

export function monthsBetween(start: DateKey, end: DateKey) {
  const months = [start.slice(0, 7)];
  while (months.at(-1)! < end.slice(0, 7)) months.push(addMonth(months.at(-1)!, 1));
  return months;
}

export function planYears(start: DateKey, end: DateKey) {
  const years: string[] = [];
  for (let y = Number(start.slice(0, 4)); y <= Number(end.slice(0, 4)); y++) years.push(String(y));
  return years;
}

export const wageOf = (plan: WorkPlan, month: string) => plan.hourlyWages[month.slice(0, 4)] ?? 0;

export const isVacation = (plan: Pick<WorkPlan, "vacationStart">, key: DateKey) =>
  key >= plan.vacationStart;

/** 방학 시작 전 날짜의 합계에만 월 상한을 적용하고 방학 날짜는 그대로 더한다. */
export function monthSummary(plan: WorkPlan, m: WorkMonth) {
  let semester = 0;
  let vacation = 0;
  // 계획 기간 밖의 주는 null.
  const weeks = monthWeeks(m.month).map((row) => {
    const days = row.filter((key): key is DateKey => key !== null && inPlan(plan, key));
    for (const key of days) {
      if (isVacation(plan, key)) vacation += plan.hours[key] ?? 0;
      else semester += plan.hours[key] ?? 0;
    }
    return days.length ? days.reduce((sum, key) => sum + (plan.hours[key] ?? 0), 0) : null;
  });
  const total = semester + vacation;
  const counted = Math.min(semester, plan.semesterCap) + vacation;
  const wage = wageOf(plan, m.month);
  return {
    weeks,
    semester,
    vacation,
    total,
    counted,
    capped: counted < total,
    wage,
    pay: counted * wage,
  };
}

export function planSummary(plan: WorkPlan) {
  const months = plan.months.map((m) => monthSummary(plan, m));
  const used = months.reduce((a, s) => a + s.counted, 0);
  return {
    months,
    used,
    remaining: plan.totalHours - used,
    pay: months.reduce((a, s) => a + s.pay, 0),
  };
}

/**
 * 그 달의 계획 기간 날짜를 덮어쓴다. 방학 전은 학기 중 기본 시간, 방학부터는 방학 기본 시간을 쓰고
 * 주말과 공휴일은 0으로 둔다.
 */
export function fillMonth(plan: WorkPlan, m: WorkMonth, holidays: ReadonlySet<DateKey>): WorkPlan {
  const hours = { ...plan.hours };
  for (const key of monthWeeks(m.month).flat()) {
    if (!key || !inPlan(plan, key)) continue;
    const defaults = isVacation(plan, key) ? plan.vacationDefaults : plan.defaults;
    const day = (weekday(key) + 6) % 7; // 월요일 0
    // 주말 기본 시간은 입력받지 않으므로 예전에 저장된 값이 있어도 쓰지 않는다.
    hours[key] = holidays.has(key) || day >= 5 ? 0 : (defaults[day] ?? 0);
  }
  return { ...plan, hours };
}

/** 주 분류 기본값: 방학 전 주는 "학기 중 근로 주", 방학 주부터는 "월 - 목 근로 주". */
export function defaultWeekTag(month: string, index: number, vacationStart: DateKey) {
  const { first } = weekRange(month, index);
  if (!first) return null;
  return first < vacationStart ? "semester" : "mon-thu";
}

export function newMonth(month: string, vacationStart: DateKey): WorkMonth {
  return {
    month,
    weekTags: Array.from({ length: 6 }, (_, i) => defaultWeekTag(month, i, vacationStart)),
  };
}

/**
 * 방학 시작 주를 옮길 때 기본값 그대로인 주(또는 분류 없음)만 새 기본값으로 바꾼다.
 * 직접 고른 다른 분류는 유지한다.
 */
export function retagMonths(months: WorkMonth[], from: DateKey, to: DateKey): WorkMonth[] {
  return months.map((m) => ({
    ...m,
    weekTags: m.weekTags.map((tag, i) =>
      tag === null || tag === defaultWeekTag(m.month, i, from)
        ? defaultWeekTag(m.month, i, to)
        : tag,
    ),
  }));
}

export function newPlan(
  id: string,
  name: string,
  start: DateKey,
  end: DateKey,
  vacationStart: DateKey,
): WorkPlan {
  return resizePlan(
    {
      id,
      name,
      start,
      end,
      vacationStart,
      hourlyWages: {},
      totalHours: 640,
      semesterCap: 80,
      defaults: [0, 0, 0, 0, 0, 0, 0],
      vacationDefaults: [...VACATION_DEFAULTS],
      months: [],
      hours: {},
    },
    start,
    end,
  );
}

/**
 * 기간을 바꿀 때 기존 월 설정·기간 안의 시간·연도별 시급을 유지한다.
 * 새 연도의 시급은 바로 앞 연도 값으로 시작한다.
 */
export function resizePlan(plan: WorkPlan, start: DateKey, end: DateKey): WorkPlan {
  const months = monthsBetween(start, end).map(
    (month) => plan.months.find((m) => m.month === month) ?? newMonth(month, plan.vacationStart),
  );
  const hours = Object.fromEntries(
    Object.entries(plan.hours).filter(([key]) => inPlan({ start, end }, key)),
  );
  const hourlyWages: Record<string, number> = {};
  let previous = Object.values(plan.hourlyWages)[0] ?? DEFAULT_WAGE;
  for (const year of planYears(start, end)) {
    previous = plan.hourlyWages[year] ?? previous;
    hourlyWages[year] = previous;
  }
  return { ...plan, start, end, months, hours, hourlyWages };
}

type LegacyMonth = WorkMonth & {
  type?: "semester" | "vacation";
  defaults?: number[];
  vacationDefaults?: number[];
};
type LegacyPlan = Omit<WorkPlan, "months" | "defaults" | "vacationDefaults"> & {
  hourlyWage?: number;
  defaults?: number[];
  vacationDefaults?: number[];
  months: LegacyMonth[];
};

/** 기간·연도별 시급·방학 시작 주 이전에 저장한 계획을 현재 형식으로 맞춘다. */
export function normalizePlan(plan: LegacyPlan): WorkPlan {
  if (
    plan.start &&
    plan.end &&
    plan.hourlyWages &&
    plan.vacationStart &&
    plan.defaults &&
    plan.vacationDefaults &&
    plan.months.every(
      (m) => !m.defaults && !m.type && m.weekTags.every((t) => t === null || t in WEEK_TAGS),
    )
  )
    return plan as WorkPlan;
  const first = plan.months[0]?.month ?? "";
  const last = plan.months.at(-1)?.month ?? first;
  const start = plan.start ?? `${first}-01`;
  const end = plan.end ?? weekRange(last, monthWeeks(last).length - 1).last!;
  const wage = plan.hourlyWage ?? DEFAULT_WAGE;
  const hourlyWages =
    plan.hourlyWages ?? Object.fromEntries(planYears(start, end).map((y) => [y, wage]));
  // 예전에는 달마다 학기 중·방학을 골랐으므로 첫 방학 달의 1일을 방학 시작으로 본다.
  const firstVacation = plan.months.find((m) => m.type === "vacation")?.month;
  const vacationStart =
    plan.vacationStart ?? (firstVacation ? `${firstVacation}-01` : addDays(end, 1));
  // 예전에는 기본 시간을 달마다 두었으므로 첫 학기 중 달과 첫 방학 달의 값을 계획 기본값으로 쓴다.
  const semesterMonth = plan.months.find((m) => m.defaults && m.type !== "vacation");
  const vacationMonth = plan.months.find((m) => m.type === "vacation");
  const defaults = plan.defaults ?? semesterMonth?.defaults ?? [0, 0, 0, 0, 0, 0, 0];
  const vacationDefaults = plan.vacationDefaults ??
    plan.months.find((m) => m.vacationDefaults)?.vacationDefaults ??
    vacationMonth?.defaults ?? [...VACATION_DEFAULTS];
  const months = plan.months.map((m) => ({
    month: m.month,
    // 없앤 분류(특이 사항, 이전·다음학기)는 분류 없음으로 둔다.
    weekTags: m.weekTags.map((t) => (t !== null && t in WEEK_TAGS ? t : null)),
  }));
  const { hourlyWage: _legacy, ...rest } = plan;
  return {
    ...rest,
    start,
    end,
    vacationStart,
    hourlyWages,
    defaults,
    vacationDefaults,
    months,
  };
}

/** 서버(WorkPlanService)와 같은 규칙. 첫 오류 메시지를 돌려준다. */
export function validatePlans(input: WorkPlans): string | null {
  const ids = new Set<string>();
  for (const plan of input.plans) {
    if (ids.has(plan.id)) return "계획 식별자가 중복됩니다.";
    ids.add(plan.id);
    if (!plan.name.trim() || plan.name.length > 20 || /\p{Cc}/u.test(plan.name))
      return "계획 이름을 줄바꿈 없이 1~20자로 입력하세요.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(plan.start) || !/^\d{4}-\d{2}-\d{2}$/.test(plan.end))
      return "계획 기간을 확인하세요.";
    if (plan.start > plan.end) return "마지막 주는 시작 주보다 늦어야 합니다.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(plan.vacationStart) || plan.vacationStart < plan.start)
      return "방학 시작 주는 계획 시작 주 이후로 정하세요.";
    const years = planYears(plan.start, plan.end);
    const wages = Object.entries(plan.hourlyWages);
    if (
      wages.length !== years.length ||
      !wages.every(([y, w]) => years.includes(y) && Number.isInteger(w) && w > 0 && w <= 1_000_000)
    )
      return "계획 기간의 연도별 시급을 확인하세요.";
    if (!(
      plan.totalHours > 0 &&
      plan.totalHours <= 10_000 &&
      Number.isInteger(plan.totalHours * 2)
    ))
      return "전체 가능 시간을 확인하세요.";
    if (!(
      plan.semesterCap > 0 &&
      plan.semesterCap <= 744 &&
      Number.isInteger(plan.semesterCap * 2)
    ))
      return "학기 중 월 상한을 확인하세요.";
    const first = plan.months[0]?.month;
    if (!first || plan.months.length > 12) return "계획 기간은 1~12개월로 정하세요.";
    if (first !== plan.start.slice(0, 7) || plan.months.at(-1)!.month !== plan.end.slice(0, 7))
      return "계획 월이 기간과 맞지 않습니다.";
    if (
      plan.defaults.length !== 7 ||
      plan.vacationDefaults.length !== 7 ||
      !plan.defaults.every(isDayHours) ||
      !plan.vacationDefaults.every(isDayHours)
    )
      return "요일별 기본 시간을 확인하세요.";
    for (const [i, m] of plan.months.entries()) {
      if (m.month !== addMonth(first, i)) return "계획 월은 연속해야 합니다.";
      if (m.weekTags.length !== 6 || !m.weekTags.every((t) => t === null || t in WEEK_TAGS))
        return "주 분류를 확인하세요.";
    }
    for (const [key, h] of Object.entries(plan.hours)) {
      if (!inPlan(plan, key) || !/^\d{4}-\d{2}-\d{2}$/.test(key))
        return "근로 날짜는 계획 기간 안에 지정하세요.";
      if (!isDayHours(h)) return "근로 시간은 0~24시간, 30분 단위로 입력하세요.";
    }
  }
  return null;
}
