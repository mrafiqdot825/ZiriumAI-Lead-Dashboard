"use client";

import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useAccountToday, useBootstrap } from "@/lib/api/queries";
import { LeadRegisterView } from "./lead-register-view";

export function AccountPageView({ accountId }: { accountId: number }) {
  const { data: bootstrap } = useBootstrap();
  const { data: today } = useAccountToday(accountId);

  const account = bootstrap?.accounts.find((a) => a.id === accountId);
  const title = account ? `${account.name} (${account.platform})` : `Account #${accountId}`;

  return (
    <div className="space-y-4">
      {today ? (
        <div
          className={
            today.limit_reached
              ? "flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900"
              : "flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-xs text-foreground shadow-xs"
          }
        >
          <div className="flex items-center gap-2 font-semibold">
            {today.limit_reached ? (
              <>
                <AlertTriangle className="h-4 w-4 text-red-600" aria-hidden="true" />
                <span>Daily or weekly outreach limit reached for {today.name}</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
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

      <LeadRegisterView
        title={title}
        subtitle="Leads assigned to this outreach account."
        lockedAccountId={accountId}
      />
    </div>
  );
}
