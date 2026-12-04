/**
 * Attaches an outreach account to each parsed lead row using the exact
 * `channels.<platform>.account` shape expected by PostgreSQL `lead_upsert()`.
 *
 * Only used when uploading from inside a specific account workspace
 * (e.g. a LinkedIn profile's Upload tab or account-scoped Add Lead).
 */
export function attachAccountToLeads(
  leads: Record<string, unknown>[],
  accountName: string,
  platform: string,
): Record<string, unknown>[] {
  const cleanName = accountName.trim();
  const cleanPlatform = platform.trim().toLowerCase();
  if (!cleanName || !cleanPlatform) return leads;

  return leads.map((lead) => {
    const rawChannels =
      lead.channels &&
      typeof lead.channels === "object" &&
      !Array.isArray(lead.channels)
        ? (lead.channels as Record<string, Record<string, unknown>>)
        : {};

    const existingChannel =
      rawChannels[cleanPlatform] &&
      typeof rawChannels[cleanPlatform] === "object" &&
      !Array.isArray(rawChannels[cleanPlatform])
        ? rawChannels[cleanPlatform]
        : {};

    const nextChannel: Record<string, unknown> = {
      ...existingChannel,
      account: cleanName,
    };

    if (!nextChannel.status) {
      nextChannel.status = "new";
    }

    return {
      ...lead,
      channels: {
        ...rawChannels,
        [cleanPlatform]: nextChannel,
      },
    };
  });
}
