"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, CheckCircle2, Upload, Users } from "lucide-react";
import { LeadRegisterView } from "@/components/leads/lead-register-view";
import { UnderlineTabs } from "@/components/ui";
import { UploadWizard } from "@/components/upload/upload-wizard";
import { useAccountToday, useBootstrap } from "@/lib/api/queries";

type AccountTab = "leads" | "upload";

export function AccountPageView({ accountId }: { accountId: number }) {
  const [tab, setTab] = useState<AccountTab>("leads");
  const { data: bootstrap } = useBootstrap();
  const { data: today } = useAccountToday(accountId);

  const account = bootstrap?.accounts.find((a) => a.id === accountId);
  const title = account ? `${account.name} (${account.platform})` : `Account #${accountId}`;

  return (
    <div className="w-full space-y-4">
      <div>
        <Link
          href="/accounts"
          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-brand-cyan-deep"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          All Accounts
        </Link>
      </div>

      {today ? (
        <div
          className={
            today.limit_reached
              ? "flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-3 text-xs text-[var(--status-danger-fg)]"
              : "flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-xs text-foreground shadow-xs"
          }
        >
          <div className="flex items-center gap-2 font-semibold">
            {today.limit_reached ? (
              <>
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                <span>Daily or weekly outreach limit reached for {today.name}</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4 text-[var(--status-success-fg)]" aria-hidden="true" />
                <span>Outreach quota for {today.name} ({today.timezone})</span>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span>
              Today:{" "}
              <strong>
                {today.daily_limit !== null
                  ? `${today.daily_used} / ${today.daily_limit}`
                  : `${today.daily_used} sent`}
              </strong>
            </span>
            <span>
              This week:{" "}
              <strong>
                {today.weekly_limit !== null
                  ? `${today.weekly_used} / ${today.weekly_limit}`
                  : `${today.weekly_used} sent`}
              </strong>
            </span>
          </div>
        </div>
      ) : null}

      <UnderlineTabs
        ariaLabel="Account workspace tabs"
        value={tab}
        onChange={setTab}
        options={[
          {
            value: "leads",
            label: "Leads",
            icon: <Users className="h-4 w-4" aria-hidden="true" />,
          },
          {
            value: "upload",
            label: "Upload",
            icon: <Upload className="h-4 w-4" aria-hidden="true" />,
          },
        ]}
      />

      {tab === "leads" ? (
        <LeadRegisterView
          title={title}
          subtitle="Leads assigned to this outreach account."
          lockedAccountId={accountId}
        />
      ) : (
        <UploadWizard
          lockedAccount={{
            id: accountId,
            name: account?.name ?? today?.name ?? `Account #${accountId}`,
            platform: account?.platform ?? today?.platform ?? "email",
          }}
        />
      )}
    </div>
  );
}
