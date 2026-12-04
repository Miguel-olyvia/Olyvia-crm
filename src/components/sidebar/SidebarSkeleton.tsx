import { memo } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import olyviaMascot from "@/assets/olyvia-mascot.png";
import { cn } from "@/lib/utils";

/** O menu lateral enquanto as permissões carregam: a mesma coluna (marca + linhas com ícone e texto). */
export const SidebarSkeleton = memo(function SidebarSkeleton({ movel = false }: { movel?: boolean }) {
  return (
    <aside
      data-app-sidebar="true"
      aria-busy="true"
      className={cn(
        "flex flex-col bg-sidebar text-sidebar-foreground",
        movel ? "h-full w-full" : "fixed left-0 top-0 z-[400] h-screen w-60 border-r border-sidebar-border",
      )}
    >
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-4">
        <img src={olyviaMascot} alt="" aria-hidden="true" className="h-8 w-8 object-contain" />
        <span className="text-[15px] font-semibold tracking-tight">Olyvia</span>
      </div>
      <div className="flex-1 space-y-1 overflow-hidden px-3 py-3">
        {Array.from({ length: 7 }).map((_, i) => (
          <div key={i} className="flex min-h-10 items-center gap-3 px-3">
            <Skeleton className="h-5 w-5 rounded-md bg-sidebar-accent/60" />
            <Skeleton className="h-3.5 rounded bg-sidebar-accent/60" style={{ width: `${55 + ((i * 17) % 35)}%` }} />
          </div>
        ))}
      </div>
    </aside>
  );
});

export default SidebarSkeleton;
