import { Skeleton } from "@/components/ui/skeleton";

export default function TiendaLoading() {
  return (
    <main className="space-y-6">
      <div className="flex items-end justify-between">
        <Skeleton className="h-10 w-36" />
        <Skeleton className="h-5 w-24" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="overflow-hidden rounded-2xl border border-border">
            <Skeleton className="aspect-square w-full" />
            <div className="space-y-2 p-3 sm:p-4">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-6 w-24" />
              <Skeleton className="h-11 w-full" />
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
