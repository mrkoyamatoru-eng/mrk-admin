const KEY = "mrk.orders.v1";

export type OrderStatus = "INQUIRY" | "CONFIRMED" | "COMPLETED" | "CANCELLED";

export type Order = {
  id: string;

  customerId: string;
  customerName?: string;

  title: string;

  currency?: string;
  totalAmount?: string;
  totalAmountJPY?: string; // 舊欄位相容

  status: OrderStatus;

  hotelName?: string;
  note?: string;

  createdAt: number;
  updatedAt: number;
};

export function loadOrders(): Order[] {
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

export function saveOrders(list: Order[]) {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY, JSON.stringify(list));
}