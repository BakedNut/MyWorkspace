import type { ComponentType } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, ApiError } from "@/api";
import { seedLedger, seedWorkPlan } from "@/api/mock/seed";
import { addMonth } from "@/lib/work-plan";
import type { Ledger } from "@/types/domain";
import { Route } from "./ledger";

const Page = Route.options.component as ComponentType;
let save: ReturnType<typeof vi.fn<(input: Ledger) => Promise<Ledger>>>;

beforeEach(() => {
  vi.spyOn(api.ledger, "get").mockResolvedValue(seedLedger());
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
  expect(card("들어올 돈").getByText("₩790,000")).toBeInTheDocument();
  expect(card("나갈 돈").getByText("₩540,001")).toBeInTheDocument();
  expect(card("예상 잔액").getByText("₩1,349,999")).toBeInTheDocument();
  expect(card("예상 잔액").getByText("따로 둔 돈 제외 ₩1,249,999")).toBeInTheDocument();
});

it("처리 표시와 쉼표를 넣은 잔액을 계산에 반영하고 자동 저장한다", async () => {
  setup();
  fireEvent.click(await screen.findByLabelText("월급 처리"));
  fireEvent.click(screen.getByLabelText("음악 냈음"));
  fireEvent.change(screen.getByLabelText("현재 잔액", { selector: "input" }), {
    target: { value: "1,390,000" },
  });
  expect(card("예상 잔액").getByText("₩1,349,999")).toBeInTheDocument();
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
  expect(card("예상 잔액").getByText("₩1,300,000")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("선물 종류"), { target: { value: "income" } });
  expect(card("예상 잔액").getByText("₩1,399,998")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "식비 삭제" }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved()[0]!.items.map((i) => [i.name, i.kind, i.amount])).toEqual([
    ["용돈", "income", 200_000],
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
  expect(screen.getByLabelText("현재 잔액", { selector: "input" })).toHaveValue("1,249,999");
  await waitFor(() => expect(lastSaved().map((m) => m.month)).toEqual([first, next]));
  fireEvent.click(screen.getByRole("button", { name: "이 달 삭제" }));
  expect(screen.getByLabelText("달 선택")).toHaveValue(next);
  fireEvent.click(screen.getByRole("button", { name: `${label(next)} 삭제 확인` }));
  expect(screen.getByLabelText("달 선택")).toHaveValue(first);
  await waitFor(() => expect(lastSaved().map((m) => m.month)).toEqual([first]));
});

it("비어 있으면 이번 달부터 만든다", async () => {
  vi.mocked(api.ledger.get).mockResolvedValue({ months: [] });
  setup();
  expect(await screen.findByText(/달을 만들고/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /만들기$/ }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(lastSaved()).toMatchObject([{ balance: 0, items: [], hourlyWage: 10_320 }]);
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
    months: [{ ...seedLedger().months[0]!, month: "2026-10", wageSource: "previous" }],
  });
  setup();
  const panel = within(await screen.findByRole("region", { name: "월급" }));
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
    months: [{ ...seedLedger().months[0]!, wageSource: "previous" }],
  });
  setup();
  expect(await screen.findByRole("alert")).toHaveTextContent("월급을 0원으로 계산");
  expect(screen.getByRole("button", { name: /만들기$/ })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("월급 계산 방식"), { target: { value: "manual" } });
  expect(screen.getByRole("button", { name: /만들기$/ })).toBeEnabled();
});
