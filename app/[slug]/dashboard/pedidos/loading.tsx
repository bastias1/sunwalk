import { DashboardTableSkeleton } from "@/components/dashboard/loading-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default function PedidosLoading() {
  return (
    <div className="p-6 space-y-6">
      <Skeleton className="h-9 w-56" />
      <DashboardTableSkeleton />
    </div>
  );
}
