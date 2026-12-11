import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";

let cachedAnon: { url: string; key: string; client: SupabaseClient } | null = null;

/**
 * Cliente anon sin cookies para consultas públicas de solo lectura (compatible con
 * `unstable_cache` y sin forzar render dinámico en páginas públicas).
 */
export function createAnonClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  if (cachedAnon && cachedAnon.url === url && cachedAnon.key === key) {
    return cachedAnon.client;
  }
  const client = createSupabaseClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
  cachedAnon = { url, key, client };
  return client;
}
