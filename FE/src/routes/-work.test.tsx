import type { ComponentType } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

function setup(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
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
  // 기본 시간은 상단에서 한 번만 고친다.
  fireEvent.change(screen.getByLabelText("학기 중 화요일 기본 시간"), { target: { value: "2" } });
  const fill = within(october).getByRole("button", { name: "기본 시간 채우기" });
  await waitFor(() => expect(fill).toBeEnabled());
  fireEvent.click(fill);
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(within(october).getByRole("button", { name: "덮어쓰기" }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved().defaults).toEqual([3.5, 2, 6.5, 3.5, 7, 0, 0]);
  expect(lastSaved().hours["2026-10-05"]).toBe(3.5);
  expect(lastSaved().hours["2026-10-06"]).toBe(2);
  expect(lastSaved().hours["2026-10-09"]).toBe(0);
});

it("주 분류를 바꿔 저장한다", async () => {
  setup();
  fireEvent.change(await screen.findByRole("combobox", { name: "1월 1째 주 분류" }), {
    target: { value: "mon-fri" },
  });
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved().months[4]!.weekTags[0]).toBe("mon-fri");
  expect(
    within(screen.getByRole("list", { name: "주 분류 범례" }))
      .getAllByRole("listitem")
      .map((li) => li.textContent),
  ).toEqual(["월 - 목 근로 주", "월 - 금 근로 주", "학기 중 근로 주"]);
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
  // 뒤 화면의 입력 칸이 많아 대화상자 안에서만 찾는다.
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("계획 이름 (예: 26-2)"), { target: { value: "26-2b" } });
  fireEvent.change(dialog.getByLabelText("시작 주 월"), { target: { value: "2026-08" } });
  fireEvent.change(dialog.getByLabelText("시작 주 주"), { target: { value: "3" } });
  expect(dialog.getByLabelText("시작 주 주")).toHaveDisplayValue("4째 주 (8/17~8/23)");
  fireEvent.change(dialog.getByLabelText("마지막 주 월"), { target: { value: "2027-02" } });
  expect(dialog.getByLabelText("마지막 주 주")).toHaveDisplayValue("4째 주 (2/22~2/28)");
  fireEvent.click(dialog.getByRole("button", { name: "만들기" }));
  expect(dialog.getByRole("alert")).toHaveTextContent("방학 시작 주를 선택하세요.");
  fireEvent.change(dialog.getByLabelText("방학 시작 주 월"), { target: { value: "2026-12" } });
  fireEvent.change(dialog.getByLabelText("방학 시작 주 주"), { target: { value: "3" } });
  expect(dialog.getByLabelText("방학 시작 주 주")).toHaveDisplayValue("4째 주 (12/21~12/27)");
  expect(dialog.getByLabelText("2026년 시급 (원)")).toHaveValue(10320);
  fireEvent.change(dialog.getByLabelText("2027년 시급 (원)"), { target: { value: "10500" } });
  expect(dialog.getByLabelText("2026년 시급 (원)")).toHaveValue(10320);
  fireEvent.click(dialog.getByRole("button", { name: "만들기" }));
  const august = await screen.findByLabelText("2026년 8월");
  // 시작 주 전 날짜는 입력할 수 없다.
  expect(within(august).queryByLabelText("8월 16일 근로 시간")).not.toBeInTheDocument();
  expect(within(august).getByLabelText("8월 17일 근로 시간")).toBeInTheDocument();
  await waitFor(() => expect(save).toHaveBeenCalled());
  const plans = save.mock.calls.at(-1)![0].plans;
  expect(plans.map((p) => p.name)).toEqual(["26-2", "26-2b"]);
  expect(plans[1]).toMatchObject({
    start: "2026-08-17",
    end: "2027-02-28",
    vacationStart: "2026-12-21",
    hourlyWages: { "2026": 10320, "2027": 10500 },
  });
  expect(plans[1]!.months.map((m) => m.month)).toEqual([
    "2026-08",
    "2026-09",
    "2026-10",
    "2026-11",
    "2026-12",
    "2027-01",
    "2027-02",
  ]);
});

it("연도마다 다른 시급으로 월 급여를 계산한다", async () => {
  setup();
  await screen.findByText("556h");
  fireEvent.click(screen.getByRole("button", { name: "계획 설정" }));
  expect(screen.getByLabelText("시작 주 주")).toHaveDisplayValue("1째 주 (9/1~9/6)");
  expect(screen.getByLabelText("방학 시작 주 주")).toHaveDisplayValue("1째 주 (12/1~12/6)");
  fireEvent.change(screen.getByLabelText("2027년 시급 (원)"), { target: { value: "11000" } });
  fireEvent.click(screen.getByRole("button", { name: "적용" }));
  // 1월 112h, 2월 119h에만 11,000원을 적용한다.
  expect(await screen.findByText("₩1,232,000")).toBeInTheDocument();
  expect(screen.getByText("₩5,895,000")).toBeInTheDocument();
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved().hourlyWages).toEqual({ "2026": 10320, "2027": 11000 });
});

it("방학 시작 주를 달 중간으로 옮기면 그 전 주간만 월 상한을 적용한다", async () => {
  setup();
  await screen.findByText("556h");
  // 월 열에는 학기 중·방학 표시 없이 월만 적는다.
  expect(screen.getByRole("rowheader", { name: "12월" })).toBeInTheDocument();
  expect(screen.queryByRole("combobox", { name: /구분$/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "계획 설정" }));
  fireEvent.change(screen.getByLabelText("방학 시작 주 주"), { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "적용" }));
  // 12월 1~2째 주(12/1~12/13) 39h만 상한 대상이라 12월 인정 시간은 85h 그대로다.
  const december = await screen.findByRole("article", { name: "2026년 12월" });
  expect(within(december).getByText("12/14부터 방학")).toBeInTheDocument();
  expect(within(december).queryByText("학기 중 기본 시간")).not.toBeInTheDocument();
  const defaults = screen.getByRole("region", { name: "요일별 기본 시간" });
  expect(within(defaults).getByText("학기 중 기본 시간")).toBeInTheDocument();
  expect(within(defaults).getByText("방학 기본 시간")).toBeInTheDocument();
  expect(within(defaults).getByLabelText("방학 금요일 기본 시간")).toBeInTheDocument();
  expect(within(defaults).queryByLabelText(/[토일]요일 기본 시간/)).not.toBeInTheDocument();
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved().vacationStart).toBe("2026-12-14");
  expect(screen.getByText("556h")).toBeInTheDocument();
});

it("월 카드는 평일만 보여 주고 주말에 입력한 시간이 있는 달만 토·일을 보여 준다", async () => {
  const plan = seedWorkPlan();
  vi.mocked(api.work.get).mockResolvedValue({
    plans: [{ ...plan, hours: { ...plan.hours, "2026-10-10": 3 } }],
  });
  setup();
  const november = await screen.findByRole("article", { name: "2026년 11월" });
  expect(within(november).queryByRole("columnheader", { name: "토" })).not.toBeInTheDocument();
  // 11/1은 일요일이라 평일이 없는 첫 주는 그리지 않는다.
  expect(within(november).queryByLabelText("11월 1일 근로 시간")).not.toBeInTheDocument();
  expect(within(november).getByLabelText("11월 2일 근로 시간")).toBeInTheDocument();
  const october = screen.getByRole("article", { name: "2026년 10월" });
  expect(within(october).getByRole("columnheader", { name: "토" })).toBeInTheDocument();
  expect(within(october).getByLabelText("10월 10일 근로 시간")).toHaveValue(3);
});

it("자동 저장을 기다리는 중에 페이지를 떠나도 입력을 저장하고, 탭을 닫으면 경고한다", async () => {
  const { unmount } = setup();
  fireEvent.change(await screen.findByLabelText("12월 1일 근로 시간"), { target: { value: "3" } });
  const leave = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(leave);
  expect(leave.defaultPrevented).toBe(true);
  unmount();
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(lastSaved().hours["2026-12-01"]).toBe(3);
  await waitFor(() => {
    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });
});

it("공휴일을 불러오지 못하면 기본 시간 채우기를 막는다", async () => {
  vi.mocked(api.calendar.listEvents).mockRejectedValue(new ApiError("서버 오류", "NETWORK"));
  setup();
  expect(await screen.findByText(/공휴일을 불러오지 못해/)).toBeInTheDocument();
  const october = screen.getByRole("article", { name: "2026년 10월" });
  expect(within(october).getByRole("button", { name: "기본 시간 채우기" })).toBeDisabled();
});

it("서버가 받지 않는 시급·시간은 계획 설정에서 막는다", async () => {
  setup();
  await screen.findByText("556h");
  fireEvent.click(screen.getByRole("button", { name: "계획 설정" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByLabelText("2027년 시급 (원)"), { target: { value: "2000000" } });
  fireEvent.click(dialog.getByRole("button", { name: "적용" }));
  expect(dialog.getByRole("alert")).toHaveTextContent("1~1,000,000원");
  fireEvent.change(dialog.getByLabelText("2027년 시급 (원)"), { target: { value: "10320" } });
  fireEvent.change(dialog.getByLabelText("전체 가능 시간"), { target: { value: "20000" } });
  fireEvent.click(dialog.getByRole("button", { name: "적용" }));
  expect(dialog.getByRole("alert")).toHaveTextContent("10,000시간");
  fireEvent.change(dialog.getByLabelText("전체 가능 시간"), { target: { value: "640" } });
  fireEvent.change(dialog.getByLabelText("방학 전 월 상한 (시간)"), { target: { value: "800" } });
  fireEvent.click(dialog.getByRole("button", { name: "적용" }));
  expect(dialog.getByRole("alert")).toHaveTextContent("744시간");
  expect(save).not.toHaveBeenCalled();
});

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

it("저장 중에 떠나면 앞선 저장 뒤에 최신 입력을 저장하고, 돌아오면 최신 입력을 보여 준다", async () => {
  let finishFirst!: () => void;
  save.mockImplementationOnce(
    (input) => new Promise((resolve) => (finishFirst = () => resolve(input))),
  );
  const client = newClient();
  const { unmount } = setup(client);
  fireEvent.change(await screen.findByLabelText("12월 1일 근로 시간"), { target: { value: "3" } });
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByLabelText("12월 2일 근로 시간"), { target: { value: "4" } });
  unmount();
  // 앞선 저장이 끝나기 전에는 다음 저장을 보내지 않는다.
  await new Promise((r) => setTimeout(r, 20));
  expect(save).toHaveBeenCalledTimes(1);
  finishFirst();
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(lastSaved().hours).toMatchObject({ "2026-12-01": 3, "2026-12-02": 4 });
  // 늦게 끝난 첫 저장이 캐시를 옛 초안으로 덮지 않는다.
  await waitFor(() =>
    expect(client.getQueryData<WorkPlans>(["work-plans"])?.plans[0]!.hours["2026-12-02"]).toBe(4),
  );
  cleanup();
  vi.mocked(api.work.get).mockResolvedValue(client.getQueryData<WorkPlans>(["work-plans"])!);
  setup(client);
  expect(await screen.findByLabelText("12월 2일 근로 시간")).toHaveValue(4);
});

it("떠날 때 저장에 실패하면 돌아왔을 때 그 입력으로 다시 저장한다", async () => {
  const client = newClient();
  const { unmount } = setup(client);
  fireEvent.change(await screen.findByLabelText("12월 1일 근로 시간"), { target: { value: "3" } });
  save.mockRejectedValueOnce(new ApiError("서버 오류", "NETWORK"));
  unmount();
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  // 실패한 저장은 캐시에 넣지 않는다.
  expect(client.getQueryData<WorkPlans>(["work-plans"])?.plans[0]!.hours["2026-12-01"]).not.toBe(3);
  setup(client);
  expect(await screen.findByLabelText("12월 1일 근로 시간")).toHaveValue(3);
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(lastSaved().hours["2026-12-01"]).toBe(3);
});

it("설정 창을 연 계획이 다른 기기에서 지워지면 다른 계획을 고치지 않도록 창을 닫는다", async () => {
  const [a, b] = [seedWorkPlan(), { ...seedWorkPlan(), id: "plan-b", name: "B" }];
  vi.mocked(api.work.get).mockResolvedValue({ plans: [a, b] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  setup(client);
  fireEvent.change(await screen.findByLabelText("계획 선택"), { target: { value: "plan-b" } });
  fireEvent.click(screen.getByRole("button", { name: "계획 설정" }));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  vi.mocked(api.work.get).mockResolvedValue({ plans: [a] });
  await act(() => client.refetchQueries({ queryKey: ["work-plans"], exact: true }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

it("자동 저장이 진행 중인 공휴일 조회를 취소하지 않는다", async () => {
  let respond!: (events: []) => void;
  vi.mocked(api.calendar.listEvents).mockReturnValue(new Promise((resolve) => (respond = resolve)));
  setup();
  const cell = await screen.findByRole("spinbutton", { name: "12월 1일 근로 시간" });
  fireEvent.change(cell, { target: { value: "7" } });
  await waitFor(() => expect(save).toHaveBeenCalled());
  await waitFor(() => expect(screen.queryByText("저장 중…")).not.toBeInTheDocument());
  await act(async () => respond([]));
  await waitFor(() =>
    expect(screen.getAllByRole("button", { name: /기본 시간 채우기/ })[0]).toBeEnabled(),
  );
});
