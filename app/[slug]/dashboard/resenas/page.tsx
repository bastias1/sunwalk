import { ReviewsTable } from "@/components/dashboard/reviews/reviews-table";
import { Separator } from "@/components/ui/separator";
import { requireStaff } from "@/lib/staff-context";
import { getResenasPublicasCached } from "@/lib/cache-publico";

export default async function ReviewsPage({ params }: { params: Promise<{ slug: string }> }) {
    const ctx = await requireStaff((await params).slug);
    const initialReviews = await getResenasPublicasCached(ctx.barberia.id_barberia, 200);

    return (
        <div className="space-y-6">
            <div>
                <h3 className="text-lg font-medium">Gestión de Reseñas</h3>
                <p className="text-sm text-muted-foreground">
                    Visualiza y gestiona las opiniones de los clientes.
                </p>
            </div>
            <Separator />
            {/* Por RLS solo un administrador puede eliminar reseñas */}
            <ReviewsTable canDelete={ctx.isAdmin} initialReviews={initialReviews} />
        </div>
    );
}
