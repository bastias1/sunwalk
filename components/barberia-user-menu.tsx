"use client"

import Link from "next/link";
import { useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LayoutDashboard, LogIn, LogOut, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { createClient } from "@/utils/supabase/client";
import { getRolApp, isStaffRol, type RolApp } from "@/lib/roles";
import { useBarberia } from "@/components/barberia-provider";
import { MuestraContext } from "@/components/vista-previa";

interface UserProfile {
    nombre: string | null;
    apellido: string | null;
    profile_image: string | null;
    rol: RolApp | null;
}

const CACHE_TTL_MS = 30_000;
const menuCache = new Map<string, { user: { email?: string } | null; profile: UserProfile | null; expiresAt: number }>();

function leerMenuCache(idBarberia: string) {
    const entry = menuCache.get(idBarberia);
    return entry && entry.expiresAt > Date.now() ? entry : null;
}

/** Login o menú de la cuenta (Mi cuenta, Dashboard si es staff, Cerrar sesión) para las páginas de una barbería. */
export function BarberiaUserMenu() {
    const { slug, id_barberia } = useBarberia();
    const pathname = usePathname();
    const router = useRouter();
    // En las páginas de ejemplo de la vista previa no se consulta la sesión
    const muestra = useContext(MuestraContext);

    const [estado, setEstado] = useState<{ user: { email?: string } | null; profile: UserProfile | null; loading: boolean }>(() => {
        if (muestra) return { user: null, profile: null, loading: false };
        const vigente = leerMenuCache(id_barberia);
        return vigente
            ? { user: vigente.user, profile: vigente.profile, loading: false }
            : { user: null, profile: null, loading: true };
    });
    const { user, profile, loading } = estado;
    const supabase = createClient();

    useEffect(() => {
        if (muestra) return;
        let activo = true;
        const vigente = leerMenuCache(id_barberia);

        async function getUser() {
            const { data: { user: u } } = await supabase.auth.getUser();
            if (!activo) return;

            let perfil: UserProfile | null = null;
            if (u) {
                const [{ data }, rol] = await Promise.all([
                    supabase
                        .from('usuario')
                        .select('nombre, apellido, profile_image')
                        .eq('id_usuario', u.id)
                        .maybeSingle(),
                    getRolApp(supabase, u.id, id_barberia),
                ]);
                if (!activo) return;
                perfil = data ? { ...data, rol } : { nombre: null, apellido: null, profile_image: null, rol };
            }
            menuCache.set(id_barberia, { user: u, profile: perfil, expiresAt: Date.now() + CACHE_TTL_MS });
            setEstado({ user: u, profile: perfil, loading: false });
        }

        if (!vigente) {
            getUser();
        }

        const { data: { subscription } } = supabase.auth.onAuthStateChange((evento) => {
            if (evento === "SIGNED_OUT") {
                menuCache.clear();
                setEstado({ user: null, profile: null, loading: false });
            } else if (evento === "SIGNED_IN" || evento === "USER_UPDATED") {
                menuCache.clear();
            }
        });
        return () => {
            activo = false;
            subscription.unsubscribe();
        };
    }, [id_barberia, muestra, supabase]);

    const handleLogout = async () => {
        menuCache.clear();
        await supabase.auth.signOut();
        router.refresh();
    };

    if (muestra) return <div className="size-11 rounded-full bg-muted" aria-hidden="true" />;
    if (loading) return <div className="size-11 animate-pulse rounded-full bg-muted" aria-hidden="true" />;

    if (!user) {
        return (
            <Button asChild variant="ghost" className="h-11 px-3">
                <Link href={`/login?barberia=${slug}&next=${encodeURIComponent(pathname)}`}>
                    <LogIn className="size-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Iniciar sesión</span>
                    <span className="sr-only sm:hidden">Iniciar sesión</span>
                </Link>
            </Button>
        );
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="size-11 rounded-full p-0" aria-label="Mi cuenta">
                    <Avatar className="size-9">
                        <AvatarImage src={profile?.profile_image || undefined} alt="" />
                        <AvatarFallback>
                            {profile?.nombre ? profile.nombre[0].toUpperCase() : <User className="size-4" aria-hidden="true" />}
                        </AvatarFallback>
                    </Avatar>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56" align="end">
                <DropdownMenuLabel className="font-normal">
                    <p className="text-sm font-medium leading-none">{profile?.nombre} {profile?.apellido}</p>
                    <p className="mt-1 break-all text-xs leading-none text-muted-foreground">{user.email}</p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild className="min-h-11">
                    <Link href="/cuenta"><User className="mr-2 size-4" aria-hidden="true" />Mi cuenta</Link>
                </DropdownMenuItem>
                {isStaffRol(profile?.rol) && (
                    <DropdownMenuItem asChild className="min-h-11">
                        <Link href={`/${slug}/dashboard`}><LayoutDashboard className="mr-2 size-4" aria-hidden="true" />Dashboard</Link>
                    </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} className="min-h-11 text-destructive focus:text-destructive">
                    <LogOut className="mr-2 size-4" aria-hidden="true" />Cerrar sesión
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
