"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";

const navItems = [
  { href: "/admin", label: "總覽" },
  { href: "/admin/customers", label: "客戶管理" },
  { href: "/admin/orders", label: "訂單管理" },
  { href: "/admin/payments", label: "收款 / 退款" },
  { href: "/admin/schedules", label: "行程排期" },
  { href: "/admin/settings", label: "系統設定" },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [email, setEmail] = useState<string>("");

  useEffect(() => {
    let alive = true;

    (async () => {
      const { data } = await supabase.auth.getSession();
      const session = data.session;

      // ✅ 未登入：只允許 /admin/login，其它全部踢去登入
      if (!session) {
        if (pathname !== "/admin/login") {
          router.replace("/admin/login");
        }
        return;
      }

      if (!alive) return;
      setEmail(session.user.email ?? "");
    })();

    // 監聽登入/登出，確保切換即時生效
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        setEmail("");
        if (pathname !== "/admin/login") router.replace("/admin/login");
      } else {
        setEmail(session.user.email ?? "");
      }
    });

    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [router, pathname]);

  // ✅ 在登入頁就不顯示側欄
  if (pathname === "/admin/login") {
    return <>{children}</>;
  }

  return (
    <div style={{ display: "flex", minHeight: "100vh", background: "#f6f7fb" }}>
      <aside
        style={{
          width: 240,
          background: "#0b0f19",
          color: "white",
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div style={{ fontSize: 28, fontWeight: 900, letterSpacing: 0.5 }}>MRK 後台</div>

        <div style={{ marginTop: 6, display: "grid", gap: 6 }}>
          {navItems.map((it) => {
            const active = pathname === it.href;
            return (
              <Link
                key={it.href}
                href={it.href}
                style={{
                  display: "block",
                  padding: "10px 12px",
                  borderRadius: 12,
                  textDecoration: "none",
                  color: "white",
                  background: active ? "rgba(255,255,255,0.12)" : "transparent",
                  fontWeight: 900,
                }}
              >
                {it.label}
              </Link>
            );
          })}
        </div>

        <div style={{ flex: 1 }} />

        <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 10, wordBreak: "break-all" }}>
          {email ? `已登入：${email}` : "未登入"}
        </div>

        <button
          onClick={async () => {
            await supabase.auth.signOut();
            router.replace("/admin/login");
          }}
          style={{
            width: "100%",
            padding: "10px 12px",
            borderRadius: 12,
            border: "1px solid rgba(255,255,255,0.2)",
            background: "white",
            fontWeight: 900,
            cursor: "pointer",
          }}
        >
          登出
        </button>
      </aside>

      <main style={{ flex: 1, padding: 18 }}>{children}</main>
    </div>
  );
}