import { revalidateTag, unstable_cache } from "next/cache";
import { createAnonClient } from "../utils/supabase/anon";
import {
  getBarberiaBySlug,
  getProfesionalesDeSucursal,
  getSucursalBySlug,
  getSucursales,
  isSlugValido,
  type Barberia,
  type Sucursal,
} from "./barberia";
import { getHorarioResumen, type TramoHorario } from "./barberia-publica";
import { getPlanes, type Plan } from "./planes";
import type { Product } from "./services/product-service";
import type { Barbero } from "./services/barber-service";
import type { PublicReview } from "../components/reviews/review-card";

/** Etiquetas de caché para invalidación dirigida por barbería / catálogo. */
export const CACHE_TAGS = {
  planes: "planes",
  barberiasLista: "barberias-lista",
  barberia: (slug: string) => `barberia:${slug}`,
  barberiaHome: (idBarberia: string) => `barberia-home:${idBarberia}`,
  barberiaModulos: (idBarberia: string) => `barberia-modulos:${idBarberia}`,
  barberiaPagos: (idBarberia: string) => `barberia-pagos:${idBarberia}`,
  barberiaProductos: (idBarberia: string) => `barberia-productos:${idBarberia}`,
  barberiaReviews: (idBarberia: string) => `barberia-reviews:${idBarberia}`,
} as const;

/**
 * Invalida inmediatamente una o más etiquetas de caché.
 * En entornos sin contexto de Next.js (ej. tests Vitest) es un no-op seguro.
 */
export function invalidarTags(...tags: string[]) {
  for (const tag of tags) {
    try {
      revalidateTag(tag, { expire: 0 });
    } catch {
      // Fuera del runtime de Next.js (Vitest / scripts)
    }
  }
}

/** Catálogo público de planes activos (landing, /registro). */
export function getPlanesPublicosCached(): Promise<Plan[]> {
  return unstable_cache(
    async () => getPlanes(createAnonClient()),
    ["planes-publicos"],
    { revalidate: 3600, tags: [CACHE_TAGS.planes] }
  )();
}

export interface BarberiaDirectorioItem {
  slug: string;
  nombre: string;
  eslogan: string | null;
  logo_url: string | null;
  sucursal: { comuna: string; region: string | null; activa: boolean }[];
}

/** Directorio público de barberías activas para /barberias (HU-19). */
export function getBarberiasDirectorioCached(): Promise<BarberiaDirectorioItem[]> {
  return unstable_cache(
    async () => {
      const supabase = createAnonClient();
      const { data, error } = await supabase
        .from("barberia")
        .select("slug, nombre, eslogan, logo_url, sucursal (comuna, region, activa)")
        .eq("activa", true)
        .order("nombre");
      if (error) {
        console.error("Error fetching barberías:", error);
        return [];
      }
      return ((data ?? []) as BarberiaDirectorioItem[]).map((b) => ({
        ...b,
        sucursal: b.sucursal.filter((s) => s.activa),
      }));
    },
    ["barberias-directorio"],
    { revalidate: 120, tags: [CACHE_TAGS.barberiasLista] }
  )();
}

/** Barbería activa por slug (cacheada entre requests). */
export function getBarberiaPublicaCached(slug: string): Promise<Barberia | null> {
  if (!isSlugValido(slug)) return Promise.resolve(null);
  return unstable_cache(
    async () => getBarberiaBySlug(createAnonClient(), slug),
    ["barberia-slug", slug],
    { revalidate: 300, tags: [CACHE_TAGS.barberia(slug), CACHE_TAGS.barberiasLista] }
  )();
}

/** Módulos vigentes según la suscripción (RPC modulos_barberia). */
export function getModulosPublicosCached(idBarberia: string): Promise<string[]> {
  return unstable_cache(
    async () => {
      const { data, error } = await createAnonClient().rpc("modulos_barberia", { p_barberia: idBarberia });
      if (error) {
        console.error("Error fetching módulos:", error);
        return [];
      }
      return (data as string[]) ?? [];
    },
    ["barberia-modulos", idBarberia],
    { revalidate: 300, tags: [CACHE_TAGS.barberiaModulos(idBarberia)] }
  )();
}

/** ¿La barbería tiene Mercado Pago conectado? (RPC barberia_acepta_pagos). */
export function getAceptaPagosPublicoCached(idBarberia: string): Promise<boolean> {
  return unstable_cache(
    async () => {
      const { data, error } = await createAnonClient().rpc("barberia_acepta_pagos", { p_barberia: idBarberia });
      if (error) console.error("Error fetching estado de pagos:", error);
      return data === true;
    },
    ["barberia-pagos", idBarberia],
    { revalidate: 300, tags: [CACHE_TAGS.barberiaPagos(idBarberia)] }
  )();
}

export interface HomeData {
  sucursales: Sucursal[];
  horario: TramoHorario[];
  productos: Array<{ id_producto: number; nombre: string; precio: number; imagen_url: string | null }>;
  servicios: Array<{ id_servicio: number; nombre: string; descripcion: string | null; precio: number; duracion_min: number }>;
  barberos: Array<{ id_profesional: string; nombre_visible: string; profile_image: string | null; especialidad: string | null }>;
  resumen: { promedio: number | null; total: number } | null;
  reviews: PublicReview[];
}

interface ResenaPublicaRow {
  id_resena: number;
  comentario: string | null;
  calificacion: number;
  created_at: string;
  autor: string;
  profesional: string | null;
  servicio: string | null;
  producto: string | null;
}

/** Datos públicos completos de la portada de una barbería (en un solo lote cacheado). */
export function getHomeDataCached(idBarberia: string, incluirProductos: boolean): Promise<HomeData> {
  return unstable_cache(
    async () => {
      const supabase = createAnonClient();
      const [sucursales, horario, productosRes, serviciosRes, equipoRes, resumenRes, reviewsRes] = await Promise.all([
        getSucursales(supabase, idBarberia),
        getHorarioResumen(supabase, idBarberia),
        incluirProductos
          ? supabase
              .from("producto")
              .select("id_producto, nombre, precio, imagen_url")
              .eq("id_barberia", idBarberia)
              .eq("activo", true)
              .order("created_at", { ascending: false })
              .limit(4)
          : Promise.resolve({ data: [] as HomeData["productos"] }),
        supabase
          .from("servicio")
          .select("id_servicio, nombre, descripcion, precio, duracion_min")
          .eq("id_barberia", idBarberia)
          .eq("activo", true)
          .order("id_servicio"),
        supabase.rpc("profesionales_publicos", { p_barberia: idBarberia }),
        supabase.rpc("resumen_resenas", { p_barberia: idBarberia }).maybeSingle<{ promedio: number | null; total: number }>(),
        supabase.rpc("resenas_publicas", { p_barberia: idBarberia, p_limite: 20 }),
      ]);

      const reviews = ((reviewsRes.data || []) as ResenaPublicaRow[])
        .filter((r) => r.comentario)
        .slice(0, 10)
        .map((r) => ({
          id: r.id_resena,
          comentario: r.comentario,
          calificacion: r.calificacion,
          created_at: r.created_at,
          autor: r.autor,
          profesional: r.profesional,
          servicio: r.servicio,
          producto: r.producto,
        }));

      return {
        sucursales,
        horario,
        productos: (productosRes.data ?? []) as HomeData["productos"],
        servicios: (serviciosRes.data ?? []) as HomeData["servicios"],
        barberos: (equipoRes.data ?? []) as HomeData["barberos"],
        resumen: resumenRes.data ?? null,
        reviews,
      };
    },
    ["barberia-home", idBarberia, incluirProductos ? "1" : "0"],
    {
      revalidate: 120,
      tags: [
        CACHE_TAGS.barberiaHome(idBarberia),
        CACHE_TAGS.barberiaReviews(idBarberia),
        ...(incluirProductos ? [CACHE_TAGS.barberiaProductos(idBarberia)] : []),
      ],
    }
  )();
}

export interface SucursalPageData {
  sucursal: Sucursal;
  horario: TramoHorario[];
  barberos: Array<{ id_profesional: string; nombre_visible: string; profile_image: string | null; especialidad: string | null }>;
  otras: Sucursal[];
}

/** Datos públicos de la página de una sucursal específica (/[slug]/[sucursal]). */
export function getSucursalPageDataCached(idBarberia: string, sucursalSlug: string): Promise<SucursalPageData | null> {
  if (!isSlugValido(sucursalSlug)) return Promise.resolve(null);
  return unstable_cache(
    async () => {
      const supabase = createAnonClient();
      const sucursal = await getSucursalBySlug(supabase, idBarberia, sucursalSlug);
      if (!sucursal) return null;

      const [horario, asignados, { data: profesionales }, sucursales] = await Promise.all([
        getHorarioResumen(supabase, idBarberia, sucursal.id_sucursal),
        getProfesionalesDeSucursal(supabase, idBarberia, sucursal.id_sucursal),
        supabase.rpc("profesionales_publicos", { p_barberia: idBarberia }),
        getSucursales(supabase, idBarberia),
      ]);

      const asignadosSet = new Set(asignados);
      type Prof = { id_profesional: string; nombre_visible: string; profile_image: string | null; especialidad: string | null };
      const barberos = ((profesionales ?? []) as Prof[]).filter((p) => asignadosSet.has(p.id_profesional));
      const otras = sucursales.filter((s) => s.id_sucursal !== sucursal.id_sucursal);
      return { sucursal, horario, barberos, otras };
    },
    ["barberia-sucursal", idBarberia, sucursalSlug],
    { revalidate: 120, tags: [CACHE_TAGS.barberiaHome(idBarberia)] }
  )();
}

const PRODUCT_COLUMNS = "id:id_producto, nombre, descripcion, precio, imagen_url, categoria, stock, stock_minimo, created_at, tag, activo";

/** Productos activos de una barbería (para /tienda y /cart). */
export function getProductosPublicosCached(idBarberia: string, limit?: number): Promise<Product[]> {
  return unstable_cache(
    async () => {
      const supabase = createAnonClient();
      let q = supabase
        .from("producto")
        .select(PRODUCT_COLUMNS)
        .eq("id_barberia", idBarberia)
        .eq("activo", true)
        .order("created_at", { ascending: false });
      if (limit) q = q.limit(limit);
      const { data, error } = await q;
      if (error) {
        console.error("Error fetching active products:", error);
        return [];
      }
      return (data as Product[]) || [];
    },
    ["barberia-productos", idBarberia, String(limit ?? "all")],
    { revalidate: 60, tags: [CACHE_TAGS.barberiaProductos(idBarberia)] }
  )();
}

/** Detalle de un producto activo (sin consultar reseñas si no se necesitan). */
export function getProductoPublicoByIdCached(idBarberia: string, id: number): Promise<Product | null> {
  return unstable_cache(
    async () => {
      const supabase = createAnonClient();
      const { data, error } = await supabase
        .from("producto")
        .select(PRODUCT_COLUMNS)
        .eq("id_barberia", idBarberia)
        .eq("id_producto", id)
        .eq("activo", true)
        .maybeSingle();
      if (error) {
        console.error(`Error fetching product ${id}:`, error);
        return null;
      }
      return (data as Product | null) ?? null;
    },
    ["barberia-producto", idBarberia, String(id)],
    { revalidate: 60, tags: [CACHE_TAGS.barberiaProductos(idBarberia)] }
  )();
}

/** Reseñas públicas de una barbería (usado por GET /api/reviews). */
export function getResenasPublicasCached(idBarberia: string, limit: number): Promise<PublicReview[]> {
  return unstable_cache(
    async () => {
      const { data, error } = await createAnonClient().rpc("resenas_publicas", {
        p_barberia: idBarberia,
        p_limite: limit,
      });
      if (error) {
        console.error("Error fetching reviews:", error);
        return [];
      }
      return ((data || []) as ResenaPublicaRow[]).map((r) => ({
        id: r.id_resena,
        comentario: r.comentario,
        calificacion: r.calificacion,
        created_at: r.created_at,
        autor: r.autor,
        profesional: r.profesional,
        servicio: r.servicio,
        producto: r.producto,
      }));
    },
    ["barberia-reviews", idBarberia, String(limit)],
    { revalidate: 300, tags: [CACHE_TAGS.barberiaReviews(idBarberia)] }
  )();
}

/** Datos iniciales de /agendar (sucursales + barberos si ya hay una sucursal determinable). */
export function getAgendarInicialCached(
  idBarberia: string,
  sucursalSlug?: string
): Promise<{ sucursales: Sucursal[]; initialSucursalId: number | null; initialBarbers: Barbero[] | null }> {
  return unstable_cache(
    async () => {
      const supabase = createAnonClient();
      const sucursales = await getSucursales(supabase, idBarberia);
      let elegida: Sucursal | undefined;
      if (sucursales.length === 1) {
        elegida = sucursales[0];
      } else if (sucursalSlug) {
        elegida = sucursales.find((s) => s.slug === sucursalSlug);
      }

      if (!elegida) {
        return { sucursales, initialSucursalId: null, initialBarbers: null };
      }

      const [{ data: profesionales }, asignados] = await Promise.all([
        supabase.rpc("profesionales_publicos", { p_barberia: idBarberia }),
        getProfesionalesDeSucursal(supabase, idBarberia, elegida.id_sucursal),
      ]);

      type Row = { id_profesional: string; nombre_visible: string; especialidad: string | null; profile_image: string | null };
      const asignadosSet = new Set(asignados);
      const initialBarbers: Barbero[] = ((profesionales ?? []) as Row[])
        .filter((row) => asignadosSet.has(row.id_profesional))
        .map((row) => ({
          id: row.id_profesional,
          nombre: row.nombre_visible,
          especialidad: row.especialidad,
          profile_image: row.profile_image,
        }));

      return { sucursales, initialSucursalId: elegida.id_sucursal, initialBarbers };
    },
    ["barberia-agendar-init", idBarberia, sucursalSlug ?? ""],
    { revalidate: 120, tags: [CACHE_TAGS.barberiaHome(idBarberia)] }
  )();
}
