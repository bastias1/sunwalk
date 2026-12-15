import { describe, expect, it } from "vitest";
import { accionEvento } from "../lib/google-calendar";

describe("HU-24 · accionEvento", () => {
  it.each([
    ["pendiente", null, "crear"], ["confirmada", null, "crear"], ["completada", null, "crear"], ["no_asistio", null, "crear"],
    ["pendiente", "e1", "actualizar"], ["confirmada", "e1", "actualizar"],
    ["completada", "e1", "actualizar"], ["no_asistio", "e1", "actualizar"],
    ["cancelada", "e1", "borrar"], ["cancelada", null, "nada"],
  ])("%s con evento %s → %s", (estado, eventId, esperado) => {
    expect(accionEvento({ estado }, eventId)).toBe(esperado);
  });
});
