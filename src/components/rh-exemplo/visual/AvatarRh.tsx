/**
 * O avatar quadrado de cantos suaves com as iniciais, num de cinco tons (escolhido pelo id, para a mesma pessoa ter sempre o
 * mesmo). Decorativo: o nome está ao lado, em texto.
 */
import { cn } from "@/lib/utils";

const TONS = [
  "bg-primary/10 text-violet-700 dark:bg-primary/20 dark:text-violet-300",
  "bg-accent/10 text-pink-700 dark:bg-accent/20 dark:text-pink-300",
  "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
] as const;

function tomDoId(id: string): string {
  let soma = 0;
  for (let i = 0; i < id.length; i += 1) soma = (soma * 31 + id.charCodeAt(i)) >>> 0;
  return TONS[soma % TONS.length] ?? TONS[0];
}

export function AvatarRh({ id, iniciais, className }: { id: string; iniciais: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-[38px] shrink-0 select-none items-center justify-center rounded-xl text-[13px] font-bold",
        tomDoId(id),
        className,
      )}
    >
      {iniciais}
    </span>
  );
}
