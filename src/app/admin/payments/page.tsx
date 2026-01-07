"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * ✅ 收款/退款管理（payments）
 * - 新增 / 編輯 / 刪除 / 搜尋
 * - 可綁訂單（orders 下拉）
 * - 類型：PAYMENT / REFUND
 * - 方式：現金/刷卡/轉帳/線上/其他（可手動輸入）
 * - 幣種下拉：JPY/CNY/USD/TWD/HKD（可擴充）
 * - 金額：字串輸入，送出時轉 numeric
 *
 * ✅ 最穩：不依賴你其他 lib 檔案（避免路徑/缺檔報錯）
 * ✅ 直接用 NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY
 */

type PaymentType = "PAYMENT" | "REFUND";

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

type PaymentRow = {
  id: string;
  owner: string;

  order_id: string | null;

  type: PaymentType;
  method: string;
  currency: string;
  amount: number;

  note: string | null;

  created_at: string | null;
};

type FormState = {
  orderId: string;

  type: PaymentType;

  methodPreset: string;
  methodCustom: string;

  currency: string;
  amount: string;

  note: string;
};

const TYPE_OPTIONS: { value: PaymentType; label: string }[] = [
  { value: "PAYMENT", label: "收款" },
  { value: "REFUND", label: "退款" },
];

const METHOD_PRESETS = ["現金", "刷卡", "轉帳", "線上支付", "其他"];

const BASE_CURRENCIES = ["JPY", "CNY", "USD", "TWD", "HKD"];

const emptyForm: FormState = {
  orderId: "",

  type: "PAYMENT",

  methodPreset: "現金",
  methodCustom: "",

  currency: "JPY",
  amount: "",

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

function normalizeMethod(preset: string, custom: string) {
  const c = custom.trim();
  if (preset && preset !== "其他") return preset;
  return c || "其他";
}

function fmtAmount(n: number, currency: string) {
  if (!Number.isFinite(n)) return "-";
  return `${currency} ${n.toLocaleString()}`;
}

function fmtTime(s: string | null) {
  if (!s) return "-";
  // 顯示到分鐘，避免太雜
  // e.g. 2026-01-07T03:21:00.000Z
  const t = new Date(s);
  if (!Number.isFinite(t.getTime())) return s;
  const yyyy = t.getFullYear();
  const mm = String(t.getMonth() + 1).padStart(2, "0");
  const dd = String(t.getDate()).padStart(2, "0");
  const hh = String(t.getHours()).padStart(2, "0");
  const mi = String(t.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

export default function PaymentsPage() {
  const supabase = useMemo(() => makeSupabase(), []);
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [list, setList] = useState<PaymentRow[]>([]);

  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [typeFilter, setTypeFilter] = useState<PaymentType | "ALL">("ALL");
  const [currencyFilter, setCurrencyFilter] = useState<string | "ALL">("ALL");

  const [mode, setMode] = useState<"create" | "edit" | null>(null);
  const [editing, setEditing] = useState<PaymentRow | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);

  const orderTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of orders) map.set(o.id, o.title);
    return map;
  }, [orders]);

  const currencyOptions = useMemo(() => {
    const set = new Set<string>(BASE_CURRENCIES);
    for (const o of orders) {
      const cur = (o.currency ?? "").trim();
      if (cur) set.add(cur);
    }
    for (const p of list) {
      const cur = (p.currency ?? "").trim();
      if (cur) set.add(cur);
    }
    return Array.from(set);
  }, [orders, list]);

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
          setOrders([]);
          setList([]);
          setPageError("你目前尚未登入，請先完成登入後再回來（否則 RLS/owner 會擋住新增與讀取）。");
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

    // orders（下拉用）
    const oRes = await supabase.from("orders").select("*").eq("owner", owner).order("updated_at", { ascending: false });
    if (oRes.error) throw oRes.error;
    setOrders((oRes.data ?? []) as OrderRow[]);

    // payments
    const pRes = await supabase.from("payments").select("*").eq("owner", owner).order("created_at", { ascending: false });
    if (pRes.error) throw pRes.error;
    setList((pRes.data ?? []) as PaymentRow[]);
  }

  const filtered = useMemo(() => {
    const keyword = q.trim().toLowerCase();
    return list.filter((p) => {
      if (typeFilter !== "ALL" && p.type !== typeFilter) return false;
      if (currencyFilter !== "ALL" && p.currency !== currencyFilter) return false;
      if (!keyword) return true;

      const orderTitle = p.order_id ? (orderTitleById.get(p.order_id) ?? "") : "";
      const hay = `${p.type} ${p.method} ${p.currency} ${p.amount} ${orderTitle} ${p.note ?? ""}`.toLowerCase();
      return hay.includes(keyword);
    });
  }, [list, q, typeFilter, currencyFilter, orderTitleById]);

  function openCreate() {
    setMode("create");
    setEditing(null);
    setForm(emptyForm);
    setFormError(null);
  }

  function openEdit(p: PaymentRow) {
    setMode("edit");
    setEditing(p);

    const method = (p.method ?? "").trim();
    const inPresets = METHOD_PRESETS.includes(method) && method !== "其他";

    setForm({
      orderId: p.order_id ?? "",
      type: p.type ?? "PAYMENT",
      methodPreset: inPresets ? method : "其他",
      methodCustom: inPresets ? "" : method,
      currency: p.currency ?? "JPY",
      amount: String(p.amount ?? ""),
      note: p.note ?? "",
    });

    setFormError(null);
  }

  function closeModal() {
    setMode(null);
    setEditing(null);
    setForm(emptyForm);
    setFormError(null);
  }

  function onPickOrder(orderId: string) {
    setForm((prev) => ({ ...prev, orderId }));

    // ✅ 小幫助：選訂單後，自動把該訂單的幣種帶入（你仍可手動改）
    const o = orders.find((x) => x.id === orderId);
    if (o?.currency) {
      setForm((prev) => ({ ...prev, currency: o.currency }));
    }
  }

  async function onSubmit() {
    setFormError(null);
    if (!userId) {
      setFormError("尚未登入，無法儲存。");
      return;
    }

    // amount 必填 + 必須是數字
    const amtStr = form.amount.trim();
    const n = Number(amtStr.replace(/,/g, ""));
    if (!amtStr || !Number.isFinite(n)) {
      setFormError("請輸入正確金額（例如：100000 或 100,000）");
      return;
    }

    const currency = (form.currency || "JPY").trim().toUpperCase();
    if (!currency) {
      setFormError("請選擇幣種");
      return;
    }

    const method = normalizeMethod(form.methodPreset, form.methodCustom);

    try {
      setLoading(true);

      if (mode === "create") {
        const payload = {
          owner: userId,
          order_id: form.orderId ? form.orderId : null,
          type: form.type,
          method,
          currency,
          amount: n,
          note: form.note.trim() || null,
        };

        const { error } = await supabase.from("payments").insert(payload);
        if (error) throw error;

        await reloadAll(userId);
        closeModal();
        return;
      }

      if (mode === "edit" && editing) {
        const payload = {
          order_id: form.orderId ? form.orderId : null,
          type: form.type,
          method,
          currency,
          amount: n,
          note: form.note.trim() || null,
        };

        const { error } = await supabase.from("payments").update(payload).eq("id", editing.id).eq("owner", userId);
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

  async function onDelete(p: PaymentRow) {
    if (!userId) return;
    const ok = window.confirm(`確定要刪除這筆「${p.type === "PAYMENT" ? "收款" : "退款"}」？`);
    if (!ok) return;

    try {
      setLoading(true);
      const { error } = await supabase.from("payments").delete().eq("id", p.id).eq("owner", userId);
      if (error) throw error;

      await reloadAll(userId);
    } catch (e: any) {
      alert(e?.message ?? "刪除失敗");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ paddingBottom: 40 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <h1 style={{ fontSize: 22, fontWeight: 900 }}>收款 / 退款管理</h1>
          <span style={{ opacity: 0.65, fontSize: 13 }}>（綁訂單 / 類型 / 方式 / 幣種 / 金額）</span>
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
            ＋ 新增收款/退款
          </button>
        </div>
      </div>

      {pageError ? (
        <div style={{ marginTop: 14, padding: 12, border: "1px solid #f5c2c7", borderRadius: 12, background: "#fff7f7" }}>
          <b>目前無法使用：</b> {pageError}
        </div>
      ) : null}

      <div style={{ marginTop: 12, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜尋：訂單 / 方式 / 備註"
          style={{ padding: 10, width: "min(520px, 100%)" }}
          disabled={!userId}
        />

        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as any)} style={{ padding: 10 }} disabled={!userId}>
          <option value="ALL">全部類型</option>
          {TYPE_OPTIONS.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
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
            gridTemplateColumns: "160px 1fr 160px 160px 200px 1fr 160px",
            padding: 12,
            borderBottom: "1px solid #eee",
            fontWeight: 900,
            background: "#fafafa",
          }}
        >
          <div>建立時間</div>
          <div>綁定訂單</div>
          <div>類型</div>
          <div>方式</div>
          <div>金額</div>
          <div>備註</div>
          <div>操作</div>
        </div>

        {!userId ? (
          <div style={{ padding: 14, opacity: 0.7 }}>尚未登入，無法讀取收款/退款資料。</div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 14, opacity: 0.7 }}>目前沒有資料</div>
        ) : (
          filtered.map((p) => (
            <div
              key={p.id}
              style={{
                display: "grid",
                gridTemplateColumns: "160px 1fr 160px 160px 200px 1fr 160px",
                padding: 12,
                borderBottom: "1px solid #f2f2f2",
                alignItems: "center",
              }}
            >
              <div style={{ fontSize: 12, opacity: 0.85 }}>{fmtTime(p.created_at)}</div>

              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 900, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {p.order_id ? (orderTitleById.get(p.order_id) ?? "（找不到訂單）") : "（未綁訂單）"}
                </div>
                <div style={{ fontSize: 12, opacity: 0.7, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {p.order_id ? p.order_id : ""}
                </div>
              </div>

              <div style={{ fontWeight: 900 }}>{p.type === "PAYMENT" ? "收款" : "退款"}</div>
              <div style={{ opacity: 0.9 }}>{p.method}</div>

              <div style={{ fontWeight: 900 }}>
                {fmtAmount(p.amount, p.currency)}
              </div>

              <div style={{ fontSize: 12, opacity: 0.8, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {p.note ?? ""}
              </div>

              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => openEdit(p)}>編輯</button>
                <button onClick={() => onDelete(p)}>刪除</button>
              </div>
            </div>
          ))
        )}
      </div>

      {mode && (
        <Modal title={mode === "create" ? "新增收款/退款" : "編輯收款/退款"} onClose={closeModal}>
          <div style={{ display: "grid", gap: 10 }}>
            {formError ? (
              <div style={{ padding: 10, border: "1px solid #f5c2c7", borderRadius: 10, background: "#fff7f7" }}>{formError}</div>
            ) : null}

            <Field label="綁定訂單（可選）">
              <select value={form.orderId} onChange={(e) => onPickOrder(e.target.value)} style={{ width: "100%", padding: 10 }}>
                <option value="">（不綁訂單）</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.title}｜{o.currency}
                  </option>
                ))}
              </select>
            </Field>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Field label="類型">
                <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as any })} style={{ width: "100%", padding: 10 }}>
                  {TYPE_OPTIONS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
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

            <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: 10 }}>
              <Field label="方式（下拉）">
                <select
                  value={form.methodPreset}
                  onChange={(e) => setForm({ ...form, methodPreset: e.target.value })}
                  style={{ width: "100%", padding: 10 }}
                >
                  {METHOD_PRESETS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="方式（手動輸入：例如 PayPay / 銀聯 / 匯款）">
                <input
                  value={form.methodCustom}
                  onChange={(e) => setForm({ ...form, methodCustom: e.target.value })}
                  style={{ width: "100%", padding: 10 }}
                  placeholder="只有當方式選「其他」時才需要填"
                />
              </Field>
            </div>

            <Field label="金額（必填；輸入數字即可）">
              <input
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                style={{ width: "100%", padding: 10 }}
                placeholder="例如：100000 或 100,000"
              />
            </Field>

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