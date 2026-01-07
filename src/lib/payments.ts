const KEY = "mrk.payments.v1";

export type PaymentType = "PAYMENT" | "REFUND";

export type Payment = {
  id: string;

  orderId?: string;
  customerName?: string;
  orderTitle?: string;

  type: PaymentType;
  method?: string;
  currency?: string;
  amount?: string;

  note?: string;

  createdAt: number;
  updatedAt: number;
};

export function loadPayments(): Payment[] {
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

export function savePayments(list: Payment[]) {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY, JSON.stringify(list));
}