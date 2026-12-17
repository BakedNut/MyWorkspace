import { describe, expect, it } from "vitest";
import { seedWorkPlan } from "@/api/mock/seed";
import type { WorkPlan } from "@/types/domain";
import {
  fillMonth,
  monthWeeks,
  newPlan,
  normalizePlan,
  planSummary,
  resizePlan,
  retagMonths,
  validatePlans,
  weekIndexOf,
  weekRange,
} from "./work-plan";

describe("work plan", () => {
  it("reproduces the 26-2 spreadsheet totals", () => {
    const summary = planSummary(seedWorkPlan());
    expect(summary.months.map((m) => m.total)).toEqual([82, 88, 84.5, 85, 112, 119]);
    expect(summary.months.map((m) => m.counted)).toEqual([80, 80, 80, 85, 112, 119]);
    expect(summary.months[0]?.weeks).toEqual([18.5, 22, 22, 8, 11.5]);
    expect(summary.months[0]?.capped).toBe(true);
    expect(summary.used).toBe(556);
    expect(summary.remaining).toBe(84);
    expect(summary.pay).toBe(5_737_920);
  });

  it("lays out Monday-first weeks", () => {
    const sep = monthWeeks("2026-09");
    expect(sep[0]).toEqual([
      null,
      "2026-09-01",
      "2026-09-02",
      "2026-09-03",
      "2026-09-04",
      "2026-09-05",
      "2026-09-06",
    ]);
    expect(sep).toHaveLength(5);
    const nov = monthWeeks("2026-11");
    expect(nov).toHaveLength(6);
    expect(nov[0]?.[6]).toBe("2026-11-01");
    expect(nov[5]?.[0]).toBe("2026-11-30");
  });

  it("fills a month from weekday defaults and zeroes holidays", () => {
    const plan = seedWorkPlan();
    const oct = plan.months[1]!;
    const filled = fillMonth(plan, oct, new Set(["2026-10-09"]));
    expect(filled.hours["2026-10-05"]).toBe(3.5);
    expect(filled.hours["2026-10-09"]).toBe(0);
    expect(filled.hours["2026-10-02"]).toBe(7);
    expect(filled.hours["2026-09-01"]).toBe(plan.hours["2026-09-01"]);
  });

  it("picks weeks within a month like the spreadsheet", () => {
    // 2026-08-01은 토요일이라 1째 주는 1~2일, 4째 주는 17~23일이다.
    expect(weekRange("2026-08", 0)).toEqual({ first: "2026-08-01", last: "2026-08-02" });
    expect(weekRange("2026-08", 3)).toEqual({ first: "2026-08-17", last: "2026-08-23" });
    expect(weekRange("2026-08", 5)).toEqual({ first: "2026-08-31", last: "2026-08-31" });
    expect(weekIndexOf("2026-08-20")).toBe(3);
  });

  it("creates a week-based plan and keeps hours and wages when resizing", () => {
    const plan = {
      ...newPlan("p", "26-2", "2026-08-17", "2027-02-28", "2026-12-21"),
      hours: { "2026-08-17": 7, "2027-01-04": 7, "2027-02-02": 2 },
    };
    expect(plan.months.map((m) => m.month)).toEqual([
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
    // 방학 시작(12/21) 전 주는 "학기 중 근로 주", 방학 주부터는 "월 - 목 근로 주". 12월은 5주뿐이다.
    expect(plan.months[4]!.weekTags).toEqual([
      "semester",
      "semester",
      "semester",
      "mon-thu",
      "mon-thu",
      null,
    ]);
    expect(plan.months[5]!.weekTags).toEqual([
      "mon-thu",
      "mon-thu",
      "mon-thu",
      "mon-thu",
      "mon-thu",
      null,
    ]);
    expect(plan.hourlyWages).toEqual({ "2026": 10320, "2027": 10320 });
    const resized = resizePlan(
      { ...plan, hourlyWages: { "2026": 10320, "2027": 10600 } },
      "2027-01-04",
      "2027-02-28",
    );
    expect(resized.months.map((m) => m.month)).toEqual(["2027-01", "2027-02"]);
    expect(resized.hours).toEqual({ "2027-01-04": 7, "2027-02-02": 2 });
    expect(resized.hourlyWages).toEqual({ "2027": 10600 });
    expect(resizePlan(resized, "2027-01-04", "2028-01-02").hourlyWages).toEqual({
      "2027": 10600,
      "2028": 10600,
    });
  });

  it("moves default week tags with the vacation start but keeps chosen ones", () => {
    const plan = newPlan("p", "26-2", "2026-12-01", "2026-12-31", "2026-12-21");
    const dec = {
      ...plan.months[0]!,
      weekTags: plan.months[0]!.weekTags.map((t, i) => (i === 0 ? "mon-fri" : i === 1 ? null : t)),
    };
    // 방학을 12/14로 당기면 3째 주(기본값)와 2째 주(분류 없음)가 바뀌고 1째 주의 직접 고른 값은 남는다.
    expect(retagMonths([dec], "2026-12-21", "2026-12-14")[0]!.weekTags).toEqual([
      "mon-fri",
      "semester",
      "mon-thu",
      "mon-thu",
      "mon-thu",
      null,
    ]);
  });

  it("counts only days inside the plan and pays each month by its year", () => {
    const plan = {
      ...newPlan("p", "26-2", "2026-12-17", "2027-01-10", "2026-12-17"),
      hourlyWages: { "2026": 10000, "2027": 11000 },
      hours: { "2026-12-16": 7, "2026-12-17": 7, "2027-01-04": 5 },
    };
    const [dec, jan] = planSummary(plan).months;
    // 12월 1~2째 주는 계획 전이라 null, 3째 주(14~20일)는 17일만 센다.
    expect(dec?.weeks.slice(0, 3)).toEqual([null, null, 7]);
    expect(dec).toMatchObject({ total: 7, wage: 10000, pay: 70_000 });
    expect(jan).toMatchObject({ total: 5, wage: 11000, pay: 55_000 });
    expect(planSummary(plan).pay).toBe(125_000);
    const filled = fillMonth(plan, plan.months[0]!, new Set());
    expect(filled.hours["2026-12-15"]).toBeUndefined();
    expect(filled.hours["2026-12-18"]).toBe(7);
  });

  it("caps only the weeks before vacation starts", () => {
    // 2026-12-14(3째 주 월요일)부터 방학.
    const base = newPlan("p", "x", "2026-12-01", "2026-12-31", "2026-12-14");
    const semesterDays = ["01", "02", "03", "04", "07", "08", "09", "10", "11"];
    const over = {
      ...base,
      hours: {
        ...Object.fromEntries(semesterDays.map((d) => [`2026-12-${d}`, 10])),
        "2026-12-14": 10,
        "2026-12-15": 5,
      },
    };
    expect(planSummary(over).months[0]).toMatchObject({
      semester: 90,
      vacation: 15,
      total: 105,
      counted: 95,
      capped: true,
    });
    const allVacation = { ...over, vacationStart: "2026-12-01" };
    expect(planSummary(allVacation).months[0]).toMatchObject({ counted: 105, capped: false });
    const noVacation = { ...over, vacationStart: "2027-01-01" };
    expect(planSummary(noVacation).months[0]).toMatchObject({ counted: 80, capped: true });

    const custom = {
      ...base,
      defaults: [1, 1, 1, 1, 1, 9, 9],
      vacationDefaults: [7, 7, 7, 7, 7, 9, 9],
    };
    const filled = fillMonth(custom, custom.months[0]!, new Set());
    expect(filled.hours["2026-12-11"]).toBe(1);
    expect(filled.hours["2026-12-14"]).toBe(7);
    // 주말은 저장된 기본 시간과 관계없이 0으로 채운다.
    expect(filled.hours["2026-12-12"]).toBe(0);
    expect(filled.hours["2026-12-19"]).toBe(0);
  });

  it("upgrades plans saved before week periods, yearly wages and vacation start", () => {
    const seed = seedWorkPlan();
    const {
      start: _s,
      end: _e,
      hourlyWages: _w,
      vacationStart: _v,
      defaults: _d,
      vacationDefaults: _vd,
      ...rest
    } = seed;
    const legacy = {
      ...rest,
      hourlyWage: 10030,
      // 예전에는 달마다 학기 중·방학과 그 달의 요일별 기본 시간을 두었다.
      months: seed.months.map((m, i) => ({
        ...m,
        type: i < 3 ? "semester" : "vacation",
        defaults: i < 3 ? seed.defaults : seed.vacationDefaults,
        weekTags: i === 5 ? ["special", "off-term", "mon-thu", null, null, null] : m.weekTags,
      })),
    } as unknown as WorkPlan;
    const plan = normalizePlan(legacy);
    expect(plan).toMatchObject({
      start: "2026-09-01",
      end: "2027-02-28",
      vacationStart: "2026-12-01",
      hourlyWages: { "2026": 10030, "2027": 10030 },
    });
    expect("hourlyWage" in plan).toBe(false);
    expect(plan.months.some((m) => "type" in m)).toBe(false);
    expect(plan.months[5]!.weekTags).toEqual([null, null, "mon-thu", null, null, null]);
    expect(plan.months.some((m) => "defaults" in m)).toBe(false);
    expect(plan.defaults).toEqual(seed.defaults);
    expect(plan.vacationDefaults).toEqual(seed.vacationDefaults);
    expect(validatePlans({ plans: [plan] })).toBeNull();
    expect(planSummary(plan).used).toBe(556);

    // 달마다 학기 중·방학 기본 시간을 함께 두던 형식은 첫 달 값을 쓴다.
    const { defaults: _a, vacationDefaults: _b, ...withoutPlanDefaults } = seed;
    const perMonth = {
      ...withoutPlanDefaults,
      months: seed.months.map((m) => ({
        ...m,
        defaults: [1, 0, 0, 0, 0, 0, 0],
        vacationDefaults: [2, 0, 0, 0, 0, 0, 0],
      })),
    } as unknown as WorkPlan;
    expect(normalizePlan(perMonth)).toMatchObject({
      defaults: [1, 0, 0, 0, 0, 0, 0],
      vacationDefaults: [2, 0, 0, 0, 0, 0, 0],
    });
  });

  it("validates like the server", () => {
    const plan = seedWorkPlan();
    expect(validatePlans({ plans: [plan] })).toBeNull();
    expect(validatePlans({ plans: [plan, plan] })).toMatch("중복");
    expect(validatePlans({ plans: [{ ...plan, hours: { "2026-09-01": 1.2 } }] })).toMatch("30분");
    expect(validatePlans({ plans: [{ ...plan, hours: { "2027-03-01": 1 } }] })).toMatch("기간");
    expect(
      validatePlans({ plans: [{ ...plan, start: "2026-09-07", hours: { "2026-09-01": 1 } }] }),
    ).toMatch("기간");
    expect(validatePlans({ plans: [{ ...plan, hourlyWages: { "2026": 10320 } }] })).toMatch("시급");
    expect(validatePlans({ plans: [{ ...plan, end: "2026-08-31" }] })).toMatch("마지막 주");
    expect(validatePlans({ plans: [{ ...plan, vacationStart: "2026-08-31" }] })).toMatch("방학");
    expect(
      validatePlans({ plans: [{ ...plan, months: plan.months.filter((_, i) => i !== 1) }] }),
    ).toMatch("연속");
  });
});
