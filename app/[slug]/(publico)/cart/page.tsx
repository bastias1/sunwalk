import { notFound } from "next/navigation";
import { getBarberiaCached } from "@/lib/barberia-server";
import { getProductosPublicosCached } from "@/lib/cache-publico";
import { CartClient } from "./cart-client";

export default async function CartPage({ params }: { params: Promise<{ slug: string }> }) {
    const barberia = await getBarberiaCached((await params).slug);
    if (!barberia) notFound();

    // Fetch up to 12 active products for the upsell carousel (cached)
    const products = await getProductosPublicosCached(barberia.id_barberia, 12);

    return <CartClient products={products} />;
}
