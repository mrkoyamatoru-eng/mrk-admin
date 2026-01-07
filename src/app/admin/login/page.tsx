"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [status, setStatus] = useState<string | null>(null);
  const [authedEmail, setAuthedEmail] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getUser();
      setAuthedEmail(data.user?.email ?? null);
    })();
  }, []);

  async function signIn() {
    setStatus(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return setStatus(error.message);
    setStatus("✅ 登入成功");
    router.push("/admin/customers");
  }

  async function signUp() {
    setStatus(null);
    const { error } = await supabase.auth.signUp({ email, password });
    if (error) return setStatus(error.message);
    setStatus("✅ 註冊成功（若有 Email 驗證請去信箱確認）");
  }

  async function signOut() {
    await supabase.auth.signOut();
    setAuthedEmail(null);
    setStatus("已登出");
  }

  return (
    <div style={{ maxWidth: 720 }}>
      <h1 style={{ fontSize: 28, fontWeight: 900, margin: 0 }}>MRK 後台登入</h1>
      <p style={{ marginTop: 8, opacity: 0.75 }}>
        你必須先登入（有 session），才能在 customers / orders / payments 寫入 owner 欄位。
      </p>

      <div
        style={{
          marginTop: 14,
          padding: 12,
          borderRadius: 12,
          background: "#fff",
          border: "1px solid #E5E7EB",
        }}
      >
        <div style={{ marginBottom: 10, fontWeight: 800 }}>
          目前狀態：{authedEmail ? `✅ 已登入：${authedEmail}` : "❌ 尚未登入"}
        </div>

        <div style={{ display: "grid", gap: 10 }}>
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
            style={{ padding: 12, borderRadius: 10, border: "1px solid #D1D5DB" }}
          />
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password（至少 6 碼）"
            type="password"
            style={{ padding: 12, borderRadius: 10, border: "1px solid #D1D5DB" }}
          />

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button
              onClick={signIn}
              style={{
                padding: "12px 16px",
                borderRadius: 10,
                border: "1px solid #111",
                background: "#111",
                color: "#fff",
                fontWeight: 800,
              }}
            >
              登入
            </button>

            <button
              onClick={signUp}
              style={{
                padding: "12px 16px",
                borderRadius: 10,
                border: "1px solid #111",
                background: "#fff",
                color: "#111",
                fontWeight: 800,
              }}
            >
              註冊
            </button>

            <button
              onClick={signOut}
              style={{
                padding: "12px 16px",
                borderRadius: 10,
                border: "1px solid #D1D5DB",
                background: "#F3F4F6",
                color: "#111",
                fontWeight: 800,
              }}
            >
              登出
            </button>
          </div>

          {status ? <div style={{ marginTop: 8, color: "#B91C1C" }}>{status}</div> : null}
        </div>
      </div>

      <div style={{ marginTop: 14, opacity: 0.7, fontSize: 12, lineHeight: 1.6 }}>
        ＊Supabase 後台請先開啟 Email/Password 登入：
        Authentication → Providers → Email → Enable
      </div>
    </div>
  );
}