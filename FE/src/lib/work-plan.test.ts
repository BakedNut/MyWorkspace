import { describe, expect, it } from "vitest";
import { seedWorkPlan } from "@/api/mock/seed";
import {
  fillMonth,
  monthWeeks,
  newPlan,
  planSummary,
  resizePlan,
  validatePlans,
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

  it("creates semester and vacation months and keeps hours when resizing", () => {
    const plan = {
      ...newPlan("p", "27-1", "2027-02", 3),
      hours: { "2027-02-01": 7, "2027-03-02": 2 },
    };
    expect(plan.months.map((m) => [m.month, m.type])).toEqual([
      ["2027-02", "vacation"],
      ["2027-03", "semester"],
      ["2027-04", "semester"],
    ]);
    const resized = resizePlan(plan, "2027-03", 2);
    expect(resized.months.map((m) => m.month)).toEqual(["2027-03", "2027-04"]);
    expect(resized.hours).toEqual({ "2027-03-02": 2 });
    expect(newPlan("p", "x", "2026-12", 2).months[1]?.month).toBe("2027-01");
  });

  it("validates like the server", () => {
    const plan = seedWorkPlan();
    expect(validatePlans({ plans: [plan] })).toBeNull();
    expect(validatePlans({ plans: [plan, plan] })).toMatch("중복");
    expect(validatePlans({ plans: [{ ...plan, hours: { "2026-09-01": 1.2 } }] })).toMatch("30분");
    expect(validatePlans({ plans: [{ ...plan, hours: { "2027-03-01": 1 } }] })).toMatch("기간");
    expect(
      validatePlans({ plans: [{ ...plan, months: [plan.months[0]!, plan.months[2]!] }] }),
    ).toMatch("연속");
  });
});
