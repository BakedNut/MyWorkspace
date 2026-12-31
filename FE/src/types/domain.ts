/**
 * Domain types shared by the UI and the API layer.
 * These mirror the JSON DTOs the Spring Boot backend is expected to return.
 * Dates are "YYYY-MM-DD" strings and times are "HH:mm" strings, both in Asia/Seoul.
 */

export type DateKey = string; // YYYY-MM-DD (Asia/Seoul)
export type TimeHM = string; // HH:mm (24h)

export const DEFAULT_SITE_NAME = "MyWorkspace";
export interface SiteSettings {
  siteName: string;
}

// ---------- /api/auth ----------
export interface Session {
  authenticated: true;
  expiresAt: string; // ISO
}
export interface SecurityStatus {
  otpEnabled: boolean;
  passwordChanged: boolean;
  requiresHttps: boolean;
  secureSetupUrl: string | null;
}
export interface SecurityProof {
  method: "password" | "otp";
  currentPassword?: string;
  otp?: string;
}
export interface PasswordChange extends SecurityProof {
  newPassword: string;
  confirmPassword: string;
}
export interface OtpSetup {
  secret: string;
  setupToken: string;
  uri: string;
}

// ---------- /api/calendar ----------
export interface CalendarVisibility {
  hiddenCalendarIds: string[];
}

export type CalendarSource = "icloud" | "local" | "holiday";
export type CalendarColor = "icloud" | "personal" | "holiday" | "school";

export interface CalendarInfo {
  id: string;
  name: string;
  source: CalendarSource;
  color: CalendarColor;
  readOnly: boolean;
}

export interface CalendarEvent {
  id: string;
  calendarId: string;
  title: string;
  date: DateKey;
  allDay: boolean;
  start?: TimeHM;
  end?: TimeHM;
  location?: string;
  memo?: string;
  revision?: string;
  requestId?: string;
  readOnly?: boolean;
  recurring?: boolean;
}

export type EventInput = Omit<CalendarEvent, "id">;

export interface ICloudStatus {
  mode: "demo" | "live";
  state: "connected" | "disconnected" | "error";
  lastSyncedAt: string | null; // ISO
  requiresHttps?: boolean;
  secureSetupUrl?: string | null;
  accountLabel?: string;
  calendarName?: string | null;
  message?: string | null;
}

export interface ICloudDiscovery {
  draftToken: string;
  calendars: { id: string; name: string; readOnly: boolean }[];
}

// ---------- /api/timetable ----------
export interface Course {
  id: string;
  name: string;
  room: string;
  professor?: string;
  weekday: number; // 0 = 일요일 ... 6 = 토요일
  start: TimeHM;
  end: TimeHM;
  cancelledDates: DateKey[]; // 휴강일
  additionalTimes?: CourseTime[];
}

export interface CourseTime {
  id: string;
  weekday: number;
  start: TimeHM;
  end: TimeHM;
  room?: string;
  cancelledDates?: DateKey[];
}

export interface Timetable {
  semesterStart: DateKey;
  semesterEnd: DateKey;
  courses: Course[];
}

export interface ClassOccurrence {
  courseId: string;
  name: string;
  room: string;
  date: DateKey;
  start: TimeHM;
  end: TimeHM;
}

// ---------- /api/today ----------
export type TodayItem =
  | { kind: "class"; id: string; title: string; start: TimeHM; end: TimeHM; room: string }
  | { kind: "event"; id: string; event: CalendarEvent; calendar: CalendarInfo };

// ---------- /api/server ----------
export interface StorageUsage {
  name: string;
  usedGb: number;
  totalGb: number;
  tempC: number | null; // null = sensor not supported
}

export interface NetworkUsage {
  inputBytesPerSecond: number;
  outputBytesPerSecond: number;
}

export interface GuestStatus {
  id: number;
  name: string;
  type: "vm" | "lxc";
  status: "running" | "stopped" | "paused";
  cpuPercent: number;
  memUsedMb: number;
  memTotalMb: number;
  network: NetworkUsage;
  disk: { usedGb: number | null; totalGb: number }; // null when guest filesystem usage is unavailable
}

export interface ServerStatus {
  hostName: string;
  updatedAt: string; // ISO
  cpu: { usagePercent: number; cores: number; tempC: number | null };
  ram: { usedMb: number; totalMb: number };
  network: NetworkUsage;
  storages: StorageUsage[];
  guests: GuestStatus[];
}

export type ServerRange = "1m" | "15m" | "1H" | "6H" | "12H" | "1D" | "1W" | "1M";
export interface UsagePoint {
  at: number;
  value: number | null;
}
export interface ResourceHistory {
  cpu: UsagePoint[];
  ram: UsagePoint[];
  input: UsagePoint[]; // bytes per second, not cumulative bytes
  output: UsagePoint[];
}

export interface ServerHistory {
  from: number;
  to: number;
  host: ResourceHistory;
  guests: Record<string, ResourceHistory & { disk: UsagePoint[] }>;
}

// ---------- /api/wol/devices ----------
export type WolDeviceId = string;

export interface WolDevice {
  id: WolDeviceId;
  name: string;
  mac: string | null; // null = 미등록
}

export interface WakeResult {
  sentAt: string; // ISO — magic packet sent (does NOT mean booted)
}

export interface ShortcutLink {
  id: string;
  name: string;
  url: string;
}

export interface ShortcutGroup {
  id: string;
  name: string;
  collapsed: boolean;
  links: ShortcutLink[];
}

export interface ShortcutBoard {
  revision: number;
  groups: ShortcutGroup[];
}

// ---------- /api/work-plans ----------
export type WorkWeekTag = "mon-thu" | "mon-fri" | "semester";
export interface WorkMonth {
  month: string; // YYYY-MM
  weekTags: (WorkWeekTag | null)[]; // 1~6째 주
}
export interface WorkPlan {
  id: string;
  name: string;
  start: DateKey; // 시작 주의 첫날
  end: DateKey; // 마지막 주의 끝날
  vacationStart: DateKey; // 방학 시작 주의 첫날. 이날부터 월 상한에서 뺀다. 기간 뒤면 방학 없음.
  hourlyWages: Record<string, number>; // 연도("2026") → 시급
  defaults: number[]; // 학기 중 요일별 기본 시간, 월~일 7개
  vacationDefaults: number[]; // 방학 요일별 기본 시간, 월~일 7개
  totalHours: number;
  semesterCap: number;
  months: WorkMonth[];
  hours: Record<DateKey, number>;
}
export interface WorkPlans {
  plans: WorkPlan[];
}

// ---------- /api/ledger ----------
export interface LedgerEntry {
  id: string;
  name: string;
  amount: number; // 원, 0 이상
  done: boolean; // 이미 현재 잔액에 반영됨
}
/** 식비+생활비에서 쓴 돈. name은 지출한 곳이다. */
export type LedgerSpending = Omit<LedgerEntry, "done">;
export type LedgerCurrency = "KRW" | "JPY" | "USD" | "INR" | "ARS";
export interface LedgerSubscription extends LedgerEntry {
  currency: LedgerCurrency; // amount의 통화
}
/** 외화 1단위의 원화 금액. */
export interface ExchangeRates {
  updatedAt: string; // ISO
  rates: Record<Exclude<LedgerCurrency, "KRW">, number>;
}
export type LedgerKind = "income" | "expense" | "asset";
export interface LedgerItem extends LedgerEntry {
  kind: LedgerKind;
}
/** 월급을 지난달·이번 달 근로장학 계획에서 가져오거나 직접 입력한다. */
export type LedgerWageSource = "previous" | "current" | "manual";
export interface LedgerMonth {
  month: string; // YYYY-MM
  balance: number; // 현재 잔액
  wageSource: LedgerWageSource;
  hourlyWage: number; // 직접 입력일 때만 쓴다
  workHours: number;
  wageReceived: boolean;
  allowance: number; // 용돈
  allowanceReceived: boolean;
  bills: LedgerEntry[]; // 월세·공과금
  subscriptions: LedgerSubscription[];
  items: LedgerItem[];
  rowOrder: string[]; // 계산 표에서 옮긴 행 순서. 없는 행은 기본 순서로 뒤에 둔다
  livingBudget: number; // 그 달 식비+생활비
  livingDone: boolean;
  spendings: LedgerSpending[];
}
export interface Ledger {
  defaultAllowance: number; // 새 달에 넣는 용돈
  defaultRent: number; // 새 달에 넣는 월세. 0이면 앞 달 금액을 이어받는다
  months: LedgerMonth[]; // 오래된 달부터
}
