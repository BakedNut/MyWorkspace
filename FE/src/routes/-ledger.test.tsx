import type { ComponentProps, ComponentType } from "react";
import type { DndContext, DragEndEvent } from "@dnd-kit/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, ApiError } from "@/api";
import { seedLedger, seedWorkPlan } from "@/api/mock/seed";
import { addMonth } from "@/lib/work-plan";
import type { Ledger } from "@/types/domain";
import { Route } from "./ledger";

// jsdom에는 배치가 없어 끌기 대신 놓은 결과를 직접 전달한다.
const dnd = vi.hoisted(() => ({ drop: undefined as ((e: DragEndEvent) => void) | undefined }));
vi.mock("@dnd-kit/core", async (original) => {
  const actual = await original<typeof import("@dnd-kit/core")>();
  return {
    ...actual,
    DndContext: (props: ComponentProps<typeof DndContext>) => {
      dnd.drop = props.onDragEnd;
      return <actual.DndContext {...props} />;
    },
  };
});

const Page = Route.options.component as ComponentType;
let save: ReturnType<typeof vi.fn<(input: Ledger) => Promise<Ledger>>>;

beforeEach(() => {
  vi.spyOn(api.ledger, "get").mockResolvedValue(seedLedger());
  vi.spyOn(api.ledger, "exchangeRates").mockResolvedValue({
    updatedAt: "2026-12-24T11:00:00Z",
    rates: { JPY: 9, USD: 1_400, INR: 16, ARS: 1 },
  });
  vi.spyOn(api.work, "get").mockResolvedValue({ plans: [seedWorkPlan()] });
  save = vi.fn(async (input: Ledger) => input);
  vi.spyOn(api.ledger, "save").mockImplementation(save);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const setup = (client = newClient()) =>
  render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
const lastSaved = () => save.mock.calls.at(-1)![0].months;
const card = (name: string) => within(screen.getByRole("group", { name }));

it("들어올 돈·나갈 돈·예상 잔액과 따로 둔 돈을 뺀 잔액을 보여 준다", async () => {
  setup();
  expect(await screen.findByLabelText("현재 잔액", { selector: "input" })).toHaveValue("1,000,000");
  expect(card("들어올 돈").getByText("₩630,000")).toBeInTheDocument();
  expect(card("나갈 돈").getByText("₩540,001")).toBeInTheDocument();
  expect(card("예상 잔액").getByText("₩1,189,999")).toBeInTheDocument();
  expect(card("예상 잔액").getByText("따로 둔 돈 제외 ₩1,089,999")).toBeInTheDocument();
});

it("처리 표시와 쉼표를 넣은 잔액을 계산에 반영하고 자동 저장한다", async () => {
  setup();
  fireEvent.click(await screen.findByLabelText("월급 처리"));
  fireEvent.click(screen.getByLabelText("음악 냈음"));
  fireEvent.change(screen.getByLabelText("현재 잔액", { selector: "input" }), {
    target: { value: "1,390,000" },
  });
  expect(card("예상 잔액").getByText("₩1,189,999")).toBeInTheDocument();
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved()[0]).toMatchObject({ balance: 1_390_000, wageReceived: true });
  expect(lastSaved()[0]!.subscriptions[0]!.done).toBe(true);
});

it("올바르지 않은 금액은 표시만 하고 저장하지 않는다", async () => {
  setup();
  const input = await screen.findByLabelText("식비 금액");
  fireEvent.change(input, { target: { value: "-1" } });
  expect(input).toHaveAttribute("aria-invalid", "true");
  fireEvent.blur(input);
  expect(input).toHaveValue("150,000");
  await new Promise((r) => setTimeout(r, 800));
  expect(save).not.toHaveBeenCalled();
});

it("항목을 추가·수정·삭제한다", async () => {
  // HTTP 테스트 환경처럼 crypto.randomUUID를 쓸 수 없어도 추가할 수 있어야 한다.
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
    throw new TypeError("crypto.randomUUID is not a function");
  });
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "항목 추가" }));
  fireEvent.change(screen.getAllByLabelText("항목 이름").at(-1)!, { target: { value: "선물" } });
  fireEvent.change(screen.getByLabelText("선물 금액"), { target: { value: "49999" } });
  expect(card("예상 잔액").getByText("₩1,140,000")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("선물 종류"), { target: { value: "income" } });
  expect(card("예상 잔액").getByText("₩1,239,998")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "식비 삭제" }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved()[0]!.items.map((i) => [i.name, i.kind, i.amount])).toEqual([
    ["중고 판매", "income", 30_000],
    ["외화", "asset", 100_000],
    ["선물", "income", 49_999],
  ]);
});

it("다음 달을 이어 만들고, 확인한 뒤에만 달을 삭제한다", async () => {
  setup();
  const first = seedLedger().months[0]!.month;
  const next = addMonth(first, 1);
  const label = (m: string) => `${m.slice(0, 4)}년 ${Number(m.slice(5))}월`;
  await screen.findByLabelText("달 선택");
  fireEvent.click(screen.getByRole("button", { name: `${label(next)} 만들기` }));
  expect(screen.getByLabelText("달 선택")).toHaveValue(next);
  expect(screen.getByLabelText("현재 잔액", { selector: "input" })).toHaveValue("1,089,999");
  await waitFor(() => expect(lastSaved().map((m) => m.month)).toEqual([first, next]));
  fireEvent.click(screen.getByRole("button", { name: "이 달 삭제" }));
  expect(screen.getByLabelText("달 선택")).toHaveValue(next);
  fireEvent.click(screen.getByRole("button", { name: `${label(next)} 삭제 확인` }));
  expect(screen.getByLabelText("달 선택")).toHaveValue(first);
  await waitFor(() => expect(lastSaved().map((m) => m.month)).toEqual([first]));
});

it("비어 있으면 이번 달부터 만든다", async () => {
  vi.mocked(api.ledger.get).mockResolvedValue({ months: [] } as unknown as Ledger);
  setup();
  expect(await screen.findByText(/달을 만들고/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /만들기$/ }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved()).toMatchObject([
    { balance: 0, items: [], hourlyWage: 10_320, allowance: 500_000 },
  ]);
});

it("저장에 실패한 채 떠났다 돌아오면 그 입력으로 다시 저장한다", async () => {
  const client = newClient();
  const { unmount } = setup(client);
  fireEvent.change(await screen.findByLabelText("식비 금액"), { target: { value: "120000" } });
  save.mockRejectedValueOnce(new ApiError("서버 오류", "NETWORK"));
  unmount();
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  setup(client);
  expect(await screen.findByLabelText("식비 금액")).toHaveValue("120,000");
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(lastSaved()[0]!.items[1]!.amount).toBe(120_000);
});

it("월급을 근로장학 계획의 지난달·이번 달 근무분에서 가져온다", async () => {
  vi.mocked(api.ledger.get).mockResolvedValue({
    defaultAllowance: 500_000,
    defaultRent: 0,
    months: [{ ...seedLedger().months[0]!, month: "2026-10", wageSource: "previous" }],
  });
  setup();
  const panel = within(await screen.findByRole("region", { name: "월급·용돈" }));
  expect(panel.getByText("2026년 9월 근무 80시간")).toBeInTheDocument();
  expect(panel.getByText("₩825,600")).toBeInTheDocument();
  expect(panel.queryByLabelText("시급")).not.toBeInTheDocument();
  fireEvent.change(panel.getByLabelText("월급 계산 방식"), { target: { value: "manual" } });
  expect(panel.getByLabelText("시급")).toHaveValue("10,000");
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved()[0]!.wageSource).toBe("manual");
});

it("근로장학 계획을 불러오지 못하면 알리고 틀린 잔액으로 새 달을 만들지 않는다", async () => {
  vi.mocked(api.work.get).mockRejectedValue(new ApiError("서버 오류", "NETWORK"));
  vi.mocked(api.ledger.get).mockResolvedValue({
    defaultAllowance: 500_000,
    defaultRent: 0,
    months: [{ ...seedLedger().months[0]!, wageSource: "previous" }],
  });
  setup();
  expect(await screen.findByRole("alert")).toHaveTextContent("월급을 0원으로 계산");
  expect(screen.getByRole("button", { name: /만들기$/ })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("월급 계산 방식"), { target: { value: "manual" } });
  expect(screen.getByRole("button", { name: /만들기$/ })).toBeEnabled();
});

it("표에서 요금과 구독을 한 번에 처리하고, 일부만 냈으면 일부 표시를 한다", async () => {
  setup();
  const all = await screen.findByLabelText<HTMLInputElement>("구독 처리");
  expect(all.indeterminate).toBe(true); // 영상만 냈다
  fireEvent.click(all);
  expect(screen.getByLabelText("음악 냈음")).toBeChecked();
  expect(all).toBeChecked();
  expect(all.indeterminate).toBe(false);
  fireEvent.click(all);
  expect(screen.getByLabelText("영상 냈음")).not.toBeChecked();
  fireEvent.click(screen.getByLabelText("월세·공과금 처리"));
  expect(screen.getByLabelText("월세 냈음")).toBeChecked();
  expect(screen.getByLabelText("관리비 냈음")).toBeChecked();
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved()[0]!.bills.every((b) => b.done)).toBe(true);
});

it("구독 통화를 고르면 환율로 바꾼 원화를 계산에 넣는다", async () => {
  setup();
  fireEvent.change(await screen.findByLabelText("음악 통화"), { target: { value: "USD" } });
  fireEvent.change(screen.getByLabelText("음악 금액"), { target: { value: "9.99" } });
  const panel = within(screen.getByRole("region", { name: "구독" }));
  expect(panel.getAllByText("₩13,986")).toHaveLength(2); // 항목과 아직 낼 돈
  expect(panel.getByText(/1달러 1,400원/)).toBeInTheDocument();
  expect(card("예상 잔액").getByText("₩1,186,013")).toBeInTheDocument();
  // 원으로 되돌리면 정수로 반올림한다.
  fireEvent.blur(screen.getByLabelText("음악 금액"));
  fireEvent.change(screen.getByLabelText("음악 통화"), { target: { value: "KRW" } });
  expect(screen.getByLabelText("음악 금액")).toHaveValue("10");
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved()[0]!.subscriptions[0]).toMatchObject({ currency: "KRW", amount: 10 });
});

it("환율을 못 받으면 외화 구독이 있을 때만 알리고 새 달을 막는다", async () => {
  vi.mocked(api.ledger.exchangeRates).mockRejectedValue(new ApiError("환율 오류", "NETWORK"));
  setup();
  const usd = await screen.findByLabelText("음악 통화");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  fireEvent.change(usd, { target: { value: "USD" } });
  expect(await screen.findByRole("alert")).toHaveTextContent("환율을 불러오지 못해");
  expect(screen.getByRole("button", { name: /만들기$/ })).toBeDisabled();
});

it("기본값은 버튼을 눌러야 보이고, 바꾸면 다음에 만드는 달부터 쓴다", async () => {
  setup();
  const open = await screen.findByRole("button", { name: "기본값" });
  expect(screen.queryByLabelText("기본 용돈")).not.toBeInTheDocument();
  fireEvent.click(open);
  fireEvent.change(screen.getByLabelText("기본 용돈"), { target: { value: "600,000" } });
  fireEvent.change(screen.getByLabelText("기본 월세"), { target: { value: "310000" } });
  fireEvent.click(screen.getByRole("button", { name: "닫기" }));
  expect(screen.getByLabelText("용돈")).toHaveValue("200,000");
  expect(screen.getByLabelText("월세 금액")).toHaveValue("300,000");
  fireEvent.click(screen.getByRole("button", { name: /만들기$/ }));
  expect(screen.getByLabelText("용돈")).toHaveValue("600,000");
  expect(screen.getByLabelText("월세 금액")).toHaveValue("310,000");
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(save.mock.calls.at(-1)![0]).toMatchObject({
    defaultAllowance: 600_000,
    defaultRent: 310_000,
  });
  expect(lastSaved().map((m) => [m.allowance, m.bills[0]!.amount])).toEqual([
    [200_000, 300_000],
    [600_000, 310_000],
  ]);
});

it("고정 행과 항목을 옮기면 그 순서로 계산하고 저장한다", async () => {
  setup();
  await screen.findByLabelText("월급 이동");
  const order = () =>
    screen.getAllByRole("button", { name: / 이동$/ }).map((b) => b.getAttribute("aria-label"));
  expect(order()).toHaveLength(8);
  const drop = (from: string, to: string | null) =>
    act(() => dnd.drop!({ active: { id: from }, over: to && { id: to } } as DragEndEvent));
  drop("i2", null); // 표 밖에 놓으면 그대로 둔다
  expect(order()[0]).toBe("월급 이동");
  drop("i2", "wage");
  drop("allowance", "subscriptions");
  expect(order()).toEqual(
    ["식비", "월급", "월세·공과금", "구독", "용돈", "식비+생활비", "중고 판매", "외화"].map(
      (name) => `${name} 이동`,
    ),
  );
  expect(card("예상 잔액").getByText("₩1,189,999")).toBeInTheDocument();
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved()[0]!.rowOrder.slice(0, 2)).toEqual(["i2", "wage"]);
});

it("올바르지 않은 값으로 끝내면 입력 중 반영된 앞부분을 고치기 전 값으로 되돌린다", async () => {
  setup();
  const input = await screen.findByLabelText("음악 금액");
  fireEvent.focus(input);
  for (const value of ["9", "9.", "9.9", "9.99"]) fireEvent.change(input, { target: { value } });
  expect(input).toHaveAttribute("aria-invalid", "true");
  fireEvent.blur(input);
  expect(input).toHaveValue("10,000");
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved()[0]!.subscriptions[0]!.amount).toBe(10_000);
});

it("다른 기기에서 고친 내용을 다시 받으면 화면에 반영한다", async () => {
  const client = newClient();
  setup(client);
  await screen.findByLabelText("월급 처리");
  const other = seedLedger();
  other.months[0]!.balance = 777_000;
  vi.mocked(api.ledger.get).mockResolvedValue(other);
  await act(() => client.refetchQueries({ queryKey: ["ledger"] }));
  await waitFor(() =>
    expect(screen.getByLabelText("현재 잔액", { selector: "input" })).toHaveValue("777,000"),
  );
  fireEvent.click(screen.getByLabelText("월급 처리"));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved()[0]).toMatchObject({ balance: 777_000, wageReceived: true });
});

it("저장 전에 시작한 조회가 저장 뒤에 끝나도 입력을 되돌리지 않는다", async () => {
  const client = newClient();
  setup(client);
  const wage = await screen.findByLabelText("월급 처리");
  let respond!: (ledger: Ledger) => void;
  vi.mocked(api.ledger.get).mockReturnValue(new Promise((resolve) => (respond = resolve)));
  act(() => void client.refetchQueries({ queryKey: ["ledger"] }));
  fireEvent.click(wage);
  await waitFor(() => expect(save).toHaveBeenCalled());
  await waitFor(() =>
    expect(client.getQueryData<Ledger>(["ledger"])!.months[0]!.wageReceived).toBe(true),
  );
  await act(async () => respond(seedLedger()));
  expect(wage).toBeChecked();
  expect(client.getQueryData<Ledger>(["ledger"])!.months[0]!.wageReceived).toBe(true);
});

it("환율을 다시 조회하는 동안에도 입력 중인 화면을 유지한다", async () => {
  vi.mocked(api.ledger.exchangeRates).mockRejectedValue(new ApiError("환율 오류", "NETWORK"));
  const client = newClient();
  setup(client);
  fireEvent.change(await screen.findByLabelText("음악 통화"), { target: { value: "USD" } });
  await screen.findByRole("alert");
  const input = screen.getByLabelText("식비 금액");
  vi.mocked(api.ledger.exchangeRates).mockReturnValue(new Promise(() => {}));
  act(() => void client.refetchQueries({ queryKey: ["exchange-rates"] }));
  await waitFor(() => expect(client.isFetching({ queryKey: ["exchange-rates"] })).toBe(1));
  await act(() => new Promise((r) => setTimeout(r, 20)));
  expect(input).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("환율을 불러오지 못해");
});

it("삭제를 확인하는 중에 달을 바꾸면 바꾼 달은 다시 확인한다", async () => {
  setup();
  const first = seedLedger().months[0]!.month;
  await screen.findByLabelText("달 선택");
  fireEvent.click(screen.getByRole("button", { name: /만들기$/ }));
  fireEvent.click(screen.getByRole("button", { name: "이 달 삭제" }));
  expect(screen.getByRole("button", { name: /삭제 확인$/ })).toBeInTheDocument();
  // Safari처럼 blur 없이 달만 바꾼다.
  fireEvent.change(screen.getByLabelText("달 선택"), { target: { value: first } });
  fireEvent.click(screen.getByRole("button", { name: "이 달 삭제" }));
  expect(screen.getByLabelText("달 선택").querySelectorAll("option")).toHaveLength(2);
});

it("입력 칸에 있는 동안 다시 받은 값은 잘못된 글자를 쳐도 되돌리지 않는다", async () => {
  const client = newClient();
  setup(client);
  const input = await screen.findByLabelText("현재 잔액", { selector: "input" });
  fireEvent.focus(input);
  const other = seedLedger();
  other.months[0]!.balance = 777_000;
  vi.mocked(api.ledger.get).mockResolvedValue(other);
  await act(() => client.refetchQueries({ queryKey: ["ledger"] }));
  await waitFor(() => expect(card("예상 잔액").getByText("₩966,999")).toBeInTheDocument());
  fireEvent.change(input, { target: { value: "1000000ㅁ" } });
  fireEvent.blur(input);
  expect(input).toHaveValue("777,000");
});

it("식비+생활비에서 쓴 돈을 하나씩 빼고 남은 돈을 계산 표에서 지출로 뺀다", async () => {
  setup();
  await screen.findByLabelText("달 선택");
  const panel = within(screen.getByRole("region", { name: "식비+생활비" }));
  expect(screen.getByLabelText("식비+생활비 처리")).toBeDisabled();
  fireEvent.change(panel.getByLabelText("기본 식비+생활비"), { target: { value: "400,000" } });
  expect(card("예상 잔액").getByText("₩789,999")).toBeInTheDocument();
  for (const [name, amount] of [
    ["시장", "12000"],
    ["편의점", "3,500"],
  ] as const) {
    fireEvent.click(panel.getByRole("button", { name: "지출 추가" }));
    fireEvent.change(panel.getAllByLabelText("지출한 곳").at(-1)!, { target: { value: name } });
    fireEvent.change(panel.getByLabelText(`${name} 금액`), { target: { value: amount } });
  }
  expect(panel.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(panel.getByText("₩15,500")).toBeInTheDocument();
  expect(panel.getByText("₩384,500")).toBeInTheDocument();
  expect(screen.getByText("-384,500")).toBeInTheDocument();
  expect(card("예상 잔액").getByText("₩805,499")).toBeInTheDocument();
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved()[0]).toMatchObject({
    livingBudget: 400_000,
    spendings: [
      { name: "시장", amount: 12_000 },
      { name: "편의점", amount: 3_500 },
    ],
  });
  expect(lastSaved()[0]!.spendings[0]).not.toHaveProperty("done");

  fireEvent.click(panel.getByRole("button", { name: "편의점 삭제" }));
  expect(panel.getByText("₩388,000")).toBeInTheDocument();
  fireEvent.change(panel.getByLabelText("시장 금액"), { target: { value: "410000" } });
  expect(panel.getByText("-₩10,000")).toBeInTheDocument();
  expect(card("예상 잔액").getByText("₩1,189,999")).toBeInTheDocument();
});
