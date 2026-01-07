const KEY = "mrk.settings.v1";

export type Settings = {
  currencies: string[]; // ["JPY","TWD",...]
  hotels: string[]; // 合作酒店清單
};

const DEFAULT: Settings = {
  currencies: ["JPY", "TWD", "CNY", "USD", "HKD"],
  hotels: ["Fairfield by Marriott", "ホテル浦島", "其他（手動輸入）"],
};

export function loadSettings(): Settings {
  if (typeof window === "undefined") return DEFAULT;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT;
    const v = JSON.parse(raw);
    return {
      currencies: Array.isArray(v?.currencies) ? v.currencies : DEFAULT.currencies,
      hotels: Array.isArray(v?.hotels) ? v.hotels : DEFAULT.hotels,
    };
  } catch {
    return DEFAULT;
  }
}

export function saveSettings(next: Settings) {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY, JSON.stringify(next));
}