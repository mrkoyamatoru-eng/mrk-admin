"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../../lib/supabase";

/**
 * settings 表（單筆）
 * 你 SQL 若沒有這張表，先確保已建立：
 * id uuid primary key default uuid_generate_v4()
 * owner uuid not null references auth.users(id)
 * currencies text[]
 * hotel_names text[]
 * resources text[]
 * schedule_status_colors jsonb
 * resource_conflict_rules jsonb
 * conflict_policy text
 * created_at timestamptz default now()
 * updated_at timestamptz default now()
 */

type ConflictPolicy = "WARN" | "CONFIRM" | "BLOCK";
type ResourceRule = "ALLOW" | "BLOCK";
type ScheduleStatus = "PLANNED" | "CONFIRMED" | "COMPLETED" | "CANCELLED";

type SettingsRow = {
  id: string;
  currencies: string[] | null;
  hotel_names: string[] | null;

  resources: string[] | null;

  schedule_status_colors: Record<string, string> | null; // { PLANNED:"#...", ... }
  resource_conflict_rules: Record<string, ResourceRule> | null; // { "支援車A":"BLOCK", ... }
  conflict_policy: ConflictPolicy | null;

  created_at: string | null;
  updated_at: string | null;
};

function Section({
  title,
  desc,
  children,
}: {
  title: string;
  desc?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{
        border: "1px solid #e5e7eb",
        borderRadius: 16,
        padding: 14,
        background: "white",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
        <div>
          <div style={{ fontSize: 16, fontWeight: 900 }}>{title}</div>
          {desc ? <div style={{ fontSize: 12, opacity: 0.7, marginTop: 4 }}>{desc}</div> : null}
        </div>
      </div>
      <div style={{ marginTop: 12 }}>{children}</div>
    </div>
  );
}

function Chip({ text }: { text: string }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "6px 10px",
        borderRadius: 999,
        border: "1px solid #e5e7eb",
        background: "#fafafa",
        fontSize: 12,
        fontWeight: 800,
      }}
    >
      {text}
    </span>
  );
}

function SmallBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} style={{ padding: "8px 10px", fontWeight: 900 }}>
      {children}
    </button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "block" }}>
      <div style={{ fontSize: 13, opacity: 0.8, marginBottom: 6 }}>{label}</div>
      {children}
    </label>
  );
}

function uniqueClean(list: string[]) {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    const v = (raw ?? "").trim();
    if (!v) continue;
    const key = v.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}

function ensureStatusColors(input: Record<string, string> | null | undefined) {
  const base: Record<ScheduleStatus, string> = {
    PLANNED: "#f3f4f6",
    CONFIRMED: "#dcfce7",
    COMPLETED: "#dbeafe",
    CANCELLED: "#fee2e2",
  };
  return { ...base, ...(input ?? {}) };
}

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  const [row, setRow] = useState<SettingsRow | null>(null);

  // 編輯狀態（不直接改 row，先在草稿）
  const [currenciesText, setCurrenciesText] = useState("");
  const [hotelsText, setHotelsText] = useState("");
  const [resourcesText, setResourcesText] = useState("");

  const [conflictPolicy, setConflictPolicy] = useState<ConflictPolicy>("WARN");
  const [resourceRules, setResourceRules] = useState<Record<string, ResourceRule>>({});

  const [statusColors, setStatusColors] = useState<Record<string, string>>(ensureStatusColors(null));

  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  // 預設建議值（你要的第一階段）
  const DEFAULT_CURRENCIES = ["JPY", "TWD", "CNY", "USD", "HKD"];
  const DEFAULT_HOTELS = ["Fairfield by Marriott", "浦島溫泉", "勝浦", "新宮", "本宮"];
  const DEFAULT_RESOURCES = ["支援車A", "支援車B", "司機", "領隊", "後勤"];

  useEffect(() => {
    (async () => {
      setLoading(true);
      setPageError(null);
      setSavedMsg(null);

      // 需要登入才可以建立 owner
      const { data: u } = await supabase.auth.getUser();
      if (!u?.user) {
        setPageError("你目前尚未登入。請先到 /admin/login 登入一次，再回到此頁。");
        setLoading(false);
        return;
      }

      // 讀 settings（單筆）
      const res = await supabase
        .from("settings")
        .select(
          "id,currencies,hotel_names,resources,schedule_status_colors,resource_conflict_rules,conflict_policy,created_at,updated_at"
        )
        .limit(1)
        .maybeSingle();

      if (res.error) {
        setPageError(res.error.message);
        setLoading(false);
        return;
      }

      // 如果沒有資料：建立一筆初始設定
      if (!res.data) {
        const initPayload = {
          currencies: DEFAULT_CURRENCIES,
          hotel_names: DEFAULT_HOTELS,
          resources: DEFAULT_RESOURCES,
          schedule_status_colors: ensureStatusColors(null),
          resource_conflict_rules: {
            支援車A: "BLOCK",
            支援車B: "BLOCK",
            司機: "ALLOW",
            領隊: "ALLOW",
            後勤: "ALLOW",
          },
          conflict_policy: "WARN",
          updated_at: new Date().toISOString(),
        };

        const ins = await supabase.from("settings").insert(initPayload as any).select("*").maybeSingle();
        if (ins.error) {
          setPageError(ins.error.message);
          setLoading(false);
          return;
        }

        setRow(ins.data as any);
        hydrateDraft(ins.data as any);
        setLoading(false);
        return;
      }

      setRow(res.data as any);
      hydrateDraft(res.data as any);
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function hydrateDraft(data: SettingsRow) {
    setCurrenciesText((data.currencies ?? []).join("\n"));
    setHotelsText((data.hotel_names ?? []).join("\n"));
    setResourcesText((data.resources ?? []).join("\n"));

    setConflictPolicy((data.conflict_policy ?? "WARN") as ConflictPolicy);
    setResourceRules((data.resource_conflict_rules ?? {}) as any);

    setStatusColors(ensureStatusColors(data.schedule_status_colors));
  }

  const previewCurrencies = useMemo(() => uniqueClean(currenciesText.split("\n")), [currenciesText]);
  const previewHotels = useMemo(() => uniqueClean(hotelsText.split("\n")), [hotelsText]);
  const previewResources = useMemo(() => uniqueClean(resourcesText.split("\n")), [resourcesText]);

  function applyDefaults() {
    setCurrenciesText(DEFAULT_CURRENCIES.join("\n"));
    setHotelsText(DEFAULT_HOTELS.join("\n"));
    setResourcesText(DEFAULT_RESOURCES.join("\n"));

    setConflictPolicy("WARN");
    setStatusColors(ensureStatusColors(null));
    setResourceRules({
      支援車A: "BLOCK",
      支援車B: "BLOCK",
      司機: "ALLOW",
      領隊: "ALLOW",
      後勤: "ALLOW",
    });
    setSavedMsg("已套用預設值（尚未儲存）");
  }

  function setRule(resName: string, rule: ResourceRule) {
    const key = (resName ?? "").trim() || "未指定";
    setResourceRules((p) => ({ ...p, [key]: rule }));
  }

  function statusLabel(s: ScheduleStatus) {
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

  async function onSave() {
    setSavedMsg(null);
    setSaving(true);
    setPageError(null);

    const { data: u } = await supabase.auth.getUser();
    if (!u?.user) {
      setPageError("尚未登入。請先到 /admin/login 登入後再儲存。");
      setSaving(false);
      return;
    }

    const payload = {
      currencies: previewCurrencies,
      hotel_names: previewHotels,
      resources: previewResources,
      schedule_status_colors: statusColors,
      resource_conflict_rules: resourceRules,
      conflict_policy: conflictPolicy,
      updated_at: new Date().toISOString(),
    };

    try {
      if (row?.id) {
        const up = await supabase.from("settings").update(payload as any).eq("id", row.id).select("*").maybeSingle();
        if (up.error) throw new Error(up.error.message);
        setRow(up.data as any);
        setSavedMsg("✅ 已儲存");
      } else {
        const ins = await supabase.from("settings").insert(payload as any).select("*").maybeSingle();
        if (ins.error) throw new Error(ins.error.message);
        setRow(ins.data as any);
        setSavedMsg("✅ 已建立並儲存");
      }
    } catch (e: any) {
      setPageError(e?.message ?? "儲存失敗");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div style={{ padding: 16, opacity: 0.8 }}>載入中...</div>;

  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 900 }}>系統設定</h1>
          <div style={{ fontSize: 12, opacity: 0.7, marginTop: 6 }}>
            這裡的設定會影響：幣種下拉、合作酒店下拉、排期資源下拉、排期衝突規則、狀態顏色
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <SmallBtn onClick={applyDefaults}>套用預設值</SmallBtn>
          <button
            onClick={onSave}
            disabled={saving}
            style={{ padding: "10px 12px", fontWeight: 900 }}
          >
            {saving ? "儲存中..." : "儲存"}
          </button>
        </div>
      </div>

      {pageError && (
        <div style={{ marginTop: 12, padding: 12, border: "1px solid #f5c2c7", borderRadius: 12, background: "#fff7f7" }}>
          <b>錯誤：</b> {pageError}
        </div>
      )}

      {savedMsg && (
        <div style={{ marginTop: 12, padding: 12, border: "1px solid #c7f5d9", borderRadius: 12, background: "#f2fff7" }}>
          {savedMsg}
        </div>
      )}

      <div style={{ marginTop: 14, display: "grid", gap: 14 }}>
        {/* ✅ 第一階段：最自然、最有用 */}
        <Section
          title="第一階段：清單設定"
          desc="用『一行一個』最穩。這些會提供給 customers / orders / payments / schedules 的下拉選項。"
        >
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
            <div>
              <Field label="常用幣種（JPY / TWD / CNY...）｜一行一個">
                <textarea
                  value={currenciesText}
                  onChange={(e) => setCurrenciesText(e.target.value)}
                  rows={10}
                  style={{ width: "100%", padding: 10 }}
                  placeholder={DEFAULT_CURRENCIES.join("\n")}
                />
              </Field>
              <div style={{ marginTop: 10, display: "flex", gap: 6, flexWrap: "wrap" }}>
                {previewCurrencies.map((x) => (
                  <Chip key={x} text={x} />
                ))}
              </div>
            </div>

            <div>
              <Field label="合作酒店清單｜一行一個">
                <textarea
                  value={hotelsText}
                  onChange={(e) => setHotelsText(e.target.value)}
                  rows={10}
                  style={{ width: "100%", padding: 10 }}
                  placeholder={DEFAULT_HOTELS.join("\n")}
                />
              </Field>
              <div style={{ marginTop: 10, display: "flex", gap: 6, flexWrap: "wrap" }}>
                {previewHotels.map((x) => (
                  <Chip key={x} text={x} />
                ))}
              </div>
            </div>

            <div>
              <Field label="預設資源（支援車A / B / 司機 / 領隊...）｜一行一個">
                <textarea
                  value={resourcesText}
                  onChange={(e) => setResourcesText(e.target.value)}
                  rows={10}
                  style={{ width: "100%", padding: 10 }}
                  placeholder={DEFAULT_RESOURCES.join("\n")}
                />
              </Field>
              <div style={{ marginTop: 10, display: "flex", gap: 6, flexWrap: "wrap" }}>
                {previewResources.map((x) => (
                  <Chip key={x} text={x} />
                ))}
              </div>
            </div>
          </div>
        </Section>

        <Section
          title="第一階段：行程狀態顏色"
          desc="這會影響『行程排期』的顏色（列表標籤 / 月曆事件）。填色碼或簡單英文顏色都可以。"
        >
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12 }}>
            {(["PLANNED", "CONFIRMED", "COMPLETED", "CANCELLED"] as ScheduleStatus[]).map((s) => (
              <div key={s} style={{ border: "1px solid #eee", borderRadius: 14, padding: 12 }}>
                <div style={{ fontWeight: 900 }}>{statusLabel(s)}</div>
                <div style={{ fontSize: 12, opacity: 0.7, marginTop: 4 }}>{s}</div>

                <div style={{ marginTop: 10, display: "flex", gap: 10, alignItems: "center" }}>
                  <input
                    value={statusColors[s] ?? ""}
                    onChange={(e) => setStatusColors((p) => ({ ...p, [s]: e.target.value }))}
                    style={{ width: "100%", padding: 10 }}
                    placeholder="#f3f4f6"
                  />
                </div>

                <div
                  style={{
                    marginTop: 10,
                    height: 36,
                    borderRadius: 12,
                    border: "1px solid rgba(0,0,0,0.08)",
                    background: statusColors[s] ?? "#fff",
                  }}
                />
              </div>
            ))}
          </div>
        </Section>

        {/* ✅ 第二階段：進階衝突規則 */}
        <Section
          title="第二階段：資源衝突規則"
          desc="每個資源可以設定：允許重疊（ALLOW）或 禁止衝突（BLOCK）。禁止衝突才會紅框+算衝突。"
        >
          <div style={{ display: "grid", gap: 10 }}>
            {previewResources.length === 0 ? (
              <div style={{ opacity: 0.7 }}>請先在上面「預設資源」輸入至少一個資源，再來設定規則。</div>
            ) : (
              previewResources.map((r) => {
                const rule = resourceRules[r] ?? "ALLOW";
                return (
                  <div
                    key={r}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 180px 180px",
                      gap: 10,
                      alignItems: "center",
                      border: "1px solid #eee",
                      borderRadius: 14,
                      padding: 12,
                    }}
                  >
                    <div style={{ fontWeight: 900 }}>{r}</div>

                    <button
                      onClick={() => setRule(r, "ALLOW")}
                      style={{
                        padding: "10px 12px",
                        fontWeight: 900,
                        border: "1px solid #e5e7eb",
                        background: rule === "ALLOW" ? "#111827" : "white",
                        color: rule === "ALLOW" ? "white" : "#111827",
                        borderRadius: 12,
                      }}
                    >
                      允許重疊
                    </button>

                    <button
                      onClick={() => setRule(r, "BLOCK")}
                      style={{
                        padding: "10px 12px",
                        fontWeight: 900,
                        border: "1px solid #e5e7eb",
                        background: rule === "BLOCK" ? "#ef4444" : "white",
                        color: rule === "BLOCK" ? "white" : "#111827",
                        borderRadius: 12,
                      }}
                    >
                      禁止衝突
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </Section>

        <Section
          title="第二階段：衝突處理政策"
          desc="WARN：只提示不擋｜CONFIRM：儲存時必須按確認｜BLOCK：直接不給存。"
        >
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
            {(["WARN", "CONFIRM", "BLOCK"] as ConflictPolicy[]).map((p) => (
              <button
                key={p}
                onClick={() => setConflictPolicy(p)}
                style={{
                  padding: "12px 12px",
                  fontWeight: 900,
                  border: "1px solid #e5e7eb",
                  borderRadius: 14,
                  background: conflictPolicy === p ? "#111827" : "white",
                  color: conflictPolicy === p ? "white" : "#111827",
                  textAlign: "left",
                }}
              >
                <div style={{ fontSize: 14 }}>{p}</div>
                <div style={{ fontSize: 12, opacity: conflictPolicy === p ? 0.9 : 0.7, marginTop: 6 }}>
                  {p === "WARN"
                    ? "只顯示提示，不擋儲存"
                    : p === "CONFIRM"
                    ? "發現衝突會跳確認視窗"
                    : "發現衝突直接拒絕儲存"}
                </div>
              </button>
            ))}
          </div>

          <div style={{ marginTop: 10, fontSize: 12, opacity: 0.7 }}>
            小提醒：衝突只會針對「禁止衝突（BLOCK）」的資源計算；設成「允許重疊」就不會紅框也不會擋。
          </div>
        </Section>

        <Section title="資料狀態" desc="你可以用來確認是不是已經有 settings 單筆了。">
          <div style={{ display: "grid", gap: 6, fontSize: 13 }}>
            <div>settings id：{row?.id ?? "（尚未建立）"}</div>
            <div>updated_at：{row?.updated_at ?? "-"}</div>
          </div>
        </Section>
      </div>
    </div>
  );
}