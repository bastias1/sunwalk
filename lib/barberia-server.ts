import { cache } from "react";
import {
  getAceptaPagosPublicoCached,
  getBarberiaPublicaCached,
  getModulosPublicosCached,
} from "./cache-publico";
import { isSlugValido } from "./barberia";

/**
 * Barbería de la URL, cacheada por request (React.cache) y entre requests (unstable_cache)
 * sin leer cookies, para que el layout de /[slug] y sus páginas no repitan consultas ni
 * fuercen render dinámico innecesario. Solo para Server Components.
 */
export const getBarberiaCached = cache(async (slug: string) => {
  // Rutas como /favicon.png nunca son una barbería: se evita la consulta
  if (!isSlugValido(slug)) return null;
  return getBarberiaPublicaCached(slug);
});

/** ¿La barbería tiene Mercado Pago conectado? Sin él la tienda es solo catálogo (RPC barberia_acepta_pagos). */
export const getAceptaPagosCached = cache(async (idBarberia: string): Promise<boolean> => {
  return getAceptaPagosPublicoCached(idBarberia);
});

/** Módulos vigentes según la suscripción (RPC modulos_barberia): agenda, ecommerce, bi. */
export const getModulosCached = cache(async (idBarberia: string): Promise<string[]> => {
  return getModulosPublicosCached(idBarberia);
});
