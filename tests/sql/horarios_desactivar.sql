-- HU-05/HU-17: horario_atencion_sin_solape aplica por barbería (incluidas sus sucursales) y permite
-- tramos superpuestos entre barberías distintas mientras reserva_sin_solape y horarios_ocupados
-- siguen siendo globales por persona. Al desactivar una barbería, membresía o profesional se
-- desactivan sus horarios.
-- Termina SIEMPRE en una excepción (no queda nada escrito). Pasa si el mensaje empieza con "OK".
DO $$
DECLARE
  v_usuario uuid; v_email text; v_dueno_b uuid;
  v_plan bigint;
  v_a uuid; v_b uuid; v_c uuid; v_d uuid; v_e uuid;
  v_suc_a bigint; v_suc_b bigint; v_suc_b2 bigint; v_suc_c bigint; v_suc_d bigint; v_suc_e bigint;
  v_srv_b bigint; v_srv_c bigint;
  v_lunes timestamptz;
  v_token_b uuid; v_token_c uuid; v_token_e uuid;
  v_hor_c bigint; v_hor_d bigint;
  v_suf text := floor(random() * 1e9)::text;
  v_txt text;
  fallas text[] := '{}';
BEGIN
  SELECT u.id, lower(u.email) INTO v_usuario, v_email
  FROM auth.users u
  JOIN public.usuario p ON p.id_usuario = u.id
  WHERE p.rol <> 'superadmin' AND p.deleted_at IS NULL AND u.email_confirmed_at IS NOT NULL
  ORDER BY u.created_at LIMIT 1;

  SELECT u.id INTO v_dueno_b
  FROM auth.users u
  JOIN public.usuario p ON p.id_usuario = u.id
  WHERE p.rol <> 'superadmin' AND p.deleted_at IS NULL AND u.id <> v_usuario
  ORDER BY u.created_at LIMIT 1;

  SELECT ps.id_plan INTO v_plan
  FROM public.plan_suscripcion ps
  LEFT JOIN public.plan_limite pl_prof ON pl_prof.id_plan = ps.id_plan
    AND pl_prof.id_tipo_limite = (SELECT id_tipo_limite FROM public.tipo_limite WHERE codigo = 'max_profesionales')
  LEFT JOIN public.plan_limite pl_suc ON pl_suc.id_plan = ps.id_plan
    AND pl_suc.id_tipo_limite = (SELECT id_tipo_limite FROM public.tipo_limite WHERE codigo = 'max_sucursales')
  WHERE ps.activo
    AND (pl_prof.valor IS NULL OR pl_prof.valor >= 2)
    AND (pl_suc.valor IS NULL OR pl_suc.valor >= 2)
  ORDER BY ps.es_plan_prueba DESC, coalesce(pl_prof.valor, 999999) DESC
  LIMIT 1;

  IF v_usuario IS NULL OR v_dueno_b IS NULL OR v_plan IS NULL THEN
    RAISE EXCEPTION 'FALLA: faltan dos usuarios no superadmin y un plan activo con >=2 profesionales y >=2 sucursales';
  END IF;

  -- Aislar la prueba de horarios previos del usuario elegido (se revierte al final)
  UPDATE public.horario_atencion SET activo = false WHERE id_profesional = v_usuario AND activo;

  -- 1. Dueño de barbería A con horario activo la elimina -> sus horarios quedan inactivos
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_usuario, 'role', 'authenticated')::text, true);
  v_a := public.registrar_barberia('Prueba Horario A', 'prueba-hor-a-' || v_suf, v_plan, 'Central', 'Calle 1', 'Valdivia');
  UPDATE public.suscripcion SET estado = 'activa', fecha_termino = NULL WHERE id_barberia = v_a;
  SELECT id_sucursal INTO v_suc_a FROM public.sucursal WHERE id_barberia = v_a;
  INSERT INTO public.profesional (id_barberia, id_profesional, activo) VALUES (v_a, v_usuario, true);
  INSERT INTO public.profesional_sucursal (id_barberia, id_profesional, id_sucursal) VALUES (v_a, v_usuario, v_suc_a);
  INSERT INTO public.horario_atencion (id_barberia, id_profesional, id_sucursal, dia_semana, hora_inicio, hora_fin, activo)
  VALUES (v_a, v_usuario, v_suc_a, 1, '09:00', '18:00', true);

  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  PERFORM public.eliminar_barberia(v_a, v_usuario);
  IF EXISTS (SELECT 1 FROM public.horario_atencion WHERE id_barberia = v_a AND id_profesional = v_usuario AND activo) THEN
    fallas := fallas || '1: horario sigue activo tras eliminar_barberia'::text;
  END IF;

  -- 2. Mismo usuario acepta invitación en barbería B y asigna el mismo horario -> debe permitirlo
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dueno_b, 'role', 'authenticated')::text, true);
  v_b := public.registrar_barberia('Prueba Horario B', 'prueba-hor-b-' || v_suf, v_plan, 'Central', 'Calle 2', 'Valdivia');
  UPDATE public.suscripcion SET estado = 'activa', fecha_termino = NULL WHERE id_barberia = v_b;
  SELECT id_sucursal INTO v_suc_b FROM public.sucursal WHERE id_barberia = v_b;
  INSERT INTO public.invitacion (id_barberia, correo, rol) VALUES (v_b, v_email, 'profesional')
  RETURNING token INTO v_token_b;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_usuario, 'role', 'authenticated')::text, true);
  PERFORM public.responder_invitacion(v_token_b, true);
  BEGIN
    INSERT INTO public.horario_atencion (id_barberia, id_profesional, id_sucursal, dia_semana, hora_inicio, hora_fin, activo)
    VALUES (v_b, v_usuario, v_suc_b, 1, '09:00', '18:00', true);
  EXCEPTION WHEN OTHERS THEN
    fallas := fallas || ('2: fallo horario en B tras eliminar A: ' || SQLSTATE || ' ' || SQLERRM);
  END;

  -- 3a. En la misma barbería B y misma sucursal, un horario solapado debe rechazarse (23P01)
  BEGIN
    INSERT INTO public.horario_atencion (id_barberia, id_profesional, id_sucursal, dia_semana, hora_inicio, hora_fin, activo)
    VALUES (v_b, v_usuario, v_suc_b, 1, '10:00', '14:00', true);
    v_txt := 'permitido';
  EXCEPTION WHEN OTHERS THEN
    v_txt := SQLSTATE;
  END;
  IF v_txt <> '23P01' THEN
    fallas := fallas || ('3a: solape misma barbería/sucursal devolvió: ' || v_txt);
  END IF;

  -- 3b. En la misma barbería B pero otra sucursal, un horario solapado también debe rechazarse (23P01)
  INSERT INTO public.sucursal (id_barberia, nombre, direccion, comuna)
  VALUES (v_b, 'Sucursal 2', 'Calle 2B', 'Valdivia')
  RETURNING id_sucursal INTO v_suc_b2;
  INSERT INTO public.profesional_sucursal (id_barberia, id_profesional, id_sucursal)
  VALUES (v_b, v_usuario, v_suc_b2);
  BEGIN
    INSERT INTO public.horario_atencion (id_barberia, id_profesional, id_sucursal, dia_semana, hora_inicio, hora_fin, activo)
    VALUES (v_b, v_usuario, v_suc_b2, 1, '10:00', '14:00', true);
    v_txt := 'permitido';
  EXCEPTION WHEN OTHERS THEN
    v_txt := SQLSTATE;
  END;
  IF v_txt <> '23P01' THEN
    fallas := fallas || ('3b: solape misma barbería entre sucursales devolvió: ' || v_txt);
  END IF;

  -- 3c. En otra barbería activa C, el mismo profesional sí puede tener un horario semanal superpuesto
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dueno_b, 'role', 'authenticated')::text, true);
  v_c := public.registrar_barberia('Prueba Horario C', 'prueba-hor-c-' || v_suf, v_plan, 'Central', 'Calle 3', 'Valdivia');
  UPDATE public.suscripcion SET estado = 'activa', fecha_termino = NULL WHERE id_barberia = v_c;
  SELECT id_sucursal INTO v_suc_c FROM public.sucursal WHERE id_barberia = v_c;
  INSERT INTO public.invitacion (id_barberia, correo, rol) VALUES (v_c, v_email, 'profesional')
  RETURNING token INTO v_token_c;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_usuario, 'role', 'authenticated')::text, true);
  PERFORM public.responder_invitacion(v_token_c, true);
  BEGIN
    INSERT INTO public.horario_atencion (id_barberia, id_profesional, id_sucursal, dia_semana, hora_inicio, hora_fin, activo)
    VALUES (v_c, v_usuario, v_suc_c, 1, '10:00', '14:00', true)
    RETURNING id_horario INTO v_hor_c;
  EXCEPTION WHEN OTHERS THEN
    fallas := fallas || ('3c: no permitió horario superpuesto entre barberías activas: ' || SQLSTATE || ' ' || SQLERRM);
  END;

  -- 3d. Las citas reales siguen siendo globales por persona: reservar en B ocupa en C y rechaza solape (23P01)
  IF v_hor_c IS NOT NULL THEN
    INSERT INTO public.servicio (id_barberia, nombre, duracion_min, precio, activo)
    VALUES (v_b, 'Corte B', 30, 10000, true)
    RETURNING id_servicio INTO v_srv_b;
    INSERT INTO public.profesional_servicio (id_barberia, id_profesional, id_servicio)
    VALUES (v_b, v_usuario, v_srv_b);

    INSERT INTO public.servicio (id_barberia, nombre, duracion_min, precio, activo)
    VALUES (v_c, 'Corte C', 30, 10000, true)
    RETURNING id_servicio INTO v_srv_c;
    INSERT INTO public.profesional_servicio (id_barberia, id_profesional, id_servicio)
    VALUES (v_c, v_usuario, v_srv_c);

    v_lunes := (date_trunc('week', CURRENT_DATE + 365)::date::text || ' 11:00')::timestamp AT TIME ZONE 'America/Santiago';

    INSERT INTO public.reserva (id_barberia, id_sucursal, id_cliente, id_profesional, id_servicio, fecha_hora_inicio, fecha_hora_fin, monto)
    VALUES (v_b, v_suc_b, v_dueno_b, v_usuario, v_srv_b, v_lunes, v_lunes + interval '30 min', 10000);

    IF NOT EXISTS (
      SELECT 1
      FROM public.horarios_ocupados(v_c, v_usuario, v_lunes - interval '1 hour', v_lunes + interval '1 hour')
      WHERE inicio = v_lunes
    ) THEN
      fallas := fallas || '3d-i: horarios_ocupados en C no refleja la reserva de B'::text;
    END IF;

    BEGIN
      INSERT INTO public.reserva (id_barberia, id_sucursal, id_cliente, id_profesional, id_servicio, fecha_hora_inicio, fecha_hora_fin, monto)
      VALUES (v_c, v_suc_c, v_dueno_b, v_usuario, v_srv_c, v_lunes, v_lunes + interval '30 min', 10000);
      v_txt := 'permitido';
    EXCEPTION WHEN OTHERS THEN
      v_txt := SQLSTATE;
    END;
    IF v_txt <> '23P01' THEN
      fallas := fallas || ('3d-ii: reserva simultánea entre barberías devolvió: ' || v_txt);
    END IF;
  END IF;

  -- 4. Desactivar profesional en B desactiva sus horarios en B y mantiene activo el horario en C
  UPDATE public.profesional SET activo = false WHERE id_barberia = v_b AND id_profesional = v_usuario;
  IF EXISTS (SELECT 1 FROM public.horario_atencion WHERE id_barberia = v_b AND id_profesional = v_usuario AND activo) THEN
    fallas := fallas || '4a: horario sigue activo al desactivar profesional'::text;
  END IF;
  IF v_hor_c IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.horario_atencion WHERE id_horario = v_hor_c AND activo) THEN
    fallas := fallas || '4b: horario en C se desactivó al desactivar profesional en B'::text;
  END IF;

  -- 5. Desactivar usuario_barberia en C desactiva profesional y horario en cascada
  UPDATE public.usuario_barberia SET activo = false WHERE id_barberia = v_c AND id_usuario = v_usuario;
  IF EXISTS (SELECT 1 FROM public.profesional WHERE id_barberia = v_c AND id_profesional = v_usuario AND activo) THEN
    fallas := fallas || '5a: profesional sigue activo tras baja de membresía'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM public.horario_atencion WHERE id_barberia = v_c AND id_profesional = v_usuario AND activo) THEN
    fallas := fallas || '5b: horario sigue activo tras baja de membresía'::text;
  END IF;

  -- 6. No se puede reactivar un horario con profesional inactivo (23514)
  IF v_hor_c IS NOT NULL THEN
    BEGIN
      UPDATE public.horario_atencion SET activo = true WHERE id_horario = v_hor_c;
      v_txt := 'permitido';
    EXCEPTION WHEN OTHERS THEN
      v_txt := SQLSTATE;
    END;
    IF v_txt <> '23514' THEN
      fallas := fallas || ('6: reactivó horario con profesional inactivo: ' || v_txt);
    END IF;
  END IF;

  -- 7. Suspender una barbería (activa = false, eliminada_at IS NULL) también desactiva sus horarios
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_usuario, 'role', 'authenticated')::text, true);
  v_d := public.registrar_barberia('Prueba Horario D', 'prueba-hor-d-' || v_suf, v_plan, 'Central', 'Calle 4', 'Valdivia');
  UPDATE public.suscripcion SET estado = 'activa', fecha_termino = NULL WHERE id_barberia = v_d;
  SELECT id_sucursal INTO v_suc_d FROM public.sucursal WHERE id_barberia = v_d;
  INSERT INTO public.profesional (id_barberia, id_profesional, activo) VALUES (v_d, v_usuario, true);
  INSERT INTO public.profesional_sucursal (id_barberia, id_profesional, id_sucursal) VALUES (v_d, v_usuario, v_suc_d);
  INSERT INTO public.horario_atencion (id_barberia, id_profesional, id_sucursal, dia_semana, hora_inicio, hora_fin, activo)
  VALUES (v_d, v_usuario, v_suc_d, 2, '09:00', '18:00', true)
  RETURNING id_horario INTO v_hor_d;

  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  UPDATE public.barberia SET activa = false WHERE id_barberia = v_d;

  IF EXISTS (SELECT 1 FROM public.horario_atencion WHERE id_barberia = v_d AND activo) THEN
    fallas := fallas || '7a: horario sigue activo tras suspender barbería'::text;
  END IF;

  BEGIN
    UPDATE public.horario_atencion SET activo = true WHERE id_horario = v_hor_d;
    v_txt := 'permitido';
  EXCEPTION WHEN OTHERS THEN
    v_txt := SQLSTATE;
  END;
  IF v_txt <> '23514' THEN
    fallas := fallas || ('7b: reactivó horario en barbería suspendida: ' || v_txt);
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_dueno_b, 'role', 'authenticated')::text, true);
  v_e := public.registrar_barberia('Prueba Horario E', 'prueba-hor-e-' || v_suf, v_plan, 'Central', 'Calle 5', 'Valdivia');
  UPDATE public.suscripcion SET estado = 'activa', fecha_termino = NULL WHERE id_barberia = v_e;
  SELECT id_sucursal INTO v_suc_e FROM public.sucursal WHERE id_barberia = v_e;
  INSERT INTO public.invitacion (id_barberia, correo, rol) VALUES (v_e, v_email, 'profesional')
  RETURNING token INTO v_token_e;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_usuario, 'role', 'authenticated')::text, true);
  PERFORM public.responder_invitacion(v_token_e, true);
  BEGIN
    INSERT INTO public.horario_atencion (id_barberia, id_profesional, id_sucursal, dia_semana, hora_inicio, hora_fin, activo)
    VALUES (v_e, v_usuario, v_suc_e, 2, '09:00', '18:00', true);
  EXCEPTION WHEN OTHERS THEN
    fallas := fallas || ('7c: fallo horario en E tras suspender D: ' || SQLSTATE || ' ' || SQLERRM);
  END;

  RAISE EXCEPTION '%', CASE WHEN fallas = '{}' THEN 'OK' ELSE 'FALLA: ' || array_to_string(fallas, ' | ') END;
END $$;
