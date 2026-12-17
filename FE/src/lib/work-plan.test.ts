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
      ...newPlan("p", "27-1", "2026-12-21", "2027-03-07"),
      hours: { "2026-12-21": 7, "2027-01-04": 7, "2027-03-02": 2 },
    };
    expect(plan.months.map((m) => [m.month, m.type])).toEqual([
      ["2026-12", "vacation"],
      ["2027-01", "vacation"],
      ["2027-02", "vacation"],
      ["2027-03", "semester"],
    ]);
    expect(plan.hourlyWages).toEqual({ "2026": 10320, "2027": 10320 });
    const resized = resizePlan(
      { ...plan, hourlyWages: { "2026": 10320, "2027": 10600 } },
      "2027-01-04",
      "2027-03-07",
    );
    expect(resized.months.map((m) => m.month)).toEqual(["2027-01", "2027-02", "2027-03"]);
    expect(resized.hours).toEqual({ "2027-01-04": 7, "2027-03-02": 2 });
    expect(resized.hourlyWages).toEqual({ "2027": 10600 });
    expect(resizePlan(resized, "2027-01-04", "2028-01-02").hourlyWages).toEqual({
      "2027": 10600,
      "2028": 10600,
    });
  });

  it("counts only days inside the plan and pays each month by its year", () => {
    const plan = {
      ...newPlan("p", "26-2", "2026-12-17", "2027-01-10"),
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

  it("upgrades plans saved before week periods and yearly wages", () => {
    const { start: _s, end: _e, hourlyWages: _w, ...rest } = seedWorkPlan();
    const legacy = { ...rest, hourlyWage: 10030 } as unknown as WorkPlan;
    const plan = normalizePlan(legacy);
    expect(plan).toMatchObject({
      start: "2026-09-01",
      end: "2027-02-28",
      hourlyWages: { "2026": 10030, "2027": 10030 },
    });
    expect("hourlyWage" in plan).toBe(false);
    expect(validatePlans({ plans: [plan] })).toBeNull();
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
    expect(
      validatePlans({ plans: [{ ...plan, months: plan.months.filter((_, i) => i !== 1) }] }),
    ).toMatch("연속");
  });
});
