import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { opcionesCookie, RECORDAR_COOKIE, sesionPersistente } from "@/lib/sesion";

/**
 * Cliente Supabase de servidor con sesión por cookies, deduplicado por request con React.cache().
 */
export const createClient = cache(async () => {
  const cookieStore = await cookies();

  // Create a server's supabase client with newly configured cookie,
  // which could be used to maintain user's session
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          // Respeta "Mantener sesión iniciada" (lib/sesion.ts)
          const persistente = sesionPersistente(cookieStore.get(RECORDAR_COOKIE)?.value);
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, opcionesCookie(options, persistente))
            );
          } catch {
            // The `setAll` method was called from a Server Component.
            // This can be ignored if you have middleware refreshing
            // user sessions.
          }
        },
      },
    }
  );
});

/** Usuario autenticado cacheado por request (evita múltiples llamadas a auth.getUser() entre layout y página). */
export const getUserCached = cache(async () => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user;
});