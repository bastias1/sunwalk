import { notFound } from "next/navigation";
import { getBarberiaCached } from "@/lib/barberia-server";
import { getAgendarInicialCached } from "@/lib/cache-publico";
import { AgendarClient } from "./agendar-client";

export default async function AgendarPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ sucursal?: string }>;
}) {
  const [{ slug }, { sucursal }] = await Promise.all([params, searchParams]);
  const barberia = await getBarberiaCached(slug);
  if (!barberia) notFound();

  const { sucursales, initialSucursalId, initialBarbers } = await getAgendarInicialCached(
    barberia.id_barberia,
    sucursal
  );

  return (
    <AgendarClient
      initialSucursales={sucursales}
      initialSucursalId={initialSucursalId}
      initialBarbers={initialBarbers}
      sucursalParam={sucursal ?? null}
    />
  );
}
