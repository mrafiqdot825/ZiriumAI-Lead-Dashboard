"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import {
  AtSign,
  Check,
  ChevronUp,
  Edit3,
  ExternalLink,
  Link2,
  MessageSquare,
  Send,
  Trash2,
  X,
} from "lucide-react";
import {
  apiFetch,
  useBootstrap,
  useDeleteChatMessage,
  useEditChatMessage,
  useMarkChatRead,
  useLeadSearch,
  useSendChatMessage,
} from "@/lib/api/queries";
import type {
  ChatMessageItem,
  ChatMessagesResponse,
  ChatUserItem,
} from "@/lib/api/types";

function formatChatTime(iso: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function TeamChatView() {
  const { data: bootstrap } = useBootstrap();
  const currentUser = bootstrap?.user;
  const timezone = bootstrap?.timezone || "Asia/Karachi";

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [users, setUsers] = useState<ChatUserItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextBeforeId, setNextBeforeId] = useState<number | null>(null);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pollStatus, setPollStatus] = useState<"live" | "reconnecting">("live");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Composer state
  const [draftBody, setDraftBody] = useState("");
  const [mentionedIds, setMentionedIds] = useState<number[]>([]);
  const [attachedLead, setAttachedLead] = useState<{
    id: number;
    display_name: string;
    company_name: string | null;
  } | null>(null);
  const [showLeadPicker, setShowLeadPicker] = useState(false);
  const [leadSearchQ, setLeadSearchQ] = useState("");

  // Edit state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingBody, setEditingBody] = useState("");

  const lastIdRef = useRef<number>(0);
  const lastMarkedReadRef = useRef<number>(0);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const sendMutation = useSendChatMessage();
  const editMutation = useEditChatMessage();
  const deleteMutation = useDeleteChatMessage();
  const { mutate: markChatRead } = useMarkChatRead();
  const leadSearch = useLeadSearch(showLeadPicker ? leadSearchQ : "");

  const markUpToDate = useCallback(
    (maxId: number) => {
      if (maxId <= 0 || maxId <= lastMarkedReadRef.current) return;
      lastMarkedReadRef.current = maxId;
      markChatRead({ last_read_msg: maxId });
    },
    [markChatRead],
  );

  // Initial load
  useEffect(() => {
    let cancelled = false;
    async function loadInitial() {
      setLoadingInitial(true);
      setErrorMsg(null);
      try {
        const res = await apiFetch<ChatMessagesResponse>(
          "/api/v1/chat/messages",
          {
            cache: "no-cache",
          },
        );
        if (cancelled) return;
        setMessages(res.messages);
        setUsers(res.users ?? []);
        setHasMore(res.has_more);
        setNextBeforeId(res.next_before_id);
        lastMarkedReadRef.current = res.last_read_msg ?? 0;
        const maxId =
          res.messages.length > 0
            ? res.messages[res.messages.length - 1].id
            : 0;
        lastIdRef.current = maxId;
        if (maxId > 0) {
          markUpToDate(maxId);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : "Failed to load team chat.",
          );
        }
      } finally {
        if (!cancelled) setLoadingInitial(false);
      }
    }
    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, [markUpToDate]);

  // Adaptive polling: 4s visible, 30s hidden, exponential backoff up to 60s on error
  useEffect(() => {
    if (loadingInitial) return;
    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let errorStreak = 0;

    function nextDelayMs(): number {
      const base =
        typeof document !== "undefined" && document.visibilityState === "hidden"
          ? 30_000
          : 4_000;
      if (errorStreak === 0) return base;
      return Math.min(60_000, base * Math.pow(2, errorStreak));
    }

    async function pollOnce() {
      if (cancelled) return;
      try {
        const res = await apiFetch<ChatMessagesResponse>(
          `/api/v1/chat/messages?after_id=${lastIdRef.current}`,
          { cache: "no-store" },
        );
        if (cancelled) return;
        errorStreak = 0;
        setPollStatus("live");
        if (res.messages.length > 0) {
          setMessages((prev) => {
            const byId = new Map(prev.map((m) => [m.id, m]));
            for (const m of res.messages) {
              byId.set(m.id, m);
            }
            return Array.from(byId.values()).sort((a, b) => a.id - b.id);
          });
          const newestId = res.messages[res.messages.length - 1].id;
          if (newestId > lastIdRef.current) {
            lastIdRef.current = newestId;
            if (document.visibilityState === "visible") {
              markUpToDate(newestId);
            }
          }
        }
      } catch {
        errorStreak = Math.min(errorStreak + 1, 5);
        if (!cancelled) setPollStatus("reconnecting");
      } finally {
        if (!cancelled) {
          timerId = setTimeout(() => void pollOnce(), nextDelayMs());
        }
      }
    }

    function handleVisibility() {
      if (document.visibilityState === "visible") {
        if (lastIdRef.current > 0) markUpToDate(lastIdRef.current);
        if (timerId) clearTimeout(timerId);
        void pollOnce();
      }
    }

    timerId = setTimeout(() => void pollOnce(), nextDelayMs());
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [loadingInitial, markUpToDate]);

  // @mention autocomplete detection
  const mentionQuery = useMemo(() => {
    const match = draftBody.match(/(?:^|\s)@([A-Za-z0-9_]*)$/);
    return match ? match[1].toLowerCase() : null;
  }, [draftBody]);

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    return users
      .filter((u) => u.name.toLowerCase().includes(mentionQuery))
      .slice(0, 6);
  }, [mentionQuery, users]);

  function insertMention(user: ChatUserItem) {
    setDraftBody((prev) =>
      prev.replace(/(?:^|\s)@[A-Za-z0-9_]*$/, (m) => {
        const leadingSpace = m.startsWith(" ") ? " " : "";
        return `${leadingSpace}@${user.name} `;
      }),
    );
    setMentionedIds((prev) =>
      prev.includes(user.id) ? prev : [...prev, user.id],
    );
  }

  async function handleLoadOlder() {
    if (!nextBeforeId || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await apiFetch<ChatMessagesResponse>(
        `/api/v1/chat/messages?before_id=${nextBeforeId}`,
        { cache: "no-cache" },
      );
      setMessages((prev) => {
        const byId = new Map(prev.map((m) => [m.id, m]));
        for (const m of res.messages) byId.set(m.id, m);
        return Array.from(byId.values()).sort((a, b) => a.id - b.id);
      });
      setHasMore(res.has_more);
      setNextBeforeId(res.next_before_id);
    } finally {
      setLoadingOlder(false);
    }
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const trimmed = draftBody.trim();
    if (!trimmed || sendMutation.isPending) return;

    setErrorMsg(null);
    const idempotencyKey =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `chat-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    try {
      const res = await sendMutation.mutateAsync({
        body: trimmed,
        lead_id: attachedLead?.id ?? null,
        mentions: mentionedIds,
        idempotencyKey,
      });
      setMessages((prev) => {
        if (prev.some((m) => m.id === res.message.id)) return prev;
        return [...prev, res.message];
      });
      if (res.message.id > lastIdRef.current) {
        lastIdRef.current = res.message.id;
        lastMarkedReadRef.current = Math.max(
          lastMarkedReadRef.current,
          res.message.id,
        );
      }
      setDraftBody("");
      setMentionedIds([]);
      setAttachedLead(null);
      setShowLeadPicker(false);
      setTimeout(
        () => bottomRef.current?.scrollIntoView({ behavior: "smooth" }),
        50,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to send message.",
      );
    }
  }

  async function handleSaveEdit(msgId: number) {
    const trimmed = editingBody.trim();
    if (!trimmed) return;
    try {
      const res = await editMutation.mutateAsync({ id: msgId, body: trimmed });
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? res.message : m)),
      );
      setEditingId(null);
      setEditingBody("");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to edit message.",
      );
    }
  }

  async function handleDelete(msgId: number) {
    try {
      await deleteMutation.mutateAsync({ id: msgId });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                body: "",
                deleted_at: new Date().toISOString(),
                lead: null,
                mentions: [],
              }
            : m,
        ),
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to delete message.",
      );
    }
  }

  return (
    <div className="flex h-[calc(100vh-5.5rem)] w-full flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold text-foreground">
            <MessageSquare
              className="h-5 w-5 text-brand-cyan"
              aria-hidden="true"
            />
            Team Chat general
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Internal team collaboration · paste a <code>/leads/&lt;id&gt;</code>{" "}
            link or attach a lead · type <code>@</code> to mention teammates
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
            pollStatus === "live"
              ? "bg-emerald-50 text-emerald-800"
              : "bg-amber-50 text-amber-800"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              pollStatus === "live" ? "bg-emerald-500" : "bg-amber-500"
            }`}
          />
          {pollStatus === "live" ? "Connected (polling 4s)" : "Reconnecting…"}
        </span>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800"
        >
          {errorMsg}
        </div>
      ) : null}

      {/* Messages feed */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {hasMore ? (
          <div className="flex justify-center">
            <button
              type="button"
              disabled={loadingOlder}
              onClick={() => void handleLoadOlder()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-foreground hover:bg-[var(--surface-secondary)] disabled:opacity-50"
            >
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              {loadingOlder ? "Loading older…" : "Load older messages"}
            </button>
          </div>
        ) : null}

        {loadingInitial ? (
          <div className="h-40 animate-pulse rounded-xl bg-[var(--surface-secondary)]" />
        ) : messages.length === 0 ? (
          <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
            No messages yet. Start the conversation below!
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = currentUser && msg.author_id === currentUser.id;
            const canDelete = Boolean(isMine || currentUser?.role === "admin");
            const isDeleted = msg.deleted_at !== null;
            const isEditing = editingId === msg.id;

            return (
              <div
                key={msg.id}
                className={`flex w-full ${isMine ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`group max-w-[82%] sm:max-w-[70%] p-3 shadow-2xs ${
                    isMine
                      ? "rounded-2xl rounded-br-sm border border-brand-cyan/30 bg-brand-cyan/10"
                      : "rounded-2xl rounded-bl-sm border border-[var(--border)]/80 bg-[var(--surface-secondary)]/60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-foreground">
                        {isMine ? "You" : msg.author_name}
                      </span>
                      <time
                        dateTime={msg.created_at}
                        className="text-[var(--text-secondary)]"
                      >
                        {formatChatTime(msg.created_at, timezone)}
                      </time>
                      {msg.edited_at && !isDeleted ? (
                        <span className="text-[11px] italic text-[var(--text-secondary)]">
                          (edited)
                        </span>
                      ) : null}
                    </div>

                    {!isDeleted && !isEditing ? (
                      <div className="flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
                        {isMine ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(msg.id);
                              setEditingBody(msg.body);
                            }}
                            aria-label="Edit message"
                            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-foreground"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                        {canDelete ? (
                          <button
                            type="button"
                            onClick={() => void handleDelete(msg.id)}
                            aria-label="Delete message"
                            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {isDeleted ? (
                    <p className="mt-1 text-xs italic text-[var(--text-secondary)]">
                      This message was deleted.
                    </p>
                  ) : isEditing ? (
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        type="text"
                        value={editingBody}
                        onChange={(e) => setEditingBody(e.target.value)}
                        className="h-9 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
                      />
                      <button
                        type="button"
                        disabled={editMutation.isPending}
                        onClick={() => void handleSaveEdit(msg.id)}
                        className="inline-flex h-9 items-center gap-1 rounded-lg bg-brand-cyan px-3 text-xs font-semibold text-white hover:bg-brand-cyan-deep"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setEditingBody("");
                        }}
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-foreground"
                      >
                        <X className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">
                        {msg.body}
                      </p>
                      {msg.mentions.length > 0 ? (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {msg.mentions.map((m) => (
                            <span
                              key={m.user_id}
                              className="inline-flex items-center gap-0.5 rounded-full bg-brand-cyan/15 px-2 py-0.5 text-[11px] font-medium text-brand-cyan-deep"
                            >
                              <AtSign className="h-3 w-3" aria-hidden="true" />
                              {m.name}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {msg.lead ? (
                        <Link
                          href={`/leads/${msg.lead.id}`}
                          className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs transition hover:border-brand-cyan"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-brand-cyan-deep">
                              {msg.lead.display_name}
                            </p>
                            <p className="truncate text-[var(--text-secondary)]">
                              {msg.lead.company_name ?? "No company"}
                              {msg.lead.overall_status_label
                                ? ` · ${msg.lead.overall_status_label}`
                                : ""}
                            </p>
                          </div>
                          <ExternalLink
                            className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]"
                            aria-hidden="true"
                          />
                        </Link>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <div className="relative border-t border-[var(--border)] p-3 space-y-2">
        {/* Mention autocomplete */}
        {mentionCandidates.length > 0 ? (
          <div className="absolute bottom-full left-3 z-20 mb-1 w-64 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-lg">
            {mentionCandidates.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => insertMention(u)}
                className="flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left text-xs hover:bg-[var(--surface-secondary)]"
              >
                <span className="font-medium text-foreground">{u.name}</span>
                <span className="capitalize text-[var(--text-secondary)]">
                  {u.role}
                </span>
              </button>
            ))}
          </div>
        ) : null}

        {/* Attached lead pill */}
        {attachedLead ? (
          <div className="flex items-center justify-between rounded-lg border border-brand-cyan/40 bg-brand-cyan/5 px-3 py-1.5 text-xs">
            <span>
              Linked lead: <strong>{attachedLead.display_name}</strong>
              {attachedLead.company_name
                ? ` (${attachedLead.company_name})`
                : ""}
            </span>
            <button
              type="button"
              onClick={() => setAttachedLead(null)}
              aria-label="Remove attached lead"
              className="text-[var(--text-secondary)] hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}

        {/* Inline lead picker */}
        {showLeadPicker ? (
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)]/50 p-2.5 space-y-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Search lead by name or email…"
                value={leadSearchQ}
                onChange={(e) => setLeadSearchQ(e.target.value)}
                className="h-8 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs"
              />
              <button
                type="button"
                onClick={() => setShowLeadPicker(false)}
                className="inline-flex h-8 items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs"
              >
                Close
              </button>
            </div>
            {leadSearch.data && leadSearch.data.items.length > 0 ? (
              <div className="max-h-36 divide-y divide-[var(--border)] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                {leadSearch.data.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setAttachedLead({
                        id: item.id,
                        display_name: item.display_name,
                        company_name: item.company_name,
                      });
                      setShowLeadPicker(false);
                      setLeadSearchQ("");
                    }}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-[var(--surface-secondary)]"
                  >
                    <span className="font-medium text-foreground">
                      {item.display_name}
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      {item.company_name ?? `#${item.id}`}
                    </span>
                  </button>
                ))}
              </div>
            ) : leadSearchQ.trim().length >= 2 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                No matching leads found.
              </p>
            ) : null}
          </div>
        ) : null}

        <form onSubmit={handleSend} className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowLeadPicker((v) => !v)}
            title="Attach a lead preview card"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-foreground hover:bg-[var(--surface-secondary)]"
          >
            <Link2 className="h-4 w-4 text-brand-cyan" aria-hidden="true" />
            Lead
          </button>

          <input
            type="text"
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            placeholder="Write a message to the team… (type @ to mention)"
            className="h-9 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
          />

          <button
            type="submit"
            disabled={!draftBody.trim() || sendMutation.isPending}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-brand-cyan px-4 text-sm font-semibold text-white transition hover:bg-brand-cyan-deep disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
