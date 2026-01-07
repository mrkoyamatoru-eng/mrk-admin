"use client";

import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../../lib/supabase";

/* =========================
   Types
========================= */

type ScheduleStatus = "PLANNED" | "CONFIRMED" | "COMPLETED" | "CANCELLED";

type CustomerRow = { id: string; name: string };

type OrderRow = {
  id: string;
  title: string | null;
  customer_id: string | null;
  status: "INQUIRY" | "CONFIRMED" | "COMPLETED" | "CANCELLED";
  currency: string | null;
  total_amount: number | null;
  hotel_name: string | null;
};

type ScheduleRow = {
  id: string;
  owner?: string | null;

  order_id: string | null;
  title: string;
  customer_name: string | null;

  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD

  status: ScheduleStatus;
  resource: string | null;
  note: string | null;

  created_at: string | null;
  updated_at: string | null;
};

type SettingsRow = {
  id: string;
  currencies: string[] | null;
  hotel_names: string[] | null;
};

/* =========================
   Helpers
========================= */

function ymd(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseYMD(s: string) {
  const [y, m, d] = s.split("-").map((x) => Number(x));
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

function addDays(ymdStr: string, delta: number) {
  const d = parseYMD(ymdStr);
  d.setDate(d.getDate() + delta);
  return ymd(d);
}

function startOfWeek(ymdStr: string) {
  const d = parseYMD(ymdStr);
  const dow = d.getDay(); // 0=Sun
  d.setDate(d.getDate() - dow);
  return ymd(d);
}

function buildWeekDays(weekStart: string) {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

function toYYYYMM(dateStr: string) {
  if (!dateStr || dateStr.length < 7) return "";
  return dateStr.slice(0, 7);
}

function monthLabel(ymStr: string) {
  const [y, m] = ymStr.split("-");
  return `${y}年${m}月`;
}

function addMonths(ymStr: string, delta: number) {
  const [y, m] = ymStr.split("-").map((x) => Number(x));
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function buildCalendarCells(ymStr: string) {
  const [Y, M] = ymStr.split("-").map((x) => Number(x));
  const first = new Date(Y, M - 1, 1);
  const firstDow = first.getDay();
  const start = new Date(Y, M - 1, 1 - firstDow);

  const cells: { date: string; inMonth: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    cells.push({ date: ymd(d), inMonth: d.getMonth() === M - 1 });
  }
  return cells;
}

function monthDays(ymStr: string) {
  const [Y, M] = ymStr.split("-").map((x) => Number(x));
  const last = new Date(Y, M, 0).getDate();
  const days: string[] = [];
  for (let d = 1; d <= last; d++) {
    days.push(`${Y}-${String(M).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  return days;
}

function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string) {
  return !(aEnd < bStart || bEnd < aStart);
}

function isInRange(day: string, start: string, end: string) {
  return day >= start && day <= end;
}

function fmtScheduleStatus(s: ScheduleStatus) {
  switch (s) {
    case "PLANNED":
      return "規劃中";
    case "CONFIRMED":
      return "已確認";
    case "COMPLETED":
      return "已完成";
    case "CANCELLED":
      return "已取消";
  }
}

function statusChipStyle(status: ScheduleStatus) {
  const base: React.CSSProperties = {
    borderRadius: 999,
    padding: "3px 8px",
    fontSize: 12,
    fontWeight: 900,
    display: "inline-block",
  };
  switch (status) {
    case "PLANNED":
      return { ...base, background: "#f3f4f6", color: "#111827" };
    case "CONFIRMED":
      return { ...base, background: "#dcfce7", color: "#166534" };
    case "COMPLETED":
      return { ...base, background: "#dbeafe", color: "#1e40af" };
    case "CANCELLED":
      return { ...base, background: "#fee2e2", color: "#991b1b" };
  }
}

function calEventStyle(status: ScheduleStatus, isConflict: boolean) {
  const base: React.CSSProperties = {
    borderRadius: 10,
    padding: "6px 8px",
    fontSize: 12,
    fontWeight: 900,
    lineHeight: 1.2,
    cursor: "pointer",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    border: isConflict ? "2px solid #ef4444" : "1px solid rgba(0,0,0,0.08)",
  };

  switch (status) {
    case "PLANNED":
      return { ...base, background: "#f3f4f6", color: "#111827" };
    case "CONFIRMED":
      return { ...base, background: "#dcfce7", color: "#14532d" };
    case "COMPLETED":
      return { ...base, background: "#dbeafe", color: "#1e3a8a" };
    case "CANCELLED":
      return { ...base, background: "#fee2e2", color: "#7f1d1d", opacity: 0.85 };
  }
}

/* =========================
   Conflict detection
   - same resource (空白視為 "未指定")
   - date range overlaps
========================= */

function computeConflictIds(items: ScheduleRow[]) {
  const byRes = new Map<string, ScheduleRow[]>();
  for (const it of items) {
    const res = ((it.resource ?? "").trim() || "未指定").trim();
    if (!byRes.has(res)) byRes.set(res, []);
    byRes.get(res)!.push(it);
  }

  const conflict = new Set<string>();

  for (const [, list] of byRes) {
    const arr = [...list].sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));
    for (let i = 0; i < arr.length; i++) {
      const a = arr[i];
      for (let j = i + 1; j < arr.length; j++) {
        const b = arr[j];
        if (String(b.start_date) > String(a.end_date)) break;
        if (rangesOverlap(a.start_date, a.end_date, b.start_date, b.end_date)) {
          conflict.add(a.id);
          conflict.add(b.id);
        }
      }
    }
  }

  return conflict;
}

/* =========================
   UI Small
========================= */

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "block" }}>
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
        zIndex: 9999,
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width: "min(980px, 96vw)",
          borderRadius: 16,
          background: "#fff",
          padding: 14,
          border: "1px solid #e5e7eb",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div style={{ fontWeight: 900, fontSize: 16 }}>{title}</div>
          <button onClick={onClose} style={{ padding: "6px 10px" }}>
            ✕
          </button>
        </div>
        <div style={{ marginTop: 12 }}>{children}</div>
      </div>
    </div>
  );
}

function TopTab({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: "10px 12px",
        fontWeight: 900,
        background: active ? "#111827" : "white",
        color: active ? "white" : "#111827",
        border: "none",
      }}
    >
      {label}
    </button>
  );
}

/* =========================
   Page
========================= */

type ViewMode = "LIST" | "CAL" | "WEEK" | "RES";

type FormState = {
  orderId: string; // 可空字串
  title: string;
  customerName: string;

  startDate: string;
  endDate: string;

  status: ScheduleStatus;

  resource: string;
  note: string;
};

const emptyForm: FormState = {
  orderId: "",
  title: "",
  customerName: "",
  startDate: "",
  endDate: "",
  status: "PLANNED",
  resource: "",
  note: "",
};

const RESOURCE_PRESETS = ["支援車A", "支援車B", "領隊", "後勤", "司機", "住宿"] as const;

export default function SchedulesPage() {
  const [view, setView] = useState<ViewMode>("LIST");

  const [list, setList] = useState<ScheduleRow[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [settings, setSettings] = useState<SettingsRow | null>(null);

  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [authWarn, setAuthWarn] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [month, setMonth] = useState<"ALL" | string>("ALL");
  const [status, setStatus] = useState<"ALL" | ScheduleStatus>("ALL");

  const [calYM, setCalYM] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });

  const [weekAnchor, setWeekAnchor] = useState(() => ymd(new Date()));

  const [mode, setMode] = useState<"create" | "edit" | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);

  const [error, setError] = useState<string | null>(null);
  const [warn, setWarn] = useState<string | null>(null);

  // --------- load ----------
  useEffect(() => {
    (async () => {
      setLoading(true);
      setPageError(null);
      setError(null);
      setWarn(null);

      const { data: u, error: uErr } = await supabase.auth.getUser();
      if (uErr) setAuthWarn(`Auth 讀取失敗：${uErr.message}`);
      if (!u?.user) setAuthWarn("⚠️ 目前沒有登入 session（建議先去 /admin/login 登入，不然 insert 會被擋）");

      const [sch, ord, cus, setg] = await Promise.all([
        supabase.from("schedules").select("*").order("start_date", { ascending: false }),
        supabase
          .from("orders")
          .select("id,title,customer_id,status,currency,total_amount,hotel_name")
          .order("created_at", { ascending: false }),
        supabase.from("customers").select("id,name").order("created_at", { ascending: false }),
        supabase.from("settings").select("id,currencies,hotel_names").limit(1).maybeSingle(),
      ]);

      if (sch.error) setPageError(sch.error.message);
      if (ord.error) setPageError((p) => p ?? ord.error!.message);
      if (cus.error) setPageError((p) => p ?? cus.error!.message);

      setList((sch.data ?? []) as any);
      setOrders((ord.data ?? []) as any);
      setCustomers((cus.data ?? []) as any);
      setSettings((setg.data ?? null) as any);

      setLoading(false);
    })();
  }, []);

  async function reloadAll() {
    const [sch, ord, cus] = await Promise.all([
      supabase.from("schedules").select("*").order("start_date", { ascending: false }),
      supabase
        .from("orders")
        .select("id,title,customer_id,status,currency,total_amount,hotel_name")
        .order("created_at", { ascending: false }),
      supabase.from("customers").select("id,name").order("created_at", { ascending: false }),
    ]);

    if (sch.error) throw sch.error;
    if (ord.error) throw ord.error;
    if (cus.error) throw cus.error;

    setList((sch.data ?? []) as any);
    setOrders((ord.data ?? []) as any);
    setCustomers((cus.data ?? []) as any);
  }

  // --------- filters ----------
  const monthOptions = useMemo(() => {
    const s = new Set<string>();
    for (const it of list) s.add(toYYYYMM(it.start_date));
    return ["ALL" as const, ...Array.from(s).sort((a, b) => (a > b ? -1 : 1))];
  }, [list]);

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return list.filter((it) => {
      if (month !== "ALL" && toYYYYMM(it.start_date) !== month) return false;
      if (status !== "ALL" && it.status !== status) return false;
      if (!kw) return true;

      const hay = `${it.title} ${it.customer_name ?? ""} ${it.resource ?? ""} ${it.note ?? ""}`.toLowerCase();
      return hay.includes(kw);
    });
  }, [list, q, month, status]);

  const conflictIds = useMemo(() => computeConflictIds(list), [list]);

  // 月曆 / 資源：當月可見（含跨月）
  const calItems = useMemo(() => {
    const [y, m] = calYM.split("-").map((x) => Number(x));
    const monthStart = ymd(new Date(y, m - 1, 1));
    const monthEnd = ymd(new Date(y, m, 0));
    return filtered.filter((s) => rangesOverlap(s.start_date, s.end_date, monthStart, monthEnd));
  }, [filtered, calYM]);

  // 週視圖：週範圍（含跨日）
  const weekStart = useMemo(() => startOfWeek(weekAnchor), [weekAnchor]);
  const weekDays = useMemo(() => buildWeekDays(weekStart), [weekStart]);
  const weekItems = useMemo(() => {
    const ws = weekDays[0];
    const we = weekDays[6];
    return filtered.filter((s) => rangesOverlap(s.start_date, s.end_date, ws, we));
  }, [filtered, weekDays]);

  // --------- order linkage ----------
  function onPickOrder(orderId: string) {
    setForm((p) => ({ ...p, orderId }));
    if (!orderId) return;

    const o = orders.find((x) => x.id === orderId);
    if (!o) return;

    const c = o.customer_id ? customers.find((x) => x.id === o.customer_id) : null;

    setForm((p) => ({
      ...p,
      title: p.title.trim() ? p.title : (o.title ?? ""),
      customerName: p.customerName.trim() ? p.customerName : (c?.name ?? ""),
    }));
  }

  // --------- modal open/close ----------
  function openCreate(prefill?: Partial<FormState>) {
    setMode("create");
    setEditingId(null);
    setError(null);
    setWarn(null);
    const today = ymd(new Date());
    setForm({
      ...emptyForm,
      startDate: today,
      endDate: today,
      ...prefill,
    });
  }

  function openEdit(item: ScheduleRow) {
    setMode("edit");
    setEditingId(item.id);
    setError(null);
    setWarn(null);
    setForm({
      orderId: item.order_id ?? "",
      title: item.title ?? "",
      customerName: item.customer_name ?? "",
      startDate: item.start_date,
      endDate: item.end_date,
      status: item.status,
      resource: item.resource ?? "",
      note: item.note ?? "",
    });
  }

  function closeModal() {
    setMode(null);
    setEditingId(null);
    setError(null);
    setWarn(null);
    setForm(emptyForm);
  }

  // --------- validate ----------
  function validate(): boolean {
    setError(null);

    if (!form.title.trim()) {
      setError("請填寫行程名稱");
      return false;
    }
    if (!form.startDate || !form.endDate) {
      setError("請選擇開始/結束日期");
      return false;
    }
    if (form.startDate > form.endDate) {
      setError("結束日期不可早於開始日期");
      return false;
    }

    // 衝突提醒（不擋儲存，只提醒）
    const res = form.resource.trim();
    if (res) {
      const meId = editingId;
      const clashes = list
        .filter((x) => (x.resource ?? "").trim() === res && x.id !== meId)
        .filter((x) => rangesOverlap(x.start_date, x.end_date, form.startDate, form.endDate));
      if (clashes.length > 0) {
        setWarn(`⚠️ 可能排期衝突：資源/崗位「${res}」在同時間已有 ${clashes.length} 筆排程（仍可儲存）`);
      } else {
        setWarn(null);
      }
    } else {
      setWarn(null);
    }

    return true;
  }

  // --------- save / delete ----------
  async function onSubmit() {
    if (!validate()) return;

    setError(null);

    const { data: userData } = await supabase.auth.getUser();
    if (!userData?.user) {
      setError("你目前沒有登入 session（Auth session missing）。請先到 /admin/login 登入一次。");
      return;
    }

    const payload = {
      order_id: form.orderId ? form.orderId : null,
      title: form.title.trim(),
      customer_name: form.customerName.trim() ? form.customerName.trim() : null,
      start_date: form.startDate,
      end_date: form.endDate,
      status: form.status,
      resource: form.resource.trim() ? form.resource.trim() : null,
      note: form.note.trim() ? form.note.trim() : null,
      updated_at: new Date().toISOString(),
    };

    if (mode === "create") {
      // 你的 schedules 表若有 owner NOT NULL，這裡就需要帶 owner
      const { error } = await supabase.from("schedules").insert({
        ...payload,
        owner: userData.user.id,
        created_at: new Date().toISOString(),
      } as any);

      if (error) {
        setError(error.message);
        return;
      }
      await reloadAll();
      closeModal();
      return;
    }

    if (mode === "edit" && editingId) {
      const { error } = await supabase
        .from("schedules")
        .update({
          ...payload,
          owner: userData.user.id, // 保險：避免 owner 空
        } as any)
        .eq("id", editingId);

      if (error) {
        setError(error.message);
        return;
      }
      await reloadAll();
      closeModal();
    }
  }

  async function onDelete(id: string) {
    const ok = window.confirm("確定要刪除此排程？");
    if (!ok) return;

    const { error } = await supabase.from("schedules").delete().eq("id", id);
    if (error) {
      alert(error.message);
      return;
    }
    await reloadAll();
  }

  // --------- export CSV ----------
  function onExportCSV() {
    const items = filtered;
    if (!items || items.length === 0) {
      alert("目前沒有排程資料可匯出");
      return;
    }

    const headers = ["行程名稱", "客戶", "開始日期", "結束日期", "狀態", "資源/崗位", "備註", "訂單ID"];
    const rows = items.map((s) => [
      s.title ?? "",
      s.customer_name ?? "",
      s.start_date,
      s.end_date,
      s.status,
      s.resource ?? "",
      s.note ?? "",
      s.order_id ?? "",
    ]);

    const csv = [headers, ...rows]
      .map((r) => r.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");

    const filename = `mrk-schedules-${month === "ALL" ? "all" : month}.csv`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  /* =========================
     Render
  ========================= */

  if (loading) return <div style={{ padding: 16, opacity: 0.8 }}>載入中...</div>;

  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <h1 style={{ fontSize: 22, fontWeight: 900, margin: 0 }}>行程排期管理</h1>
          <span style={{ opacity: 0.65, fontSize: 13 }}>（列表 / 月曆 / 週 / 資源視圖 / 衝突顯示 / CSV 匯出）</span>
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ display: "flex", border: "1px solid #e5e7eb", borderRadius: 12, overflow: "hidden" }}>
            <TopTab label="列表" active={view === "LIST"} onClick={() => setView("LIST")} />
            <TopTab label="月曆" active={view === "CAL"} onClick={() => setView("CAL")} />
            <TopTab label="週視圖" active={view === "WEEK"} onClick={() => setView("WEEK")} />
            <TopTab label="資源視圖" active={view === "RES"} onClick={() => setView("RES")} />
          </div>

          <button onClick={onExportCSV} style={{ padding: "10px 12px", fontWeight: 900 }}>
            匯出 CSV
          </button>

          <button onClick={() => openCreate()} style={{ padding: "10px 12px", fontWeight: 900 }}>
            ＋ 新增排程
          </button>
        </div>
      </div>

      {pageError && (
        <div style={{ marginTop: 12, padding: 12, border: "1px solid #f5c2c7", borderRadius: 12, background: "#fff7f7" }}>
          <b>讀取失敗：</b> {pageError}
        </div>
      )}

      {authWarn && (
        <div style={{ marginTop: 12, padding: 12, border: "1px solid #ffe08a", borderRadius: 12, background: "#fffaf0" }}>
          {authWarn}
        </div>
      )}

      {warn && (
        <div style={{ marginTop: 12, padding: 12, border: "1px solid #ffe08a", borderRadius: 12, background: "#fffaf0" }}>
          {warn}
        </div>
      )}

      <div style={{ marginTop: 12, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="搜尋：行程 / 客戶 / 資源/崗位 / 備註"
          style={{ padding: 10, width: "min(520px, 100%)" }}
        />

        <select value={month} onChange={(e) => setMonth(e.target.value)} style={{ padding: 10 }}>
          {monthOptions.map((m) => (
            <option key={m} value={m}>
              {m === "ALL" ? "全部月份（列表用）" : m}
            </option>
          ))}
        </select>

        <select value={status} onChange={(e) => setStatus(e.target.value as any)} style={{ padding: 10 }}>
          <option value="ALL">全部狀態</option>
          <option value="PLANNED">規劃中</option>
          <option value="CONFIRMED">已確認</option>
          <option value="COMPLETED">已完成</option>
          <option value="CANCELLED">已取消</option>
        </select>

        {(view === "CAL" || view === "RES") && (
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <button onClick={() => setCalYM(addMonths(calYM, -1))} style={{ padding: "8px 10px" }}>
              ← 上月
            </button>
            <div style={{ fontWeight: 900 }}>{monthLabel(calYM)}</div>
            <button onClick={() => setCalYM(addMonths(calYM, +1))} style={{ padding: "8px 10px" }}>
              下月 →
            </button>
            <button onClick={() => setCalYM(toYYYYMM(ymd(new Date())))} style={{ padding: "8px 10px", opacity: 0.9 }}>
              本月
            </button>
          </div>
        )}

        {view === "WEEK" && (
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <button onClick={() => setWeekAnchor(addDays(weekAnchor, -7))} style={{ padding: "8px 10px" }}>
              ← 上週
            </button>
            <div style={{ fontWeight: 900 }}>
              {weekDays[0]} ～ {weekDays[6]}
            </div>
            <button onClick={() => setWeekAnchor(addDays(weekAnchor, +7))} style={{ padding: "8px 10px" }}>
              下週 →
            </button>
            <button onClick={() => setWeekAnchor(ymd(new Date()))} style={{ padding: "8px 10px", opacity: 0.9 }}>
              本週
            </button>
          </div>
        )}
      </div>

      {view === "LIST" ? (
        <ListView items={filtered} conflictIds={conflictIds} onEdit={openEdit} onDelete={onDelete} />
      ) : view === "CAL" ? (
        <CalendarView
          ym={calYM}
          items={calItems}
          conflictIds={conflictIds}
          onClickItem={openEdit}
          onClickEmptyDay={(d) => openCreate({ startDate: d, endDate: d })}
        />
      ) : view === "WEEK" ? (
        <WeekView
          weekDays={weekDays}
          items={weekItems}
          conflictIds={conflictIds}
          onClickItem={openEdit}
          onClickEmptyDay={(d) => openCreate({ startDate: d, endDate: d })}
        />
      ) : (
        <ResourceView
          ym={calYM}
          items={calItems}
          conflictIds={conflictIds}
          onClickItem={openEdit}
          onClickCell={(d, res) => openCreate({ startDate: d, endDate: d, resource: res ?? "" })}
        />
      )}

      {mode && (
        <Modal title={mode === "create" ? "新增排程" : "編輯排程"} onClose={closeModal}>
          <div style={{ display: "grid", gap: 10 }}>
            {error && (
              <div style={{ padding: 10, border: "1px solid #f5c2c7", borderRadius: 10, background: "#fff7f7" }}>
                {error}
              </div>
            )}

            <Field label="綁定訂單（可選：用來帶入行程/客戶）">
              <select value={form.orderId} onChange={(e) => onPickOrder(e.target.value)} style={{ width: "100%", padding: 10 }}>
                <option value="">不綁訂單</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.title ?? "（無行程）"}
                    {o.customer_id ? `｜客戶ID:${o.customer_id.slice(0, 8)}` : ""}
                  </option>
                ))}
              </select>
              <div style={{ fontSize: 12, opacity: 0.7, marginTop: 6 }}>（提示：選了訂單後會嘗試帶入「行程名稱 / 客戶」）</div>
            </Field>

            <Field label="行程名稱（必填）">
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} style={{ width: "100%", padding: 10 }} />
            </Field>

            <Field label="客戶名稱（可選）">
              <input
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                style={{ width: "100%", padding: 10 }}
              />
            </Field>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Field label="開始日期（必選）">
                <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} style={{ width: "100%", padding: 10 }} />
              </Field>
              <Field label="結束日期（必選）">
                <input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} style={{ width: "100%", padding: 10 }} />
              </Field>
            </div>

            <Field label="狀態">
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ScheduleStatus })} style={{ width: "100%", padding: 10 }}>
                <option value="PLANNED">規劃中</option>
                <option value="CONFIRMED">已確認</option>
                <option value="COMPLETED">已完成</option>
                <option value="CANCELLED">已取消</option>
              </select>
            </Field>

            <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: 10 }}>
              <Field label="資源/崗位（常用）">
                <select
                  value={RESOURCE_PRESETS.includes(form.resource as any) ? form.resource : ""}
                  onChange={(e) => setForm({ ...form, resource: e.target.value })}
                  style={{ width: "100%", padding: 10 }}
                >
                  <option value="">不選（手動輸入）</option>
                  {RESOURCE_PRESETS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="資源/崗位（手動）">
                <input
                  value={form.resource}
                  onChange={(e) => setForm({ ...form, resource: e.target.value })}
                  style={{ width: "100%", padding: 10 }}
                  placeholder="例如：支援車A / 領隊 / 後勤 / Coaster-1"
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
              <button onClick={onSubmit} style={{ padding: "10px 12px", fontWeight: 900 }}>
                儲存
              </button>
            </div>
          </div>
        </Modal>
      )}

      <div style={{ marginTop: 18, fontSize: 12, opacity: 0.6 }}>
        settings：{settings ? "已讀取" : "未讀取/未建立（不影響排程使用）"}
      </div>
    </div>
  );
}

/* =========================
   Views
========================= */

function ListView({
  items,
  conflictIds,
  onEdit,
  onDelete,
}: {
  items: ScheduleRow[];
  conflictIds: Set<string>;
  onEdit: (item: ScheduleRow) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div style={{ marginTop: 14, border: "1px solid #eee", borderRadius: 14, overflow: "hidden" }}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "140px 140px 1fr 140px 160px 200px",
          padding: 12,
          borderBottom: "1px solid #eee",
          fontWeight: 900,
          background: "#fafafa",
        }}
      >
        <div>開始</div>
        <div>結束</div>
        <div>行程 / 客戶</div>
        <div>狀態</div>
        <div>資源/崗位</div>
        <div>操作</div>
      </div>

      {items.length === 0 ? (
        <div style={{ padding: 12, opacity: 0.7 }}>沒有資料</div>
      ) : (
        items.map((s) => {
          const isConflict = conflictIds.has(String(s.id));
          return (
            <div
              key={s.id}
              style={{
                display: "grid",
                gridTemplateColumns: "140px 140px 1fr 140px 160px 200px",
                padding: 12,
                borderBottom: "1px solid #f2f2f2",
                alignItems: "center",
                background: isConflict ? "#fff7f7" : "white",
              }}
            >
              <div style={{ fontSize: 13 }}>{s.start_date}</div>
              <div style={{ fontSize: 13 }}>{s.end_date}</div>

              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 900, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {s.title}
                  {isConflict ? <span style={{ marginLeft: 8, color: "#b00020" }}>⚠ 衝突</span> : null}
                </div>
                <div style={{ opacity: 0.75, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {s.customer_name ? `客戶：${s.customer_name}` : "（未填客戶）"}
                  {s.note ? `｜備註：${s.note}` : ""}
                </div>
              </div>

              <div>
                <span style={statusChipStyle(s.status)}>{fmtScheduleStatus(s.status)}</span>
              </div>

              <div style={{ opacity: 0.9 }}>{s.resource ?? "-"}</div>

              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => onEdit(s)}>編輯</button>
                <button onClick={() => onDelete(s.id)}>刪除</button>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

function CalendarView({
  ym,
  items,
  conflictIds,
  onClickItem,
  onClickEmptyDay,
}: {
  ym: string;
  items: ScheduleRow[];
  conflictIds: Set<string>;
  onClickItem: (item: ScheduleRow) => void;
  onClickEmptyDay: (ymd: string) => void;
}) {
  const cells = useMemo(() => buildCalendarCells(ym), [ym]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, ScheduleRow[]>();
    for (const c of cells) map.set(c.date, []);

    for (const s of items) {
      for (const c of cells) {
        if (isInRange(c.date, s.start_date, s.end_date)) {
          map.get(c.date)!.push(s);
        }
      }
    }

    const weight = (st: ScheduleStatus) => {
      if (st === "CONFIRMED") return 4;
      if (st === "PLANNED") return 3;
      if (st === "COMPLETED") return 2;
      return 1;
    };

    for (const [k, arr] of map.entries()) {
      arr.sort((a, b) => weight(b.status) - weight(a.status));
      map.set(k, arr);
    }

    return map;
  }, [items, cells]);

  const weekLabels = ["日", "一", "二", "三", "四", "五", "六"];

  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ border: "1px solid #eee", borderRadius: 16, overflow: "hidden" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", borderBottom: "1px solid #eee", background: "#fafafa" }}>
          {weekLabels.map((d) => (
            <div key={d} style={{ padding: 10, fontWeight: 900, fontSize: 13, opacity: 0.85 }}>
              {d}
            </div>
          ))}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)" }}>
          {cells.map((c) => {
            const dayEvents = eventsByDay.get(c.date) ?? [];
            const show = dayEvents.slice(0, 3);
            const more = Math.max(0, dayEvents.length - show.length);

            return (
              <div
                key={c.date}
                onDoubleClick={() => onClickEmptyDay(c.date)}
                style={{
                  minHeight: 120,
                  borderRight: "1px solid #f1f1f1",
                  borderBottom: "1px solid #f1f1f1",
                  padding: 10,
                  background: c.inMonth ? "white" : "#fafafa",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
                  <div style={{ fontWeight: 900, opacity: c.inMonth ? 1 : 0.45 }}>{c.date.slice(8, 10)}</div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onClickEmptyDay(c.date);
                    }}
                    style={{ fontSize: 12, padding: "4px 8px", opacity: 0.8 }}
                    title="新增排程"
                  >
                    ＋
                  </button>
                </div>

                <div style={{ display: "grid", gap: 6 }}>
                  {show.map((s) => {
                    const isConflict = conflictIds.has(String(s.id));
                    return (
                      <div
                        key={s.id + c.date}
                        onClick={(e) => {
                          e.stopPropagation();
                          onClickItem(s);
                        }}
                        style={calEventStyle(s.status, isConflict)}
                        title={`${s.title}${isConflict ? "｜⚠衝突" : ""}`}
                      >
                        {s.title}
                        {s.customer_name ? <span style={{ fontWeight: 700, opacity: 0.9 }}>｜{s.customer_name}</span> : null}
                        {s.resource ? <span style={{ fontWeight: 700, opacity: 0.75 }}>｜{s.resource}</span> : null}
                        {isConflict ? <span style={{ fontWeight: 900, color: "#b00020" }}>｜⚠</span> : null}
                      </div>
                    );
                  })}
                  {more > 0 ? <div style={{ fontSize: 12, opacity: 0.7 }}>＋{more} 筆</div> : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function WeekView({
  weekDays,
  items,
  conflictIds,
  onClickItem,
  onClickEmptyDay,
}: {
  weekDays: string[];
  items: ScheduleRow[];
  conflictIds: Set<string>;
  onClickItem: (item: ScheduleRow) => void;
  onClickEmptyDay: (ymd: string) => void;
}) {
  const eventsByDay = useMemo(() => {
    const map = new Map<string, ScheduleRow[]>();
    for (const day of weekDays) map.set(day, []);

    for (const s of items) {
      for (const day of weekDays) {
        if (isInRange(day, s.start_date, s.end_date)) map.get(day)!.push(s);
      }
    }

    const weight = (st: ScheduleStatus) => {
      if (st === "CONFIRMED") return 4;
      if (st === "PLANNED") return 3;
      if (st === "COMPLETED") return 2;
      return 1;
    };

    for (const [d, arr] of map.entries()) {
      arr.sort((a, b) => weight(b.status) - weight(a.status));
      map.set(d, arr);
    }

    return map;
  }, [items, weekDays]);

  const weekLabel = ["日", "一", "二", "三", "四", "五", "六"];

  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ border: "1px solid #eee", borderRadius: 16, overflow: "hidden" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", borderBottom: "1px solid #eee", background: "#fafafa" }}>
          {weekDays.map((d, idx) => (
            <div key={d} style={{ padding: 10, fontWeight: 900, fontSize: 13 }}>
              {weekLabel[idx]}　<span style={{ opacity: 0.7 }}>{d}</span>
            </div>
          ))}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)" }}>
          {weekDays.map((d) => {
            const arr = eventsByDay.get(d) ?? [];
            const show = arr.slice(0, 10);
            const more = Math.max(0, arr.length - show.length);

            return (
              <div
                key={d}
                onDoubleClick={() => onClickEmptyDay(d)}
                style={{
                  minHeight: 240,
                  borderRight: "1px solid #f1f1f1",
                  borderBottom: "1px solid #f1f1f1",
                  padding: 10,
                  background: "white",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
                  <div style={{ fontWeight: 900 }}>{d.slice(8, 10)}</div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onClickEmptyDay(d);
                    }}
                    style={{ fontSize: 12, padding: "4px 8px", opacity: 0.8 }}
                    title="新增排程"
                  >
                    ＋
                  </button>
                </div>

                <div style={{ display: "grid", gap: 6 }}>
                  {show.map((s) => {
                    const isConflict = conflictIds.has(String(s.id));
                    return (
                      <div
                        key={s.id + d}
                        onClick={(e) => {
                          e.stopPropagation();
                          onClickItem(s);
                        }}
                        style={calEventStyle(s.status, isConflict)}
                        title={`${s.title}${isConflict ? "｜⚠衝突" : ""}`}
                      >
                        {s.title}
                        {s.customer_name ? <span style={{ fontWeight: 700, opacity: 0.9 }}>｜{s.customer_name}</span> : null}
                        {s.resource ? <span style={{ fontWeight: 700, opacity: 0.75 }}>｜{s.resource}</span> : null}
                        {isConflict ? <span style={{ fontWeight: 900, color: "#b00020" }}>｜⚠</span> : null}
                      </div>
                    );
                  })}
                  {more > 0 ? <div style={{ fontSize: 12, opacity: 0.7 }}>＋{more} 筆</div> : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ResourceView({
  ym,
  items,
  conflictIds,
  onClickItem,
  onClickCell,
}: {
  ym: string;
  items: ScheduleRow[];
  conflictIds: Set<string>;
  onClickItem: (item: ScheduleRow) => void;
  onClickCell: (day: string, resource: string | null) => void;
}) {
  const days = useMemo(() => monthDays(ym), [ym]);

  const resources = useMemo(() => {
    const set = new Set<string>();
    for (const s of items) {
      const r = (s.resource ?? "").trim();
      if (r) set.add(r);
    }
    const base = ["未指定", ...RESOURCE_PRESETS];
    const extra = Array.from(set).filter((x) => !base.includes(x)).sort();
    return [...base, ...extra, "其他"];
  }, [items]);

  const byResourceDay = useMemo(() => {
    const map = new Map<string, Map<string, ScheduleRow[]>>();

    const weight = (st: ScheduleStatus) => {
      if (st === "CONFIRMED") return 4;
      if (st === "PLANNED") return 3;
      if (st === "COMPLETED") return 2;
      return 1;
    };

    for (const s of items) {
      const r = (s.resource ?? "").trim() || "未指定";
      for (const day of days) {
        if (isInRange(day, s.start_date, s.end_date)) {
          if (!map.has(r)) map.set(r, new Map());
          const m = map.get(r)!;
          const arr = m.get(day) ?? [];
          arr.push(s);
          m.set(day, arr);
        }
      }
    }

    for (const [, dayMap] of map.entries()) {
      for (const [d, arr] of dayMap.entries()) {
        arr.sort((a, b) => weight(b.status) - weight(a.status));
        dayMap.set(d, arr);
      }
    }

    return map;
  }, [items, days]);

  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ border: "1px solid #eee", borderRadius: 16, overflow: "visible" }}>
        <div style={{ display: "block", maxWidth: "100%", width: "100%", overflowX: "scroll", overflowY: "hidden", WebkitOverflowScrolling: "touch" }}>
          <div style={{ width: Math.max(1400, 220 + days.length * 120), paddingBottom: 6 }}>
            <div style={{ display: "grid", gridTemplateColumns: `220px repeat(${days.length}, 120px)`, borderBottom: "1px solid #eee", background: "#fafafa" }}>
              <div style={{ padding: 12, fontWeight: 900 }}>資源 / 崗位</div>
              {days.map((d) => (
                <div key={d} style={{ padding: 12, fontWeight: 900, fontSize: 12, opacity: 0.85 }}>
                  {d.slice(8, 10)}
                </div>
              ))}
            </div>

            {resources.map((res) => {
              const rowMap = byResourceDay.get(res) ?? new Map<string, ScheduleRow[]>();
              return (
                <div key={res} style={{ display: "grid", gridTemplateColumns: `220px repeat(${days.length}, 120px)`, borderBottom: "1px solid #f2f2f2" }}>
                  <div style={{ padding: 12, fontWeight: 900, background: "white" }}>
                    {res === "其他" ? "（自訂）" : res}
                    <div style={{ fontSize: 12, opacity: 0.6, marginTop: 4 }}>{res === "未指定" ? "resource 空白" : "雙擊格子或按＋新增"}</div>
                  </div>

                  {days.map((day) => {
                    const arr = rowMap.get(day) ?? [];
                    const show = arr.slice(0, 2);
                    const more = Math.max(0, arr.length - show.length);

                    return (
                      <div
                        key={res + day}
                        onDoubleClick={() => onClickCell(day, res === "未指定" ? null : res)}
                        style={{
                          padding: 8,
                          borderLeft: "1px solid #f1f1f1",
                          background: "white",
                          minHeight: 74,
                          display: "grid",
                          gap: 6,
                          alignContent: "start",
                        }}
                      >
                        {show.length === 0 ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onClickCell(day, res === "未指定" ? null : res);
                            }}
                            style={{ fontSize: 12, padding: "6px 8px", opacity: 0.65 }}
                          >
                            ＋
                          </button>
                        ) : (
                          <>
                            {show.map((s) => {
                              const isConflict = conflictIds.has(String(s.id));
                              return (
                                <div
                                  key={s.id + day}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onClickItem(s);
                                  }}
                                  style={calEventStyle(s.status, isConflict)}
                                  title={`${s.title}${isConflict ? "｜⚠衝突" : ""}`}
                                >
                                  {s.title}
                                  {isConflict ? <span style={{ fontWeight: 900, color: "#b00020" }}>｜⚠</span> : null}
                                </div>
                              );
                            })}
                            {more > 0 ? <div style={{ fontSize: 12, opacity: 0.7 }}>＋{more} 筆</div> : null}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}