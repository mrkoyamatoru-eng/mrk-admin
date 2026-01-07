"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * ✅ 訂單管理（orders）
 * - 新增 / 編輯 / 刪除 / 搜尋
 * - 可選客戶（customers 下拉）
 * - 幣種下拉（預設：JPY/CNY/USD/TWD/HKD，可擴充）
 * - 金額（用字串輸入，送出時轉 numeric）
 * - 狀態下拉（INQUIRY/CONFIRMED/COMPLETED/CANCELLED）
 * - 合作酒店：下拉（從 customers.hotel_name 自動彙整）+ 可手動輸入
 *
 * ✅ 最穩：不依賴你其他 lib 檔案（避免路徑/缺檔報錯）
 * ✅ 直接用 NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY
 */

type Customer = {
  id: string;
  name: string;
  phone: string | null;
  hotel_name: string | null;
};

type OrderStatus = "INQUIRY" | "CONFIRMED" | "COMPLETED" | "CANCELLED";

type OrderRow = {
  id: string;
  owner: string;

  customer_id: string | null;

  title: string;
  status: OrderStatus;

  currency: string;
  total_amount: number | null;

  hotel_name: string | null;
  note: string | null;

  created_at: string | null;
  updated_at: string | null;
};

type FormState = {
  title: string;
  customerId: string;

  status: OrderStatus;
  currency: string;

  totalAmount: string; // 用字串輸入（避免輸入時報錯）
  hotelPreset: string; // 下拉
  hotelCustom: string; // 手動輸入

  note: string;
};

const STATUS_OPTIONS: { value: OrderStatus; label: string }[] = [
  { value: "INQUIRY", label: "詢問中" },
  { value: "CONFIRMED", label: "已確認" },
  { value: "COMPLETED", label: "已完成" },
  { value: "CANCELLED", label: "已取消" },
];

// ✅ 先用固定幣種（你要更多以後直接加在這裡）
// 之後我們再做 settings 表，把它改成「從 settings 讀取」。
const BASE_CURRENCIES = ["JPY", "CNY", "USD", "TWD", "HKD"];

const emptyForm: FormState = {
  title: "",
  customerId: "",

  status: "INQUIRY",
  currency: "JPY",

  totalAmount: "",
  hotelPreset: "",
  hotelCustom: "",

  note: "",
};

function makeSupabase(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anon) {
    // eslint-disable-next-line no-console
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local");
  }

  return createClient(url ?? "", anon ?? "");
}

function normalizeHotel(preset: string, custom: string) {
  const c = custom.trim();
  if (preset && preset !== "__CUSTOM__") return preset;
  return c || "";
}

function fmtJPYor(n: number | null, currency: string) {
  if (n == null || !Number.isFinite(n)) return "-";
  // 不做花俏格式，先穩定可讀
  return `${currency} ${n.toLocaleString()}`;
}

export default function OrdersPage() {
  const supabase = useMemo(() => makeSupabase(), []);
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [list, setList] = useState<OrderRow[]>([]);

  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<OrderStatus | "ALL">("ALL");
  const [currencyFilter, setCurrencyFilter] = useState<string | "ALL">("ALL");

  const [mode, setMode] = useState<"create" | "edit" | null>(null);
  const [editing, setEditing] = useState<OrderRow | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);

  // ✅ 酒店下拉：從 customers.hotel_name 彙整（最穩、最不報錯）
  const hotelOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of customers) {
      const h = (c.hotel_name ?? "").trim();
      if (h) set.add(h);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [customers]);

  // ✅ 幣種下拉：固定 + 從現有 orders 裡補齊（避免你資料裡有別的幣種看不到）
  const currencyOptions = useMemo(() => {
    const set = new Set<string>(BASE_CURRENCIES);
    for (const o of list) {
      const cur = (o.currency ?? "").trim();
      if (cur) set.add(cur);
    }
    return Array.from(set);
  }, [list]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      setPageError(null);
      try {
        const { data, error } = await supabase.auth.getUser();
        if (error) throw error;

        const u = data.user;
        if (!u) {
          setUserId(null);
          setUserEmail(null);
          setCustomers([]);
          setList([]);
          setPageError("你目前尚未登入（不登入 owner not null + RLS 會導致無法新增/儲存）。請先完成登入後再回來。");
          return;
        }

        setUserId(u.id);
        setUserEmail(u.email ?? null);

        await reloadAll(u.id);
      } catch (e: any) {
        setPageError(e?.message ?? "讀取登入狀態失敗");
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function reloadAll(uid?: string) {
    const owner = uid ?? userId;
    if (!owner) return;

    // customers
    const cRes = await supabase.from("customers").select("id,name,phone,hotel_name").eq("owner", owner).order("updated_at", { ascending: false });
    if (cRes.error) throw cRes.error;
    setCustomers((cRes.data ?? []) as Customer[]);

    // orders
    const oRes = await supabase.from("orders").select("*").eq("owner", owner).order("updated_at", { ascending: false });
    if (oRes.error) throw oRes.error;
    setList((oRes.data ?? []) as OrderRow[]);
  }

  const filtered = useMemo(() => {
    const keyword = q.trim().toLowerCase();
    return list.filter((o) => {
      if (statusFilter !== "ALL" && o.status !== statusFilter) return false;
      if (currencyFilter !== "ALL" && o.currency !== currencyFilter) return false;
      if (!keyword) return true;

      const customerName =
        o.customer_id ? (customers.find((c) => c.id === o.customer_id)?.name ?? "") : "";

      const hay = `${o.title} ${customerName} ${o.status} ${o.currency} ${o.hotel_name ?? ""} ${o.note ?? ""}`.toLowerCase();
      return hay.includes(keyword);
    });
  }, [list, q, statusFilter, currencyFilter, customers]);

  function openCreate() {
    setMode("create");
    setEditing(null);
    setForm(emptyForm);
    setFormError(null);
  }

  function openEdit(o: OrderRow) {
    setMode("edit");
    setEditing(o);

    const currentHotel = (o.hotel_name ?? "").trim();
    const inOptions = currentHotel && hotelOptions.includes(currentHotel);

    setForm({
      title: o.title ?? "",
      customerId: o.customer_id ?? "",
      status: o.status ?? "INQUIRY",
      currency: o.currency ?? "JPY",
      totalAmount: o.total_amount == null ? "" : String(o.total_amount),
      hotelPreset: inOptions ? currentHotel : "__CUSTOM__",
      hotelCustom: !inOptions ? currentHotel : "",
      note: o.note ?? "",
    });
    setFormError(null);
  }

  function closeModal() {
    setMode(null);
    setEditing(null);
    setForm(emptyForm);
    setFormError(null);
  }

  function onPickCustomer(customerId: string) {
    setForm((prev) => ({ ...prev, customerId }));

    // ✅ 小幫助：選客戶後，自動把該客戶的 hotel_name 帶入（你也可以手動改）
    const c = customers.find((x) => x.id === customerId);
    const h = (c?.hotel_name ?? "").trim();
    if (h) {
      setForm((prev) => ({
        ...prev,
        hotelPreset: hotelOptions.includes(h) ? h : "__CUSTOM__",
        hotelCustom: hotelOptions.includes(h) ? "" : h,
      }));
    }
  }

  async function onSubmit() {
    setFormError(null);
    if (!userId) {
      setFormError("尚未登入，無法儲存。");
      return;
    }

    const title = form.title.trim();
    if (!title) {
      setFormError("請填寫訂單/行程標題");
      return;
    }

    const currency = (form.currency || "JPY").trim().toUpperCase();
    if (!currency) {
      setFormError("請選擇幣種");
      return;
    }

    // 金額：允許空白；如果有填，就必須是數字
    const amtStr = form.totalAmount.trim();
    let totalAmount: number | null = null;
    if (amtStr) {
      const n = Number(amtStr.replace(/,/g, ""));
      if (!Number.isFinite(n)) {
        setFormError("金額格式不正確（請輸入數字，例如：100000 或 100,000）");
        return;
      }
      totalAmount = n;
    }

    const hotel = normalizeHotel(form.hotelPreset, form.hotelCustom);

    try {
      setLoading(true);

      if (mode === "create") {
        const payload = {
          owner: userId,
          customer_id: form.customerId ? form.customerId : null,
          title,
          status: form.status,
          currency,
          total_amount: totalAmount,
          hotel_name: hotel || null,
          note: form.note.trim() || null,
          updated_at: new Date().toISOString(),
        };

        const { error } = await supabase.from("orders").insert(payload);
        if (error) throw error;

        await reloadAll(userId);
        closeModal();
        return;
      }

      if (mode === "edit" && editing) {
        const payload = {
          customer_id: form.customerId ? form.customerId : null,
          title,
          status: form.status,
          currency,
          total_amount: totalAmount,
          hotel_name: hotel || null,
          note: form.note.trim() || null,
          updated_at: new Date().toISOString(),
        };

        const { error } = await supabase.from("orders").update(payload).eq("id", editing.id).eq("owner", userId);
        if (error) throw error;

        await reloadAll(userId);
        closeModal();
      }
    } catch (e: any) {
      setFormError(e?.message ?? "儲存失敗");
    } finally {
      setLoading(false);
    }
  }

  async function onDelete(o: OrderRow) {
    if (!userId) return;
    const ok = window.confirm(`確定要刪除訂單「${o.title}」？`);
    if (!ok) return;

    try {
      setLoading(true);
      const { error } = await supabase.from("orders").delete().eq("id", o.id).eq("owner", userId);
      if (error) throw error;

      await reloadAll(userId);
    } catch (e: any) {
      alert(e?.message ?? "刪除失敗");
    } finally {
      setLoading(false);
    }
  }

  const customerNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of customers) map.set(c.id, c.name);
    return map;
  }, [customers]);

  return (
    <div style={{ paddingBottom: 40 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <h1 style={{ fontSize: 22, fontWeight: 900 }}>訂單管理</h1>
          <span style={{ opacity: 0.65, fontSize: 13 }}>（選客戶 / 幣種 / 金額 / 狀態 / 酒店）</span>
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ fontSize: 12, opacity: 0.75 }}>
            {userEmail ? (
              <>
                已登入：<b>{userEmail}</b>
              </>
            ) : (
              <>未登入</>
            )}
          </div>
          <button onClick={openCreate} style={{ padding: "10px 12px", fontWeight: 900 }} disabled={!userId}>
            ＋ 新增訂單
          </button>
        </div>
      </div>

      {pageError ? (
        <div style={{ marginTop: 14, padding: 12, border: "1px solid #f5c2c7", borderRadius: 12, background: "#fff7f7" }}>
          <b>目前無法使用：</b> {pageError}
          <div style={{ marginTop: 8, fontSize: 12, opacity: 0.8 }}>
            如果你確定已經做了登入功能，但網址不知道：通常是 <b>/login</b> 或 <b>/admin/login</b>
          </div>
        </div>
      ) : null}

      <div style={{ marginTop: 12, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜尋：標題 / 客戶 / 酒店 / 備註"
          style={{ padding: 10, width: "min(520px, 100%)" }}
          disabled={!userId}
        />

        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} style={{ padding: 10 }} disabled={!userId}>
          <option value="ALL">全部狀態</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>

        <select value={currencyFilter} onChange={(e) => setCurrencyFilter(e.target.value)} style={{ padding: 10 }} disabled={!userId}>
          <option value="ALL">全部幣種</option>
          {currencyOptions.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <div style={{ fontSize: 12, opacity: 0.7 }}>{loading ? "讀取中..." : `筆數：${filtered.length}`}</div>
      </div>

      <div style={{ marginTop: 14, border: "1px solid #eee", borderRadius: 14, overflow: "hidden" }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 180px 140px 140px 200px 1fr 160px",
            padding: 12,
            borderBottom: "1px solid #eee",
            fontWeight: 900,
            background: "#fafafa",
          }}
        >
          <div>訂單/行程標題</div>
          <div>客戶</div>
          <div>狀態</div>
          <div>幣種</div>
          <div>金額</div>
          <div>酒店 / 備註</div>
          <div>操作</div>
        </div>

        {!userId ? (
          <div style={{ padding: 14, opacity: 0.7 }}>尚未登入，無法讀取訂單資料。</div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 14, opacity: 0.7 }}>目前沒有資料</div>
        ) : (
          filtered.map((o) => (
            <div
              key={o.id}
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 180px 140px 140px 200px 1fr 160px",
                padding: 12,
                borderBottom: "1px solid #f2f2f2",
                alignItems: "center",
              }}
            >
              <div style={{ fontWeight: 900, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{o.title}</div>
              <div style={{ fontSize: 13, opacity: 0.9, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {o.customer_id ? customerNameById.get(o.customer_id) ?? "（找不到客戶）" : "（未綁客戶）"}
              </div>
              <div style={{ fontSize: 13, opacity: 0.9 }}>
                {STATUS_OPTIONS.find((x) => x.value === o.status)?.label ?? o.status}
              </div>
              <div style={{ fontSize: 13, opacity: 0.9 }}>{o.currency}</div>
              <div style={{ fontSize: 13, fontWeight: 900 }}>{fmtJPYor(o.total_amount, o.currency)}</div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {o.hotel_name ?? "（未選酒店）"}
                </div>
                <div style={{ fontSize: 12, opacity: 0.7, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {o.note ?? ""}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => openEdit(o)}>編輯</button>
                <button onClick={() => onDelete(o)}>刪除</button>
              </div>
            </div>
          ))
        )}
      </div>

      {mode && (
        <Modal title={mode === "create" ? "新增訂單" : "編輯訂單"} onClose={closeModal}>
          <div style={{ display: "grid", gap: 10 }}>
            {formError ? (
              <div style={{ padding: 10, border: "1px solid #f5c2c7", borderRadius: 10, background: "#fff7f7" }}>{formError}</div>
            ) : null}

            <Field label="訂單/行程標題（必填）">
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} style={{ width: "100%", padding: 10 }} />
            </Field>

            <Field label="選擇客戶（可選）">
              <select
                value={form.customerId}
                onChange={(e) => onPickCustomer(e.target.value)}
                style={{ width: "100%", padding: 10 }}
              >
                <option value="">（不綁客戶）</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.phone ? `｜${c.phone}` : ""}
                  </option>
                ))}
              </select>
            </Field>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Field label="狀態">
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as any })} style={{ width: "100%", padding: 10 }}>
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="幣種（下拉）">
                <select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} style={{ width: "100%", padding: 10 }}>
                  {currencyOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <Field label="金額（可空白；輸入數字即可）">
              <input
                value={form.totalAmount}
                onChange={(e) => setForm({ ...form, totalAmount: e.target.value })}
                style={{ width: "100%", padding: 10 }}
                placeholder="例如：100000 或 100,000"
              />
            </Field>

            <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: 10 }}>
              <Field label="合作酒店（下拉）">
                <select
                  value={form.hotelPreset}
                  onChange={(e) => setForm({ ...form, hotelPreset: e.target.value })}
                  style={{ width: "100%", padding: 10 }}
                >
                  <option value="">（不選）</option>
                  {hotelOptions.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                  <option value="__CUSTOM__">手動輸入…</option>
                </select>
              </Field>

              <Field label="合作酒店（手動輸入）">
                <input
                  value={form.hotelCustom}
                  onChange={(e) => setForm({ ...form, hotelCustom: e.target.value })}
                  style={{ width: "100%", padding: 10 }}
                  placeholder="例如：Marriott Fairfield / 浦島溫泉 / 其他"
                />
              </Field>
            </div>

            <Field label="備註（可選）">
              <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} style={{ width: "100%", padding: 10 }} />
            </Field>

            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button onClick={closeModal} style={{ padding: "10px 12px" }}>
                取消
              </button>
              <button onClick={onSubmit} style={{ padding: "10px 12px", fontWeight: 900 }} disabled={loading}>
                儲存
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ---------------- UI helpers ---------------- */

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label>
      <div style={{ fontSize: 13, opacity: 0.8, marginBottom: 6 }}>{label}</div>
      {children}
    </label>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      onMouseDown={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.35)",
        display: "grid",
        placeItems: "center",
        padding: 14,
        zIndex: 50,
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{ width: "min(760px, 96vw)", borderRadius: 16, background: "#fff", padding: 14 }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div style={{ fontWeight: 900, fontSize: 16 }}>{title}</div>
          <button onClick={onClose}>✕</button>
        </div>
        <div style={{ marginTop: 12 }}>{children}</div>
      </div>
    </div>
  );
}