"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * A panel that slides over the right side of the page. It is a route (see cases/@panel), so the
 * URL is shareable and Back closes it. Escape, the close button and the backdrop all go back.
 */
export function Drawer({ title, children }: { title: string; children: React.ReactNode }) {
  const router = useRouter();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") router.back();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [router]);

  return (
    <div className="fixed inset-0 z-30">
      <button
        type="button"
        aria-label="Close panel"
        tabIndex={-1}
        onClick={() => router.back()}
        className="absolute inset-0 h-full w-full cursor-default bg-slate-900/30 dark:bg-black/50"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="absolute inset-y-0 right-0 flex w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <span className="text-sm text-slate-500">{title}</span>
          <button
            ref={closeRef}
            type="button"
            onClick={() => router.back()}
            className="rounded-md px-2 py-1 text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Close <kbd className="ml-1 text-xs text-slate-400">Esc</kbd>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
      </aside>
    </div>
  );
}
