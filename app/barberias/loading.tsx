import { Skeleton } from "@/components/ui/skeleton";

export default function BarberiasLoading() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="h-16 border-b border-border" />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 md:py-14 space-y-8">
        <div className="space-y-3">
          <Skeleton className="h-12 w-80 max-w-full" />
          <Skeleton className="h-6 w-96 max-w-full" />
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_14rem_auto]">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-28" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
      </main>
    </div>
  );
}
