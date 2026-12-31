import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { GripVertical, Plus, Settings, Trash2 } from "lucide-react";
import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "@/api";
import { selectClass } from "@/components/EventDialog";
import { SaveStatus } from "@/components/SaveStatus";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  CURRENCIES,
  isAmount,
  isBalance,
  isCurrencyAmount,
  isWage,
  isWorkHours,
  LEDGER_KINDS,
  ledgerSummary,
  MAX_ENTRIES,
  MAX_ITEMS,
  MAX_MONTHS,
  MAX_SPENDINGS,
  needsRates,
  newLedgerMonth,
  nextLedgerMonth,
  normalizeLedger,
  roundCurrency,
  subscriptionWon,
  WAGE_SOURCES,
  type LedgerContext,
} from "@/lib/ledger";
import { formatDateTime, todayKey } from "@/lib/time";
import { useAutosave } from "@/lib/use-autosave";
import { cn } from "@/lib/utils";
import { normalizePlan } from "@/lib/work-plan";
import type {
  ExchangeRates,
  Ledger,
  LedgerCurrency,
  LedgerEntry,
  LedgerItem,
  LedgerKind,
  LedgerMonth,
  LedgerSpending,
  LedgerSubscription,
  LedgerWageSource,
} from "@/types/domain";

export const Route = createFileRoute("/ledger")({
  head: ({ match }) => ({
    meta: [
      { title: `가계부 · ${match.context.siteName}` },
      { name: "description", content: "남은 수입과 지출로 이번 달 예상 잔액을 계산합니다." },
      { property: "og:title", content: `가계부 · ${match.context.siteName}` },
      { property: "og:description", content: "남은 수입과 지출로 이번 달 예상 잔액을 계산합니다." },
    ],
  }),
  component: LedgerPage,
});

const won = (n: number) => `${n < 0 ? "-" : ""}₩${Math.abs(n).toLocaleString("ko-KR")}`;
const monthLabel = (month: string) => `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`;
// crypto.randomUUID는 HTTPS에서만 있어 HTTP 테스트 환경에서도 되는 방식으로 만든다.
const newId = () => `l-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const saveLedger = (input: Ledger) => api.ledger.save(input);

function LedgerPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["ledger"],
    queryFn: () => api.ledger.get(),
  });
  const loaded = useMemo(() => data && normalizeLedger(data), [data]);
  const {
    draft,
    change,
    state,
    error: saveError,
    retry,
  } = useAutosave<Ledger>("ledger", loaded, saveLedger);
  // 월급을 근로장학 계획에서 가져온다.
  const { data: work, errorUpdateCount: workErrors } = useQuery({
    queryKey: ["work-plans"],
    queryFn: () => api.work.get(),
  });
  const plans = useMemo(() => work?.plans.map(normalizePlan), [work]);
  // 외화 구독을 원화로 바꾼다. 화면을 보고 있는 동안 1분마다 새로 받는다.
  const { data: exchange, errorUpdateCount: rateErrors } = useQuery({
    queryKey: ["exchange-rates"],
    queryFn: () => api.ledger.exchangeRates(),
    refetchInterval: 60_000,
  });
  // 받은 값이 없으면 다시 조회할 때마다 isError가 풀리므로, 한 번이라도 실패했는지로 판단한다.
  const workFailed = !work && workErrors > 0;
  const ratesFailed = !exchange && rateErrors > 0;
  const context: LedgerContext = { plans: plans ?? [], rates: exchange?.rates };
  const [selected, setSelected] = useState<string | null>(null);
  // 삭제를 확인 중인 달. Safari는 버튼을 눌러도 포커스하지 않아 onBlur만으로는 풀리지 않는다.
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const current = todayKey().slice(0, 7);
  const months = draft?.months ?? [];
  const month =
    months.find((m) => m.month === selected) ??
    months.find((m) => m.month === current) ??
    months.at(-1);
  const last = months.at(-1);
  const next = nextLedgerMonth(months, current);
  const missingPlans = (m: LedgerMonth) => m.wageSource !== "manual" && !plans;
  const missingRates = (m: LedgerMonth) => needsRates(m) && !exchange;
  // 앞 달 예상 잔액으로 시작하므로, 그 월급이나 환율을 모르면 새 달을 만들지 않는다.
  const canCarry = !last || (!missingPlans(last) && !missingRates(last));
  const waiting =
    !!month && ((missingPlans(month) && !workFailed) || (missingRates(month) && !ratesFailed));

  return (
    <div className="mx-auto max-w-5xl px-5 py-8 md:px-10 md:py-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">가계부</h1>
        <div className="flex flex-wrap items-center gap-2">
          {month && (
            <>
              <select
                aria-label="달 선택"
                className={cn(selectClass, "h-9 w-auto")}
                value={month.month}
                onChange={(e) => setSelected(e.target.value)}
              >
                {months.map((m) => (
                  <option key={m.month} value={m.month}>
                    {monthLabel(m.month)}
                  </option>
                ))}
              </select>
              <Button
                variant={confirmDelete === month.month ? "destructive" : "outline"}
                onBlur={() => setConfirmDelete(null)}
                onClick={() => {
                  if (confirmDelete !== month.month) return setConfirmDelete(month.month);
                  change({ ...draft!, months: months.filter((m) => m.month !== month.month) });
                  setSelected(null);
                  setConfirmDelete(null);
                }}
              >
                {confirmDelete === month.month
                  ? `${monthLabel(month.month)} 삭제 확인`
                  : "이 달 삭제"}
              </Button>
            </>
          )}
          {draft && <DefaultsDialog ledger={draft} onChange={change} />}
          <Button
            disabled={!draft || !canCarry || months.length >= MAX_MONTHS}
            onClick={() => {
              if (!draft) return;
              change({
                ...draft,
                months: [...months, newLedgerMonth(next, last, context, draft)],
              });
              setSelected(next);
            }}
          >
            <Plus aria-hidden /> {monthLabel(next)} 만들기
          </Button>
        </div>
      </div>
      <SaveStatus state={state} error={saveError} onRetry={retry} />

      {month && workFailed && missingPlans(month) && (
        <p role="alert" className="mt-1 text-sm text-destructive">
          근로장학 계획을 불러오지 못해 월급을 0원으로 계산했습니다. 잠시 후 새로고침하세요.
        </p>
      )}

      {month && ratesFailed && missingRates(month) && (
        <p role="alert" className="mt-1 text-sm text-destructive">
          환율을 불러오지 못해 외화 구독을 0원으로 계산했습니다. 1분 뒤 다시 시도합니다.
        </p>
      )}

      {(isLoading || waiting) && (
        <p className="mt-8 text-muted-foreground" role="status">
          불러오는 중…
        </p>
      )}
      {error && (
        <p role="alert" className="mt-6 text-destructive">
          가계부를 불러오지 못했습니다.
        </p>
      )}
      {draft && !month && (
        <p className="mt-8 text-muted-foreground">
          달을 만들고 현재 잔액과 들어올 돈, 나갈 돈을 적으세요.
        </p>
      )}
      {draft && month && !waiting && (
        <MonthView
          key={month.month}
          month={month}
          context={context}
          updatedAt={exchange?.updatedAt}
          onChange={(m) =>
            change({ ...draft, months: months.map((x) => (x.month === m.month ? m : x)) })
          }
        />
      )}
    </div>
  );
}

/** 새 달에 넣을 용돈과 월세. 자주 고치지 않아 버튼을 눌러야 보인다. */
function DefaultsDialog({ ledger, onChange }: { ledger: Ledger; onChange(ledger: Ledger): void }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Settings aria-hidden /> 기본값
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>새 달 기본값</DialogTitle>
          <DialogDescription>
            다음에 만드는 달부터 들어가고 바로 저장됩니다. 이미 만든 달은 바뀌지 않습니다.
          </DialogDescription>
        </DialogHeader>
        <label className="space-y-1 text-sm">
          <span>기본 용돈 (원)</span>
          <NumberInput
            label="기본 용돈"
            value={ledger.defaultAllowance}
            valid={isAmount}
            onChange={(defaultAllowance) => onChange({ ...ledger, defaultAllowance })}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span>기본 월세 (원)</span>
          <NumberInput
            label="기본 월세"
            value={ledger.defaultRent}
            valid={isAmount}
            onChange={(defaultRent) => onChange({ ...ledger, defaultRent })}
          />
          <span className="block text-xs text-muted-foreground">
            0원이면 앞 달의 월세를 그대로 이어받습니다.
          </span>
        </label>
      </DialogContent>
    </Dialog>
  );
}

function MonthView({
  month,
  context,
  updatedAt,
  onChange,
}: {
  month: LedgerMonth;
  context: LedgerContext;
  updatedAt: string | undefined;
  onChange(month: LedgerMonth): void;
}) {
  const s = ledgerSummary(month, context);
  const set = (patch: Partial<LedgerMonth>) => onChange({ ...month, ...patch });
  const setItem = (id: string, patch: Partial<LedgerItem>) =>
    set({ items: month.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  const rowIds = s.rows.map((r) => r.id);
  const rowName = (id: string | number) => s.rows.find((r) => r.id === id)?.name || "항목";
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  /** 항목이 아닌 행: 종류 표시와 한 번에 처리하기. 요금·구독은 아래 항목을 모두 바꾼다. */
  const fixed: Record<string, { kind: LedgerKind; empty?: boolean; toggle(done: boolean): void }> =
    {
      wage: { kind: "income", toggle: (wageReceived) => set({ wageReceived }) },
      allowance: { kind: "income", toggle: (allowanceReceived) => set({ allowanceReceived }) },
      bills: {
        kind: "expense",
        empty: !month.bills.length,
        toggle: (done) => set({ bills: month.bills.map((b) => ({ ...b, done })) }),
      },
      subscriptions: {
        kind: "expense",
        empty: !month.subscriptions.length,
        toggle: (done) => set({ subscriptions: month.subscriptions.map((x) => ({ ...x, done })) }),
      },
      living: {
        kind: "expense",
        empty: !month.livingBudget,
        toggle: (livingDone) => set({ livingDone }),
      },
    };
  return (
    <>
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card label="현재 잔액">
          <NumberInput
            label="현재 잔액"
            value={month.balance}
            valid={isBalance}
            signed
            onChange={(balance) => set({ balance })}
            className="mt-1 px-2 font-bold xl:text-lg"
          />
        </Card>
        <Card label="들어올 돈">
          <Amount value={s.income} />
        </Card>
        <Card label="나갈 돈">
          <Amount value={s.expense} />
        </Card>
        <Card label="예상 잔액">
          <Amount value={s.expected} />
          {s.assets > 0 && (
            <p className="text-sm text-muted-foreground">따로 둔 돈 제외 {won(s.withoutAssets)}</p>
          )}
        </Card>
      </div>

      <section aria-labelledby="ledger-rows" className="mt-8">
        <h2 id="ledger-rows" className="text-xl font-semibold">
          예상 잔액 계산
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          돈이 들어오거나 나갔으면 처리에 표시하고 현재 잔액을 통장 잔액으로 고치세요. 처리한 항목은
          계산에서 빠집니다.
        </p>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (!over || active.id === over.id) return;
            const from = rowIds.indexOf(String(active.id));
            const to = rowIds.indexOf(String(over.id));
            set({ rowOrder: arrayMove(rowIds, from, to) });
          }}
          accessibility={{
            screenReaderInstructions: {
              draggable:
                "스페이스 키로 이동을 시작하고 방향키로 옮긴 뒤 스페이스 키로 놓으세요. Escape 키로 취소합니다.",
            },
            announcements: {
              onDragStart: ({ active }) => `${rowName(active.id)} 이동 시작`,
              onDragOver: ({ over }) =>
                over ? `${rowName(over.id)} 위치` : "놓을 위치를 선택하세요.",
              onDragEnd: () => "이동 완료",
              onDragCancel: () => "이동 취소",
            },
          }}
        >
          <div className="mt-3 overflow-hidden rounded-xl border">
            <table className="w-full table-fixed border-separate border-spacing-0 text-sm tabular-nums">
              <thead className="bg-secondary text-secondary-foreground">
                <tr>
                  <th className="w-16 py-2 pr-2 text-right">처리</th>
                  <th className="px-1 py-2 text-left">
                    <span className="flex gap-1">
                      <span className="flex-1">내용</span>
                      <span className="hidden w-28 px-2 lg:block">종류</span>
                    </span>
                  </th>
                  <th className="w-28 px-1 py-2 text-right lg:w-36 xl:w-44">
                    금액<span className="block text-xs font-normal lg:hidden">예상 잔액</span>
                  </th>
                  <th className="hidden w-36 xl:w-44 px-1 py-2 text-right lg:table-cell">
                    예상 잔액
                  </th>
                  <th className="w-9">
                    <span className="sr-only">삭제</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <SortableContext items={rowIds} strategy={verticalListSortingStrategy}>
                  {s.rows.map(({ id, name, amount, done, mixed, balance, item }) => (
                    <SortableRow
                      key={id}
                      id={id}
                      name={name || "항목"}
                      done={done}
                      check={
                        item ? (
                          <Check
                            label={`${name || "항목"} 처리`}
                            checked={done}
                            onChange={(v) => setItem(id, { done: v })}
                          />
                        ) : (
                          <Check
                            label={`${name} 처리`}
                            checked={done}
                            mixed={mixed}
                            disabled={fixed[id]!.empty}
                            onChange={fixed[id]!.toggle}
                          />
                        )
                      }
                    >
                      <td className="px-1 py-1.5">
                        {item ? (
                          <div className="flex flex-col gap-1 lg:flex-row">
                            <NameInput
                              label="항목 이름"
                              value={name}
                              onChange={(v) => setItem(id, { name: v })}
                            />
                            <select
                              aria-label={`${name || "항목"} 종류`}
                              className={cn(selectClass, "h-8 px-1 lg:w-28")}
                              value={item.kind}
                              onChange={(e) => setItem(id, { kind: e.target.value as LedgerKind })}
                            >
                              {Object.entries(LEDGER_KINDS).map(([kind, label]) => (
                                <option key={kind} value={kind}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <span className="flex gap-1">
                            <span className="flex-1">{name}</span>
                            <span className="hidden w-28 px-2 text-muted-foreground lg:block">
                              {LEDGER_KINDS[fixed[id]!.kind]}
                            </span>
                          </span>
                        )}
                      </td>
                      <td className="px-1 py-1.5 text-right">
                        {item ? (
                          <NumberInput
                            label={`${name || "항목"} 금액`}
                            value={item.amount}
                            valid={isAmount}
                            onChange={(v) => setItem(id, { amount: v })}
                            className={cn("h-8 px-1 text-right", done && "line-through")}
                          />
                        ) : (
                          <span className={cn(done && "line-through")}>
                            {amount.toLocaleString("ko-KR")}
                          </span>
                        )}
                        {/* 좁은 화면은 이름 칸을 넓히려고 예상 잔액을 금액 아래에 둔다. */}
                        <span
                          className={cn(
                            "mt-1 block pr-1 text-xs text-muted-foreground lg:hidden",
                            balance < 0 && "text-destructive",
                          )}
                        >
                          {balance.toLocaleString("ko-KR")}
                        </span>
                      </td>
                      <td
                        className={cn(
                          "hidden px-1 text-right lg:table-cell",
                          balance < 0 && "text-destructive",
                        )}
                      >
                        {balance.toLocaleString("ko-KR")}
                      </td>
                      <td>
                        {item && (
                          <DeleteButton
                            label={`${name || "항목"} 삭제`}
                            onClick={() => set({ items: month.items.filter((i) => i.id !== id) })}
                          />
                        )}
                      </td>
                    </SortableRow>
                  ))}
                </SortableContext>
              </tbody>
            </table>
          </div>
        </DndContext>
        <Button
          size="sm"
          variant="outline"
          className="mt-3"
          disabled={month.items.length >= MAX_ITEMS}
          onClick={() =>
            set({
              items: [
                ...month.items,
                { id: newId(), name: "", kind: "expense", amount: 0, done: false },
              ],
            })
          }
        >
          <Plus aria-hidden /> 항목 추가
        </Button>
      </section>

      <div className="mt-8 grid gap-4 xl:grid-cols-[5fr_6fr_7.5fr]">
        <Panel title="월급·용돈">
          <select
            aria-label="월급 계산 방식"
            className={cn(selectClass, "h-9")}
            value={month.wageSource}
            onChange={(e) => set({ wageSource: e.target.value as LedgerWageSource })}
          >
            {Object.entries(WAGE_SOURCES).map(([source, label]) => (
              <option key={source} value={source}>
                {label}
              </option>
            ))}
          </select>
          {s.wage.workMonth ? (
            <p className="text-sm text-muted-foreground">
              {monthLabel(s.wage.workMonth)} 근무{" "}
              {s.wage.hours > 0
                ? `${s.wage.hours.toLocaleString("ko-KR")}시간`
                : "시간이 근로장학 계획에 없습니다."}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2 text-sm">
              <label className="space-y-1">
                <span>시급 (원)</span>
                <NumberInput
                  label="시급"
                  value={month.hourlyWage}
                  valid={isWage}
                  onChange={(hourlyWage) => set({ hourlyWage })}
                />
              </label>
              <label className="space-y-1">
                <span>근로 시간</span>
                <NumberInput
                  label="근로 시간"
                  value={month.workHours}
                  valid={isWorkHours}
                  decimal
                  onChange={(workHours) => set({ workHours })}
                />
              </label>
            </div>
          )}
          <label className="space-y-1 text-sm">
            <span>용돈 (원)</span>
            <NumberInput
              label="용돈"
              value={month.allowance}
              valid={isAmount}
              onChange={(allowance) => set({ allowance })}
            />
          </label>
          <Totals
            rows={[
              ["월급", s.wage.pay],
              ["용돈", month.allowance],
            ]}
          />
        </Panel>
        <Panel title="월세·공과금">
          <EntryList kind="요금" entries={month.bills} onChange={(bills) => set({ bills })} />
          <Totals
            rows={[
              ["합계", s.billsTotal],
              ["내 몫", Math.ceil(s.billsTotal / 2)],
            ]}
          />
        </Panel>
        <Panel title="구독">
          <EntryList
            kind="구독"
            entries={month.subscriptions}
            rates={context.rates}
            onChange={(subscriptions) => set({ subscriptions })}
          />
          <RateNote
            subscriptions={month.subscriptions}
            rates={context.rates}
            updatedAt={updatedAt}
          />
          <Totals
            rows={[
              ["합계", s.subscriptionsTotal],
              ["아직 낼 돈", s.unpaidSubscriptions],
            ]}
          />
        </Panel>
      </div>
      <div className="mt-4">
        <Panel title="식비+생활비">
          <label className="space-y-1 text-sm sm:max-w-60">
            <span>기본 식비+생활비 (원)</span>
            <NumberInput
              label="기본 식비+생활비"
              value={month.livingBudget}
              valid={isAmount}
              onChange={(livingBudget) => set({ livingBudget })}
            />
          </label>
          <p className="text-sm text-muted-foreground">
            쓴 돈을 적으면 남은 돈만 계산 표에서 지출로 뺍니다. 쓴 만큼 줄어든 통장 잔액은 현재
            잔액에 고쳐 적으세요.
          </p>
          <EntryList
            kind="지출"
            entries={month.spendings}
            onChange={(spendings) => set({ spendings })}
          />
          <Totals
            rows={[
              ["쓴 돈", s.spent],
              ["남은 돈", s.livingLeft],
            ]}
          />
          {s.livingLeft < 0 && (
            <p className="text-sm text-destructive">
              기본 금액을 넘겨 써서 계산 표에서는 더 빼지 않습니다.
            </p>
          )}
        </Panel>
      </div>
    </>
  );
}

/** 손잡이로 위아래로 옮기는 표의 한 행. */
function SortableRow({
  id,
  name,
  done,
  check,
  children,
}: {
  id: string;
  name: string;
  done: boolean;
  check: ReactNode;
  children: ReactNode;
}) {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  return (
    <tr
      ref={setNodeRef}
      // 행 높이가 서로 달라 크기는 바꾸지 않고 위아래로만 움직인다.
      style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition }}
      // 줄을 칸에 그려야 끄는 동안 행과 함께 움직인다.
      className={cn(
        "[&>td]:border-t",
        done && "bg-muted/50 text-muted-foreground",
        isDragging && "relative z-10 bg-accent shadow-lg",
      )}
    >
      <td>
        <div className="flex items-center justify-end gap-1 pr-2">
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`${name} 이동`}
            title="끌어서 이동"
            className="inline-flex h-8 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
          >
            <GripVertical aria-hidden className="size-4" />
          </button>
          {check}
        </div>
      </td>
      {children}
    </tr>
  );
}

function Card({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="rounded-xl border bg-card p-4 shadow-sm">
      <p className="text-sm text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

function Amount({ value }: { value: number }) {
  return (
    <p
      className={cn(
        "mt-1 text-lg font-bold tabular-nums xl:text-2xl",
        value < 0 && "text-destructive",
      )}
    >
      {won(value)}
    </p>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm"
    >
      <h2 id={id} className="font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Totals({ rows }: { rows: [string, number][] }) {
  return (
    <dl className="mt-auto space-y-1 border-t pt-3 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-semibold tabular-nums">{won(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * 요금·구독·생활비 지출 목록. 구독만 통화를 고르고 외화는 원화 금액을 함께 보여 준다.
 * 지출은 이미 쓴 돈이라 처리 표시가 없고, 많이 쌓이므로 넓은 화면에서 두 열로 놓는다.
 */
function EntryList<T extends LedgerEntry | LedgerSubscription | LedgerSpending>({
  kind,
  entries,
  rates,
  onChange,
}: {
  kind: "요금" | "구독" | "지출";
  entries: T[];
  rates?: LedgerContext["rates"];
  onChange(entries: T[]): void;
}) {
  const set = (id: string, patch: Partial<LedgerSubscription>) =>
    onChange(entries.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  return (
    <>
      <ul className={cn("grid gap-1.5", kind === "지출" && "gap-x-8 lg:grid-cols-2")}>
        {entries.map((e) => {
          const label = e.name || kind;
          const currency = "currency" in e ? e.currency : null;
          return (
            <li key={e.id} className="flex flex-wrap items-start justify-end gap-1.5">
              {"done" in e && (
                <span className="flex h-8 items-center">
                  <Check
                    label={`${label} 냈음`}
                    checked={e.done}
                    onChange={(done) => set(e.id, { done })}
                  />
                </span>
              )}
              <div className="min-w-20 flex-1">
                <NameInput
                  label={kind === "지출" ? "지출한 곳" : `${kind} 이름`}
                  placeholder={kind === "지출" ? "지출한 곳" : undefined}
                  value={e.name}
                  onChange={(name) => set(e.id, { name })}
                />
              </div>
              <div className="flex items-start gap-1.5">
                {currency && (
                  <select
                    aria-label={`${label} 통화`}
                    className={cn(selectClass, "h-8 w-[4.25rem] px-1")}
                    value={currency}
                    onChange={(event) => {
                      const next = event.target.value as LedgerCurrency;
                      set(e.id, { currency: next, amount: roundCurrency(e.amount, next) });
                    }}
                  >
                    {Object.entries(CURRENCIES).map(([code, c]) => (
                      <option key={code} value={code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                )}
                <div className="w-24">
                  <NumberInput
                    label={`${label} 금액`}
                    value={e.amount}
                    valid={(n) => isCurrencyAmount(n, currency ?? "KRW")}
                    decimal={!!currency && CURRENCIES[currency].decimals > 0}
                    onChange={(amount) => set(e.id, { amount })}
                    className="h-8 px-2 text-right"
                  />
                  {currency && currency !== "KRW" && (
                    <span className="block pr-2 text-right text-xs text-muted-foreground tabular-nums">
                      {rates ? won(subscriptionWon({ ...e, currency }, rates)) : "환율 없음"}
                    </span>
                  )}
                </div>
                <DeleteButton
                  label={`${label} 삭제`}
                  onClick={() => onChange(entries.filter((x) => x.id !== e.id))}
                />
              </div>
            </li>
          );
        })}
      </ul>
      <Button
        size="sm"
        variant="outline"
        className="self-start"
        disabled={entries.length >= (kind === "지출" ? MAX_SPENDINGS : MAX_ENTRIES)}
        onClick={() => {
          const entry = {
            id: newId(),
            name: "",
            amount: 0,
            ...(kind !== "지출" && { done: false }),
            ...(kind === "구독" && { currency: "KRW" }),
          };
          onChange([...entries, entry as T]);
        }}
      >
        <Plus aria-hidden /> {kind} 추가
      </Button>
    </>
  );
}

/** 이 달 구독에 쓰는 통화의 환율과 받은 시각. */
function RateNote({
  subscriptions,
  rates,
  updatedAt,
}: {
  subscriptions: LedgerSubscription[];
  rates: ExchangeRates["rates"] | undefined;
  updatedAt: string | undefined;
}) {
  const used = [...new Set(subscriptions.map((s) => s.currency))].filter((c) => c !== "KRW");
  if (!used.length || !rates || !updatedAt) return null;
  return (
    <p className="text-xs text-muted-foreground">
      {used
        .map((c) => {
          const { label, unit } = CURRENCIES[c];
          const value = (rates[c] * unit).toLocaleString("ko-KR", { maximumFractionDigits: 2 });
          return `${unit}${label} ${value}원`;
        })
        .join(" · ")}
      <br />
      {formatDateTime(updatedAt)} 환율. 카드 수수료는 빠져 있습니다.
    </p>
  );
}

function Check({
  label,
  checked,
  mixed = false,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  mixed?: boolean | undefined;
  disabled?: boolean | undefined;
  onChange(checked: boolean): void;
}) {
  return (
    <input
      type="checkbox"
      ref={(el) => {
        if (el) el.indeterminate = mixed;
      }}
      disabled={disabled}
      aria-label={label}
      title={label}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="size-5 shrink-0 align-middle accent-primary"
    />
  );
}

function NameInput({
  label,
  placeholder = "내용",
  value,
  onChange,
}: {
  label: string;
  placeholder?: string | undefined;
  value: string;
  onChange(value: string): void;
}) {
  return (
    <Input
      aria-label={label}
      placeholder={placeholder}
      maxLength={40}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 px-2"
    />
  );
}

function DeleteButton({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-destructive"
    >
      <Trash2 aria-hidden className="size-4" />
    </button>
  );
}

/** 평소에는 쉼표를 넣어 보여 주고 고치는 동안만 입력한 글자를 그대로 둔다. 올바르지 않은 값으로 끝내면 고치기 전 값으로 되돌린다. */
function NumberInput({
  label,
  value,
  valid,
  decimal,
  signed,
  onChange,
  className,
}: {
  label: string;
  value: number;
  valid(value: number): boolean;
  decimal?: boolean;
  signed?: boolean;
  onChange(value: number): void;
  className?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  // 이번 입력으로 값을 바꾸기 전의 값. 아직 바꾸지 않았으면 null이다.
  const before = useRef<number | null>(null);
  const parse = (t: string) => Number(t.replace(/[\s,₩원]/g, ""));
  const invalid = text !== null && !valid(parse(text));
  return (
    <Input
      // iPhone의 숫자 키패드에는 빼기 기호가 없다.
      inputMode={signed ? "text" : decimal ? "decimal" : "numeric"}
      aria-label={label}
      aria-invalid={invalid || undefined}
      value={text ?? value.toLocaleString("ko-KR")}
      onFocus={() => {
        before.current = null;
        setText(value ? String(value) : "");
      }}
      onBlur={() => {
        // 입력하는 동안 앞부분(9.99의 9)이 이미 반영됐을 수 있다.
        if (invalid && before.current !== null) onChange(before.current);
        setText(null);
      }}
      onChange={(e) => {
        setText(e.target.value);
        const next = parse(e.target.value);
        if (!valid(next)) return;
        before.current ??= value;
        onChange(next);
      }}
      className={cn("tabular-nums", className, invalid && "border-destructive text-destructive")}
    />
  );
}
