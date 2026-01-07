const KEY = "mrk.schedules.v1";

export type ScheduleStatus = "PLANNED" | "CONFIRMED" | "COMPLETED" | "CANCELLED";
export type ScheduleResourcePreset = "支援車A" | "支援車B" | "領隊" | "後勤" | "司機" | "住宿" | "其他";

export type ScheduleItem = {
  id: string;

  title?: string;
  customerName?: string;

  orderId?: string;
  orderTitle?: string;

  startDate: string;
  endDate: string;

  status: ScheduleStatus;

  resource?: string;
  note?: string;

  createdAt: number;
  updatedAt: number;
};

export function loadSchedules(): ScheduleItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveSchedules(list: ScheduleItem[]) {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY, JSON.stringify(list));
}