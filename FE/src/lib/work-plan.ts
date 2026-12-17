import type { DateKey, WorkMonth, WorkPlan, WorkPlans, WorkWeekTag } from "@/types/domain";
import { addDays, makeKey, weekday } from "./time";

export const WEEK_TAGS: Record<WorkWeekTag, { label: string; className: string }> = {
  "mon-thu": { label: "월 - 목 근로 주", className: "bg-background" },
  "mon-fri": { label: "월 - 금 근로 주", className: "bg-warning/25" },
  semester: { label: "학기 중 근로 주", className: "bg-muted" },
  special: { label: "특이 사항", className: "bg-destructive/15" },
  "off-term": { label: "이전, 다음학기", className: "bg-cal-school-soft" },
};

const SEMESTER_MONTHS = [3, 4, 5, 9, 10, 11];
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

export function monthSummary(plan: WorkPlan, m: WorkMonth) {
  const weeks = monthWeeks(m.month).map((row) =>
    row.reduce((sum, key) => sum + (key ? (plan.hours[key] ?? 0) : 0), 0),
  );
  const total = weeks.reduce((a, b) => a + b, 0);
  const counted = m.type === "semester" ? Math.min(total, plan.semesterCap) : total;
  return { weeks, total, counted, capped: counted < total, pay: counted * plan.hourlyWage };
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

/** 그 달의 날짜를 요일별 기본 시간으로 덮어쓴다. 공휴일은 0. */
export function fillMonth(plan: WorkPlan, m: WorkMonth, holidays: ReadonlySet<DateKey>): WorkPlan {
  const hours = { ...plan.hours };
  for (const key of monthWeeks(m.month).flat()) {
    if (key) hours[key] = holidays.has(key) ? 0 : (m.defaults[(weekday(key) + 6) % 7] ?? 0);
  }
  return { ...plan, hours };
}

export function newMonth(month: string): WorkMonth {
  const semester = SEMESTER_MONTHS.includes(Number(month.slice(5)));
  return {
    month,
    type: semester ? "semester" : "vacation",
    defaults: semester ? [0, 0, 0, 0, 0, 0, 0] : [...VACATION_DEFAULTS],
    weekTags: Array.from({ length: 6 }, () => (semester ? "semester" : null)),
  };
}

export function newPlan(id: string, name: string, start: string, count: number): WorkPlan {
  return {
    id,
    name,
    hourlyWage: 10320,
    totalHours: 640,
    semesterCap: 80,
    months: Array.from({ length: count }, (_, i) => newMonth(addMonth(start, i))),
    hours: {},
  };
}

/** 기간을 바꿀 때 기존 월 설정과 범위 안의 시간을 유지한다. */
export function resizePlan(plan: WorkPlan, start: string, count: number): WorkPlan {
  const months = Array.from({ length: count }, (_, i) => {
    const month = addMonth(start, i);
    return plan.months.find((m) => m.month === month) ?? newMonth(month);
  });
  const hours = Object.fromEntries(
    Object.entries(plan.hours).filter(([key]) => months.some((m) => key.startsWith(m.month))),
  );
  return { ...plan, months, hours };
}

/** 서버(WorkPlanService)와 같은 규칙. 첫 오류 메시지를 돌려준다. */
export function validatePlans(input: WorkPlans): string | null {
  const ids = new Set<string>();
  for (const plan of input.plans) {
    if (ids.has(plan.id)) return "계획 식별자가 중복됩니다.";
    ids.add(plan.id);
    if (!plan.name.trim() || plan.name.length > 20 || /\p{Cc}/u.test(plan.name))
      return "계획 이름을 줄바꿈 없이 1~20자로 입력하세요.";
    if (
      !(plan.hourlyWage > 0 && plan.hourlyWage <= 1_000_000) ||
      !Number.isInteger(plan.hourlyWage)
    )
      return "시급을 확인하세요.";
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
    for (const [i, m] of plan.months.entries()) {
      if (m.month !== addMonth(first, i)) return "계획 월은 연속해야 합니다.";
      if (m.defaults.length !== 7 || !m.defaults.every(isDayHours))
        return "요일별 기본 시간을 확인하세요.";
      if (m.weekTags.length !== 6 || !m.weekTags.every((t) => t === null || t in WEEK_TAGS))
        return "주 분류를 확인하세요.";
    }
    for (const [key, h] of Object.entries(plan.hours)) {
      if (
        !plan.months.some((m) => key.startsWith(`${m.month}-`)) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(key)
      )
        return "근로 날짜는 계획 기간 안에 지정하세요.";
      if (!isDayHours(h)) return "근로 시간은 0~24시간, 30분 단위로 입력하세요.";
    }
  }
  return null;
}
