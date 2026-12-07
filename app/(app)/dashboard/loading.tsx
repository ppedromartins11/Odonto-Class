function Skeleton({ className }: { className: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-lg bg-secondary motion-reduce:animate-none ${className}`} />;
}

export default function DashboardLoading() {
  return (
    <div className="mx-auto max-w-7xl space-y-5" aria-busy="true">
      <p className="sr-only" role="status">Carregando Dashboard</p>
      <div className="space-y-2">
        <Skeleton className="h-8 w-64 max-w-full" />
        <Skeleton className="h-4 w-52 max-w-full" />
      </div>
      <div className="space-y-3">
        <Skeleton className="h-5 w-48 max-w-full" />
        <Skeleton className="h-4 w-64 max-w-full" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
          {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-20" />)}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-28" />)}
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(19rem,1fr)]">
        <Skeleton className="h-96" />
        <div className="space-y-5"><Skeleton className="h-52" /><Skeleton className="h-40" /></div>
      </div>
      <Skeleton className="h-48" />
    </div>
  );
}
