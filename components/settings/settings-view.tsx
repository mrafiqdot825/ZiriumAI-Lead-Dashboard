"use client";

import { useState, type FormEvent } from "react";
import {
  Check,
  Code2,
  Download,
  Eye,
  EyeOff,
  FileText,
  FlaskConical,
  ListChecks,
  Plus,
  Settings,
  ShieldAlert,
  Sliders,
  Tag,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  useAdminAccounts,
  useAdminCustomFields,
  useAdminMutation,
  useAdminRules,
  useAdminStatusAliases,
  useAdminStatuses,
  useAdminTags,
  useAdminTemplates,
  useAdminUsers,
  useBootstrap,
  useLeadDetail,
  useLeadSearch,
  useMappings,
  useTestRule,
} from "@/lib/api/queries";
import type { AdminRuleTestResult, AdminTagItem } from "@/lib/api/types";
import { isOverChannelLimit, renderTemplate } from "@/lib/draft-engine/engine";
import { useToast } from "@/components/providers/toast-provider";

type SettingsTab =
  | "users"
  | "accounts"
  | "statuses"
  | "templates"
  | "rules"
  | "fields_tags"
  | "system";

const PLATFORMS = [
  "linkedin",
  "email",
  "phone",
  "whatsapp",
  "instagram",
  "facebook",
  "other",
] as const;

const STATUS_KINDS = [
  "open",
  "closed_positive",
  "closed_negative",
  "closed_soft",
  "channel_blocked",
] as const;

const FIELD_TYPES = ["text", "number", "date", "dropdown", "tag"] as const;

export function SettingsView() {
  const { data: bootstrap } = useBootstrap();
  const toast = useToast();
  const isAdmin = bootstrap?.user.role === "admin";

  const [tab, setTab] = useState<SettingsTab>("users");
  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Admin queries (only enabled for admin)
  const usersQ = useAdminUsers(isAdmin);
  const accountsQ = useAdminAccounts(isAdmin);
  const statusesQ = useAdminStatuses(isAdmin);
  const aliasesQ = useAdminStatusAliases(isAdmin);
  const templatesQ = useAdminTemplates(isAdmin);
  const rulesQ = useAdminRules(isAdmin);
  const fieldsQ = useAdminCustomFields(isAdmin);
  const tagsQ = useAdminTags(isAdmin);
  const mappingsQ = useMappings();

  const userMut = useAdminMutation("users");
  const accountMut = useAdminMutation("accounts");
  const statusMut = useAdminMutation("statuses");
  const aliasMut = useAdminMutation("status-aliases");
  const templateMut = useAdminMutation("templates");
  const ruleMut = useAdminMutation("rules");
  const fieldMut = useAdminMutation("custom-fields");
  const tagMut = useAdminMutation("tags");
  const testRuleMut = useTestRule();

  // Form states — Users
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserName, setNewUserName] = useState("");
  const [newUserRole, setNewUserRole] = useState<"admin" | "manager" | "marketing">("manager");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [showNewUserPassword, setShowNewUserPassword] = useState(false);

  // Form states — Accounts
  const [newAccName, setNewAccName] = useState("");
  const [newAccPlatform, setNewAccPlatform] = useState<(typeof PLATFORMS)[number]>("linkedin");
  const [newAccDaily, setNewAccDaily] = useState("25");
  const [newAccWeekly, setNewAccWeekly] = useState("100");

  // Form states — Statuses & Aliases
  const [newStatusCode, setNewStatusCode] = useState("");
  const [newStatusLabel, setNewStatusLabel] = useState("");
  const [newStatusOrder, setNewStatusOrder] = useState("10");
  const [newStatusKind, setNewStatusKind] = useState<(typeof STATUS_KINDS)[number]>("open");
  const [newStatusColor, setNewStatusColor] = useState("#0891b2");
  const [newAliasNorm, setNewAliasNorm] = useState("");
  const [newAliasChannel, setNewAliasChannel] = useState("");
  const [newAliasStatusId, setNewAliasStatusId] = useState("");

  // Form states — Templates + Live Sample Preview
  const [newTplName, setNewTplName] = useState("");
  const [newTplChannel, setNewTplChannel] = useState<(typeof PLATFORMS)[number]>("linkedin");
  const [newTplBody, setNewTplBody] = useState(
    "{greeting} I noticed your work at {company} and would love to connect.",
  );
  const [newTplMaxLen, setNewTplMaxLen] = useState("200");
  const [previewSearchQ, setPreviewSearchQ] = useState("");
  const [previewLeadId, setPreviewLeadId] = useState<number | null>(null);
  const previewSearch = useLeadSearch(previewSearchQ);
  const previewLeadQ = useLeadDetail(previewLeadId ?? 0);

  // Form states — Rules + Dry-run Test
  const [newRuleName, setNewRuleName] = useState("");
  const [newRulePriority, setNewRulePriority] = useState("100");
  const [newRuleTemplateId, setNewRuleTemplateId] = useState("");
  const [newRuleStatusCodes, setNewRuleStatusCodes] = useState("new");
  const [newRuleDelayDays, setNewRuleDelayDays] = useState("0");
  const [newRuleAfterStatusId, setNewRuleAfterStatusId] = useState("");
  const [testLeadIdInput, setTestLeadIdInput] = useState("");
  const [testResult, setTestResult] = useState<AdminRuleTestResult | null>(null);

  // Form states — Custom Fields & Tags
  const [newFieldKey, setNewFieldKey] = useState("");
  const [newFieldLabel, setNewFieldLabel] = useState("");
  const [newFieldType, setNewFieldType] = useState<(typeof FIELD_TYPES)[number]>("text");
  const [newFieldOptions, setNewFieldOptions] = useState("");
  const [confirmDeleteTag, setConfirmDeleteTag] = useState<AdminTagItem | null>(null);
  const [renamingTagId, setRenamingTagId] = useState<number | null>(null);
  const [renamingTagName, setRenamingTagName] = useState("");

  // System & Mappings viewer
  const [selectedMappingId, setSelectedMappingId] = useState<string>("");

  function showOk(msg: string) {
    setErrorMsg(null);
    setBanner(msg);
    toast.success(msg);
  }
  function showErr(err: unknown) {
    setBanner(null);
    const msg = err instanceof Error ? err.message : "Operation failed.";
    setErrorMsg(msg);
    toast.error(msg);
  }

  if (!isAdmin) {
    return (
      <div className="w-full rounded-xl border border-amber-200 bg-[var(--surface)] p-8 text-center shadow-xs">
        <ShieldAlert className="mx-auto h-10 w-10 text-amber-500" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-semibold text-foreground">
          Admin Access Required
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Only administrators can manage users, accounts, statuses, templates, rules, and system settings.
        </p>
      </div>
    );
  }

  // Live deterministic template preview against real sample lead
  const sampleLead = previewLeadId && previewLeadQ.data ? previewLeadQ.data : null;
  const renderedPreview = renderTemplate(newTplBody, {
    first_name: sampleLead?.first_name ?? "Sara",
    full_name: sampleLead?.full_name ?? sampleLead?.display_name ?? "Sara Ahmed",
    company: sampleLead?.company?.name ?? "Acme EdTech",
    opener: sampleLead?.suggested_pitch ?? "",
    sender_first_name: bootstrap?.user.name.split(" ")[0] ?? "Team",
    sender_company: "Zirium",
    custom: sampleLead?.custom ?? {},
  });
  const parsedMaxLen = /^\d+$/.test(newTplMaxLen) ? Number(newTplMaxLen) : null;
  const previewOverLimit = isOverChannelLimit(renderedPreview, parsedMaxLen);

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    try {
      await userMut.mutateAsync({
        url: "/api/v1/users",
        method: "POST",
        body: {
          email: newUserEmail,
          name: newUserName,
          role: newUserRole,
          password: newUserPassword,
        },
      });
      setNewUserEmail("");
      setNewUserName("");
      setNewUserPassword("");
      showOk("User created.");
    } catch (err) {
      showErr(err);
    }
  }

  async function handleCreateAccount(e: FormEvent) {
    e.preventDefault();
    try {
      await accountMut.mutateAsync({
        url: "/api/v1/accounts",
        method: "POST",
        body: {
          name: newAccName,
          platform: newAccPlatform,
          daily_request_limit: /^\d+$/.test(newAccDaily) ? Number(newAccDaily) : null,
          weekly_request_limit: /^\d+$/.test(newAccWeekly) ? Number(newAccWeekly) : null,
        },
      });
      setNewAccName("");
      showOk("Account created and sidebar updated.");
    } catch (err) {
      showErr(err);
    }
  }

  async function handleCreateStatus(e: FormEvent) {
    e.preventDefault();
    try {
      await statusMut.mutateAsync({
        url: "/api/v1/statuses",
        method: "POST",
        body: {
          code: newStatusCode,
          label: newStatusLabel,
          sort_order: Number(newStatusOrder) || 0,
          kind: newStatusKind,
          color: newStatusColor || null,
        },
      });
      setNewStatusCode("");
      setNewStatusLabel("");
      showOk("Status created.");
    } catch (err) {
      showErr(err);
    }
  }

  async function handleCreateAlias(e: FormEvent) {
    e.preventDefault();
    if (!newAliasStatusId) return;
    try {
      await aliasMut.mutateAsync({
        url: "/api/v1/status-aliases",
        method: "POST",
        body: {
          alias_norm: newAliasNorm,
          channel: newAliasChannel || null,
          status_id: Number(newAliasStatusId),
          confidence: "high",
        },
      });
      setNewAliasNorm("");
      showOk("Status alias added.");
    } catch (err) {
      showErr(err);
    }
  }

  async function handleCreateTemplate(e: FormEvent) {
    e.preventDefault();
    try {
      await templateMut.mutateAsync({
        url: "/api/v1/templates",
        method: "POST",
        body: {
          name: newTplName,
          channel: newTplChannel,
          body: newTplBody,
          max_len: parsedMaxLen,
        },
      });
      setNewTplName("");
      showOk("Template saved.");
    } catch (err) {
      showErr(err);
    }
  }

  async function handleCreateRule(e: FormEvent) {
    e.preventDefault();
    if (!newRuleTemplateId) return;
    const statusCodes = newRuleStatusCodes
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await ruleMut.mutateAsync({
        url: "/api/v1/rules",
        method: "POST",
        body: {
          name: newRuleName,
          priority: Number(newRulePriority) || 100,
          template_id: Number(newRuleTemplateId),
          delay_days: Number(newRuleDelayDays) || 0,
          status_after_send_id: newRuleAfterStatusId
            ? Number(newRuleAfterStatusId)
            : null,
          conditions: {
            status_codes: statusCodes.length > 0 ? statusCodes : undefined,
          },
          active: true,
        },
      });
      setNewRuleName("");
      showOk("Rule created.");
    } catch (err) {
      showErr(err);
    }
  }

  async function handleCreateField(e: FormEvent) {
    e.preventDefault();
    const opts = newFieldOptions
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await fieldMut.mutateAsync({
        url: "/api/v1/custom-fields",
        method: "POST",
        body: {
          key: newFieldKey,
          label: newFieldLabel,
          type: newFieldType,
          options: opts.length > 0 ? opts : null,
        },
      });
      setNewFieldKey("");
      setNewFieldLabel("");
      setNewFieldOptions("");
      showOk("Custom field created.");
    } catch (err) {
      showErr(err);
    }
  }

  const mappingsList = mappingsQ.data?.items ?? [];
  const activeMapping =
    mappingsList.find((m) => m.mapping_id === selectedMappingId) ??
    mappingsList[0] ??
    null;

  function downloadMappingJson() {
    if (!activeMapping) return;
    const blob = new Blob([JSON.stringify(activeMapping.body, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeMapping.mapping_id}.v${activeMapping.version}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const tabs: Array<{ id: SettingsTab; label: string; icon: typeof Users }> = [
    { id: "users", label: "Users", icon: Users },
    { id: "accounts", label: "Accounts", icon: UserCheck },
    { id: "statuses", label: "Statuses & Aliases", icon: ListChecks },
    { id: "templates", label: "Templates", icon: FileText },
    { id: "rules", label: "Rules", icon: Sliders },
    { id: "fields_tags", label: "Custom Fields & Tags", icon: Tag },
    { id: "system", label: "System & Mappings", icon: Code2 },
  ];

  return (
    <div className="w-full space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
          <Settings className="h-6 w-6 text-brand-cyan" aria-hidden="true" />
          Admin Settings
        </h1>
        <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
          Manage team users, outreach accounts, canonical statuses, deterministic templates &amp; rules, custom fields, and mappings.
        </p>
      </div>

      {/* Tab strip */}
      <div className="flex flex-wrap gap-1.5 border-b border-[var(--border)] pb-3">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setBanner(null);
                setErrorMsg(null);
              }}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition ${
                tab === t.id
                  ? "bg-brand-cyan text-white shadow-xs"
                  : "border border-[var(--border)] bg-[var(--surface)] text-foreground hover:bg-[var(--surface-secondary)]"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {t.label}
            </button>
          );
        })}
      </div>

      {banner ? (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner(null)} aria-label="Dismiss">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {errorMsg ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          {errorMsg}
        </div>
      ) : null}

      {/* TAB 1: USERS */}
      {tab === "users" ? (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateUser}
            className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs md:grid-cols-5"
          >
            <input
              type="text"
              required
              placeholder="Full name"
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border)] px-3 text-sm"
            />
            <input
              type="email"
              required
              placeholder="Email address"
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border)] px-3 text-sm"
            />
            <select
              value={newUserRole}
              onChange={(e) =>
                setNewUserRole(e.target.value as "admin" | "manager" | "marketing")
              }
              className="h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
            >
              <option value="manager">Manager</option>
              <option value="marketing">Marketing</option>
              <option value="admin">Admin</option>
            </select>
            <div className="relative">
              <input
                type={showNewUserPassword ? "text" : "password"}
                required
                minLength={8}
                placeholder="Temp password (8+ chars)"
                value={newUserPassword}
                onChange={(e) => setNewUserPassword(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--border)] pl-3 pr-9 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowNewUserPassword((prev) => !prev)}
                aria-label={showNewUserPassword ? "Hide password" : "Show password"}
                aria-pressed={showNewUserPassword}
                title={showNewUserPassword ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 flex items-center px-2.5 text-[var(--text-secondary)] transition hover:text-foreground"
              >
                {showNewUserPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
            <button
              type="submit"
              disabled={userMut.isPending}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-brand-cyan px-3 text-sm font-semibold text-white hover:bg-brand-cyan-deep disabled:opacity-50"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Add User
            </button>
          </form>

          <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border)] bg-[var(--surface-secondary)] text-xs uppercase text-[var(--text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5">Name</th>
                  <th className="px-4 py-2.5">Email</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {(usersQ.data?.items ?? []).map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5 font-medium">{u.name}</td>
                    <td className="px-4 py-2.5 text-xs text-[var(--text-secondary)]">
                      {u.email}
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        aria-label={`Role for ${u.name}`}
                        value={u.role}
                        onChange={(e) => {
                          void userMut
                            .mutateAsync({
                              url: `/api/v1/users/${u.id}`,
                              method: "PATCH",
                              body: { role: e.target.value },
                            })
                            .then(() => showOk(`Updated role for ${u.name}.`))
                            .catch(showErr);
                        }}
                        className="h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-xs capitalize"
                      >
                        <option value="admin">admin</option>
                        <option value="manager">manager</option>
                        <option value="marketing">marketing</option>
                      </select>
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          u.active
                            ? "bg-emerald-50 text-emerald-800"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {u.active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          void userMut
                            .mutateAsync({
                              url: `/api/v1/users/${u.id}`,
                              method: "PATCH",
                              body: { active: !u.active },
                            })
                            .then(() =>
                              showOk(
                                `${u.name} ${u.active ? "deactivated" : "reactivated"}.`,
                              ),
                            )
                            .catch(showErr);
                        }}
                        className="inline-flex h-8 items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium hover:bg-[var(--surface-secondary)]"
                      >
                        {u.active ? "Deactivate" : "Reactivate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* TAB 2: ACCOUNTS */}
      {tab === "accounts" ? (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateAccount}
            className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs md:grid-cols-5"
          >
            <input
              type="text"
              required
              placeholder="Account name (e.g. Wahaj)"
              value={newAccName}
              onChange={(e) => setNewAccName(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border)] px-3 text-sm"
            />
            <select
              value={newAccPlatform}
              onChange={(e) =>
                setNewAccPlatform(e.target.value as (typeof PLATFORMS)[number])
              }
              className="h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm capitalize"
            >
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              placeholder="Daily limit"
              value={newAccDaily}
              onChange={(e) => setNewAccDaily(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border)] px-3 text-sm"
            />
            <input
              type="number"
              min={1}
              placeholder="Weekly limit"
              value={newAccWeekly}
              onChange={(e) => setNewAccWeekly(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border)] px-3 text-sm"
            />
            <button
              type="submit"
              disabled={accountMut.isPending}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-brand-cyan px-3 text-sm font-semibold text-white hover:bg-brand-cyan-deep disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Account
            </button>
          </form>

          <div className="space-y-3">
            {(accountsQ.data?.items ?? []).map((acc) => (
              <div
                key={acc.id}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      {acc.name}{" "}
                      <span className="rounded-full bg-[var(--surface-secondary)] px-2 py-0.5 text-xs font-normal capitalize">
                        {acc.platform}
                      </span>
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Daily limit: {acc.daily_request_limit ?? "—"} · Weekly limit:{" "}
                      {acc.weekly_request_limit ?? "—"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void accountMut
                        .mutateAsync({
                          url: `/api/v1/accounts/${acc.id}`,
                          method: "PATCH",
                          body: { active: !acc.active },
                        })
                        .then(() =>
                          showOk(
                            `${acc.name} ${acc.active ? "deactivated" : "reactivated"}.`,
                          ),
                        )
                        .catch(showErr);
                    }}
                    className="inline-flex h-8 items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium hover:bg-[var(--surface-secondary)]"
                  >
                    {acc.active ? "Deactivate" : "Reactivate"}
                  </button>
                </div>

                {/* Members assignment */}
                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2.5 text-xs">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Assigned members:
                  </span>
                  {(usersQ.data?.items ?? [])
                    .filter((u) => u.active)
                    .map((u) => {
                      const assigned = acc.member_user_ids.includes(u.id);
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            void accountMut
                              .mutateAsync({
                                url: `/api/v1/accounts/${acc.id}/members/${u.id}`,
                                method: assigned ? "DELETE" : "PUT",
                              })
                              .then(() =>
                                showOk(
                                  `${assigned ? "Removed" : "Assigned"} ${u.name} on ${acc.name}.`,
                                ),
                              )
                              .catch(showErr);
                          }}
                          className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition ${
                            assigned
                              ? "bg-brand-cyan text-white"
                              : "border border-[var(--border)] bg-[var(--surface)] text-foreground hover:bg-[var(--surface-secondary)]"
                          }`}
                        >
                          {assigned ? <Check className="h-3 w-3" /> : null}
                          {u.name}
                        </button>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* TAB 3: STATUSES & ALIASES */}
      {tab === "statuses" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-foreground">
              Canonical Statuses
            </h2>
            <form
              onSubmit={handleCreateStatus}
              className="grid gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs sm:grid-cols-2"
            >
              <input
                type="text"
                required
                placeholder="code (e.g. follow_up_2)"
                value={newStatusCode}
                onChange={(e) => setNewStatusCode(e.target.value)}
                className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs"
              />
              <input
                type="text"
                required
                placeholder="Display label"
                value={newStatusLabel}
                onChange={(e) => setNewStatusLabel(e.target.value)}
                className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs"
              />
              <input
                type="number"
                placeholder="Sort order"
                value={newStatusOrder}
                onChange={(e) => setNewStatusOrder(e.target.value)}
                className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs"
              />
              <select
                value={newStatusKind}
                onChange={(e) =>
                  setNewStatusKind(e.target.value as (typeof STATUS_KINDS)[number])
                }
                className="h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs"
              >
                {STATUS_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Color (#0891b2)"
                value={newStatusColor}
                onChange={(e) => setNewStatusColor(e.target.value)}
                className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs"
              />
              <button
                type="submit"
                disabled={statusMut.isPending}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-brand-cyan px-3 text-xs font-semibold text-white hover:bg-brand-cyan-deep"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Status
              </button>
            </form>

            <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
              {(statusesQ.data?.items ?? []).map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-foreground">
                      {s.label}{" "}
                      <span className="font-mono text-[11px] font-normal text-[var(--text-secondary)]">
                        ({s.code})
                      </span>
                    </p>
                    <p className="text-[var(--text-secondary)]">
                      Order: {s.sort_order} · {s.kind} · Used by {s.usage_count}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={s.usage_count > 0}
                    title={
                      s.usage_count > 0
                        ? "In use by leads/channels"
                        : "Delete unused status"
                    }
                    onClick={() => {
                      void statusMut
                        .mutateAsync({
                          url: `/api/v1/statuses/${s.id}`,
                          method: "DELETE",
                        })
                        .then(() => showOk(`Deleted status ${s.label}.`))
                        .catch(showErr);
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 text-xs text-red-700 hover:bg-red-50 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-foreground">
              Upload Status Aliases
            </h2>
            <form
              onSubmit={handleCreateAlias}
              className="grid gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs sm:grid-cols-2"
            >
              <input
                type="text"
                required
                placeholder="Normalized alias text"
                value={newAliasNorm}
                onChange={(e) => setNewAliasNorm(e.target.value)}
                className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs"
              />
              <select
                required
                value={newAliasStatusId}
                onChange={(e) => setNewAliasStatusId(e.target.value)}
                className="h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs"
              >
                <option value="">Target status…</option>
                {(statusesQ.data?.items ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              <select
                value={newAliasChannel}
                onChange={(e) => setNewAliasChannel(e.target.value)}
                className="h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs"
              >
                <option value="">Any channel (*)</option>
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={aliasMut.isPending}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-brand-cyan px-3 text-xs font-semibold text-white hover:bg-brand-cyan-deep"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Alias
              </button>
            </form>

            <div className="max-h-96 divide-y divide-[var(--border)] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
              {(aliasesQ.data?.items ?? []).map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between gap-2 px-4 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-medium text-foreground">
                      {a.alias_norm}
                    </span>{" "}
                    → <span className="font-semibold">{a.status_label}</span>
                    {a.channel ? ` (${a.channel})` : ""}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void aliasMut
                        .mutateAsync({
                          url: `/api/v1/status-aliases/${a.id}`,
                          method: "DELETE",
                        })
                        .then(() => showOk("Status alias deleted."))
                        .catch(showErr);
                    }}
                    className="rounded p-1 text-red-600 hover:bg-red-50"
                    aria-label="Delete alias"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 4: TEMPLATES + LIVE SAMPLE PREVIEW */}
      {tab === "templates" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <form
            onSubmit={handleCreateTemplate}
            className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs"
          >
            <h2 className="text-sm font-semibold text-foreground">
              Create Deterministic Template
            </h2>
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                type="text"
                required
                placeholder="Template name"
                value={newTplName}
                onChange={(e) => setNewTplName(e.target.value)}
                className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs"
              />
              <select
                value={newTplChannel}
                onChange={(e) =>
                  setNewTplChannel(e.target.value as (typeof PLATFORMS)[number])
                }
                className="h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs capitalize"
              >
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                placeholder="Max chars (e.g. 200)"
                value={newTplMaxLen}
                onChange={(e) => setNewTplMaxLen(e.target.value)}
                className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs"
              />
            </div>
            <textarea
              required
              rows={4}
              value={newTplBody}
              onChange={(e) => setNewTplBody(e.target.value)}
              placeholder="Use {greeting}, {first_name}, {company}, {opener}, {sender_first_name}, {custom.key}"
              className="w-full rounded-lg border border-[var(--border)] p-3 text-sm"
            />
            <button
              type="submit"
              disabled={templateMut.isPending}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white hover:bg-brand-cyan-deep"
            >
              <Plus className="h-4 w-4" />
              Save Template
            </button>
          </form>

          {/* Live deterministic preview against a real lead */}
          <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">
                Live Sample-Lead Preview (Deterministic)
              </h2>
              <span
                className={`text-xs font-semibold ${
                  previewOverLimit ? "text-red-600" : "text-emerald-700"
                }`}
              >
                {renderedPreview.length}
                {parsedMaxLen ? ` / ${parsedMaxLen}` : ""} chars
              </span>
            </div>

            <div className="space-y-1.5">
              <input
                type="text"
                placeholder="Search a real lead to preview against…"
                value={previewSearchQ}
                onChange={(e) => setPreviewSearchQ(e.target.value)}
                className="h-8 w-full rounded-lg border border-[var(--border)] px-2.5 text-xs"
              />
              {previewSearch.data && previewSearch.data.items.length > 0 ? (
                <div className="max-h-28 divide-y divide-[var(--border)] overflow-y-auto rounded-lg border border-[var(--border)]">
                  {previewSearch.data.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setPreviewLeadId(item.id);
                        setPreviewSearchQ("");
                      }}
                      className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-xs hover:bg-[var(--surface-secondary)]"
                    >
                      <span className="font-medium">{item.display_name}</span>
                      <span className="text-[var(--text-secondary)]">
                        {item.company_name ?? `#${item.id}`}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
              <p className="text-[11px] text-[var(--text-secondary)]">
                Previewing with:{" "}
                <strong>
                  {sampleLead
                    ? `${sampleLead.display_name} (#${sampleLead.id})`
                    : "Fallback sample (Sara Ahmed · Acme EdTech)"}
                </strong>
              </p>
            </div>

            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)]/50 p-3 text-sm whitespace-pre-wrap text-foreground">
              {renderedPreview}
            </div>
          </div>

          <div className="lg:col-span-2 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
            {(templatesQ.data?.items ?? []).map((t) => (
              <div
                key={t.id}
                className="flex flex-wrap items-start justify-between gap-3 p-4 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm font-semibold text-foreground">
                    {t.name}{" "}
                    <span className="rounded-full bg-[var(--surface-secondary)] px-2 py-0.5 text-[11px] font-normal capitalize">
                      {t.channel}
                    </span>
                    {t.max_len ? (
                      <span className="ml-1.5 text-[11px] font-normal text-[var(--text-secondary)]">
                        max {t.max_len} chars
                      </span>
                    ) : null}
                  </p>
                  <p className="whitespace-pre-wrap text-[var(--text-secondary)]">
                    {t.body}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void templateMut
                      .mutateAsync({
                        url: `/api/v1/templates/${t.id}`,
                        method: "PATCH",
                        body: { active: !t.active },
                      })
                      .then(() =>
                        showOk(
                          `Template "${t.name}" ${t.active ? "retired" : "reactivated"}.`,
                        ),
                      )
                      .catch(showErr);
                  }}
                  className="inline-flex h-8 shrink-0 items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium hover:bg-[var(--surface-secondary)]"
                >
                  {t.active ? "Retire" : "Reactivate"}
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* TAB 5: RULES + DRY-RUN TEST */}
      {tab === "rules" ? (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateRule}
            className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs md:grid-cols-7"
          >
            <input
              type="text"
              required
              placeholder="Rule name"
              value={newRuleName}
              onChange={(e) => setNewRuleName(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs"
            />
            <input
              type="number"
              min={1}
              max={10000}
              placeholder="Priority (100)"
              value={newRulePriority}
              onChange={(e) => setNewRulePriority(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs"
            />
            <select
              required
              value={newRuleTemplateId}
              onChange={(e) => setNewRuleTemplateId(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs"
            >
              <option value="">Template…</option>
              {(templatesQ.data?.items ?? [])
                .filter((t) => t.active)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.channel})
                  </option>
                ))}
            </select>
            <input
              type="text"
              placeholder="Status codes (new,connected)"
              value={newRuleStatusCodes}
              onChange={(e) => setNewRuleStatusCodes(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs"
            />
            <input
              type="number"
              min={0}
              placeholder="Delay days"
              value={newRuleDelayDays}
              onChange={(e) => setNewRuleDelayDays(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs"
            />
            <select
              value={newRuleAfterStatusId}
              onChange={(e) => setNewRuleAfterStatusId(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs"
            >
              <option value="">Status after send…</option>
              {(statusesQ.data?.items ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={ruleMut.isPending}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-brand-cyan px-3 text-xs font-semibold text-white hover:bg-brand-cyan-deep"
            >
              <Plus className="h-4 w-4" />
              Add Rule
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-xs">
            <FlaskConical className="h-4 w-4 text-brand-cyan" aria-hidden="true" />
            <span className="font-medium text-foreground">
              Dry-Run Rule Test (saves nothing):
            </span>
            <input
              type="text"
              inputMode="numeric"
              placeholder="Enter Lead ID (e.g. 1)"
              value={testLeadIdInput}
              onChange={(e) => setTestLeadIdInput(e.target.value)}
              className="h-8 w-44 rounded-lg border border-[var(--border)] px-2.5 text-xs"
            />
          </div>

          {testResult ? (
            <div className="rounded-xl border border-brand-cyan/40 bg-brand-cyan/5 p-4 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-foreground">
                  Rule &ldquo;{testResult.rule_name}&rdquo; × {testResult.lead_display_name} (#{testResult.lead_id})
                </p>
                <span
                  className={`rounded-full px-2 py-0.5 font-semibold ${
                    testResult.matched
                      ? "bg-emerald-100 text-emerald-900"
                      : "bg-amber-100 text-amber-900"
                  }`}
                >
                  {testResult.matched ? "Matched" : "Did Not Match"}
                </span>
              </div>
              <p className="text-[var(--text-secondary)]">{testResult.reason}</p>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-sm whitespace-pre-wrap text-foreground">
                {testResult.rendered_body}
              </div>
              <p
                className={
                  testResult.exceeds_limit
                    ? "font-semibold text-red-600"
                    : "text-[var(--text-secondary)]"
                }
              >
                {testResult.char_count}
                {testResult.max_len ? ` / ${testResult.max_len}` : ""} chars (
                {testResult.channel})
              </p>
            </div>
          ) : null}

          <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
            {(rulesQ.data?.items ?? []).map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-foreground">
                    {r.name}{" "}
                    <span className="text-xs font-normal text-[var(--text-secondary)]">
                      (Priority {r.priority})
                    </span>
                  </p>
                  <p className="text-[var(--text-secondary)]">
                    Template: <strong>{r.template_name ?? `#${r.template_id}`}</strong>{" "}
                    · Delay: {r.delay_days}d
                    {r.status_after_send_label
                      ? ` · After send → ${r.status_after_send_label}`
                      : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!/^\d+$/.test(testLeadIdInput) || testRuleMut.isPending}
                    onClick={() => {
                      void testRuleMut
                        .mutateAsync({
                          ruleId: r.id,
                          leadId: Number(testLeadIdInput),
                        })
                        .then(setTestResult)
                        .catch(showErr);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium hover:bg-[var(--surface-secondary)] disabled:opacity-40"
                  >
                    <FlaskConical className="h-3.5 w-3.5 text-brand-cyan" />
                    Test Rule
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void ruleMut
                        .mutateAsync({
                          url: `/api/v1/rules/${r.id}`,
                          method: "PATCH",
                          body: { active: !r.active },
                        })
                        .then(() =>
                          showOk(
                            `Rule "${r.name}" ${r.active ? "disabled" : "enabled"}.`,
                          ),
                        )
                        .catch(showErr);
                    }}
                    className="inline-flex h-8 items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium hover:bg-[var(--surface-secondary)]"
                  >
                    {r.active ? "Disable" : "Enable"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* TAB 6: CUSTOM FIELDS & TAGS */}
      {tab === "fields_tags" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-foreground">
              Custom Fields (immutable key)
            </h2>
            <form
              onSubmit={handleCreateField}
              className="grid gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs sm:grid-cols-2"
            >
              <input
                type="text"
                required
                placeholder="key (snake_case)"
                value={newFieldKey}
                onChange={(e) => setNewFieldKey(e.target.value)}
                className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs"
              />
              <input
                type="text"
                required
                placeholder="Label"
                value={newFieldLabel}
                onChange={(e) => setNewFieldLabel(e.target.value)}
                className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs"
              />
              <select
                value={newFieldType}
                onChange={(e) =>
                  setNewFieldType(e.target.value as (typeof FIELD_TYPES)[number])
                }
                className="h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs"
              >
                {FIELD_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Dropdown options (comma separated)"
                value={newFieldOptions}
                onChange={(e) => setNewFieldOptions(e.target.value)}
                className="h-9 rounded-lg border border-[var(--border)] px-3 text-xs"
              />
              <button
                type="submit"
                disabled={fieldMut.isPending}
                className="sm:col-span-2 inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-brand-cyan px-3 text-xs font-semibold text-white hover:bg-brand-cyan-deep"
              >
                <Plus className="h-4 w-4" />
                Add Custom Field
              </button>
            </form>

            <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
              {(fieldsQ.data?.items ?? []).length === 0 ? (
                <p className="p-4 text-xs text-[var(--text-secondary)]">
                  No custom fields defined yet.
                </p>
              ) : (
                (fieldsQ.data?.items ?? []).map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between px-4 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-foreground">{f.label}</p>
                      <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                        {f.key} · {f.type}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-foreground">Tags</h2>
            <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
              {(tagsQ.data?.items ?? []).length === 0 ? (
                <p className="p-4 text-xs text-[var(--text-secondary)]">
                  No tags created yet.
                </p>
              ) : (
                (tagsQ.data?.items ?? []).map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs"
                  >
                    {renamingTagId === t.id ? (
                      <div className="flex flex-1 items-center gap-2">
                        <input
                          type="text"
                          value={renamingTagName}
                          onChange={(e) => setRenamingTagName(e.target.value)}
                          className="h-8 flex-1 rounded-lg border border-[var(--border)] px-2 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            void tagMut
                              .mutateAsync({
                                url: `/api/v1/tags/${t.id}`,
                                method: "PATCH",
                                body: { name: renamingTagName },
                              })
                              .then(() => {
                                setRenamingTagId(null);
                                showOk("Tag renamed.");
                              })
                              .catch(showErr);
                          }}
                          className="inline-flex h-8 items-center rounded-lg bg-brand-cyan px-2.5 text-xs font-semibold text-white"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingTagId(null)}
                          className="inline-flex h-8 items-center rounded-lg border border-[var(--border)] px-2 text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <div>
                          <span className="font-semibold text-foreground">
                            {t.name}
                          </span>
                          <span className="ml-2 text-[var(--text-secondary)]">
                            ({t.lead_count} lead{t.lead_count === 1 ? "" : "s"})
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingTagId(t.id);
                              setRenamingTagName(t.name);
                            }}
                            className="inline-flex h-8 items-center rounded-lg border border-[var(--border)] px-2.5 text-xs hover:bg-[var(--surface-secondary)]"
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTag(t)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 px-2.5 text-xs text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 7: SYSTEM & MAPPINGS */}
      {tab === "system" ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs">
              <p className="text-xs text-[var(--text-secondary)]">Workspace Timezone</p>
              <p className="mt-1 text-base font-semibold text-foreground">
                {bootstrap?.timezone ?? "Asia/Karachi"}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs">
              <p className="text-xs text-[var(--text-secondary)]">Default Phone Country</p>
              <p className="mt-1 text-base font-semibold text-foreground">
                PK (+92)
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs">
              <p className="text-xs text-[var(--text-secondary)]">Import Undo Window</p>
              <p className="mt-1 text-base font-semibold text-foreground">
                7 days (soft-delete audit preserved)
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground">
                  Saved Spreadsheet Mappings
                </h2>
                {mappingsList.length > 0 ? (
                  <select
                    value={activeMapping?.mapping_id ?? ""}
                    onChange={(e) => setSelectedMappingId(e.target.value)}
                    className="h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs"
                  >
                    {mappingsList.map((m) => (
                      <option key={m.mapping_id} value={m.mapping_id}>
                        {m.mapping_id} (v{m.version})
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
              {activeMapping ? (
                <button
                  type="button"
                  onClick={downloadMappingJson}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium hover:bg-[var(--surface-secondary)]"
                >
                  <Download className="h-3.5 w-3.5 text-brand-cyan" />
                  Export JSON
                </button>
              ) : null}
            </div>

            {activeMapping ? (
              <pre className="max-h-96 overflow-auto rounded-lg bg-slate-950 p-4 text-xs text-slate-100">
                {JSON.stringify(activeMapping.body, null, 2)}
              </pre>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">
                No saved mappings in database yet.
              </p>
            )}
          </div>
        </div>
      ) : null}

      {/* Tag cascade-delete confirmation modal */}
      {confirmDeleteTag ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm tag deletion"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-[var(--surface)] p-5 shadow-xl space-y-4">
            <h2 className="text-base font-semibold text-foreground">
              Delete tag &ldquo;{confirmDeleteTag.name}&rdquo;?
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              This will remove the tag from{" "}
              <strong>{confirmDeleteTag.lead_count}</strong> lead
              {confirmDeleteTag.lead_count === 1 ? "" : "s"}. This cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteTag(null)}
                className="inline-flex h-9 items-center rounded-lg border border-[var(--border)] px-3.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={tagMut.isPending}
                onClick={() => {
                  const target = confirmDeleteTag;
                  void tagMut
                    .mutateAsync({
                      url: `/api/v1/tags/${target.id}`,
                      method: "DELETE",
                    })
                    .then(() => {
                      setConfirmDeleteTag(null);
                      showOk(`Deleted tag "${target.name}".`);
                    })
                    .catch(showErr);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Tag
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
