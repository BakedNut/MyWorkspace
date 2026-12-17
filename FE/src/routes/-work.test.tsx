import type { ComponentType } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, ApiError } from "@/api";
import { seedWorkPlan } from "@/api/mock/seed";
import type { WorkPlans } from "@/types/domain";
import { Route } from "./work";

const Page = Route.options.component as ComponentType;
let save: ReturnType<typeof vi.fn<(input: WorkPlans) => Promise<WorkPlans>>>;

beforeEach(() => {
  vi.spyOn(api.work, "get").mockResolvedValue({ plans: [seedWorkPlan()] });
  save = vi.fn(async (input: WorkPlans) => input);
  vi.spyOn(api.work, "save").mockImplementation(save);
  vi.spyOn(api.calendar, "listCalendars").mockResolvedValue([
    { id: "cal-holiday", name: "공휴일", source: "holiday", color: "holiday", readOnly: true },
  ]);
  vi.spyOn(api.calendar, "listEvents").mockResolvedValue([
    { id: "h1", calendarId: "cal-holiday", title: "한글날", date: "2026-10-09", allDay: true },
  ]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Page />
    </QueryClientProvider>,
  );
}

const lastSaved = () => save.mock.calls.at(-1)![0].plans[0]!;

it("엑셀과 같은 누적·남은 시간·급여 총액을 보여준다", async () => {
  setup();
  expect(await screen.findByText("556h")).toBeInTheDocument();
  expect(screen.getByText("84h")).toBeInTheDocument();
  expect(screen.getByText("₩5,737,920")).toBeInTheDocument();
  expect(screen.getByText("입력 82h")).toBeInTheDocument();
});

it("날짜 시간을 고치면 요약에 반영하고 자동 저장한다", async () => {
  setup();
  const cell = await screen.findByRole("spinbutton", { name: "12월 1일 근로 시간" });
  fireEvent.change(cell, { target: { value: "7" } });
  expect(await screen.findByText("563h")).toBeInTheDocument();
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved().hours["2026-12-01"]).toBe(7);
});

it("30분 단위가 아닌 값은 저장하지 않는다", async () => {
  setup();
  const cell = await screen.findByRole("spinbutton", { name: "12월 1일 근로 시간" });
  fireEvent.change(cell, { target: { value: "1.2" } });
  expect(cell).toHaveAttribute("aria-invalid", "true");
  await new Promise((r) => setTimeout(r, 800));
  expect(save).not.toHaveBeenCalled();
});

it("기본 시간 채우기는 확인 후 덮어쓰고 공휴일은 0으로 둔다", async () => {
  setup();
  const october = await screen.findByRole("article", { name: "2026년 10월" });
  const fill = within(october).getByRole("button", { name: "기본 시간 채우기" });
  await waitFor(() => expect(fill).toBeEnabled());
  fireEvent.click(fill);
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(within(october).getByRole("button", { name: "덮어쓰기" }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved().hours["2026-10-05"]).toBe(3.5);
  expect(lastSaved().hours["2026-10-09"]).toBe(0);
});

it("주 분류를 바꿔 저장한다", async () => {
  setup();
  fireEvent.change(await screen.findByRole("combobox", { name: "1월 1째 주 분류" }), {
    target: { value: "special" },
  });
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved().months[4]!.weekTags[0]).toBe("special");
});

it("저장에 실패하면 입력을 유지하고 다시 저장할 수 있다", async () => {
  save.mockRejectedValueOnce(new ApiError("서버 오류", "NETWORK"));
  setup();
  const cell = await screen.findByRole("spinbutton", { name: "12월 1일 근로 시간" });
  fireEvent.change(cell, { target: { value: "2" } });
  expect(await screen.findByRole("alert")).toHaveTextContent("서버 오류");
  expect(cell).toHaveValue(2);
  fireEvent.click(screen.getByRole("button", { name: "다시 저장" }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(lastSaved().hours["2026-12-01"]).toBe(2);
});

it("새 계획을 만들어 선택한다", async () => {
  // HTTP 테스트 환경처럼 crypto.randomUUID를 쓸 수 없어도 만들 수 있어야 한다.
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
    throw new TypeError("crypto.randomUUID is not a function");
  });
  setup();
  await screen.findByText("556h");
  fireEvent.click(screen.getByRole("button", { name: "새 계획" }));
  fireEvent.change(screen.getByLabelText("계획 이름 (예: 26-2)"), { target: { value: "27-1" } });
  fireEvent.change(screen.getByLabelText("시작 월"), { target: { value: "2027-03" } });
  fireEvent.click(screen.getByRole("button", { name: "만들기" }));
  expect(await screen.findByRole("article", { name: "2027년 8월" })).toBeInTheDocument();
  await waitFor(() => expect(save).toHaveBeenCalled());
  const plans = save.mock.calls.at(-1)![0].plans;
  expect(plans.map((p) => p.name)).toEqual(["26-2", "27-1"]);
  expect(plans[1]!.months[0]).toMatchObject({ month: "2027-03", type: "semester" });
});
