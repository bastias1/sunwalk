import { notFound } from "next/navigation";
import { getBarberiaCached } from "@/lib/barberia-server";
import { getProductosPublicosCached } from "@/lib/cache-publico";
import { StoreClient } from "./store-client";

export default async function StorePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const [{ slug }, { q }] = await Promise.all([params, searchParams]);
  const barberia = await getBarberiaCached(slug);
  if (!barberia) notFound();

  // Catálogo activo cacheado; el filtro por texto corre en memoria sobre el catálogo de la barbería
  const allProducts = await getProductosPublicosCached(barberia.id_barberia);
  const query = q?.trim().toLowerCase();
  const products = query
    ? allProducts.filter((p) => p.nombre.toLowerCase().includes(query))
    : allProducts;

  return <StoreClient products={products} />;
}
