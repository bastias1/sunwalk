type Reserva = { fecha_hora_inicio: string; estado: string; barberia_activa: boolean };

/** Se puede cambiar o cancelar desde la cuenta (el plazo lo decide la BD). */
export const esModificable = (r: Reserva, ahora: number) =>
  r.barberia_activa && ["pendiente", "confirmada"].includes(r.estado) && Date.parse(r.fecha_hora_inicio) > ahora;

/** Próximas (modificables, la más cercana primero) y anteriores (el resto, la más reciente primero). */
export function separarReservas<T extends Reserva>(reservas: T[], ahora: number) {
  const proximasConTs: Array<{ r: T; ts: number }> = [];
  const anterioresConTs: Array<{ r: T; ts: number }> = [];

  for (const r of reservas) {
    const ts = Date.parse(r.fecha_hora_inicio);
    const modificable = r.barberia_activa && (r.estado === "pendiente" || r.estado === "confirmada") && ts > ahora;
    if (modificable) proximasConTs.push({ r, ts });
    else anterioresConTs.push({ r, ts });
  }

  proximasConTs.sort((a, b) => a.ts - b.ts);
  anterioresConTs.sort((a, b) => b.ts - a.ts);

  return {
    proximas: proximasConTs.map((x) => x.r),
    anteriores: anterioresConTs.map((x) => x.r),
  };
}
