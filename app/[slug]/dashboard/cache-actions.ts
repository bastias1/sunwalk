"use server";

import { getStaffContext } from "@/lib/staff-context";
import { CACHE_TAGS, invalidarTags } from "@/lib/cache-publico";

export type CacheScope = "barberia" | "home" | "productos" | "reviews";

/**
 * Invalida la caché pública de la barbería tras mutaciones hechas desde el cliente
 * en el dashboard (Mi Barbería, Apariencia, Sucursales, Horarios, Servicios, Productos).
 */
export async function revalidarCacheBarberia(slug: string, scopes: CacheScope[] = ["home"]): Promise<void> {
  const ctx = await getStaffContext(slug);
  if (!ctx?.isStaff) return;

  const id = ctx.barberia.id_barberia;
  const tags: string[] = [];
  for (const scope of scopes) {
    if (scope === "barberia") {
      tags.push(CACHE_TAGS.barberia(slug), CACHE_TAGS.barberiasLista, CACHE_TAGS.barberiaHome(id));
    } else if (scope === "home") {
      tags.push(CACHE_TAGS.barberiaHome(id));
    } else if (scope === "productos") {
      tags.push(CACHE_TAGS.barberiaProductos(id), CACHE_TAGS.barberiaHome(id));
    } else if (scope === "reviews") {
      tags.push(CACHE_TAGS.barberiaReviews(id), CACHE_TAGS.barberiaHome(id));
    }
  }
  invalidarTags(...tags);
}
