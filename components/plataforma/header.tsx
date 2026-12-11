"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ModeToggle } from "@/components/mode-toggle";
import { Marca } from "./marca";
import type { EnlaceNav } from "./menu-movil";
import { MenuCuenta, useSesion } from "./menu-cuenta";

const MenuMovil = dynamic(() => import("./menu-movil").then((m) => m.MenuMovil), { ssr: false });

const ENLACES_LANDING: EnlaceNav[] = [
  { href: "/#producto", label: "Producto" },
  { href: "/#como-funciona", label: "Cómo funciona" },
  { href: "/#planes", label: "Planes" },
  { href: "/barberias", label: "Buscar barberías" },
];

/**
 * Cabecera de la plataforma. En teléfono: marca + menú; desde md: enlaces en línea.
 * Lee la sesión en el navegador: con sesión muestra el avatar con menú de cuenta en todas las páginas.
 * Páginas sin enlaces (login, registro) pasan `simple`.
 */
export function HeaderPlataforma({ simple = false }: { simple?: boolean }) {
  const sesion = useSesion();
  return (
    <header className="sticky top-0 z-50 border-b border-border bg-background/85 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Marca />
        {!simple && (
          <nav aria-label="Principal" className="hidden items-center gap-1 text-sm font-medium md:flex">
            {ENLACES_LANDING.map((e) => (
              <Link key={e.href} href={e.href} className="rounded-md px-3 py-3 text-muted-foreground transition-colors hover:text-foreground">{e.label}</Link>
            ))}
          </nav>
        )}
        <div className="flex items-center gap-2">
          <ModeToggle />
          {simple ? (
            <>
              <Button asChild variant="outline" className="h-11">
                <Link href="/">Volver</Link>
              </Button>
              <MenuCuenta sesion={sesion} soloConSesion />
            </>
          ) : (
            <>
              <MenuCuenta sesion={sesion} />
              <Button asChild className="hidden h-11 md:inline-flex">
                <Link href="/registro">Prueba gratis</Link>
              </Button>
              <MenuMovil enlaces={ENLACES_LANDING} miPanel={sesion.destino} />
            </>
          )}
        </div>
      </div>
    </header>
  );
}
