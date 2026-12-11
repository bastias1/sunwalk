import type { SupabaseClient } from "@supabase/supabase-js";
import { notificarCambioReserva } from "./notifications";
import { cancelar, ultimaSuscripcion, type OpcionesSuscripcion } from "./suscripcion";
import { CACHE_TAGS, invalidarTags } from "./cache-publico";
import type { ResultadoAccion } from "./utils";

const NO_PROPIETARIO = "Solo el propietario puede eliminar la barbería";
const PENDIENTES = "Tienes pedidos pagados sin entregar. Entrégalos o cancélalos antes de eliminar la barbería.";
const FALLO = "No se pudo eliminar la barbería";

/**
 * Borrado lógico de una barbería (RPC eliminar_barberia). `admin` es service role: quien llama ya
 * autenticó a `idUsuario`. Primero se corta el cobro automático (si falla, no se toca nada); la
 * suscripción, el vínculo de Mercado Pago y el resto cambian juntos en la RPC, o nada.
 */
export async function eliminarBarberiaDe(
  admin: SupabaseClient,
  { idBarberia, idUsuario }: { idBarberia: string; idUsuario: string },
  opts?: OpcionesSuscripcion,
): Promise<ResultadoAccion> {
  const { data: barberia } = await admin.from("barberia").select("slug, id_propietario, eliminada_at").eq("id_barberia", idBarberia).maybeSingle();
  if (!barberia || barberia.id_propietario !== idUsuario || barberia.eliminada_at) return { success: false, error: NO_PROPIETARIO };

  // La RPC lo vuelve a comprobar; aquí para no cancelar el cobro de una barbería que no se podrá eliminar
  const [{ count, error: errorPedidos }, conCobro] = await Promise.all([
    admin
      .from("pedido")
      .select("id_pedido", { count: "exact", head: true })
      .eq("id_barberia", idBarberia)
      .eq("estado_pago", "pagado")
      .not("estado", "in", "(entregado,cancelado)"),
    ultimaSuscripcion(admin, idBarberia, { conCobro: true }),
  ]);
  if (errorPedidos) return { success: false, error: FALLO };
  if (count) return { success: false, error: PENDIENTES };

  if (conCobro?.id_suscripcion_externa) {
    // Corta solo la renovación: si lo que sigue falla, la barbería conserva su vigencia
    const corte = await cancelar(admin, idBarberia, opts);
    if (!corte.ok) return { success: false, error: corte.error };
  }

  const { data: citas, error } = await admin.rpc("eliminar_barberia", { p_barberia: idBarberia, p_usuario: idUsuario });
  if (error) {
    console.error("[eliminar barbería]", error);
    return { success: false, error: error.message === "PEDIDOS_PENDIENTES" ? PENDIENTES : FALLO };
  }

  invalidarTags(
    CACHE_TAGS.barberiasLista,
    CACHE_TAGS.barberia(barberia.slug),
    CACHE_TAGS.barberiaHome(idBarberia),
    CACHE_TAGS.barberiaModulos(idBarberia),
    CACHE_TAGS.barberiaPagos(idBarberia),
    CACHE_TAGS.barberiaProductos(idBarberia),
  );

  // Enviar avisos en lotes acotados de 5 en paralelo para evitar timeouts con muchas citas
  const ids = (citas ?? []) as number[];
  for (let i = 0; i < ids.length; i += 5) {
    await Promise.allSettled(
      ids.slice(i, i + 5).map((id) =>
        notificarCambioReserva(id, "cancelada").catch((e) => console.error("[eliminar barbería] aviso de cita:", e))
      )
    );
  }
  return { success: true };
}
