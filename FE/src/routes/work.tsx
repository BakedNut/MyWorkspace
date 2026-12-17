import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus, Settings2 } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api } from "@/api";
import { selectClass } from "@/components/EventDialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { addDays, parseKey, WEEKDAYS } from "@/lib/time";
import {
  DEFAULT_WAGE,
  fillMonth,
  MAX_PLANS,
  inPlan,
  isDayHours,
  isVacation,
  monthsBetween,
  monthWeeks,
  newPlan,
  normalizePlan,
  planSummary,
  planYears,
  resizePlan,
  retagMonths,
  WEEK_TAGS,
  weekIndexOf,
  weekRange,
} from "@/lib/work-plan";
import type { DateKey, WorkMonth, WorkPlan, WorkPlans, WorkWeekTag } from "@/types/domain";

export const Route = createFileRoute("/work")({
  head: ({ match }) => ({
    meta: [
      { title: `근로장학 · ${match.context.siteName}` },
      { name: "description", content: "국가근로장학 근로 시간과 급여를 학기별로 계획합니다." },
      { property: "og:title", content: `근로장학 · ${match.context.siteName}` },
      {
        property: "og:description",
        content: "국가근로장학 근로 시간과 급여를 학기별로 계획합니다.",
      },
    ],
  }),
  component: WorkPage,
});

const DAYS = [1, 2, 3, 4, 5, 6, 0].map((d) => WEEKDAYS[d]!);
const hours = (n: number) => `${n.toLocaleString("ko-KR")}h`;
const won = (n: number) => `₩${n.toLocaleString("ko-KR")}`;
const monthLabel = (month: string) => `${Number(month.slice(5))}월`;
const shortDate = (key: DateKey) => {
  const { m, d } = parseKey(key);
  return `${m}/${d}`;
};
const dayColor = (i: number) => (i === 6 ? "text-cal-holiday" : i === 5 ? "text-primary" : "");

type SaveState = "saved" | "dirty" | "saving" | "error";

const warnBeforeUnload = (e: BeforeUnloadEvent) => {
  e.preventDefault();
  e.returnValue = ""; // 예전 Chromium·웹뷰는 이 값이 있어야 확인 창을 띄운다.
};

/**
 * 화면을 떠났다 돌아와도 이어지는 저장 상태. QueryClient(앱 세션)마다 하나다.
 * queue: 모든 PUT을 한 줄로 보내 늦게 보낸 저장이 먼저 도착하지 않게 한다.
 * left: 떠날 때 저장하지 못한 초안. 돌아오면 이것으로 시작해 다시 저장한다.
 */
const sessions = new WeakMap<QueryClient, { queue: Promise<unknown>; left: WorkPlans | null }>();
function saveSession(qc: QueryClient) {
  let session = sessions.get(qc);
  if (!session) sessions.set(qc, (session = { queue: Promise.resolve(), left: null }));
  return session;
}
function queueSave(qc: QueryClient, input: WorkPlans) {
  const session = saveSession(qc);
  const request = session.queue.then(() => api.work.save(input));
  session.queue = request.catch(() => undefined);
  return request;
}

function WorkPage() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["work-plans"],
    queryFn: () => api.work.get(),
  });
  const [draft, setDraft] = useState<WorkPlans | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [state, setState] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"new" | "edit" | null>(null);
  const version = useRef(0);
  // 아직 서버에 저장하지 못한 최신 초안. 페이지를 떠날 때 마저 저장한다.
  const unsaved = useRef<WorkPlans | null>(null);

  useEffect(() => {
    if (draft) return;
    const session = saveSession(qc);
    const left = session.left;
    if (left) {
      // 떠날 때 보낸 저장이 끝나지 않았거나 실패했으면 그 초안으로 시작해 다시 저장한다.
      session.left = null;
      window.removeEventListener("beforeunload", warnBeforeUnload);
      version.current += 1;
      unsaved.current = left;
      setDraft(left);
      setState("dirty");
    } else if (data) setDraft({ plans: data.plans.map(normalizePlan) });
  }, [data, draft, qc]);

  const plans = draft?.plans ?? [];
  const plan = plans.find((p) => p.id === selectedId) ?? plans[0];

  const change = (next: WorkPlans) => {
    version.current += 1;
    unsaved.current = next;
    setDraft(next);
    setSaveError(null);
    // 저장 중이면 끝난 뒤 다시 저장해 요청 순서가 뒤바뀌지 않게 한다.
    setState((s) => (s === "saving" ? s : "dirty"));
  };
  const updatePlan = (next: WorkPlan) =>
    change({ plans: plans.map((p) => (p.id === next.id ? next : p)) });

  useEffect(() => {
    if (state !== "dirty" || !draft) return;
    const timer = setTimeout(async () => {
      const saving = version.current;
      setState("saving");
      try {
        await queueSave(qc, draft);
        // 그사이 고친 초안이 있으면 캐시를 옛 초안으로 덮지 않는다.
        if (saving === version.current) {
          unsaved.current = null;
          qc.setQueryData(["work-plans"], draft);
        }
        setState(saving === version.current ? "saved" : "dirty");
      } catch (e) {
        setSaveError(e instanceof Error ? e.message : "저장하지 못했습니다.");
        setState("error");
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [state, draft, qc]);

  // 다른 메뉴로 이동하면 기다리던 자동 저장을 앞선 저장 뒤에 바로 보낸다. 캐시는 저장이 끝난 뒤에만
  // 바꾸고, 끝나기 전에 돌아오거나 실패하면 session.left로 다시 저장한다.
  useEffect(
    () => () => {
      const pending = unsaved.current;
      if (!pending) return;
      const session = saveSession(qc);
      session.left = pending;
      window.addEventListener("beforeunload", warnBeforeUnload);
      queueSave(qc, pending)
        .then(() => {
          qc.setQueryData(["work-plans"], pending);
          if (session.left !== pending) return;
          session.left = null;
          window.removeEventListener("beforeunload", warnBeforeUnload);
        })
        .catch(() => undefined);
    },
    [qc],
  );
  // 저장되지 않은 채로 탭을 닫거나 새로고침하면 브라우저 확인 창을 띄운다.
  useEffect(() => {
    if (state === "saved") return;
    // 떠날 때 등록한 경고와 따로 지우도록 별도 함수로 등록한다.
    const warn = (e: BeforeUnloadEvent) => warnBeforeUnload(e);
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);

  const from = plan?.start;
  const to = plan ? addDays(plan.end, 1) : undefined;
  const {
    data: calendars,
    isPending: calendarsPending,
    isError: calendarsFailed,
  } = useQuery({
    queryKey: ["schedule", "calendars"],
    queryFn: () => api.calendar.listCalendars(),
  });
  const {
    data: events,
    isPending: eventsPending,
    isError: eventsFailed,
  } = useQuery({
    queryKey: ["work-plans", "holidays", from, to],
    queryFn: () => api.calendar.listEvents({ from: from!, to: to! }),
    enabled: !!from && !!to,
  });
  // 공휴일을 불러오는 중이거나 실패하면 undefined로 두어 기본 시간 채우기를 막는다.
  // 실패한 채로 채우면 공휴일에도 근로 시간이 들어가기 때문이다.
  const holidaysFailed = calendarsFailed || eventsFailed;
  const holidaysLoading = calendarsPending || eventsPending || holidaysFailed;
  const holidays = useMemo(() => {
    if (holidaysLoading) return undefined;
    const ids = new Set(calendars?.filter((c) => c.source === "holiday").map((c) => c.id));
    return new Map(
      (events ?? []).filter((e) => ids.has(e.calendarId)).map((e) => [e.date, e.title]),
    );
  }, [calendars, events, holidaysLoading]);

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 md:px-10 md:py-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">근로장학</h1>
        <div className="flex flex-wrap items-center gap-2">
          {plans.length > 0 && (
            <select
              aria-label="계획 선택"
              className={cn(selectClass, "h-9 w-auto")}
              value={plan?.id}
              onChange={(e) => setSelectedId(e.target.value)}
            >
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} 학기
                </option>
              ))}
            </select>
          )}
          <Button variant="outline" disabled={!plan} onClick={() => setDialog("edit")}>
            <Settings2 aria-hidden /> 계획 설정
          </Button>
          <Button
            disabled={!draft || plans.length >= MAX_PLANS}
            title={
              plans.length >= MAX_PLANS ? `계획은 ${MAX_PLANS}개까지 만들 수 있습니다.` : undefined
            }
            onClick={() => setDialog("new")}
          >
            <Plus aria-hidden /> 새 계획
          </Button>
        </div>
      </div>
      <p className="mt-2 min-h-5 text-sm text-muted-foreground" aria-live="polite">
        {state === "saving" ? "저장 중…" : state === "dirty" ? "변경 사항 저장 대기" : ""}
      </p>
      {saveError && (
        <p role="alert" className="mt-1 text-sm text-destructive">
          {saveError} 입력한 내용은 유지됩니다.{" "}
          <button type="button" className="underline" onClick={() => setState("dirty")}>
            다시 저장
          </button>
        </p>
      )}

      {plan && holidaysFailed && (
        <p role="alert" className="mt-1 text-sm text-destructive">
          공휴일을 불러오지 못해 ‘기본 시간 채우기’를 쓸 수 없습니다. 잠시 후 새로고침하세요.
        </p>
      )}

      {isLoading && !draft && (
        <p className="mt-8 text-muted-foreground" role="status">
          불러오는 중…
        </p>
      )}
      {error && (
        <p role="alert" className="mt-6 text-destructive">
          근로 계획을 불러오지 못했습니다.
        </p>
      )}
      {draft && !plan && (
        <p className="mt-8 text-muted-foreground">새 계획을 만들어 근로 시간을 계획하세요.</p>
      )}
      {plan && <PlanView plan={plan} holidays={holidays} onChange={updatePlan} />}

      {dialog && draft && (
        <PlanDialog
          plan={dialog === "edit" ? plan : undefined}
          onClose={() => setDialog(null)}
          onSave={(next) => {
            const exists = plans.some((p) => p.id === next.id);
            change({
              plans: exists ? plans.map((p) => (p.id === next.id ? next : p)) : [...plans, next],
            });
            setSelectedId(next.id);
            setDialog(null);
          }}
          onDelete={(id) => {
            change({ plans: plans.filter((p) => p.id !== id) });
            setSelectedId(null);
            setDialog(null);
          }}
        />
      )}
    </div>
  );
}

function PlanView({
  plan,
  holidays,
  onChange,
}: {
  plan: WorkPlan;
  holidays: Map<DateKey, string> | undefined;
  onChange(plan: WorkPlan): void;
}) {
  const summary = planSummary(plan);
  const setMonth = (next: WorkMonth) =>
    onChange({ ...plan, months: plan.months.map((m) => (m.month === next.month ? next : m)) });
  const cards = [
    ["전체 가능 시간", hours(plan.totalHours)],
    ["예상 누적 시간", hours(summary.used)],
    ["남은 시간", hours(summary.remaining)],
    ["급여 총액", won(summary.pay)],
  ];
  return (
    <>
      <dl className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-xl border bg-card p-4 shadow-sm">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd
              className={cn(
                "mt-1 text-xl font-bold tabular-nums md:text-2xl",
                label === "남은 시간" && summary.remaining < 0 && "text-destructive",
              )}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>

      <DefaultHours plan={plan} onChange={onChange} />

      <section aria-labelledby="work-summary" className="mt-8">
        <h2 id="work-summary" className="text-xl font-semibold">
          {plan.name} 학기 기획표
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          기간 {shortDate(plan.start)} ~ {shortDate(plan.end)}
          {plan.vacationStart <= plan.end && ` · 방학 ${shortDate(plan.vacationStart)}부터`} · 시급{" "}
          {Object.entries(plan.hourlyWages)
            .map(([year, wage]) => `${year}년 ${won(wage)}`)
            .join(", ")}{" "}
          · 방학 전 월 상한 {hours(plan.semesterCap)}
        </p>
        <div className="mt-3 overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[46rem] border-collapse text-sm tabular-nums">
            <thead className="bg-secondary text-secondary-foreground">
              <tr>
                <th className="px-3 py-2 text-left">월</th>
                {[1, 2, 3, 4, 5, 6].map((w) => (
                  <th key={w} className="px-2 py-2">
                    {w}째 주
                  </th>
                ))}
                <th className="px-3 py-2">월 계</th>
                <th className="px-3 py-2 text-right">월 급여</th>
              </tr>
            </thead>
            <tbody>
              {plan.months.map((m, i) => {
                const s = summary.months[i]!;
                return (
                  <tr key={m.month} className="border-t">
                    <th scope="row" className="px-3 py-2 text-left font-medium">
                      {monthLabel(m.month)}
                    </th>
                    {[0, 1, 2, 3, 4, 5].map((w) => (
                      <WeekCell
                        key={w}
                        label={`${monthLabel(m.month)} ${w + 1}째 주`}
                        hours={s.weeks[w]}
                        tag={m.weekTags[w] ?? null}
                        onTag={(tag) =>
                          setMonth({
                            ...m,
                            weekTags: m.weekTags.map((t, j) => (j === w ? tag : t)),
                          })
                        }
                      />
                    ))}
                    <td className="px-3 py-2 text-center font-semibold">
                      {hours(s.counted)}
                      {s.capped && (
                        <span className="block text-xs font-normal text-muted-foreground">
                          입력 {hours(s.total)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">{won(s.pay)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="주 분류 범례">
          {Object.entries(WEEK_TAGS).map(([key, t]) => (
            <li key={key} className="flex items-center gap-1.5">
              <span aria-hidden className={cn("size-3.5 rounded-sm border", t.className)} />
              {t.label}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="월별 근로 달력" className="mt-10 grid grid-cols-1 gap-6 xl:grid-cols-2">
        {plan.months.map((m) => (
          <MonthCard key={m.month} plan={plan} month={m} holidays={holidays} onPlan={onChange} />
        ))}
      </section>
    </>
  );
}

function WeekCell({
  label,
  hours: value,
  tag,
  onTag,
}: {
  label: string;
  hours: number | null | undefined;
  tag: WorkWeekTag | null;
  onTag(tag: WorkWeekTag | null): void;
}) {
  if (value === undefined || value === null) return <td className="border-l bg-muted/40" />;
  return (
    <td className={cn("border-l px-1 py-1 text-center", tag && WEEK_TAGS[tag].className)}>
      <div className="font-medium">{hours(value)}</div>
      <select
        aria-label={`${label} 분류`}
        className="mt-0.5 w-full max-w-24 rounded border border-input bg-background/70 text-xs"
        value={tag ?? ""}
        onChange={(e) => onTag((e.target.value || null) as WorkWeekTag | null)}
      >
        <option value="">분류 없음</option>
        {Object.entries(WEEK_TAGS).map(([key, t]) => (
          <option key={key} value={key}>
            {t.label}
          </option>
        ))}
      </select>
    </td>
  );
}

/** 요일별 기본 시간은 계획에 한 번만 정하고, 달마다 ‘기본 시간 채우기’로 쓴다. */
function DefaultHours({ plan, onChange }: { plan: WorkPlan; onChange(plan: WorkPlan): void }) {
  const rows = [
    plan.start < plan.vacationStart && { key: "defaults", label: "학기 중" },
    plan.vacationStart <= plan.end && { key: "vacationDefaults", label: "방학" },
  ].filter((r): r is { key: "defaults" | "vacationDefaults"; label: string } => !!r);
  return (
    <section
      aria-labelledby="work-defaults"
      className="mt-6 rounded-xl border bg-card p-4 shadow-sm"
    >
      <h2 id="work-defaults" className="font-semibold">
        요일별 기본 시간
      </h2>
      <p className="mt-0.5 text-xs text-muted-foreground">
        월 카드의 ‘기본 시간 채우기’가 방학 전 날짜는 학기 중, 방학 날짜는 방학 기본 시간으로
        채웁니다.
      </p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {rows.map((row) => (
          <fieldset key={row.key}>
            <legend className="text-sm font-medium">{row.label} 기본 시간</legend>
            <div className="mt-1 grid grid-cols-5 gap-1">
              {DAYS.slice(0, 5).map((d, i) => (
                <label key={d} className="text-center text-xs text-muted-foreground">
                  <span className={dayColor(i)}>{d}</span>
                  <HoursInput
                    ariaLabel={`${row.label} ${d}요일 기본 시간`}
                    value={plan[row.key][i]}
                    onChange={(v) =>
                      onChange({
                        ...plan,
                        [row.key]: plan[row.key].map((x, j) => (j === i ? (v ?? 0) : x)),
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
    </section>
  );
}

function MonthCard({
  plan,
  month,
  holidays,
  onPlan,
}: {
  plan: WorkPlan;
  month: WorkMonth;
  holidays: Map<DateKey, string> | undefined;
  onPlan(plan: WorkPlan): void;
}) {
  const [confirmFill, setConfirmFill] = useState(false);
  const weeks = monthWeeks(month.month);
  const s = planSummary({ ...plan, months: [month] }).months[0]!;
  const [y, m] = month.month.split("-");
  const title = `${y}년 ${Number(m)}월`;
  // 주말은 보통 비워 두므로 숨긴다. 이미 주말에 입력한 시간이 있는 달만 합계가 보이도록 토·일을 보여 준다.
  const cols = weeks.some((row) => row.slice(5).some((k) => k && plan.hours[k])) ? 7 : 5;
  const days = weeks.flat().filter((k): k is DateKey => k !== null && inPlan(plan, k));
  const hasSemester = days.some((k) => !isVacation(plan, k));
  const hasVacation = days.some((k) => isVacation(plan, k));
  const vacationNote = !hasVacation
    ? null
    : hasSemester
      ? `${shortDate(plan.vacationStart)}부터 방학`
      : "방학";
  const setHours = (key: DateKey, value: number | null) => {
    const next = { ...plan.hours };
    if (value === null) delete next[key];
    else next[key] = value;
    onPlan({ ...plan, hours: next });
  };
  return (
    <article className="rounded-2xl border bg-card p-4 shadow-sm md:p-5" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold">{title}</h3>
        {vacationNote && <span className="text-sm text-muted-foreground">{vacationNote}</span>}
      </div>
      <table className="mt-3 w-full table-fixed border-collapse text-center text-sm tabular-nums">
        <thead>
          <tr className="text-muted-foreground">
            {DAYS.slice(0, cols).map((d, i) => (
              <th key={d} className={cn("pb-1 font-medium", dayColor(i))}>
                {d}
              </th>
            ))}
            <th className="w-12 pb-1 font-medium">계</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((row, w) =>
            // 평일이 없는 주(달 첫날이 토·일인 첫 주)는 보여 줄 칸이 없다.
            row.slice(0, cols).every((k) => !k) ? null : (
              <tr key={w}>
                {row.slice(0, cols).map((key, i) =>
                  key && !inPlan(plan, key) ? (
                    <td key={key} className="p-0.5 align-top text-xs text-muted-foreground/50">
                      {parseKey(key).d}
                    </td>
                  ) : key ? (
                    <DayCell
                      key={key}
                      date={key}
                      value={plan.hours[key]}
                      holiday={holidays?.get(key)}
                      className={dayColor(i)}
                      onChange={(v) => setHours(key, v)}
                    />
                  ) : (
                    <td key={i} />
                  ),
                )}
                <td className={cn("font-semibold", s.weeks[w] !== null && "bg-warning/20")}>
                  {s.weeks[w]}
                </td>
              </tr>
            ),
          )}
        </tbody>
      </table>
      <p className="mt-2 text-right text-sm">
        총계 <strong>{hours(s.total)}</strong>
        {s.capped && (
          <span className="text-muted-foreground">
            {" "}
            (방학 전 {hours(s.semester)} → {hours(plan.semesterCap)}, 인정 {hours(s.counted)})
          </span>
        )}
      </p>
      <div className="mt-3 border-t pt-3">
        <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
          {confirmFill && (
            <span className="text-xs text-muted-foreground">
              이 달 계획 기간의 입력을 덮어씁니다.
            </span>
          )}
          <Button
            size="sm"
            variant={confirmFill ? "default" : "outline"}
            disabled={!holidays}
            onClick={() => {
              if (!holidays) return;
              if (!confirmFill) return setConfirmFill(true);
              onPlan(fillMonth(plan, month, new Set(holidays.keys())));
              setConfirmFill(false);
            }}
            onBlur={() => setConfirmFill(false)}
          >
            {confirmFill ? "덮어쓰기" : "기본 시간 채우기"}
          </Button>
        </div>
      </div>
    </article>
  );
}

function DayCell({
  date,
  value,
  holiday,
  className,
  onChange,
}: {
  date: DateKey;
  value: number | undefined;
  holiday: string | undefined;
  className: string;
  onChange(value: number | null): void;
}) {
  const { m, d } = parseKey(date);
  return (
    <td className={cn("p-0.5 align-top", holiday && "bg-cal-holiday-soft")} title={holiday}>
      <div className={cn("text-xs", holiday ? "font-semibold text-cal-holiday" : className)}>
        {d}
      </div>
      <HoursInput ariaLabel={`${m}월 ${d}일 근로 시간`} value={value} onChange={onChange} />
    </td>
  );
}

/** 0.5시간 단위 숫자 입력. 올바르지 않은 값은 표시만 하고 반영하지 않는다. */
function HoursInput({
  ariaLabel,
  value,
  onChange,
}: {
  ariaLabel: string;
  value: number | undefined;
  onChange(value: number | null): void;
}) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  useEffect(() => {
    setText((t) =>
      t !== "" && Number(t) === value ? t : value === undefined ? "" : String(value),
    );
  }, [value]);
  const invalid = text !== "" && !isDayHours(Number(text));
  return (
    <input
      type="number"
      inputMode="decimal"
      min={0}
      max={24}
      step={0.5}
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      value={text}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        if (next === "") onChange(null);
        else if (isDayHours(Number(next))) onChange(Number(next));
      }}
      className={cn(
        "h-8 w-full min-w-0 rounded border border-input bg-background px-0.5 text-center text-sm [appearance:textfield] focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-inner-spin-button]:appearance-none",
        invalid && "border-destructive text-destructive",
      )}
    />
  );
}

function WeekPicker({
  id,
  label,
  month,
  week,
  onMonth,
  onWeek,
}: {
  id: string;
  label: string;
  month: string;
  week: number;
  onMonth(month: string): void;
  onWeek(week: number): void;
}) {
  const rows = /^\d{4}-\d{2}$/.test(month) ? monthWeeks(month) : [];
  return (
    <fieldset className="col-span-2 space-y-1.5">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        <Input
          id={id}
          type="month"
          aria-label={`${label} 월`}
          value={month}
          onChange={(e) => onMonth(e.target.value)}
        />
        <select
          aria-label={`${label} 주`}
          className={cn(selectClass, "h-9")}
          disabled={!rows.length}
          value={week}
          onChange={(e) => onWeek(Number(e.target.value))}
        >
          {rows.map((_, i) => {
            const { first, last } = weekRange(month, i);
            return (
              <option key={i} value={i}>
                {i + 1}째 주 ({shortDate(first!)}~{shortDate(last!)})
              </option>
            );
          })}
        </select>
      </div>
    </fieldset>
  );
}

function PlanDialog({
  plan,
  onClose,
  onSave,
  onDelete,
}: {
  plan: WorkPlan | undefined;
  onClose(): void;
  onSave(plan: WorkPlan): void;
  onDelete(id: string): void;
}) {
  const uid = useId();
  const [name, setName] = useState(plan?.name ?? "");
  const [startMonth, setStartMonth] = useState(plan?.start.slice(0, 7) ?? "");
  const [startWeek, setStartWeek] = useState(plan ? weekIndexOf(plan.start) : 0);
  const [endMonth, setEndMonth] = useState(plan?.end.slice(0, 7) ?? "");
  const [endWeek, setEndWeek] = useState(plan ? weekIndexOf(plan.end) : 0);
  const [vacationMonth, setVacationMonth] = useState(plan?.vacationStart.slice(0, 7) ?? "");
  const [vacationWeek, setVacationWeek] = useState(plan ? weekIndexOf(plan.vacationStart) : 0);
  const [wages, setWages] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(plan?.hourlyWages ?? {}).map(([y, w]) => [y, String(w)])),
  );
  const [total, setTotal] = useState(String(plan?.totalHours ?? 640));
  const [cap, setCap] = useState(String(plan?.semesterCap ?? 80));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = /^\d{4}-\d{2}$/.test(startMonth)
    ? weekRange(startMonth, startWeek).first
    : undefined;
  const end = /^\d{4}-\d{2}$/.test(endMonth) ? weekRange(endMonth, endWeek).last : undefined;
  const vacationStart = /^\d{4}-\d{2}$/.test(vacationMonth)
    ? weekRange(vacationMonth, vacationWeek).first
    : undefined;
  const years = start && end && start <= end ? planYears(start, end) : [];
  // 입력하지 않은 연도는 앞 연도 시급(없으면 기본값)으로 채워 보여 준다.
  let carried = String(Object.values(plan?.hourlyWages ?? {})[0] ?? DEFAULT_WAGE);
  const yearWages = years.map((year) => {
    carried = wages[year] ?? carried;
    return [year, carried] as const;
  });

  const submit = () => {
    const numbers = [Number(total), Number(cap)];
    if (!name.trim() || name.trim().length > 20)
      return setError("계획 이름을 1~20자로 입력하세요.");
    if (!start || !end) return setError("시작 주와 마지막 주를 선택하세요.");
    if (start > end) return setError("마지막 주는 시작 주보다 늦어야 합니다.");
    if (monthsBetween(start, end).length > 12) return setError("기간은 12개월 안으로 정하세요.");
    if (!vacationStart) return setError("방학 시작 주를 선택하세요.");
    if (vacationStart < start) return setError("방학 시작 주는 계획 시작 주 이후로 정하세요.");
    // 서버(WorkPlanService)와 같은 상한. 넘는 값을 적용하면 이후 자동 저장이 모두 실패한다.
    if (
      yearWages.some(
        ([, w]) => !Number.isInteger(Number(w)) || !(Number(w) > 0) || Number(w) > 1_000_000,
      )
    )
      return setError("연도별 시급은 1~1,000,000원의 정수로 입력하세요.");
    if (!(numbers[0]! > 0 && numbers[0]! <= 10_000 && Number.isInteger(numbers[0]! * 2)))
      return setError("전체 가능 시간은 10,000시간 이하, 30분 단위로 입력하세요.");
    if (!(numbers[1]! > 0 && numbers[1]! <= 744 && Number.isInteger(numbers[1]! * 2)))
      return setError("방학 전 월 상한은 744시간 이하, 30분 단위로 입력하세요.");
    // crypto.randomUUID는 HTTPS에서만 있어 HTTP 테스트 환경에서도 되는 방식으로 만든다.
    const id = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const base = plan ?? newPlan(id, name, start, end, vacationStart);
    const next = resizePlan({ ...base, vacationStart }, start, end);
    onSave({
      ...next,
      months: plan ? retagMonths(next.months, plan.vacationStart, vacationStart) : next.months,
      name: name.trim(),
      hourlyWages: Object.fromEntries(yearWages.map(([y, w]) => [y, Number(w)])),
      totalHours: numbers[0]!,
      semesterCap: numbers[1]!,
    });
  };

  const edit =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      setError(null);
      set(value);
    };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] w-[94vw] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{plan ? "계획 설정" : "새 계획"}</DialogTitle>
          <DialogDescription>
            기간을 줄이면 기간 밖 날짜의 입력 시간은 지워집니다. 요일별 기본 시간은 화면 상단에서
            정합니다.
          </DialogDescription>
        </DialogHeader>
        <form
          id={`${uid}-form`}
          className="grid grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="col-span-2 space-y-1.5">
            <Label htmlFor={`${uid}-name`}>계획 이름 (예: 26-2)</Label>
            <Input
              id={`${uid}-name`}
              value={name}
              onChange={(e) => edit(setName)(e.target.value)}
            />
          </div>
          <WeekPicker
            id={`${uid}-start`}
            label="시작 주"
            month={startMonth}
            week={startWeek}
            onMonth={edit((m: string) => {
              setStartMonth(m);
              setStartWeek(0);
            })}
            onWeek={edit(setStartWeek)}
          />
          <WeekPicker
            id={`${uid}-end`}
            label="마지막 주"
            month={endMonth}
            week={endWeek}
            onMonth={edit((m: string) => {
              setEndMonth(m);
              setEndWeek(/^\d{4}-\d{2}$/.test(m) ? monthWeeks(m).length - 1 : 0);
            })}
            onWeek={edit(setEndWeek)}
          />
          <WeekPicker
            id={`${uid}-vacation`}
            label="방학 시작 주"
            month={vacationMonth}
            week={vacationWeek}
            onMonth={edit((m: string) => {
              setVacationMonth(m);
              setVacationWeek(0);
            })}
            onWeek={edit(setVacationWeek)}
          />
          <p className="col-span-2 -mt-1 text-xs text-muted-foreground">
            방학 시작 주부터는 월 상한 없이 더합니다. 방학 전 주간만 월 상한을 적용합니다.
          </p>
          {yearWages.map(([year, wage]) => (
            <div key={year} className="space-y-1.5">
              <Label htmlFor={`${uid}-wage-${year}`}>{year}년 시급 (원)</Label>
              <Input
                id={`${uid}-wage-${year}`}
                type="number"
                inputMode="numeric"
                step={1}
                value={wage}
                onChange={(e) => edit(setWages)({ ...wages, [year]: e.target.value })}
              />
            </div>
          ))}
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-total`}>전체 가능 시간</Label>
            <Input
              id={`${uid}-total`}
              type="number"
              step={0.5}
              value={total}
              onChange={(e) => edit(setTotal)(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-cap`}>방학 전 월 상한 (시간)</Label>
            <Input
              id={`${uid}-cap`}
              type="number"
              step={0.5}
              value={cap}
              onChange={(e) => edit(setCap)(e.target.value)}
            />
          </div>
        </form>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2 sm:justify-between">
          {plan ? (
            <Button
              variant={confirmDelete ? "destructive" : "outline"}
              onClick={() => (confirmDelete ? onDelete(plan.id) : setConfirmDelete(true))}
            >
              {confirmDelete ? "정말 삭제" : "삭제"}
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" form={`${uid}-form`}>
            {plan ? "적용" : "만들기"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
