-- Cancelación por la barbería y corrección de asistencia: reglas del trigger b_reserva_reglas_estado
-- y archivado de la reseña. Se ejecuta entero (Supabase SQL / MCP execute_sql): termina SIEMPRE en
-- una excepción, así que no queda nada escrito. Pasa si el mensaje empieza con "OK".
DO $$
DECLARE
  r       record;
  fallas  text[] := '{}';
  v_arch  timestamptz;
BEGIN
  -- Cada caso actúa como el personal desde la API (current_user = authenticated)
  -- 1. Cita futura: no se marca asistencia; sí se cancela con motivo
  SELECT id_reserva, id_profesional INTO r FROM public.reserva
  WHERE estado IN ('pendiente','confirmada') AND fecha_hora_inicio > now() + interval '1 hour' LIMIT 1;
  IF FOUND THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', r.id_profesional, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    BEGIN
      UPDATE public.reserva SET estado = 'completada' WHERE id_reserva = r.id_reserva;
      fallas := fallas || 'futura marcada como asistió'::text;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      UPDATE public.reserva SET estado = 'cancelada', motivo_cancelacion = 'Enfermo' WHERE id_reserva = r.id_reserva;
      IF NOT FOUND THEN fallas := fallas || 'el barbero no ve su cita futura'::text; END IF;
    EXCEPTION WHEN OTHERS THEN fallas := fallas || ('cancelar futura: ' || SQLERRM);
    END;
    BEGIN
      UPDATE public.reserva SET estado = 'pendiente' WHERE id_reserva = r.id_reserva;
      IF FOUND THEN fallas := fallas || 'una cancelada se reactivó'::text; END IF;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    RESET ROLE;
  ELSE
    fallas := fallas || 'sin citas futuras para probar'::text;
  END IF;

  -- 2. Cita ya empezada: no se cancela
  SELECT id_reserva, id_profesional INTO r FROM public.reserva
  WHERE estado IN ('pendiente','confirmada') AND fecha_hora_inicio < now() LIMIT 1;
  IF FOUND THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', r.id_profesional, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    BEGIN
      UPDATE public.reserva SET estado = 'cancelada' WHERE id_reserva = r.id_reserva;
      fallas := fallas || 'cita empezada cancelada'::text;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    RESET ROLE;
  END IF;

  -- 3. Corrección después de 3 días: rechazada
  SELECT id_reserva, id_profesional INTO r FROM public.reserva
  WHERE estado = 'completada' AND fecha_hora_inicio < now() - interval '3 days' LIMIT 1;
  IF FOUND THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', r.id_profesional, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    BEGIN
      UPDATE public.reserva SET estado = 'no_asistio' WHERE id_reserva = r.id_reserva;
      fallas := fallas || 'corrección fuera de plazo permitida'::text;
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    RESET ROLE;
  END IF;

  -- 4. Un profesional (no admin) no cambia la cita de otro
  --    (se le da a un usuario cualquiera la membresía de profesional; todo se revierte al final)
  SELECT re.id_reserva, re.id_barberia, u.id_usuario AS otro INTO r
  FROM public.reserva re
  CROSS JOIN LATERAL (SELECT id_usuario FROM public.usuario u
                      WHERE u.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.usuario_barberia ub
                                        WHERE ub.id_usuario = u.id_usuario AND ub.id_barberia = re.id_barberia)
                      LIMIT 1) u
  WHERE re.estado IN ('pendiente','confirmada') AND re.fecha_hora_inicio > now() + interval '1 hour'
  LIMIT 1;
  IF FOUND THEN
    INSERT INTO public.usuario_barberia (id_usuario, id_barberia, rol) VALUES (r.otro, r.id_barberia, 'profesional');
    PERFORM set_config('request.jwt.claims', json_build_object('sub', r.otro, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    BEGIN
      -- RLS ya le oculta las citas ajenas (0 filas); el trigger es la segunda barrera
      UPDATE public.reserva SET estado = 'cancelada' WHERE id_reserva = r.id_reserva;
      IF FOUND THEN fallas := fallas || 'profesional canceló la cita de otro'::text; END IF;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    RESET ROLE;
  END IF;

  -- 5. Asistió -> ausente archiva la reseña; de vuelta la restaura (como sistema: sin reglas de plazo)
  SELECT re.id_reserva INTO r FROM public.reserva re
  JOIN public.resena s ON s.id_reserva = re.id_reserva WHERE re.estado = 'completada' LIMIT 1;
  IF FOUND THEN
    UPDATE public.reserva SET estado = 'no_asistio' WHERE id_reserva = r.id_reserva;
    SELECT archivada_at INTO v_arch FROM public.resena WHERE id_reserva = r.id_reserva;
    IF v_arch IS NULL THEN fallas := fallas || 'reseña no archivada'::text; END IF;
    UPDATE public.reserva SET estado = 'completada' WHERE id_reserva = r.id_reserva;
    SELECT archivada_at INTO v_arch FROM public.resena WHERE id_reserva = r.id_reserva;
    IF v_arch IS NOT NULL THEN fallas := fallas || 'reseña no restaurada'::text; END IF;
  END IF;

  -- 6. El motivo solo va con una cita cancelada
  BEGIN
    UPDATE public.reserva SET motivo_cancelacion = 'x'
    WHERE id_reserva = (SELECT id_reserva FROM public.reserva WHERE estado <> 'cancelada' LIMIT 1);
    fallas := fallas || 'motivo en una cita no cancelada'::text;
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  IF cardinality(fallas) > 0 THEN
    RAISE EXCEPTION 'FALLA: %', array_to_string(fallas, '; ');
  END IF;
  RAISE EXCEPTION 'OK: reglas de estado de reserva';
END $$;
