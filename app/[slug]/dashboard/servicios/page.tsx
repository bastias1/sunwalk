import { ServicesManager } from "@/components/dashboard/services/services-manager";
import { requireStaff } from "@/lib/staff-context";
import { createClient } from "@/utils/supabase/server";
import type { Service } from "@/lib/services/service-service";

export default async function ServicesPage({ params }: { params: Promise<{ slug: string }> }) {
    const ctx = await requireStaff((await params).slug);
    const idBarberia = ctx.barberia.id_barberia;
    const supabase = await createClient();

    const [{ data: allServices }, { data: barberLinks }] = await Promise.all([
        supabase
            .from("servicio")
            .select("id:id_servicio, nombre, descripcion, precio, duracion:duracion_min, activo")
            .eq("id_barberia", idBarberia)
            .order("id_servicio", { ascending: true }),
        supabase
            .from("profesional_servicio")
            .select("id_servicio")
            .eq("id_barberia", idBarberia)
            .eq("id_profesional", ctx.userId),
    ]);

    return (
        <div className="space-y-6">
            <div>
                <h2 className="text-3xl font-bold tracking-tight">Servicios</h2>
                <p className="text-muted-foreground">
                    {ctx.isAdmin
                        ? "Gestiona los servicios disponibles y selecciona los que ofreces."
                        : "Selecciona los servicios que ofreces."}
                </p>
            </div>

            <ServicesManager
                barberId={ctx.userId}
                canManageCatalog={ctx.isAdmin}
                isProfesional={ctx.isProfesional}
                initialServices={(allServices as Service[]) ?? []}
                initialBarberServiceIds={(barberLinks ?? []).map((l) => l.id_servicio)}
            />
        </div>
    );
}
