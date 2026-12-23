import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-md bg-muted opacity-[0.48] animate-[polySkelPulse_1000ms_ease-in-out_250ms_infinite] motion-reduce:animate-none motion-reduce:opacity-100",
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton };
