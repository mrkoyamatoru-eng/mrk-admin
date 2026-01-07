"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export default function AdminHomePage() {
  const [msg, setMsg] = useState("測試中…");

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.from("customers").select("id").limit(1);
      if (error) {
        setMsg("❌ Supabase 連線失敗：" + error.message);
        return;
      }
      setMsg("✅ Supabase 連線成功！（customers 可讀取）：" + (data?.length ?? 0));
    })();
  }, []);

  return (
    <div style={{ padding: 24 }}>
      <h1 style={{ fontSize: 28, fontWeight: 900 }}>MRK 後台</h1>
      <p style={{ marginTop: 12, fontSize: 16 }}>{msg}</p>
    </div>
  );
}