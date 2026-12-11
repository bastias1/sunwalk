import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let cachedAdmin: { url: string; key: string; client: SupabaseClient } | null = null;

/**
 * Create a Supabase client with service role key (admin privileges)
 * This bypasses Row Level Security and should only be used in secure server contexts
 * like API routes and webhooks.
 */
export function createServiceRoleClient(): SupabaseClient {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    if (cachedAdmin && cachedAdmin.url === url && cachedAdmin.key === key) {
        return cachedAdmin.client;
    }
    const client = createClient(url, key, {
        auth: {
            autoRefreshToken: false,
            persistSession: false
        }
    });
    cachedAdmin = { url, key, client };
    return client;
}
