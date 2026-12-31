import type {
  CalendarEvent,
  CalendarInfo,
  Ledger,
  ServerStatus,
  Timetable,
  WolDevice,
  WorkPlan,
} from "@/types/domain";
import { addDays, todayKey, weekday } from "@/lib/time";

// All demo data is generated relative to the current Asia/Seoul date.

export const seedCalendars = (): CalendarInfo[] => [
  { id: "cal-icloud", name: "iCloud", source: "icloud", color: "icloud", readOnly: false },
  { id: "cal-holiday", name: "공휴일 (예시)", source: "holiday", color: "holiday", readOnly: true },
];

export const seedEvents = (): CalendarEvent[] => {
  const t = todayKey();
  return [
    {
      id: "e1",
      calendarId: "cal-icloud",
      title: "프로젝트 회의",
      date: t,
      allDay: false,
      start: "15:00",
      end: "16:00",
      location: "온라인",
    },
    {
      id: "e2",
      calendarId: "cal-icloud",
      title: "운동",
      date: t,
      allDay: false,
      start: "18:30",
      end: "19:30",
    },
    { id: "e3", calendarId: "cal-icloud", title: "가족 저녁", date: addDays(t, 2), allDay: true },
    {
      id: "e4",
      calendarId: "cal-icloud",
      title: "치과 예약",
      date: addDays(t, 5),
      allDay: false,
      start: "14:00",
      end: "15:00",
    },
    {
      id: "e5",
      calendarId: "cal-holiday",
      title: "기념일 (예시)",
      date: addDays(t, 10),
      allDay: true,
    },
  ];
};

export const seedTimetable = (): Timetable => {
  const t = todayKey();
  const wd = weekday(t);
  const other = (wd + 3) % 7;
  return {
    semesterStart: addDays(t, -60),
    semesterEnd: addDays(t, 60),
    courses: [
      {
        id: "c1",
        name: "운영체제",
        room: "공학관 302",
        weekday: wd,
        start: "09:00",
        end: "10:15",
        cancelledDates: [],
      },
      {
        id: "c2",
        name: "데이터베이스",
        room: "공학관 201",
        weekday: wd,
        start: "11:00",
        end: "12:15",
        cancelledDates: [],
      },
      {
        id: "c3",
        name: "컴퓨터구조",
        room: "공학관 301",
        weekday: other,
        start: "09:00",
        end: "10:15",
        cancelledDates: [],
      },
      {
        id: "c4",
        name: "알고리즘",
        room: "공학관 203",
        weekday: other,
        start: "11:00",
        end: "12:15",
        cancelledDates: [],
      },
    ],
  };
};

// 26-2 학기 국가근로장학 사업 기획표 엑셀의 실제 값 (월별 1일부터의 근로 시간).
const SEED_WORK_HOURS: Record<string, number[]> = {
  "2026-09": [
    1.5, 6.5, 3.5, 7, 0, 0, 3.5, 1.5, 6.5, 3.5, 7, 0, 0, 3.5, 1.5, 6.5, 3.5, 7, 0, 0, 3.5, 1.5, 3,
    0, 0, 0, 0, 3.5, 1.5, 6.5,
  ],
  "2026-10": [
    3.5, 7, 0, 0, 0, 1.5, 6.5, 3.5, 0, 0, 0, 3.5, 1.5, 6.5, 3.5, 7, 0, 0, 3.5, 1.5, 6.5, 3.5, 7, 0,
    0, 3.5, 1.5, 6.5, 3.5, 7, 0,
  ],
  "2026-11": [
    0, 3.5, 1.5, 6.5, 3.5, 7, 0, 0, 3.5, 1.5, 6.5, 3.5, 0, 0, 0, 3.5, 1.5, 6.5, 3.5, 7, 0, 0, 3.5,
    1.5, 6.5, 3.5, 7, 0, 0, 3.5,
  ],
  "2026-12": [
    0, 6.5, 3.5, 7, 0, 0, 3.5, 1.5, 6.5, 3.5, 7, 0, 0, 3.5, 4.5, 6.5, 3.5, 7, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 7, 7, 7, 0,
  ],
  "2027-01": [
    0, 0, 0, 7, 7, 7, 7, 0, 0, 0, 7, 7, 7, 7, 0, 0, 0, 7, 7, 7, 7, 0, 0, 0, 7, 7, 7, 7, 0, 0, 0,
  ],
  "2027-02": [7, 7, 7, 7, 0, 0, 0, 7, 7, 7, 7, 0, 0, 0, 7, 7, 7, 7, 0, 0, 0, 7, 7, 7, 7, 7, 0, 0],
};

export const seedWorkPlan = (): WorkPlan => {
  const semester = [3.5, 1.5, 6.5, 3.5, 7, 0, 0];
  const vacation = [7, 7, 7, 7, 0, 0, 0];
  const tags = (...t: WorkPlan["months"][number]["weekTags"]) => t;
  return {
    id: "26-2",
    name: "26-2",
    start: "2026-09-01",
    end: "2027-02-28",
    // 엑셀은 12월부터 월 80h 상한 없이 계산한다.
    vacationStart: "2026-12-01",
    hourlyWages: { "2026": 10320, "2027": 10320 },
    totalHours: 640,
    semesterCap: 80,
    defaults: semester,
    vacationDefaults: vacation,
    months: [
      {
        month: "2026-09",
        weekTags: Array(6).fill("semester"),
      },
      {
        month: "2026-10",
        weekTags: Array(6).fill("semester"),
      },
      {
        month: "2026-11",
        weekTags: Array(6).fill("semester"),
      },
      {
        month: "2026-12",
        weekTags: tags("semester", "semester", "mon-fri", "mon-thu", "mon-thu", null),
      },
      {
        month: "2027-01",
        weekTags: tags(null, "mon-thu", "mon-thu", "mon-thu", "mon-thu", null),
      },
      {
        month: "2027-02",
        weekTags: tags("mon-thu", "mon-thu", "mon-thu", "mon-fri", null, null),
      },
    ],
    hours: Object.fromEntries(
      Object.entries(SEED_WORK_HOURS).flatMap(([month, days]) =>
        days.map((h, i) => [`${month}-${String(i + 1).padStart(2, "0")}`, h]),
      ),
    ),
  };
};

// 실제 가계부가 아닌 지어낸 금액이다.
export const seedLedger = (): Ledger => ({
  defaultAllowance: 500_000,
  defaultRent: 300_000,
  months: [
    {
      month: todayKey().slice(0, 7),
      balance: 1_000_000,
      wageSource: "manual",
      hourlyWage: 10_000,
      workHours: 40,
      wageReceived: false,
      allowance: 200_000,
      allowanceReceived: false,
      bills: [
        { id: "b1", name: "월세", amount: 300_000, done: false },
        { id: "b2", name: "관리비", amount: 80_001, done: false },
      ],
      subscriptions: [
        { id: "s1", name: "음악", currency: "KRW", amount: 10_000, done: false },
        { id: "s2", name: "영상", currency: "KRW", amount: 5_000, done: true },
      ],
      items: [
        { id: "i1", name: "중고 판매", kind: "income", amount: 30_000, done: false },
        { id: "i2", name: "식비", kind: "expense", amount: 150_000, done: false },
        { id: "i3", name: "외화", kind: "asset", amount: 100_000, done: false },
      ],
      rowOrder: [],
      livingBudget: 0,
      livingDone: false,
      spendings: [],
    },
  ],
});

export const seedWolDevices = (): WolDevice[] => [
  { id: "my-pc", name: "내 PC", mac: null },
  { id: "brother-pc", name: "형 PC", mac: null },
];

export const sampleServerStatus = (updatedAt: Date, withTemps: boolean): ServerStatus => ({
  hostName: "home-server (샘플)",
  updatedAt: updatedAt.toISOString(),
  cpu: { usagePercent: 23, cores: 8, tempC: withTemps ? 48 : null },
  ram: { usedMb: 21_340, totalMb: 32_768 },
  network: { inputBytesPerSecond: 2_600_000, outputBytesPerSecond: 810_000 },
  storages: [
    { name: "local-nvme (OS)", usedGb: 118, totalGb: 476, tempC: withTemps ? 41 : null },
    { name: "data-hdd", usedGb: 2_870, totalGb: 3_726, tempC: withTemps ? 36 : null },
    { name: "backup-hdd", usedGb: 912, totalGb: 1_863, tempC: null },
  ],
  guests: [
    {
      id: 100,
      name: "media-vm",
      type: "vm",
      status: "running",
      cpuPercent: 12,
      memUsedMb: 3_100,
      memTotalMb: 4_096,
      network: { inputBytesPerSecond: 1_400_000, outputBytesPerSecond: 520_000 },
      disk: { usedGb: 24.5, totalGb: 64 },
    },
    {
      id: 101,
      name: "dev-vm",
      type: "vm",
      status: "stopped",
      cpuPercent: 0,
      memUsedMb: 0,
      memTotalMb: 8_192,
      network: { inputBytesPerSecond: 0, outputBytesPerSecond: 0 },
      disk: { usedGb: null, totalGb: 80 },
    },
    {
      id: 200,
      name: "nginx-proxy",
      type: "lxc",
      status: "running",
      cpuPercent: 2,
      memUsedMb: 180,
      memTotalMb: 512,
      network: { inputBytesPerSecond: 120_000, outputBytesPerSecond: 240_000 },
      disk: { usedGb: 3.8, totalGb: 20 },
    },
    {
      id: 201,
      name: "db-lxc",
      type: "lxc",
      status: "running",
      cpuPercent: 6,
      memUsedMb: 1_450,
      memTotalMb: 2_048,
      network: { inputBytesPerSecond: 65_000, outputBytesPerSecond: 28_000 },
      disk: { usedGb: 8.2, totalGb: 32 },
    },
    {
      id: 202,
      name: "backup-lxc",
      type: "lxc",
      status: "paused",
      cpuPercent: 0,
      memUsedMb: 220,
      memTotalMb: 1_024,
      network: { inputBytesPerSecond: 0, outputBytesPerSecond: 0 },
      disk: { usedGb: 11.2, totalGb: 40 },
    },
  ],
});
