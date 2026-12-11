import { NextResponse } from "next/server";
import { getBarberiaPublicaCached, getResenasPublicasCached } from "@/lib/cache-publico";

/**
 * Reseñas públicas de la barbería. Las reseñas nuevas solo se crean desde el
 * link firmado que recibe el cliente por correo (ver /api/reviews/link).
 */
export async function GET(request: Request) {
    try {
        const searchParams = new URL(request.url).searchParams;
        const limit = Math.min(Math.max(Number(searchParams.get("limit")) || 10, 1), 200);
        const barberia = await getBarberiaPublicaCached(searchParams.get("barberia") ?? "");

        if (!barberia) {
            return NextResponse.json({ error: "Barbería no encontrada" }, { status: 404 });
        }

        const reviews = await getResenasPublicasCached(barberia.id_barberia, limit);

        return NextResponse.json(
            { reviews },
            {
                headers: {
                    "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
                },
            }
        );
    } catch (error) {
        console.error("Error in GET /api/reviews:", error);
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
    }
}
