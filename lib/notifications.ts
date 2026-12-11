import { createServiceRoleClient } from "@/utils/supabase/service-role";
import { getBarberiaById, getBarberiaBySlug, DEFAULT_TZ, type Barberia } from "./barberia";
import { PLATAFORMA } from "./plataforma";
import { formatCLP, formatFecha, toZoned } from "./datetime";
import { emailButton, emailDetalle, emailLayout, escapeHtml, sendEmail } from "./email";
import { bookingActionUrl, getSiteUrl, reprogramarUrl, reviewUrl } from "./signed-links";
import { one } from "./utils";

/*
 * Correos transaccionales. Se leen los datos con service role porque quien
 * dispara el correo (un invitado sin sesión o un barbero) no siempre puede ver
 * el contacto del destinatario por RLS. Solo se usan en el servidor.
 */

interface Contacto {
  nombre: string;
  correo: string;
}

/** Remitente = la barbería (y las respuestas le llegan a ella). */
const enviarDeBarberia = (b: Barberia, to: string, subject: string, html: string) =>
  sendEmail({ to, subject, html, fromName: b.nombre, replyTo: b.email_contacto });

/** Remitente = la plataforma. */
const enviarDePlataforma = (to: string, subject: string, html: string) =>
  sendEmail({ to, subject, html, fromName: PLATAFORMA.nombre, replyTo: PLATAFORMA.emailContacto });

export async function cargarReserva(idReserva: number) {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("reserva")
    .select(`
      id_reserva, id_barberia, estado, fecha_hora_inicio, monto, motivo_cancelacion,
      servicio:servicio!reserva_servicio_fkey (nombre),
      sucursal:sucursal!reserva_sucursal_fkey (nombre, slug, direccion, comuna, telefono, zona_horaria),
      profesional:profesional!reserva_profesional_fkey (alias, usuario:usuario!profesional_usuario_fkey (nombre, apellido)),
      guest:guest_usuario!reserva_guest_fkey (nombre, correo),
      cliente:usuario!reserva_cliente_fkey (nombre, email)
    `)
    .eq("id_reserva", idReserva)
    .single();

  if (error || !data) {
    console.error(`[notificaciones] No se pudo cargar la reserva ${idReserva}:`, error);
    return null;
  }

  const guest = one<{ nombre: string; correo: string }>(data.guest);
  const cliente = one<{ nombre: string; email: string }>(data.cliente);
  const contacto: Contacto | null = guest
    ? { nombre: guest.nombre, correo: guest.correo }
    : cliente
      ? { nombre: cliente.nombre, correo: cliente.email }
      : null;

  const profesional = one<{ alias: string | null; usuario: unknown }>(data.profesional);
  const usuarioProf = one<{ nombre: string; apellido: string | null }>(profesional?.usuario);
  const sucursal = one<{ nombre: string; slug: string; direccion: string; comuna: string; telefono: string | null; zona_horaria: string }>(data.sucursal);
  const { fecha, hora } = toZoned(data.fecha_hora_inicio, sucursal?.zona_horaria || DEFAULT_TZ);

  const barberia = await getBarberiaById(supabase, data.id_barberia);
  if (!barberia) return null;

  return {
    supabase,
    barberia,
    reserva: data,
    contacto,
    servicio: one<{ nombre: string }>(data.servicio)?.nombre ?? "Servicio",
    barbero: profesional?.alias || [usuarioProf?.nombre, usuarioProf?.apellido].filter(Boolean).join(" ") || "Barbero",
    sucursal,
    fecha,
    hora,
  };
}

/** "sáb 5 dic, 19:15": va en el asunto para que cada correo de cita sea distinto (Gmail agrupa asuntos iguales). */
const fechaCorta = (info: NonNullable<Awaited<ReturnType<typeof cargarReserva>>>) => `${formatFecha(info.fecha, "EEE d MMM")}, ${info.hora}`;

/** Tabla con los datos de la cita (`extra`: filas finales, p. ej. el total). */
function detalleCita(info: NonNullable<Awaited<ReturnType<typeof cargarReserva>>>, extra: Array<[string, string]> = []): string {
  return emailDetalle([
    ["Servicio", info.servicio],
    ["Barbero", info.barbero],
    ["Fecha", formatFecha(info.fecha, "EEEE d 'de' MMMM")],
    ["Hora", info.hora],
    ...(info.sucursal ? [["Sucursal", `${info.sucursal.nombre} · ${info.sucursal.direccion}`] as [string, string]] : []),
    ...extra,
  ]);
}

/** Correo con los links de confirmar/cancelar, al crear una reserva. */
export async function notificarReservaCreada(idReserva: number): Promise<void> {
  const info = await cargarReserva(idReserva);
  if (!info?.contacto) return;

  const { barberia } = info;
  const confirmar = bookingActionUrl("confirm", idReserva);
  const cancelar = bookingActionUrl("cancel", idReserva);

  const html = emailLayout(
    "Recibimos tu reserva",
    `<p style="margin:0 0 16px">Hola ${escapeHtml(info.contacto.nombre)}, por favor confirma tu asistencia:</p>
     <div style="margin:0 0 20px">${emailButton(confirmar, "Confirmar asistencia")}${emailButton(cancelar, "Cancelar cita", "secundario")}</div>
     ${detalleCita(info, [["Total", formatCLP(info.reserva.monto)]])}`,
    barberia.nombre,
    {
      preheader: `Tu cita el ${formatFecha(info.fecha, "EEEE d 'de' MMMM")} a las ${info.hora} — Confirma o cancela`,
      logoUrl: barberia.logo_url,
      instagram: barberia.instagram,
    },
  );

  const enviado = await enviarDeBarberia(barberia, info.contacto.correo, `Tu cita del ${fechaCorta(info)} · ${barberia.nombre}`, html);
  if (!enviado) console.info(`[notificaciones] Links reserva ${idReserva}: confirmar=${confirmar} cancelar=${cancelar}`);
}

/** HU-22: aviso al cliente de que su cita se canceló o cambió de hora. */
export async function notificarCambioReserva(idReserva: number, cambio: "cancelada" | "reprogramada"): Promise<void> {
  const info = await cargarReserva(idReserva);
  if (!info?.contacto) return;

  const { barberia } = info;
  const cancelada = cambio === "cancelada";
  // Solo lo escribe el personal al cancelar (opcional)
  const motivo = cancelada ? info.reserva.motivo_cancelacion : null;
  const html = emailLayout(
    cancelada ? "Tu cita fue cancelada" : "Tu cita cambió de hora",
    `<p style="margin:0 0 16px">Hola ${escapeHtml(info.contacto.nombre)}, ${cancelada ? "cancelamos esta cita y el horario quedó libre." : "tu cita tiene una nueva hora."}</p>
     ${motivo ? `<p style="margin:0 0 16px"><strong>Motivo:</strong> ${escapeHtml(motivo)}</p>` : ""}
     <div style="margin:0 0 20px">${cancelada
       // slug "eliminada-…": la barbería se borró (RPC eliminar_barberia) y ya no tiene página
       ? barberia.slug.startsWith("eliminada-")
         ? emailButton(`${getSiteUrl()}/barberias`, "Buscar otra barbería")
         : emailButton(`${getSiteUrl()}/${barberia.slug}/agendar`, "Agendar otra cita")
       : emailButton(reprogramarUrl(barberia.slug, idReserva), "Cambiar la hora") + emailButton(bookingActionUrl("cancel", idReserva), "Cancelar cita", "secundario")}</div>
     ${detalleCita(info)}`,
    barberia.nombre,
    {
      preheader: cancelada
        ? `Tu cita del ${formatFecha(info.fecha, "EEEE d 'de' MMMM")} a las ${info.hora} fue cancelada`
        : `Tu cita cambió a ${formatFecha(info.fecha, "EEEE d 'de' MMMM")} a las ${info.hora}`,
      logoUrl: barberia.logo_url,
      instagram: barberia.instagram,
    },
  );

  await enviarDeBarberia(
    barberia,
    info.contacto.correo,
    cancelada ? `Tu cita del ${fechaCorta(info)} fue cancelada · ${barberia.nombre}` : `Tu cita cambió al ${fechaCorta(info)} · ${barberia.nombre}`,
    html,
  );
}

/** Correo con el link de reseña, cuando una reserva se marca como completada. */
export async function notificarResenaReserva(idReserva: number): Promise<void> {
  const info = await cargarReserva(idReserva);
  if (!info?.contacto || info.reserva.estado !== "completada") return;

  const { count } = await info.supabase
    .from("resena")
    .select("id_resena", { count: "exact", head: true })
    .eq("id_reserva", idReserva);
  if (count) return; // ya opinó

  const { barberia } = info;
  const link = reviewUrl("reserva", idReserva);

  const html = emailLayout(
    "¿Cómo te fue con tu corte?",
    `<p style="margin:0 0 16px">Hola ${escapeHtml(info.contacto.nombre)}, gracias por visitarnos.
     Nos encantaría saber qué te pareció tu ${escapeHtml(info.servicio.toLowerCase())} con ${escapeHtml(info.barbero)}
     del ${escapeHtml(formatFecha(info.fecha, "d 'de' MMMM"))}.</p>
     <div>${emailButton(link, "Dejar mi reseña")}</div>`,
    barberia.nombre,
    {
      preheader: `Cuéntanos cómo fue tu ${info.servicio} con ${info.barbero} — Deja tu reseña`,
      logoUrl: barberia.logo_url,
      instagram: barberia.instagram,
    },
  );

  const enviado = await enviarDeBarberia(barberia, info.contacto.correo, `¿Qué te pareció tu visita del ${formatFecha(info.fecha, "d 'de' MMMM")}? · ${barberia.nombre}`, html);
  if (!enviado) console.info(`[notificaciones] Link reseña reserva ${idReserva}: ${link}`);
}

/** Correo con el link de reseña, cuando un pedido se marca como entregado. */
export async function notificarResenaPedido(idPedido: number): Promise<void> {
  const supabase = createServiceRoleClient();
  const { data: pedido, error } = await supabase
    .from("pedido")
    .select(`
      id_pedido, id_barberia, estado, id_cliente,
      cliente:usuario!pedido_cliente_fkey (nombre, email),
      detalle_pedido!detalle_pedido_pedido_fkey (id_producto, producto:producto!detalle_pedido_producto_fkey (nombre))
    `)
    .eq("id_pedido", idPedido)
    .single();

  if (error || !pedido) {
    console.error(`[notificaciones] No se pudo cargar el pedido ${idPedido}:`, error);
    return;
  }

  const cliente = one<{ nombre: string; email: string }>(pedido.cliente);
  if (!cliente || pedido.estado !== "entregado") return;

  const detalles = (pedido.detalle_pedido ?? []) as Array<{ id_producto: number; producto: unknown }>;
  const { data: yaResenados } = await supabase
    .from("resena")
    .select("id_producto")
    .eq("id_cliente", pedido.id_cliente)
    .in("id_producto", detalles.map((d) => d.id_producto));
  const resenados = new Set((yaResenados ?? []).map((r) => r.id_producto));
  const pendientes = detalles.filter((d) => !resenados.has(d.id_producto));
  if (pendientes.length === 0) return;

  const barberia = await getBarberiaById(supabase, pedido.id_barberia);
  if (!barberia) return;
  const link = reviewUrl("pedido", idPedido);
  const lista = pendientes
    .map((d) => `<li style="margin:4px 0">${escapeHtml(one<{ nombre: string }>(d.producto)?.nombre)}</li>`)
    .join("");

  const html = emailLayout(
    "¿Qué te parecieron tus productos?",
    `<p style="margin:0 0 12px">Hola ${escapeHtml(cliente.nombre)}, tu pedido #${idPedido} ya fue entregado.
     Cuéntanos qué te parecieron:</p>
     <ul style="margin:0 0 20px;padding-left:20px">${lista}</ul>
     <div>${emailButton(link, "Calificar productos")}</div>`,
    barberia.nombre,
    {
      preheader: `Tu pedido #${idPedido} fue entregado — Califica los productos`,
      logoUrl: barberia.logo_url,
      instagram: barberia.instagram,
    },
  );

  const enviado = await enviarDeBarberia(barberia, cliente.email, `Califica tu pedido #${idPedido}`, html);
  if (!enviado) console.info(`[notificaciones] Link reseña pedido ${idPedido}: ${link}`);
}

/**
 * HU-09: avisa a los administradores de los productos que quedaron en o bajo su stock mínimo.
 * `reclamar_alertas_stock` marca cada producto, así llega un solo correo por baja aunque el pago
 * se registre dos veces (respuesta síncrona + webhook).
 */
export async function notificarStockBajo(idBarberia: string): Promise<void> {
  const supabase = createServiceRoleClient();
  const { data: productos, error } = await supabase.rpc("reclamar_alertas_stock", { p_barberia: idBarberia });
  if (error) console.error("[notificaciones] Error en reclamar_alertas_stock:", error);
  const bajos = (productos ?? []) as Array<{ nombre: string; stock: number; stock_minimo: number }>;
  if (bajos.length === 0) return;

  const barberia = await getBarberiaById(supabase, idBarberia);
  if (!barberia) return;
  const correos = await correosAdmins(supabase, idBarberia);

  const html = emailLayout(
    "Productos con stock bajo",
    `<p style="margin:0 0 16px">Estos productos llegaron a su stock mínimo:</p>
     ${emailDetalle(bajos.map((p) => [p.nombre, `quedan ${p.stock} (mínimo ${p.stock_minimo})`]))}
     <div>${emailButton(`${getSiteUrl()}/${barberia.slug}/dashboard/productos`, "Ver productos")}</div>`,
    barberia.nombre,
    {
      preheader: `${bajos.length} producto${bajos.length > 1 ? "s" : ""} con stock bajo — Revisar inventario`,
      logoUrl: barberia.logo_url,
      instagram: barberia.instagram,
    },
  );
  for (const to of correos) {
    await sendEmail({ to, subject: `Stock bajo en ${barberia.nombre}`, html, fromName: barberia.nombre });
  }
}

/** Correos de los administradores activos de una barbería. */
async function correosAdmins(supabase: ReturnType<typeof createServiceRoleClient>, idBarberia: string): Promise<string[]> {
  const { data: admins } = await supabase.from("usuario_barberia").select("id_usuario").eq("id_barberia", idBarberia).eq("rol", "admin").eq("activo", true);
  const { data: usuarios } = await supabase
    .from("usuario")
    .select("email")
    .in("id_usuario", (admins ?? []).map((a) => a.id_usuario))
    .is("deleted_at", null);
  return (usuarios ?? []).map((u) => u.email);
}

async function cargarPedido(idPedido: number) {
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("pedido")
    .select(`
      id_pedido, id_barberia, monto_total, tipo_entrega, direccion_envio,
      cliente:usuario!pedido_cliente_fkey (nombre, email),
      detalle_pedido!detalle_pedido_pedido_fkey (cantidad, precio_unitario, producto:producto!detalle_pedido_producto_fkey (nombre))
    `)
    .eq("id_pedido", idPedido)
    .single();
  if (error || !data) {
    console.error(`[notificaciones] No se pudo cargar el pedido ${idPedido}:`, error);
    return null;
  }
  const cliente = one<{ nombre: string; email: string }>(data.cliente);
  const barberia = await getBarberiaById(supabase, data.id_barberia);
  return cliente && barberia ? { pedido: data, cliente, barberia } : null; // sin cliente = venta presencial
}

/** Comprobante al comprador cuando se aprueba el pago de un pedido. */
export async function notificarPedidoPagado(idPedido: number): Promise<void> {
  const info = await cargarPedido(idPedido);
  if (!info) return;
  const { pedido, cliente, barberia } = info;
  const detalles = (pedido.detalle_pedido ?? []) as Array<{ cantidad: number; precio_unitario: number; producto: unknown }>;

  const html = emailLayout(
    "Recibimos tu pago",
    `<p style="margin:0 0 16px">Hola ${escapeHtml(cliente.nombre)}, tu pedido #${idPedido} fue pagado correctamente:</p>
     ${emailDetalle([
       ...detalles.map((d) => [`${d.cantidad} × ${one<{ nombre: string }>(d.producto)?.nombre ?? "Producto"}`, formatCLP(d.cantidad * d.precio_unitario)] as [string, string]),
       ["Entrega", pedido.tipo_entrega === "despacho" ? `Despacho a ${pedido.direccion_envio}` : "Retiro en la barbería"],
       ["Total", formatCLP(pedido.monto_total)],
     ])}
     <p style="margin:0">Te avisaremos cuando esté listo.</p>`,
    barberia.nombre,
    {
      preheader: `Pago confirmado para tu pedido #${idPedido} — Total ${formatCLP(pedido.monto_total)}`,
      logoUrl: barberia.logo_url,
      instagram: barberia.instagram,
    },
  );
  await enviarDeBarberia(barberia, cliente.email, `Pago recibido · pedido #${idPedido}`, html);
}

/** Aviso al comprador cuando el pedido queda listo para retirar o sale en camino. */
export async function notificarEstadoPedido(idPedido: number, estado: "listo_retiro" | "enviado"): Promise<void> {
  const info = await cargarPedido(idPedido);
  if (!info) return;
  const { cliente, barberia } = info;
  const listo = estado === "listo_retiro";

  const html = emailLayout(
    listo ? "Tu pedido está listo para retirar" : "Tu pedido va en camino",
    `<p style="margin:0">Hola ${escapeHtml(cliente.nombre)}, tu pedido #${idPedido} ${listo ? "ya puedes retirarlo en la barbería." : "fue enviado a tu dirección."}</p>`,
    barberia.nombre,
    {
      preheader: listo
        ? `Tu pedido #${idPedido} está listo para retirar`
        : `Tu pedido #${idPedido} va en camino a tu dirección`,
      logoUrl: barberia.logo_url,
      instagram: barberia.instagram,
    },
  );
  await enviarDeBarberia(barberia, cliente.email, listo ? `Tu pedido #${idPedido} está listo` : `Tu pedido #${idPedido} va en camino`, html);
}

const AVISOS_SUSCRIPCION = {
  cobro_rechazado: { titulo: "No pudimos cobrar tu suscripción", texto: "El último cobro de tu suscripción fue rechazado. Actualiza tu tarjeta para no perder el acceso.", boton: "Revisar suscripción" },
  cancelada: { titulo: "Tu suscripción fue cancelada", texto: "No se harán más cobros. Mantienes el acceso hasta que termine el período ya pagado.", boton: "Ver suscripción" },
  por_vencer: { titulo: "Tu plan está por vencer", texto: "Tu período termina en pocos días. Elige un plan para seguir recibiendo reservas sin interrupciones.", boton: "Elegir plan" },
  vencida: { titulo: "Tu plan venció", texto: "La reserva online y el resto de los módulos están pausados. Reactiva tu plan para retomarlos.", boton: "Reactivar plan" },
} as const;
export type AvisoSuscripcion = keyof typeof AVISOS_SUSCRIPCION;

/** Avisa a los administradores de un cambio en la suscripción de su barbería. Devuelve si se envió algo. */
export async function notificarSuscripcion(idBarberia: string, aviso: AvisoSuscripcion): Promise<boolean> {
  const supabase = createServiceRoleClient();
  const barberia = await getBarberiaById(supabase, idBarberia);
  if (!barberia) return false;
  const a = AVISOS_SUSCRIPCION[aviso];
  const html = emailLayout(
    a.titulo,
    `<p style="margin:0 0 16px">${escapeHtml(a.texto)}</p><div>${emailButton(`${getSiteUrl()}/${barberia.slug}/dashboard/suscripcion`, a.boton)}</div>`,
    barberia.nombre,
    {
      preheader: a.texto,
      logoUrl: barberia.logo_url,
      instagram: barberia.instagram,
    },
  );
  let enviado = false;
  for (const to of await correosAdmins(supabase, idBarberia)) {
    enviado = (await enviarDePlataforma(to, `${a.titulo} · ${barberia.nombre}`, html)) || enviado;
  }
  return enviado;
}

/** Confirmación al dueño que registra una barbería (prueba de 14 días). */
export async function notificarBarberiaRegistrada(correo: string, nombre: string, slug: string, conPrueba: boolean): Promise<void> {
  const base = `${getSiteUrl()}/${slug}`;
  const html = emailLayout(
    `${nombre} ya está en ${PLATAFORMA.nombre}`,
    `<p style="margin:0 0 16px">Tu barbería quedó registrada ${conPrueba ? "con 14 días de prueba" : "y se activa al pagar la suscripción"}. Para empezar:</p>
     <ol style="margin:0 0 20px;padding-left:20px"><li>Agrega tus servicios y barberos.</li><li>Define tus horarios de atención.</li><li>Comparte tu página: ${escapeHtml(base)}</li></ol>
     <div>${emailButton(`${base}/dashboard`, "Ir a mi panel")}</div>`,
    PLATAFORMA.nombre,
    {
      preheader: `Tu barbería ${nombre} está lista ${conPrueba ? "con 14 días de prueba" : ""} — Accede a tu panel`,
    },
  );
  await enviarDePlataforma(correo, `Tu barbería ${nombre} está lista`, html);
}

/** Al administrador que invitó: la persona aceptó. Solo si aceptó hace un momento y la sesión es la del invitado. */
export async function notificarInvitacionAceptada(token: string, correoSesion: string): Promise<void> {
  const supabase = createServiceRoleClient();
  const { data: inv } = await supabase
    .from("invitacion")
    .select("id_barberia, correo, rol, estado, respondida_at, invitado_por")
    .eq("token", token)
    .maybeSingle();
  // shortcut: ventana de 2 min en vez de una marca por invitación; evita reenvíos al repetir la llamada
  if (!inv || inv.estado !== "aceptada" || !inv.invitado_por || inv.correo !== correoSesion.toLowerCase()) return;
  if (!inv.respondida_at || Date.now() - new Date(inv.respondida_at).getTime() > 120_000) return;

  const [barberia, { data: quien }] = await Promise.all([
    getBarberiaById(supabase, inv.id_barberia),
    supabase.from("usuario").select("email").eq("id_usuario", inv.invitado_por).is("deleted_at", null).maybeSingle(),
  ]);
  if (!barberia || !quien) return;
  const html = emailLayout(
    "Aceptaron tu invitación",
    `<p style="margin:0 0 16px">${escapeHtml(inv.correo)} ya es parte del equipo de <strong>${escapeHtml(barberia.nombre)}</strong> como ${inv.rol === "admin" ? "administrador" : "barbero"}.</p>
     <div>${emailButton(`${getSiteUrl()}/${barberia.slug}/dashboard/usuarios`, "Ver equipo")}</div>`,
    barberia.nombre,
    {
      preheader: `${inv.correo} se unió a ${barberia.nombre} como ${inv.rol === "admin" ? "administrador" : "barbero"}`,
      logoUrl: barberia.logo_url,
      instagram: barberia.instagram,
    },
  );
  await enviarDePlataforma(quien.email, `${inv.correo} aceptó unirse a ${barberia.nombre}`, html);
}

/** Aviso de seguridad al correo actual de la cuenta: cambio de contraseña o solicitud de nuevo correo. */
export async function notificarSeguridad(correo: string, cambio: "clave" | "correo", nuevoCorreo?: string): Promise<void> {
  const html = emailLayout(
    cambio === "clave" ? "Cambiaste tu contraseña" : "Pediste cambiar tu correo",
    `<p style="margin:0">${cambio === "clave"
      ? "La contraseña de tu cuenta se acaba de cambiar."
      : `Se pidió cambiar el correo de tu cuenta a <strong>${escapeHtml(nuevoCorreo)}</strong>.`}
     Si no fuiste tú, recupera tu cuenta desde "¿Olvidaste tu contraseña?" y escríbenos a ${escapeHtml(PLATAFORMA.emailContacto)}.</p>`,
    PLATAFORMA.nombre,
    {
      preheader: cambio === "clave" ? "Tu contraseña fue cambiada" : `Solicitud de cambio de correo a ${nuevoCorreo}`,
    },
  );
  await enviarDePlataforma(correo, cambio === "clave" ? "Tu contraseña fue cambiada" : "Solicitud de cambio de correo", html);
}

/**
 * Bienvenida a una cuenta nueva (email al confirmar, Google al aceptar términos). Una sola vez:
 * `app_metadata.bienvenida_enviada`. shortcut: solo cuentas de menos de 7 días (las anteriores a esta
 * función no la reciben); subir si se acepta confirmar el correo más tarde.
 */
export async function notificarBienvenida(
  user: { id: string; email?: string; created_at: string; app_metadata?: Record<string, unknown>; user_metadata?: Record<string, unknown> },
  slug?: string | null,
): Promise<void> {
  if (!user.email || user.app_metadata?.bienvenida_enviada) return;
  if (Date.now() - new Date(user.created_at).getTime() > 7 * 24 * 3600 * 1000) return;

  const supabase = createServiceRoleClient();
  const barberia = slug ? await getBarberiaBySlug(supabase, slug) : null;
  const nombre = String(user.user_metadata?.nombre ?? user.user_metadata?.given_name ?? "").trim();
  const destino = barberia ? `${getSiteUrl()}/${barberia.slug}` : `${getSiteUrl()}/cuenta`;

  const html = emailLayout(
    `Te damos la bienvenida a ${PLATAFORMA.nombre}`,
    `<p style="margin:0 0 16px">Hola${nombre ? ` ${escapeHtml(nombre)}` : ""}, tu cuenta ya está lista.</p>
     <p style="margin:0 0 16px">${barberia ? `Ya puedes reservar en <strong>${escapeHtml(barberia.nombre)}</strong> y ver tus citas desde tu cuenta.` : "Desde tu cuenta puedes ver tus reservas, tus barberías y registrar la tuya."}</p>
     <div>${emailButton(destino, barberia ? `Ir a ${barberia.nombre}` : "Ir a mi cuenta")}</div>`,
    PLATAFORMA.nombre,
    {
      preheader: barberia
        ? `Bienvenido a ${barberia.nombre} — Tu cuenta ya está lista`
        : `Bienvenido a ${PLATAFORMA.nombre} — Tu cuenta ya está lista`,
      logoUrl: barberia?.logo_url,
      instagram: barberia?.instagram,
    },
  );

  const enviado = await enviarDePlataforma(user.email, `Bienvenido a ${PLATAFORMA.nombre}`, html);
  if (!enviado) return;
  // Si falla el marcador el próximo ingreso reenvía: aceptable frente a perder el aviso.
  const { error } = await supabase.auth.admin.updateUserById(user.id, { app_metadata: { ...user.app_metadata, bienvenida_enviada: true } });
  if (error) console.error("[notificaciones] No se pudo marcar la bienvenida:", error);
}

/** Recordatorio 24 h antes de la cita. Reclama cada reserva con un UPDATE condicional: un solo correo aunque corran dos jobs. */
export async function notificarRecordatorios(): Promise<number> {
  const supabase = createServiceRoleClient();
  const ahora = Date.now();
  const { data, error } = await supabase
    .from("reserva")
    .update({ recordatorio_enviado_at: new Date(ahora).toISOString() })
    .is("recordatorio_enviado_at", null)
    .in("estado", ["pendiente", "confirmada"])
    .gt("fecha_hora_inicio", new Date(ahora + 3600_000).toISOString()) // las reservadas con menos de 1 h no se recuerdan
    .lte("fecha_hora_inicio", new Date(ahora + 24 * 3600_000).toISOString())
    .select("id_reserva");
  if (error) {
    console.error("[notificaciones] Error reclamando recordatorios:", error);
    return 0;
  }
  let enviados = 0;
  for (const { id_reserva } of data ?? []) {
    if (await enviarRecordatorio(id_reserva)) enviados++;
    // Falló el envío: se libera la reserva para que el próximo job lo reintente
    else await supabase.from("reserva").update({ recordatorio_enviado_at: null }).eq("id_reserva", id_reserva);
  }
  return enviados;
}

async function enviarRecordatorio(idReserva: number): Promise<boolean> {
  const info = await cargarReserva(idReserva);
  if (!info?.contacto) return false;
  const { barberia } = info;
  const html = emailLayout(
    "Te esperamos pronto",
    `<p style="margin:0 0 16px">Hola ${escapeHtml(info.contacto.nombre)}, te recordamos tu cita. Si no puedes venir, avísanos:</p>
     <div style="margin:0 0 20px">${emailButton(reprogramarUrl(barberia.slug, idReserva), "Cambiar la hora")}${emailButton(bookingActionUrl("cancel", idReserva), "Cancelar cita", "secundario")}</div>
     ${detalleCita(info)}`,
    barberia.nombre,
    {
      preheader: `Recordatorio: tu cita es mañana ${formatFecha(info.fecha, "EEEE d 'de' MMMM")} a las ${info.hora}`,
      logoUrl: barberia.logo_url,
      instagram: barberia.instagram,
    },
  );
  return enviarDeBarberia(barberia, info.contacto.correo, `Recordatorio: tu cita del ${fechaCorta(info)} · ${barberia.nombre}`, html);
}

/** Correo de invitación al equipo de una barbería (link a /invitacion/<token>). Devuelve si se envió. */
export async function notificarInvitacion(idInvitacion: number): Promise<boolean> {
  const supabase = createServiceRoleClient();
  const { data: inv, error } = await supabase
    .from("invitacion")
    .select("id_barberia, correo, rol, token, estado, expira_at, invitado_por")
    .eq("id_invitacion", idInvitacion)
    .single();

  if (error || !inv || inv.estado !== "pendiente") {
    console.error(`[notificaciones] No se pudo cargar la invitación ${idInvitacion}:`, error);
    return false;
  }

  const [barberia, { data: quien }] = await Promise.all([
    getBarberiaById(supabase, inv.id_barberia),
    inv.invitado_por
      ? supabase.from("usuario").select("nombre, apellido").eq("id_usuario", inv.invitado_por).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (!barberia) return false;

  const link = `${getSiteUrl()}/invitacion/${inv.token}`;
  const rol = inv.rol === "admin" ? "administrador" : "barbero";
  const invitador = quien ? [quien.nombre, quien.apellido].filter(Boolean).join(" ") : barberia.nombre;
  const vence = formatFecha(toZoned(inv.expira_at, DEFAULT_TZ).fecha, "d 'de' MMMM");

  const html = emailLayout(
    `Te invitan a ${barberia.nombre}`,
    `<p style="margin:0 0 16px">${escapeHtml(invitador)} te invita a unirte al equipo de
     <strong>${escapeHtml(barberia.nombre)}</strong> como ${rol}.</p>
     <p style="margin:0 0 16px">Si aún no tienes cuenta, podrás crearla gratis con este mismo correo.
     La invitación vence el ${escapeHtml(vence)}.</p>
     <div>${emailButton(link, "Ver invitación")}</div>`,
    barberia.nombre,
    {
      pie: `Recibes este correo porque ${barberia.nombre} te invitó a su equipo. Si no esperabas esta invitación, ignora este mensaje.`,
      preheader: `${invitador} te invitó a unirte a ${barberia.nombre} como ${rol} — Vence el ${vence}`,
      logoUrl: barberia.logo_url,
      instagram: barberia.instagram,
    },
  );

  const enviado = await enviarDeBarberia(barberia, inv.correo, `${barberia.nombre} te invita a su equipo`, html);
  if (!enviado) console.info(`[notificaciones] Link invitación ${idInvitacion} (${inv.correo}): ${link}`);
  return enviado;
}
