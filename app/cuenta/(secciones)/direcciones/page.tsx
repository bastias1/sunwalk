import { EncabezadoSeccion } from "@/components/cuenta/secciones";
import { AddressManager } from "@/components/profile/address-manager";
import { requireCuenta } from "@/lib/cuenta";

export const dynamic = "force-dynamic";

export default async function DireccionesPage() {
  const { supabase, user } = await requireCuenta("/cuenta/direcciones");
  const { data } = await supabase
    .from("direccion_usuario")
    .select("id:id_direccion, nombre_etiqueta, calle, depto, comuna, ciudad, region, telefono, created_at")
    .eq("id_usuario", user.id)
    .order("created_at", { ascending: false });

  return (
    <>
      <EncabezadoSeccion titulo="Direcciones" descripcion="Para elegirlas rápido al pedir un despacho." />
      <AddressManager initialAddresses={data ?? []} />
    </>
  );
}
