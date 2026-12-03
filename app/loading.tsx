import Image from "next/image";

export default function RootLoading() {
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-background p-6 text-foreground">
      <div className="flex flex-col items-center gap-4 rounded-2xl border border-[var(--border)] bg-white px-8 py-7 shadow-xs">
        <div className="relative flex h-12 w-12 items-center justify-center rounded-xl bg-brand-cyan-deep/10 p-2">
          <Image
            src="/images/zirium-mark.jpg"
            alt="Zirium logo"
            width={32}
            height={32}
            className="h-8 w-auto object-contain"
            priority
          />
          <span
            aria-hidden="true"
            className="absolute inset-0 animate-ping rounded-xl border-2 border-brand-cyan/30"
          />
        </div>
        <div className="text-center">
          <p className="text-sm font-semibold text-foreground">
            Loading ZiriumAI Lead Dashboard…
          </p>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Preparing your workspace
          </p>
        </div>
      </div>
    </div>
  );
}
