"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * ✅ 這頁面功能：
 * - 客戶管理：新增 / 編輯 / 刪除 / 搜尋
 * - 電話欄位：type="tel"
 * - 來源：下拉（FB / WeChat / LINE / 朋友介紹 / 其他）
 * - 合作酒店：下拉（從現有客戶的 hotel_name 自動彙整）+ 仍可手動輸入
 *
 * ✅ 為了「最不容易報錯」：
 * - 不依賴你其他 lib 檔案（避免你缺檔/路徑錯）
 * - 直接用 NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY
 * - 如果沒登入會提示（owner not null + RLS 下，不登入一定存不了）
 */

type Customer = {
  id: string;
  owner: string;

  name: string;
  phone: string | null;
  wechat: string | null;
  line: string | null;
  source: string | null;
  hotel_name: string | null;
  note: string | null;

  created_at: string | null;
  updated_at: string | null;
};

type FormState = {
  name: string;
  phone: string;
  wechat: string;
  line: string;
  source: string;
  hotelPreset: string; // 下拉選到的
  hotelCustom: string; // 手動輸入
  note: string;
};

const SOURCE_OPTIONS = ["FB", "WeChat", "LINE", "朋友介紹", "其他"] as const;

const emptyForm: FormState = {
  name: "",
  phone: "",
  wechat: "",
  line: "",
  source: "FB",
  hotelPreset: "",
  hotelCustom: "",
  note: "",
};

function makeSupabase(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anon) {
    // 讓畫面上顯示錯誤，而不是直接整頁掛掉
    // eslint-disable-next-line no-console
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local");
  }

  return createClient(url ?? "", anon ?? "");
}

function normalizeHotel(hotelPreset: string, hotelCustom: string) {
  const c = hotelCustom.trim();
  // 如果下拉有選（且不是“手動”），優先用下拉
  if (hotelPreset && hotelPreset !== "__CUSTOM__") return hotelPreset;
  // 否則用手動輸入
  return c || "";
}

export default function CustomersPage() {
  const supabase = useMemo(() => makeSupabase(), []);
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  const [list, setList] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [sourceFilter, setSourceFilter] = useState<(typeof SOURCE_OPTIONS)[number] | "ALL">("ALL");

  const [mode, setMode] = useState<"create" | "edit" | null>(null);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);

  // 合作酒店清單（從現有 customers.hotel_name 去彙整，最穩、不怕你 settings 表還沒做好）
  const hotelOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of list) {
      const h = (c.hotel_name ?? "").trim();
      if (h) set.add(h);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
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
          setList([]);
          setPageError("你目前尚未登入（不登入 owner not null 一定存不了）。請先完成登入後再回來。");
          return;
        }

        setUserId(u.id);
        setUserEmail(u.email ?? null);

        await reload(u.id);
      } catch (e: any) {
        setPageError(e?.message ?? "讀取登入狀態失敗");
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function reload(uid?: string) {
    const owner = uid ?? userId;
    if (!owner) return;

    const { data, error } = await supabase
      .from("customers")
      .select("*")
      .eq("owner", owner)
      .order("updated_at", { ascending: false });

    if (error) throw error;
    setList((data ?? []) as Customer[]);
  }

  const filtered = useMemo(() => {
    const keyword = q.trim().toLowerCase();
    return list.filter((c) => {
      if (sourceFilter !== "ALL" && (c.source ?? "") !== sourceFilter) return false;
      if (!keyword) return true;

      const hay = `${c.name} ${c.phone ?? ""} ${c.wechat ?? ""} ${c.line ?? ""} ${c.source ?? ""} ${c.hotel_name ?? ""} ${c.note ?? ""}`.toLowerCase();
      return hay.includes(keyword);
    });
  }, [list, q, sourceFilter]);

  function openCreate() {
    setMode("create");
    setEditing(null);
    setForm(emptyForm);
    setFormError(null);
  }

  function openEdit(c: Customer) {
    setMode("edit");
    setEditing(c);
    setForm({
      name: c.name ?? "",
      phone: c.phone ?? "",
      wechat: c.wechat ?? "",
      line: c.line ?? "",
      source: (c.source as any) ?? "FB",
      // 如果目前酒店存在於清單，預設選下拉；否則走手動
      hotelPreset: c.hotel_name && hotelOptions.includes(c.hotel_name) ? c.hotel_name : "__CUSTOM__",
      hotelCustom: c.hotel_name && !hotelOptions.includes(c.hotel_name) ? c.hotel_name : "",
      note: c.note ?? "",
    });
    setFormError(null);
  }

  function closeModal() {
    setMode(null);
    setEditing(null);
    setForm(emptyForm);
    setFormError(null);
  }

  async function onSubmit() {
    setFormError(null);
    if (!userId) {
      setFormError("尚未登入，無法儲存。");
      return;
    }

    const name = form.name.trim();
    if (!name) {
      setFormError("請填寫客戶姓名");
      return;
    }

    const hotel = normalizeHotel(form.hotelPreset, form.hotelCustom);

    try {
      setLoading(true);

      if (mode === "create") {
        const payload = {
          owner: userId,
          name,
          phone: form.phone.trim() || null,
          wechat: form.wechat.trim() || null,
          line: form.line.trim() || null,
          source: (form.source || "FB").trim() || null,
          hotel_name: hotel || null,
          note: form.note.trim() || null,
          updated_at: new Date().toISOString(),
        };

        const { error } = await supabase.from("customers").insert(payload);
        if (error) throw error;

        await reload(userId);
        closeModal();
        return;
      }

      if (mode === "edit" && editing) {
        const payload = {
          name,
          phone: form.phone.trim() || null,
          wechat: form.wechat.trim() || null,
          line: form.line.trim() || null,
          source: (form.source || "FB").trim() || null,
          hotel_name: hotel || null,
          note: form.note.trim() || null,
          updated_at: new Date().toISOString(),
        };

        const { error } = await supabase.from("customers").update(payload).eq("id", editing.id).eq("owner", userId);
        if (error) throw error;

        await reload(userId);
        closeModal();
      }
    } catch (e: any) {
      setFormError(e?.message ?? "儲存失敗");
    } finally {
      setLoading(false);
    }
  }

  async function onDelete(c: Customer) {
    if (!userId) return;
    const ok = window.confirm(`確定要刪除客戶「${c.name}」？`);
    if (!ok) return;

    try {
      setLoading(true);
      const { error } = await supabase.from("customers").delete().eq("id", c.id).eq("owner", userId);
      if (error) throw error;

      await reload(userId);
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
          <h1 style={{ fontSize: 22, fontWeight: 900 }}>客戶管理</h1>
          <span style={{ opacity: 0.65, fontSize: 13 }}>（新增 / 編輯 / 搜尋 / 下拉來源 / 合作酒店）</span>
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
            ＋ 新增客戶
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
          placeholder="搜尋：姓名 / 電話 / WeChat / LINE / 來源 / 酒店 / 備註"
          style={{ padding: 10, width: "min(520px, 100%)" }}
          disabled={!userId}
        />

        <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value as any)} style={{ padding: 10 }} disabled={!userId}>
          <option value="ALL">全部來源</option>
          {SOURCE_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <div style={{ fontSize: 12, opacity: 0.7 }}>
          {loading ? "讀取中..." : `筆數：${filtered.length}`}
        </div>
      </div>

      <div style={{ marginTop: 14, border: "1px solid #eee", borderRadius: 14, overflow: "hidden" }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "200px 140px 140px 140px 200px 1fr 160px",
            padding: 12,
            borderBottom: "1px solid #eee",
            fontWeight: 900,
            background: "#fafafa",
          }}
        >
          <div>姓名</div>
          <div>電話</div>
          <div>WeChat</div>
          <div>LINE</div>
          <div>來源</div>
          <div>合作酒店 / 備註</div>
          <div>操作</div>
        </div>

        {!userId ? (
          <div style={{ padding: 14, opacity: 0.7 }}>尚未登入，無法讀取客戶資料。</div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 14, opacity: 0.7 }}>目前沒有資料</div>
        ) : (
          filtered.map((c) => (
            <div
              key={c.id}
              style={{
                display: "grid",
                gridTemplateColumns: "200px 140px 140px 140px 200px 1fr 160px",
                padding: 12,
                borderBottom: "1px solid #f2f2f2",
                alignItems: "center",
              }}
            >
              <div style={{ fontWeight: 900, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</div>
              <div style={{ fontSize: 13, opacity: 0.9 }}>{c.phone ?? "-"}</div>
              <div style={{ fontSize: 13, opacity: 0.9 }}>{c.wechat ?? "-"}</div>
              <div style={{ fontSize: 13, opacity: 0.9 }}>{c.line ?? "-"}</div>
              <div style={{ fontSize: 13, opacity: 0.9 }}>{c.source ?? "-"}</div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {c.hotel_name ?? "（未選酒店）"}
                </div>
                <div style={{ fontSize: 12, opacity: 0.7, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {c.note ?? ""}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => openEdit(c)}>編輯</button>
                <button onClick={() => onDelete(c)}>刪除</button>
              </div>
            </div>
          ))
        )}
      </div>

      {mode && (
        <Modal title={mode === "create" ? "新增客戶" : "編輯客戶"} onClose={closeModal}>
          <div style={{ display: "grid", gap: 10 }}>
            {formError ? (
              <div style={{ padding: 10, border: "1px solid #f5c2c7", borderRadius: 10, background: "#fff7f7" }}>{formError}</div>
            ) : null}

            <Field label="客戶姓名（必填）">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} style={{ width: "100%", padding: 10 }} />
            </Field>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Field label="電話（tel）">
                <input
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  style={{ width: "100%", padding: 10 }}
                  placeholder="例如：090-1234-5678"
                />
              </Field>

              <Field label="來源（下拉）">
                <select value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} style={{ width: "100%", padding: 10 }}>
                  {SOURCE_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Field label="WeChat（可選）">
                <input value={form.wechat} onChange={(e) => setForm({ ...form, wechat: e.target.value })} style={{ width: "100%", padding: 10 }} />
              </Field>

              <Field label="LINE（可選）">
                <input value={form.line} onChange={(e) => setForm({ ...form, line: e.target.value })} style={{ width: "100%", padding: 10 }} />
              </Field>
            </div>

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