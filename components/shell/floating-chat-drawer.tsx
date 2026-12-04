"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Maximize2, MessageSquare, X } from "lucide-react";
import { TeamChatView } from "@/components/chat/team-chat-view";

export function FloatingChatDrawer({
  open,
  onOpenChange,
  unreadCount,
  hideButton = false,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  unreadCount: number;
  hideButton?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onOpenChange(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  return (
    <>
      {/* Floating bottom-right launcher button */}
      {!hideButton && !open ? (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          aria-label={
            unreadCount > 0
              ? `Open Team Chat (${unreadCount} unread messages)`
              : "Open Team Chat"
          }
          className="fixed right-5 bottom-5 z-40 inline-flex h-12 cursor-pointer items-center gap-2 rounded-full bg-[var(--primary)] px-4 text-sm font-medium text-white shadow-lg transition-transform hover:scale-[1.02] hover:bg-[var(--primary-hover)]"
        >
          <MessageSquare className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Team Chat</span>
          {unreadCount > 0 ? (
            <span className="rounded-full bg-amber-300 px-2 py-0.5 text-xs font-semibold text-slate-950">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          ) : null}
        </button>
      ) : null}

      {/* Slide-over panel */}
      {open ? (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Team Chat panel"
          onClick={(e) => {
            if (e.target === e.currentTarget) onOpenChange(false);
          }}
        >
          <div className="flex h-full w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--background)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3">
              <div className="flex items-center gap-2">
                <MessageSquare
                  className="h-4 w-4 text-[var(--primary)]"
                  aria-hidden="true"
                />
                <h2 className="text-sm font-semibold text-[var(--foreground)]">
                  Team Chat
                </h2>
              </div>
              <div className="flex items-center gap-1">
                <Link
                  href="/chat"
                  onClick={() => onOpenChange(false)}
                  aria-label="Open full-page Team Chat"
                  title="Open full page"
                  className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)]"
                >
                  <Maximize2 className="h-4 w-4" aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  aria-label="Close Team Chat"
                  className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              <TeamChatView />
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
