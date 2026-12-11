import { createClient } from "@/utils/supabase/server";
import { createServiceRoleClient } from "@/utils/supabase/service-role";
import { getBarberiaPublicaCached } from "@/lib/cache-publico";
import { Order } from "mercadopago";
import { crearOrder, estadoPagoDesdeOrder, mensajeRechazo, mercadoPagoClient, registrarPagoOrder } from "@/lib/pagos";
import { SinMercadoPago, tokenBarberia } from "@/lib/mercadopago-barberia";
import { armarOrden } from "@/lib/orden-mp";
import { one } from "@/lib/utils";
import { normalizarRut } from "@/lib/rut";

const TIPOS_TARJETA = ["credit_card", "debit_card", "prepaid_card"];

// Paga un pedido pendiente con Checkout API (Orders API). El monto sale del
// pedido en la base; del navegador solo llegan el token de la tarjeta y su medio de pago.
export async function POST(request: Request) {
    try {
        const [body, supabase] = await Promise.all([
            request.json().catch(() => ({})),
            createClient(),
        ]);

        const [{ data: { user } }, barberia] = await Promise.all([
            supabase.auth.getUser(),
            getBarberiaPublicaCached(String(body.barberia ?? '')),
        ]);
        if (!user) {
            return Response.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const token = typeof body.token === 'string' ? body.token : '';
        const paymentMethodId = typeof body.paymentMethodId === 'string' ? body.paymentMethodId : '';
        const idPedido = Number(body.pedido);
        if (!token || !paymentMethodId || !Number.isInteger(idPedido)) {
            return Response.json({ error: 'Faltan los datos de la tarjeta' }, { status: 400 });
        }
        const tipo = TIPOS_TARJETA.includes(body.paymentMethodType) ? body.paymentMethodType : 'credit_card';

        if (!barberia) {
            return Response.json({ error: 'Barbería no encontrada' }, { status: 404 });
        }

        // El staff también puede leer pedidos ajenos: se exige que sea del comprador
        const { data: pedido } = await supabase
            .from('pedido')
            .select('id_pedido, monto_total, estado, estado_pago')
            .eq('id_barberia', barberia.id_barberia)
            .eq('id_pedido', idPedido)
            .eq('id_cliente', user.id)
            .maybeSingle();

        if (!pedido) {
            return Response.json({ error: 'Pedido no encontrado' }, { status: 404 });
        }
        if (pedido.estado_pago === 'pagado') {
            return Response.json({ estado: 'aprobado' });
        }
        if (pedido.estado !== 'pendiente' || !(Number(pedido.monto_total) > 0)) {
            return Response.json({ error: 'Este pedido ya no se puede pagar' }, { status: 409 });
        }

        // Token del vendedor, pago pendiente previo, líneas y datos del comprador en paralelo
        const admin = createServiceRoleClient();
        let accessToken: string;
        let enCurso: { id_transaccion_externa: string } | null;
        let lineas: Array<{ id_producto: number; cantidad: number; precio_unitario: number; producto: unknown }> | null;
        let comprador: { nombre: string; apellido: string | null; created_at: string } | null;

        try {
            const [tok, enCursoRes, lineasRes, compradorRes] = await Promise.all([
                tokenBarberia(admin, barberia.id_barberia),
                supabase
                    .from('pago')
                    .select('id_transaccion_externa')
                    .eq('id_barberia', barberia.id_barberia)
                    .eq('id_pedido', pedido.id_pedido)
                    .eq('estado', 'pendiente')
                    .like('id_transaccion_externa', 'ORD%') // los pagos antiguos de Checkout Pro no son orders
                    .limit(1)
                    .maybeSingle(),
                supabase.from('detalle_pedido')
                    .select('id_producto, cantidad, precio_unitario, producto:producto!detalle_pedido_producto_fkey (nombre, descripcion)')
                    .eq('id_barberia', barberia.id_barberia).eq('id_pedido', pedido.id_pedido),
                supabase.from('usuario').select('nombre, apellido, created_at').eq('id_usuario', user.id).maybeSingle(),
            ]);
            accessToken = tok;
            enCurso = enCursoRes.data;
            lineas = lineasRes.data;
            comprador = compradorRes.data;
        } catch (error) {
            if (error instanceof SinMercadoPago) {
                return Response.json({ error: 'Esta barbería aún no habilita pagos en línea.' }, { status: 409 });
            }
            throw error;
        }

        // Un intento anterior aún en proceso podría aprobarse después: se consulta a
        // Mercado Pago antes de cobrar de nuevo, para no cobrar dos veces el mismo pedido
        if (enCurso) {
            const anterior = await new Order(mercadoPagoClient(accessToken)).get({ id: enCurso.id_transaccion_externa });
            await registrarPagoOrder(admin, anterior, barberia.id_barberia);
            const estadoAnterior = estadoPagoDesdeOrder(anterior.status);
            if (estadoAnterior === 'pendiente' || estadoAnterior === 'aprobado') {
                return Response.json({ estado: estadoAnterior, orderId: anterior.id });
            }
        }

        // CLP no tiene decimales: Orders API rechaza "15990.00" (does not match pattern)
        const monto = String(Math.round(Number(pedido.monto_total)));
        // En pruebas Orders API exige que el pagador sea un usuario de prueba comprador
        const email = process.env.MERCADOPAGO_TEST_PAYER_EMAIL || user.email;

        // Va como header X-Meli-Session-Id: solo caracteres seguros. Mide ~230 ("armor.<hex>.<hex>"), con margen
        const deviceId = typeof body.deviceId === 'string' && /^[\w.:-]{1,1000}$/.test(body.deviceId) ? body.deviceId : undefined;

        const resultado = await crearOrder(accessToken, armarOrden({
            idPedido: pedido.id_pedido,
            monto,
            barberia: barberia.nombre,
            email,
            comprador: {
                nombre: comprador?.nombre || user.email?.split('@')[0] || 'Cliente',
                apellido: comprador?.apellido ?? null,
                registradoEn: comprador?.created_at ?? null,
                // Va directo a Mercado Pago: no se guarda ni se escribe en el log. Si no es válido, se omite sin frenar el pago
                rut: normalizarRut(body.rut),
            },
            items: (lineas ?? []).map((l) => {
                const producto = one<{ nombre: string; descripcion: string | null }>(l.producto);
                return {
                    idProducto: l.id_producto,
                    nombre: producto?.nombre ?? `Producto ${l.id_producto}`,
                    descripcion: producto?.descripcion,
                    cantidad: l.cantidad,
                    precioUnitario: Number(l.precio_unitario),
                };
            }),
            pago: { metodoId: paymentMethodId, tipo, token },
        }), `pedido-${pedido.id_pedido}-${token}`, deviceId);

        // 402: la order se creó pero el pago falló; crearOrder la recupera y se registra igual
        const order = resultado.order;
        if (!order) {
            console.error('Checkout API - Mercado Pago order error:', resultado.error,
                { paymentMethodId, tipo, tokenLength: token.length });
            return Response.json({ error: 'No se pudo procesar el pago. Revisa los datos de la tarjeta e intenta nuevamente.' }, { status: 502 });
        }

        await registrarPagoOrder(createServiceRoleClient(), order, barberia.id_barberia);

        const estado = estadoPagoDesdeOrder(order.status);
        const detalle = order.transactions?.payments?.[0]?.status_detail ?? order.status_detail;
        return Response.json({
            estado,
            orderId: order.id,
            ...(estado === 'rechazado' ? { error: mensajeRechazo(detalle) } : {}),
        });
    } catch (error) {
        console.error(error);
        return Response.json({ error: 'Error al procesar el pago' }, { status: 500 });
    }
}
