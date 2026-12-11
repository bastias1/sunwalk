import { createClient } from "@/utils/supabase/client";
import { getSucursales, DEFAULT_TZ, type Sucursal } from "@/lib/barberia";
import { dayOfWeek, fromZoned, localDateString, addDays } from "@/lib/datetime";

export interface TimeSlot {
  hora: string; // HH:mm local de la sucursal
  idSucursal: number;
}

// Intervalo entre horarios ofrecidos y anticipación mínima para reservar
const SLOT_STEP_MIN = 30;
const MIN_ADVANCE_MS = 2 * 60 * 60 * 1000;

function toMinutes(hora: string) {
  const [h, m] = hora.split(":").map(Number);
  return h * 60 + m;
}

function toHora(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

interface HorarioRow {
  dia_semana?: number;
  id_sucursal: number;
  hora_inicio: string;
  hora_fin: string;
}

/**
 * Calcula los slots libres de un día en memoria.
 * Aprovecha que en 363/365 días sin cambio de horario (DST) el offset UTC es constante
 * durante todo el día, evitando decenas de llamadas a Intl.DateTimeFormat por fecha.
 */
function calcularSlotsDia(
  fecha: string,
  horarios: HorarioRow[],
  tzMap: Map<number, string>,
  busy: Array<[number, number]>,
  duracionMin: number,
  minStart: number,
): TimeSlot[] {
  const duracionMs = duracionMin * 60 * 1000;
  const slots = new Map<string, TimeSlot>();
  // Cachea por tz si el día tiene offset constante: null = día de cambio DST, usar fromZoned por slot
  const baseDiaPorTz = new Map<string, number | null>();

  const obtenerBaseDia = (tz: string): number | null => {
    if (baseDiaPorTz.has(tz)) return baseDiaPorTz.get(tz)!;
    const inicioDia = fromZoned(fecha, "00:00", tz).getTime();
    const finDia = fromZoned(fecha, "23:59", tz).getTime();
    const constante = finDia - inicioDia === 23 * 60 * 60 * 1000 + 59 * 60 * 1000;
    const val = constante ? inicioDia : null;
    baseDiaPorTz.set(tz, val);
    return val;
  };

  for (const horario of horarios) {
    const tz = tzMap.get(horario.id_sucursal) || DEFAULT_TZ;
    const baseDia = obtenerBaseDia(tz);
    const fin = toMinutes(horario.hora_fin);
    for (let t = toMinutes(horario.hora_inicio); t + duracionMin <= fin; t += SLOT_STEP_MIN) {
      const hora = toHora(t);
      const inicio = baseDia !== null ? baseDia + t * 60_000 : fromZoned(fecha, hora, tz).getTime();
      const termino = inicio + duracionMs;

      if (inicio < minStart) continue;
      if (busy.some(([bInicio, bFin]) => inicio < bFin && termino > bInicio)) continue;

      slots.set(hora, { hora, idSucursal: horario.id_sucursal });
    }
  }

  return Array.from(slots.values()).sort((a, b) => a.hora.localeCompare(b.hora));
}

/**
 * Horarios disponibles de un barbero para una fecha y la duración del servicio.
 * Cruza su horario de atención con los días bloqueados y las reservas existentes
 * (vía RPC públicas, ya que un visitante no puede leer reservas ajenas).
 */
export async function getAvailableTimeSlots(
  idBarberia: string,
  date: Date,
  barberId: string,
  duracionMin: number,
  idSucursal?: number,
  // El personal agenda sin anticipación (p. ej. alguien que llega sin hora)
  minAnticipacionMs: number = MIN_ADVANCE_MS,
  preloadedSucursales?: Sucursal[],
): Promise<TimeSlot[]> {
  const supabase = createClient();
  const fecha = localDateString(date);

  const [{ data: bloqueados }, { data: todosHorarios }, sucursales] = await Promise.all([
    supabase.rpc("dias_bloqueados", { p_barberia: idBarberia, p_profesional: barberId, p_desde: fecha, p_hasta: fecha }),
    supabase
      .from("horario_atencion")
      .select("id_sucursal, hora_inicio, hora_fin")
      .eq("id_barberia", idBarberia)
      .eq("id_profesional", barberId)
      .eq("dia_semana", dayOfWeek(fecha))
      .eq("activo", true),
    preloadedSucursales ? Promise.resolve(preloadedSucursales) : getSucursales(supabase, idBarberia),
  ]);

  const tzMap = new Map(sucursales.map((s) => [s.id_sucursal, s.zona_horaria || DEFAULT_TZ]));

  // Solo turnos de sucursales activas (y de la elegida, si se indicó)
  const horarios = (todosHorarios ?? []).filter((h) =>
    tzMap.has(h.id_sucursal) && (!idSucursal || h.id_sucursal === idSucursal)
  );

  if ((bloqueados && bloqueados.length > 0) || horarios.length === 0) {
    return [];
  }

  const tz = tzMap.get(horarios[0].id_sucursal) || DEFAULT_TZ;
  const { data: ocupados } = await supabase.rpc("horarios_ocupados", {
    p_barberia: idBarberia,
    p_profesional: barberId,
    p_desde: fromZoned(fecha, "00:00", tz).toISOString(),
    p_hasta: fromZoned(addDays(fecha, 1), "00:00", tz).toISOString(),
  });
  const busy: Array<[number, number]> = (ocupados || []).map((o: { inicio: string; fin: string }) => [Date.parse(o.inicio), Date.parse(o.fin)]);

  return calcularSlotsDia(fecha, horarios, tzMap, busy, duracionMin, Date.now() + minAnticipacionMs);
}

/**
 * HU-02: primer día después de `desde` con algún horario libre (hasta `maxDias`), o null.
 * Consulta el rango completo en 4 llamadas (3 en paralelo + 1) en lugar de día por día (hasta 120 llamadas).
 */
export async function getProximaFechaDisponible(
  idBarberia: string,
  desde: Date,
  barberId: string,
  duracionMin: number,
  idSucursal?: number,
  maxDias = 30,
  preloadedSucursales?: Sucursal[],
): Promise<Date | null> {
  if (maxDias <= 0) return null;

  const supabase = createClient();
  const primera = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate() + 1);
  const ultima = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate() + maxDias);
  const fechaDesde = localDateString(primera);
  const fechaHasta = localDateString(ultima);

  const [{ data: bloqueados }, { data: todosHorarios }, sucursales] = await Promise.all([
    supabase.rpc("dias_bloqueados", { p_barberia: idBarberia, p_profesional: barberId, p_desde: fechaDesde, p_hasta: fechaHasta }),
    supabase
      .from("horario_atencion")
      .select("dia_semana, id_sucursal, hora_inicio, hora_fin")
      .eq("id_barberia", idBarberia)
      .eq("id_profesional", barberId)
      .eq("activo", true),
    preloadedSucursales ? Promise.resolve(preloadedSucursales) : getSucursales(supabase, idBarberia),
  ]);

  const tzMap = new Map(sucursales.map((s) => [s.id_sucursal, s.zona_horaria || DEFAULT_TZ]));
  const horariosValidos = ((todosHorarios ?? []) as HorarioRow[]).filter(
    (h) => tzMap.has(h.id_sucursal) && (!idSucursal || h.id_sucursal === idSucursal)
  );
  if (horariosValidos.length === 0) return null;

  const horariosPorDia = new Map<number, HorarioRow[]>();
  for (const h of horariosValidos) {
    const dia = h.dia_semana!;
    const lista = horariosPorDia.get(dia);
    if (lista) lista.push(h);
    else horariosPorDia.set(dia, [h]);
  }

  const fechasBloqueadas = new Set<string>(
    ((bloqueados ?? []) as Array<string | { fecha: string }>).map((b) => (typeof b === "string" ? b : b.fecha))
  );

  // Obtener todas las reservas ocupadas del rango completo en una sola RPC
  const tz = tzMap.get(horariosValidos[0].id_sucursal) || DEFAULT_TZ;
  const { data: ocupados } = await supabase.rpc("horarios_ocupados", {
    p_barberia: idBarberia,
    p_profesional: barberId,
    p_desde: fromZoned(fechaDesde, "00:00", tz).toISOString(),
    p_hasta: fromZoned(addDays(fechaHasta, 1), "00:00", tz).toISOString(),
  });
  const busy: Array<[number, number]> = (ocupados || []).map((o: { inicio: string; fin: string }) => [Date.parse(o.inicio), Date.parse(o.fin)]);
  const minStart = Date.now() + MIN_ADVANCE_MS;

  for (let i = 1; i <= maxDias; i++) {
    const fechaObj = new Date(desde.getFullYear(), desde.getMonth(), desde.getDate() + i);
    const fecha = localDateString(fechaObj);
    if (fechasBloqueadas.has(fecha)) continue;

    const horariosDia = horariosPorDia.get(dayOfWeek(fecha));
    if (!horariosDia || horariosDia.length === 0) continue;

    if (calcularSlotsDia(fecha, horariosDia, tzMap, busy, duracionMin, minStart).length > 0) {
      return fechaObj;
    }
  }

  return null;
}
