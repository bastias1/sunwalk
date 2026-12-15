-- HU-05/HU-17: al desactivar una barbería, membresía o profesional se desactivan sus horarios,
-- liberando la restricción horario_atencion_sin_solape para otras barberías.
-- Termina SIEMPRE en una excepción (no queda nada escrito). Pasa si el mensaje empieza con "OK".
DO $$
DECLARE
  v_usuario uuid; v_email text; v_dueno_b uuid;
  v_plan bigint;
  v_a uuid; v_b uuid; v_c uuid; v_d uuid; v_e uuid;
  v_suc_a bigint; v_suc_b bigint; v_suc_c bigint; v_suc_d bigint; v_suc_e bigint;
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
  LEFT JOIN public.plan_limite pl ON pl.id_plan = ps.id_plan
    AND pl.id_tipo_limite = (SELECT id_tipo_limite FROM public.tipo_limite WHERE codigo = 'max_profesionales')
  WHERE ps.activo AND (pl.valor IS NULL OR pl.valor >= 2)
  ORDER BY ps.es_plan_prueba DESC, coalesce(pl.valor, 999999) DESC
  LIMIT 1;

  IF v_usuario IS NULL OR v_dueno_b IS NULL OR v_plan IS NULL THEN
    RAISE EXCEPTION 'FALLA: faltan dos usuarios no superadmin y un plan activo con >=2 profesionales';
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

  -- 3. Mientras sigue activo en B, un horario superpuesto en barbería C debe seguir rechazándose (23P01)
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
    VALUES (v_c, v_usuario, v_suc_c, 1, '10:00', '14:00', true);
    v_txt := 'permitido';
  EXCEPTION WHEN OTHERS THEN
    v_txt := SQLSTATE;
  END;
  IF v_txt <> '23P01' THEN
    fallas := fallas || ('3: solape entre barberías activas devolvió: ' || v_txt);
  END IF;

  -- 4. Desactivar profesional en B desactiva sus horarios y libera el tramo para C
  UPDATE public.profesional SET activo = false WHERE id_barberia = v_b AND id_profesional = v_usuario;
  IF EXISTS (SELECT 1 FROM public.horario_atencion WHERE id_barberia = v_b AND id_profesional = v_usuario AND activo) THEN
    fallas := fallas || '4a: horario sigue activo al desactivar profesional'::text;
  END IF;
  BEGIN
    INSERT INTO public.horario_atencion (id_barberia, id_profesional, id_sucursal, dia_semana, hora_inicio, hora_fin, activo)
    VALUES (v_c, v_usuario, v_suc_c, 1, '10:00', '14:00', true)
    RETURNING id_horario INTO v_hor_c;
  EXCEPTION WHEN OTHERS THEN
    fallas := fallas || ('4b: no pudo insertar en C tras desactivar B: ' || SQLSTATE || ' ' || SQLERRM);
  END;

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

  -- 7. Suspender una barbería (activa = false, eliminada_at IS NULL) también desactiva sus horarios y libera el tramo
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
