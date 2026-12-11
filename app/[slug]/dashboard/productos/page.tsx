import { ProductsManager } from "@/components/dashboard/products/products-manager";
import { requireStaff } from "@/lib/staff-context";
import { getAceptaPagosCached, getModulosCached } from "@/lib/barberia-server";
import { ModuloFueraDelPlan } from "@/components/modulo-no-disponible";
import { AvisoSinMercadoPago } from "@/components/dashboard/mercadopago-conexion";
import { tieneModulo } from "@/lib/modulos";
import { createClient } from "@/utils/supabase/server";
import type { Product } from "@/lib/services/product-service";

export default async function ProductsPage({ params }: { params: Promise<{ slug: string }> }) {
    // La gestión de la tienda es solo para administradores
    const ctx = await requireStaff((await params).slug, { admin: true });
    const idBarberia = ctx.barberia.id_barberia;
    const supabase = await createClient();

    const [modulos, aceptaPagos, { data: initialProducts }] = await Promise.all([
        getModulosCached(idBarberia),
        getAceptaPagosCached(idBarberia),
        supabase
            .from("producto")
            .select("id:id_producto, nombre, descripcion, precio, imagen_url, categoria, stock, stock_minimo, created_at, tag, activo")
            .eq("id_barberia", idBarberia)
            .order("created_at", { ascending: false }),
    ]);

    if (!tieneModulo(modulos, "ecommerce")) {
        return <ModuloFueraDelPlan slug={ctx.barberia.slug} modulo="ecommerce" />;
    }

    return (
        <div className="p-6">
            <h1 className="text-3xl font-bold mb-6">Gestión de Productos</h1>
            {!aceptaPagos && (
                <div className="mb-6"><AvisoSinMercadoPago slug={ctx.barberia.slug} /></div>
            )}
            <ProductsManager initialProducts={(initialProducts as Product[]) ?? []} />
        </div>
    );
}
