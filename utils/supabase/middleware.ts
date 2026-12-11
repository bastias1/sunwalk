import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { opcionesCookie, RECORDAR_COOKIE, sesionPersistente } from '@/lib/sesion'

// Rutas sin sesión de usuario (webhooks, crons, lectura pública) que no necesitan refrescar auth
function esRutaSinSesion(pathname: string, method: string): boolean {
  if (pathname.startsWith('/api/webhooks/')) return true
  if (
    pathname === '/api/recordatorios' ||
    pathname === '/api/google-calendar/sincronizar' ||
    pathname === '/api/suscripciones/avisos'
  ) {
    return true
  }
  if (pathname === '/api/reviews' && method === 'GET') return true
  return false
}

function tieneCookieAuth(request: NextRequest): boolean {
  return request.cookies
    .getAll()
    .some((c) => c.name.startsWith('sb-') && c.name.includes('-auth-token'))
}

export async function updateSession(request: NextRequest) {
  const { pathname, search } = request.nextUrl

  if (esRutaSinSesion(pathname, request.method)) {
    return NextResponse.next({ request })
  }

  const dashboard = pathname.match(/^\/([^/]+)\/dashboard(\/|$)/)
  const esProtegida = Boolean(dashboard || /^\/admin(\/|$)/.test(pathname))

  // Sin cookie de sesión de Supabase: evitar instanciar el cliente y llamar a Auth en cada visita pública
  if (!tieneCookieAuth(request)) {
    if (esProtegida) {
      const login = request.nextUrl.clone()
      login.pathname = '/login'
      login.search = new URLSearchParams({
        ...(dashboard ? { barberia: dashboard[1] } : {}),
        next: pathname + search,
      }).toString()
      return NextResponse.redirect(login)
    }
    return NextResponse.next({ request })
  }

  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          // Respeta "Mantener sesión iniciada": el refresco del token no vuelve a fijar 400 días
          const persistente = sesionPersistente(request.cookies.get(RECORDAR_COOKIE)?.value)
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, opcionesCookie(options, persistente))
          )
        },
      },
    }
  )

  // refreshing the auth token
  const { data: { user } } = await supabase.auth.getUser()

  // Sin sesión en un dashboard o en /admin: al login conservando la página pedida
  // (las páginas solo conocen el slug, no la ruta completa)
  if (!user && esProtegida) {
    const login = request.nextUrl.clone()
    login.pathname = '/login'
    login.search = new URLSearchParams({ ...(dashboard ? { barberia: dashboard[1] } : {}), next: pathname + search }).toString()
    return NextResponse.redirect(login)
  }

  return supabaseResponse
}