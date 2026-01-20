import { cn } from '@/lib/utils';

interface SkeletonProps {
  className?: string;
}

export const Skeleton = ({ className }: SkeletonProps) => (
  <div className={cn("bg-muted rounded-lg shimmer", className)} />
);

export const CardSkeleton = () => (
  <div className="animate-fade-in-up">
    <div className="rounded-2xl p-6 bg-gradient-to-br from-muted to-muted/80 shadow-xl overflow-hidden">
      <div className="relative space-y-6">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <Skeleton className="w-10 h-10 rounded-full" />
            <Skeleton className="w-24 h-4" />
          </div>
          <div className="flex items-center gap-1">
            <Skeleton className="w-8 h-8 rounded-full" />
            <Skeleton className="w-8 h-8 rounded-full" />
            <Skeleton className="w-8 h-8 rounded-full" />
          </div>
        </div>
        
        <div className="space-y-2">
          <Skeleton className="w-16 h-3" />
          <Skeleton className="w-full h-6" />
        </div>
        
        <div className="flex justify-between items-end">
          <div className="space-y-2">
            <Skeleton className="w-20 h-3" />
            <Skeleton className="w-32 h-4" />
          </div>
          <div className="text-right space-y-2">
            <Skeleton className="w-10 h-3 ml-auto" />
            <Skeleton className="w-16 h-4" />
          </div>
        </div>
      </div>
    </div>
    <div className="mt-3 px-2 flex items-center justify-between">
      <Skeleton className="w-28 h-3" />
      <Skeleton className="w-12 h-5 rounded-full" />
    </div>
  </div>
);

export const BankSkeleton = () => (
  <div className="animate-fade-in-up">
    <div className="rounded-2xl p-5 bg-gradient-to-br from-muted to-muted/80 shadow-xl">
      <div className="flex items-start justify-between mb-4">
        <div className="flex items-center gap-3">
          <Skeleton className="w-10 h-10 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="w-28 h-5" />
            <Skeleton className="w-16 h-3" />
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Skeleton className="w-8 h-8 rounded-full" />
          <Skeleton className="w-8 h-8 rounded-full" />
        </div>
      </div>
      
      <div className="space-y-3">
        <div>
          <Skeleton className="w-12 h-3 mb-1" />
          <Skeleton className="w-full h-10 rounded-lg" />
        </div>
        <div>
          <Skeleton className="w-16 h-3 mb-1" />
          <Skeleton className="w-full h-10 rounded-lg" />
        </div>
        <div className="flex gap-4">
          <div className="flex-1">
            <Skeleton className="w-16 h-3 mb-1" />
            <Skeleton className="w-full h-10 rounded-lg" />
          </div>
          <div className="flex-1">
            <Skeleton className="w-8 h-3 mb-1" />
            <Skeleton className="w-full h-10 rounded-lg" />
          </div>
        </div>
      </div>
    </div>
    <Skeleton className="mt-2 mx-2 w-28 h-3" />
  </div>
);

export const CheckoutSkeleton = () => (
  <div className="animate-fade-in-up rounded-2xl bg-card p-4 shadow-lg">
    <div className="flex gap-4">
      <Skeleton className="w-20 h-20 rounded-xl" />
      <div className="flex-1 min-w-0 space-y-2">
        <Skeleton className="w-3/4 h-5" />
        <Skeleton className="w-20 h-7" />
        <Skeleton className="w-24 h-3" />
      </div>
      <Skeleton className="w-8 h-8 rounded-full" />
    </div>
    <div className="mt-3 flex gap-2">
      <Skeleton className="flex-1 h-10 rounded-xl" />
      <Skeleton className="w-10 h-10 rounded-xl" />
    </div>
  </div>
);

export const CardsLoadingSkeleton = () => (
  <div className="space-y-6">
    {[0, 1, 2].map((i) => (
      <div key={i} style={{ animationDelay: `${i * 0.1}s` }}>
        <CardSkeleton />
      </div>
    ))}
  </div>
);

export const BanksLoadingSkeleton = () => (
  <div className="space-y-4">
    {[0, 1].map((i) => (
      <div key={i} style={{ animationDelay: `${i * 0.1}s` }}>
        <BankSkeleton />
      </div>
    ))}
  </div>
);

export const CheckoutsLoadingSkeleton = () => (
  <div className="space-y-4">
    {[0, 1, 2].map((i) => (
      <div key={i} style={{ animationDelay: `${i * 0.1}s` }}>
        <CheckoutSkeleton />
      </div>
    ))}
  </div>
);
