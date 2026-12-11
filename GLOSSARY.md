# Glossary

Domain terms used in the code. Names stay in Spanish where the code uses them.

**Membresía** (`Membresia`, table `usuario_barberia`): a user's role in one barbería (`admin`, `profesional` or `cliente`). One user can hold several, one per barbería. Only active memberships of active barberías count.

**Superadmin**: platform administrator (`usuario.rol = 'superadmin'`). Global, not tied to a barbería; reaches `/admin`.

**Acceso** (`Acceso`, `lib/acceso.ts`): the answer to "who is this signed-in user and where do they go": `{ esSuperadmin, membresias, destino }`. Resolved in one place by `resolverAcceso()`; callers never assemble it themselves.

**Destino**: the path a user lands on after signing in. Rules, in order: a safe internal `?next=`; else with an origin barbería, its dashboard for its staff and its public page for everyone else; else `/admin` for a superadmin, the dashboard for staff of exactly one barbería, and `/cuenta` for the rest.

**Personal** (staff): `admin` or `profesional` members of a barbería. A superadmin is not staff of any barbería, to protect its clients' privacy.

**Cuenta**: the signed-in user's own area, shared across every barbería: profile, reservas, compras, direcciones, barberías and seguridad. Not tied to one barbería.

**Compra**: a pedido as its buyer sees it. Same record; "pedido" is the barbería's word, "compra" the client's.

**Suscripción** (`suscripcion`, `lib/suscripcion.ts`): a barbería's contract with a plan. The current one is the most recent row (`ultimaSuscripcion`); callers never query it themselves.

**Vigencia**: a suscripción is in force while its `estado` is `prueba` or `activa` and `fecha_termino` is null or not past. "Today" is the `America/Santiago` date (`DEFAULT_TZ`), not UTC. `estadoSuscripcion()` is the only TypeScript rule; the DB enforces the same one on modules.

**Gracia** (`DIAS_GRACIA`, 5): extra days of vigencia after each approved charge, in case the next one is late.

**Cortesía**: active suscripción with no Mercado Pago charge, granted by a superadmin. Cannot be set while a renovación automática exists.

**Renovación automática**: the suscripción's Mercado Pago preapproval (`id_suscripcion_externa`). Cancelling it, by the owner or by webhook, is one transition: the suscripción stays in force until `fecha_termino` and the owner is told once.

**Reserva agendada**: a reserva just created, still `pendiente`. Not "confirmada".

**Confirmada**: the client said they will attend, from the link in their email. Only this estado is called "confirmada".

**Cancelación por la barbería**: staff cancelling a reserva before it starts. It has no deadline (unlike the client's) and may carry a motivo that the client reads in their email. Once the reserva has started it can no longer be cancelled.

**Asistió / Ausente**: the staff names for the estados `completada` and `no_asistio`. Only marked once the reserva has started.

**Corrección de asistencia**: staff switching a marked reserva between Asistió and Ausente, up to 3 days after it started. The first mark has no time limit.

**Reseña archivada**: a reseña whose reserva was corrected from Asistió to Ausente. Hidden from the public and from ratings; it comes back if the reserva is corrected to Asistió again.

**Apariencia**: how a barbería's public pages look, as chosen by its admin: Secciones, Modo, Tema and Diseño.

**Sección**: one block of the barbería's home page that can be shown, hidden and reordered. The encabezado (header) is not one: it is always first.

**Modo**: light, dark or automatic (follows the visitor's device). Not part of the Tema.

**Tema**: colors, font and card style of the barbería's public pages.

**Diseño**: how the home page arranges the encabezado and the Secciones. A foto de portada is the banner of one of the diseños.
