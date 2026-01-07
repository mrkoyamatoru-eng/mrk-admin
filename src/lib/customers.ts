import { supabase } from "./supabase";

export type Customer = {
  id: string;
  name: string;
  phone?: string;
  wechat?: string;
  line?: string;
  source?: string;
  hotelName?: string;
  note?: string;
  createdAt?: string;
  updatedAt?: string;
};

function rowToCustomer(r: any): Customer {
  return {
    id: r.id,
    name: r.name,
    phone: r.phone ?? undefined,
    wechat: r.wechat ?? undefined,
    line: r.line ?? undefined,
    source: r.source ?? undefined,
    hotelName: r.hotel_name ?? undefined,
    note: r.note ?? undefined,
    createdAt: r.created_at ?? undefined,
    updatedAt: r.updated_at ?? undefined,
  };
}

async function requireUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  if (!data.user) throw new Error("Auth session missing! 請先到 /admin/login 登入");
  return data.user.id;
}

export async function listCustomers(): Promise<Customer[]> {
  const { data, error } = await supabase
    .from("customers")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map(rowToCustomer);
}

export async function createCustomer(input: {
  name: string;
  phone?: string;
  wechat?: string;
  line?: string;
  source?: string;
  hotelName?: string;
  note?: string;
}): Promise<Customer> {
  const owner = await requireUserId();

  // ✅ 不要傳 created_at / updated_at，讓 DB default now() 自己處理
  const payload: any = {
    owner,
    name: input.name,
    phone: input.phone ?? null,
    wechat: input.wechat ?? null,
    line: input.line ?? null,
    source: input.source ?? null,
    hotel_name: input.hotelName ?? null,
    note: input.note ?? null,
  };

  const { data, error } = await supabase.from("customers").insert(payload).select("*").single();
  if (error) throw error;
  return rowToCustomer(data);
}

export async function updateCustomer(id: string, input: Partial<Omit<Customer, "id">>) {
  const owner = await requireUserId();

  const patch: any = {
    owner, // 確保符合 RLS
  };
  if (input.name !== undefined) patch.name = input.name;
  if (input.phone !== undefined) patch.phone = input.phone ?? null;
  if (input.wechat !== undefined) patch.wechat = input.wechat ?? null;
  if (input.line !== undefined) patch.line = input.line ?? null;
  if (input.source !== undefined) patch.source = input.source ?? null;
  if (input.hotelName !== undefined) patch.hotel_name = input.hotelName ?? null;
  if (input.note !== undefined) patch.note = input.note ?? null;

  const { data, error } = await supabase.from("customers").update(patch).eq("id", id).select("*").single();
  if (error) throw error;
  return rowToCustomer(data);
}

export async function deleteCustomer(id: string) {
  await requireUserId();
  const { error } = await supabase.from("customers").delete().eq("id", id);
  if (error) throw error;
}