'use server'

import { after } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { revalidatePath } from "next/cache";
import { notificarCambioReserva, notificarEstadoPedido, notificarResenaPedido, notificarResenaReserva } from "@/lib/notifications";

function enSegundoPlano(tarea: () => Promise<unknown>, etiqueta: string) {
    const ejecutar = () => tarea().catch((e) => console.error(`[notificaciones] ${etiqueta}:`, e));
    try {
        after(ejecutar);
    } catch {
        void ejecutar();
    }
}

const ESTADOS_RESERVA = ["pendiente", "confirmada", "completada", "cancelada", "no_asistio"];
const ESTADOS_PEDIDO = ["pendiente", "confirmado", "preparando", "listo_retiro", "enviado", "entregado", "cancelado"];

export async function updateBookingStatus(id: number, status: string, motivo?: string): Promise<{ error?: string }> {
    if (!ESTADOS_RESERVA.includes(status)) {
        return { error: "Estado de reserva inválido" };
    }

    const supabase = await createClient();

    // RLS: solo el personal de la barbería (un profesional, solo sus citas). Los triggers ponen las reglas:
    // cancelar antes de que empiece, asistencia desde que empieza y corregirla hasta 3 días después
    const cambios = status === "cancelada"
        ? { estado: status, motivo_cancelacion: motivo?.trim().slice(0, 300) || null }
        : { estado: status };
    let consulta = supabase.from("reserva").update(cambios).eq("id_reserva", id);
    // Ya cancelada: no se repite ni el cambio ni el correo al cliente
    if (status === "cancelada") consulta = consulta.neq("estado", "cancelada");
    const { data, error } = await consulta.select("id_reserva").maybeSingle();

    if (!error && !data && status === "cancelada") return {};

    if (error || !data) {
        console.error("Error updating booking status:", error);
        // Mensajes de los triggers (plazos), pensados para mostrarse tal cual
        return { error: error?.code === "23514" ? error.message : "No se pudo actualizar la cita" };
    }

    // Al completar la cita se invita al cliente a dejar su reseña (se omite si ya la dejó, aunque esté archivada)
    if (status === "completada") {
        enSegundoPlano(() => notificarResenaReserva(id), "reseña de reserva");
    }

    // Si el personal cancela, el cliente se entera (cancelar por el link ya lo avisa en cambiarReservaCliente)
    if (status === "cancelada") {
        enSegundoPlano(() => notificarCambioReserva(id, "cancelada"), "cancelación");
    }

    revalidatePath("/[slug]/dashboard", "layout");
    return {};
}

export async function updateOrderStatus(id: number, status: string) {
    if (!ESTADOS_PEDIDO.includes(status)) {
        throw new Error("Estado de pedido inválido");
    }

    const supabase = await createClient();

    // Verify user is authenticated
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
        throw new Error("Unauthorized");
    }

    // The RLS policy will verify if user is staff of the barbershop
    const { data, error } = await supabase
        .from("pedido")
        .update({ estado: status })
        .eq("id_pedido", id)
        .select("id_pedido, estado")
        .maybeSingle();

    if (error || !data) {
        console.error("Error updating order status:", error);
        if (!data && !error) {
            throw new Error("No tienes permisos para actualizar pedidos");
        }
        // Mensajes de los triggers (p. ej. un pedido cancelado no se reactiva)
        throw new Error(error?.code === '23514' ? error.message : "Failed to update order status");
    }

    // Al entregar el pedido se invita al cliente a calificar los productos
    if (status === "entregado") {
        enSegundoPlano(() => notificarResenaPedido(id), "reseña de pedido");
    }

    if (status === "listo_retiro" || status === "enviado") {
        enSegundoPlano(() => notificarEstadoPedido(id, status), "estado del pedido");
    }

    revalidatePath("/[slug]/dashboard/pedidos", "page");

    return { success: true, data };
}
