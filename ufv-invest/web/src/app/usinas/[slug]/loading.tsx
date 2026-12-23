import { Container, cx } from "@/components/ui";
import { LoadingStatus } from "@/components/plant/dashboard/LoadingStatus";

/** Esqueleto com a mesma geometria do painel (evita salto de layout quando os dados chegam). */
function Bone({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-lg bg-surface-3 motion-reduce:animate-none", className)} />;
}

export default function Loading() {
  return (
    <Container className="pt-5">
      <div aria-busy="true">
        <Bone className="h-3.5 w-48" />
        <div className="mt-3 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0">
            <div className="flex gap-2">
              <Bone className="h-6 w-24 rounded-full" />
              <Bone className="h-6 w-20 rounded-full" />
            </div>
            <Bone className="mt-4 h-10 w-3/4 max-w-md sm:h-12" />
            <Bone className="mt-3 h-4 w-64 max-w-full" />
            <div className="mt-4 flex flex-wrap gap-2">
              {Array.from({ length: 4 }, (_, i) => (
                <Bone key={i} className="h-7 w-36 rounded-full" />
              ))}
            </div>

            <div className="glass mt-6 rounded-[var(--radius)] p-5 sm:p-6">
              <LoadingStatus />
              <div className="mt-5 grid gap-6 md:grid-cols-2">
                <div>
                  <Bone className="h-4 w-40" />
                  <Bone className="mt-3 h-12 w-44" />
                  <Bone className="mt-6 h-2 w-full rounded-full" />
                  <Bone className="mt-3 h-3 w-56" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {Array.from({ length: 4 }, (_, i) => (
                    <Bone key={i} className="h-[76px] rounded-xl" />
                  ))}
                </div>
              </div>
              <div className="mt-6 grid gap-5 border-t border-line pt-5 lg:grid-cols-[1fr_auto]">
                <div>
                  <Bone className="h-3 w-24" />
                  <Bone className="mt-2 h-6 w-40" />
                  <Bone className="mt-3 h-2.5 w-full rounded-full" />
                </div>
                <div className="flex gap-2">
                  <Bone className="h-12 flex-1 lg:w-36" />
                  <Bone className="h-12 flex-1 lg:w-36" />
                </div>
              </div>
            </div>

            <div className="mt-8 flex gap-2 overflow-hidden">
              {Array.from({ length: 6 }, (_, i) => (
                <Bone key={i} className="h-8 w-24 shrink-0 rounded-full" />
              ))}
            </div>
            <Bone className="mt-8 h-[200px] rounded-[var(--radius)] sm:h-[280px]" />
          </div>
          <div className="hidden space-y-4 lg:block">
            <Bone className="h-[360px] rounded-[var(--radius)]" />
            <Bone className="h-[200px] rounded-[var(--radius)]" />
          </div>
        </div>
      </div>
    </Container>
  );
}
