import { Skeleton } from "@/components/ui/skeleton";

export default function BarberiaPublicaLoading() {
  return (
    <div className="pagina-barberia min-h-dvh bg-background text-foreground">
      <div className="h-16 border-b border-border" />
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 space-y-6">
        <Skeleton className="h-16 w-48" />
        <Skeleton className="h-12 w-3/4 max-w-xl" />
        <Skeleton className="h-5 w-64" />
        <div className="flex gap-3 pt-2">
          <Skeleton className="h-12 w-44" />
          <Skeleton className="h-12 w-40" />
        </div>
      </div>
    </div>
  );
}
