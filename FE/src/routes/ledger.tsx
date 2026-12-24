import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus, Trash2 } from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
import { api } from "@/api";
import { selectClass } from "@/components/EventDialog";
import { SaveStatus } from "@/components/SaveStatus";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  isAmount,
  isBalance,
  isWage,
  isWorkHours,
  LEDGER_KINDS,
  ledgerSummary,
  MAX_ENTRIES,
  MAX_ITEMS,
  MAX_MONTHS,
  newLedgerMonth,
  nextLedgerMonth,
  WAGE_SOURCES,
} from "@/lib/ledger";
import { todayKey } from "@/lib/time";
import { useAutosave } from "@/lib/use-autosave";
import { cn } from "@/lib/utils";
import { normalizePlan } from "@/lib/work-plan";
import type {
  Ledger,
  LedgerEntry,
  LedgerItem,
  LedgerKind,
  LedgerMonth,
  LedgerWageSource,
  WorkPlan,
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
  const {
    draft,
    change,
    state,
    error: saveError,
    retry,
  } = useAutosave<Ledger>("ledger", data, saveLedger);
  // 월급을 근로장학 계획에서 가져온다.
  const { data: work, isError: workFailed } = useQuery({
    queryKey: ["work-plans"],
    queryFn: () => api.work.get(),
  });
  const plans = useMemo(() => work?.plans.map(normalizePlan), [work]);
  const [selected, setSelected] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const current = todayKey().slice(0, 7);
  const months = draft?.months ?? [];
  const month =
    months.find((m) => m.month === selected) ??
    months.find((m) => m.month === current) ??
    months.at(-1);
  const last = months.at(-1);
  const next = nextLedgerMonth(months, current);
  // 앞 달 예상 잔액으로 시작하므로, 그 월급을 모르면 새 달을 만들지 않는다.
  const canCarry = !last || last.wageSource === "manual" || !!plans;

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 md:px-10 md:py-12">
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
                variant={confirmDelete ? "destructive" : "outline"}
                onBlur={() => setConfirmDelete(false)}
                onClick={() => {
                  if (!confirmDelete) return setConfirmDelete(true);
                  change({ months: months.filter((m) => m.month !== month.month) });
                  setSelected(null);
                  setConfirmDelete(false);
                }}
              >
                {confirmDelete ? `${monthLabel(month.month)} 삭제 확인` : "이 달 삭제"}
              </Button>
            </>
          )}
          <Button
            disabled={!draft || !canCarry || months.length >= MAX_MONTHS}
            onClick={() => {
              change({ months: [...months, newLedgerMonth(next, last, plans ?? [])] });
              setSelected(next);
            }}
          >
            <Plus aria-hidden /> {monthLabel(next)} 만들기
          </Button>
        </div>
      </div>
      <SaveStatus state={state} error={saveError} onRetry={retry} />

      {month && workFailed && !plans && month.wageSource !== "manual" && (
        <p role="alert" className="mt-1 text-sm text-destructive">
          근로장학 계획을 불러오지 못해 월급을 0원으로 계산했습니다. 잠시 후 새로고침하세요.
        </p>
      )}

      {(isLoading || (month && !plans && !workFailed)) && (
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
      {month && (plans || workFailed) && (
        <MonthView
          key={month.month}
          month={month}
          plans={plans ?? []}
          onChange={(m) => change({ months: months.map((x) => (x.month === m.month ? m : x)) })}
        />
      )}
    </div>
  );
}

function MonthView({
  month,
  plans,
  onChange,
}: {
  month: LedgerMonth;
  plans: WorkPlan[];
  onChange(month: LedgerMonth): void;
}) {
  const s = ledgerSummary(month, plans);
  const set = (patch: Partial<LedgerMonth>) => onChange({ ...month, ...patch });
  const setItem = (id: string, patch: Partial<LedgerItem>) =>
    set({ items: month.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  return (
    <>
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card label="현재 잔액">
          <NumberInput
            label="현재 잔액"
            value={month.balance}
            valid={isBalance}
            onChange={(balance) => set({ balance })}
            className="mt-1 px-2 font-bold md:text-lg"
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
        <div className="mt-3 overflow-hidden rounded-xl border">
          <table className="w-full table-fixed border-collapse text-sm tabular-nums">
            <thead className="bg-secondary text-secondary-foreground">
              <tr>
                <th className="w-11 py-2">처리</th>
                <th className="px-1 py-2 text-left">내용</th>
                <th className="w-28 px-1 py-2 text-right md:w-40">
                  금액<span className="block text-xs font-normal md:hidden">예상 잔액</span>
                </th>
                <th className="hidden w-40 px-1 py-2 text-right md:table-cell">예상 잔액</th>
                <th className="w-9">
                  <span className="sr-only">삭제</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {s.rows.map(({ id, name, amount, done, balance, item }) => (
                <tr
                  key={id}
                  className={cn("border-t", done && "bg-muted/50 text-muted-foreground")}
                >
                  <td className="text-center">
                    {item ? (
                      <Check
                        label={`${name || "항목"} 처리`}
                        checked={done}
                        onChange={(v) => setItem(id, { done: v })}
                      />
                    ) : id === "wage" ? (
                      <Check
                        label="월급 처리"
                        checked={done}
                        onChange={(wageReceived) => set({ wageReceived })}
                      />
                    ) : id === "share" ? (
                      <Check
                        label="형에게 받을 돈 처리"
                        checked={done}
                        onChange={(shareReceived) => set({ shareReceived })}
                      />
                    ) : null}
                  </td>
                  <td className="px-1 py-1.5">
                    {item ? (
                      <div className="flex flex-col gap-1 md:flex-row">
                        <NameInput
                          label="항목 이름"
                          value={name}
                          onChange={(v) => setItem(id, { name: v })}
                        />
                        <select
                          aria-label={`${name || "항목"} 종류`}
                          className={cn(selectClass, "h-8 px-1 md:w-32")}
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
                      name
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
                        "mt-1 block pr-1 text-xs text-muted-foreground md:hidden",
                        balance < 0 && "text-destructive",
                      )}
                    >
                      {balance.toLocaleString("ko-KR")}
                    </span>
                  </td>
                  <td
                    className={cn(
                      "hidden px-1 text-right md:table-cell",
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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

      <div className="mt-8 grid items-start gap-4 lg:grid-cols-3">
        <Panel title="월급">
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
            <p className="mt-3 text-sm text-muted-foreground">
              {monthLabel(s.wage.workMonth)} 근무{" "}
              {s.wage.hours > 0
                ? `${s.wage.hours.toLocaleString("ko-KR")}시간`
                : "시간이 근로장학 계획에 없습니다."}
            </p>
          ) : (
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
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
          <Totals rows={[["월급", s.wage.pay]]} />
        </Panel>
        <Panel title="월세·공과금">
          <EntryList kind="요금" entries={month.bills} onChange={(bills) => set({ bills })} />
          <Totals
            rows={[
              ["합계", s.billsTotal],
              ["내 몫", s.billsTotal - s.share],
              ["형에게 받을 돈", s.share],
            ]}
          />
        </Panel>
        <Panel title="구독">
          <EntryList
            kind="구독"
            entries={month.subscriptions}
            onChange={(subscriptions) => set({ subscriptions })}
          />
          <Totals
            rows={[
              ["합계", s.subscriptionsTotal],
              ["아직 낼 돈", s.unpaidSubscriptions],
            ]}
          />
        </Panel>
      </div>
    </>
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
        "mt-1 text-lg font-bold tabular-nums md:text-2xl",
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
    <section aria-labelledby={id} className="rounded-xl border bg-card p-4 shadow-sm">
      <h2 id={id} className="mb-3 font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Totals({ rows }: { rows: [string, number][] }) {
  return (
    <dl className="mt-3 space-y-1 border-t pt-3 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-semibold tabular-nums">{won(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function EntryList({
  kind,
  entries,
  onChange,
}: {
  kind: string;
  entries: LedgerEntry[];
  onChange(entries: LedgerEntry[]): void;
}) {
  const set = (id: string, patch: Partial<LedgerEntry>) =>
    onChange(entries.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  return (
    <>
      <ul className="space-y-1.5">
        {entries.map((e) => (
          <li key={e.id} className="flex items-center gap-1.5">
            <Check
              label={`${e.name || kind} 냈음`}
              checked={e.done}
              onChange={(done) => set(e.id, { done })}
            />
            <NameInput
              label={`${kind} 이름`}
              value={e.name}
              onChange={(name) => set(e.id, { name })}
            />
            <NumberInput
              label={`${e.name || kind} 금액`}
              value={e.amount}
              valid={isAmount}
              onChange={(amount) => set(e.id, { amount })}
              className="h-8 w-28 shrink-0 px-2 text-right"
            />
            <DeleteButton
              label={`${e.name || kind} 삭제`}
              onClick={() => onChange(entries.filter((x) => x.id !== e.id))}
            />
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        variant="outline"
        className="mt-2"
        disabled={entries.length >= MAX_ENTRIES}
        onClick={() => onChange([...entries, { id: newId(), name: "", amount: 0, done: false }])}
      >
        <Plus aria-hidden /> {kind} 추가
      </Button>
    </>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange(checked: boolean): void;
}) {
  return (
    <input
      type="checkbox"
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
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange(value: string): void;
}) {
  return (
    <Input
      aria-label={label}
      placeholder="내용"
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

/** 평소에는 쉼표를 넣어 보여 주고 고치는 동안만 입력한 글자를 그대로 둔다. 올바르지 않은 값은 반영하지 않는다. */
function NumberInput({
  label,
  value,
  valid,
  decimal,
  onChange,
  className,
}: {
  label: string;
  value: number;
  valid(value: number): boolean;
  decimal?: boolean;
  onChange(value: number): void;
  className?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const parse = (t: string) => Number(t.replace(/[\s,₩원]/g, ""));
  const invalid = text !== null && !valid(parse(text));
  return (
    <Input
      inputMode={decimal ? "decimal" : "numeric"}
      aria-label={label}
      aria-invalid={invalid || undefined}
      value={text ?? value.toLocaleString("ko-KR")}
      onFocus={() => setText(value ? String(value) : "")}
      onBlur={() => setText(null)}
      onChange={(e) => {
        setText(e.target.value);
        const next = parse(e.target.value);
        if (valid(next)) onChange(next);
      }}
      className={cn("tabular-nums", className, invalid && "border-destructive text-destructive")}
    />
  );
}
