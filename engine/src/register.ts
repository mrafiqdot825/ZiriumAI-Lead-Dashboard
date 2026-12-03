import type { Config } from "./config.js";
import { strongKeys, type Lead } from "./engine.js";
import type { Dict } from "./py.js";

class UnionFind {
  parent = new Map<string, string>();
  find(x: string): string {
    if (!this.parent.has(x)) this.parent.set(x, x);
    while (this.parent.get(x) !== x) {
      const p = this.parent.get(x)!;
      this.parent.set(x, this.parent.get(p)!);
      x = this.parent.get(x)!;
    }
    return x;
  }
  union(a: string, b: string): void {
    this.parent.set(this.find(a), this.find(b));
  }
}

const normName = (s?: string | null) => (s ?? "").toLowerCase().replace(/[^a-z]/g, "");

/** Merge on strong keys only. A group is NOT merged when it holds two different LinkedIn slugs or two different person names. */
export function buildRegister(cfg: Config, leads: Lead[]): { register: Dict[]; conflicts: Dict[]; review: Dict[] } {
  const uf = new UnionFind();
  const owner = new Map<string, string>();
  for (const lead of leads) {
    uf.find(lead.lead_id);
    for (const key of strongKeys(lead, lead.flags, cfg.genericLocalParts)) {
      if (owner.has(key)) uf.union(lead.lead_id, owner.get(key)!);
      else owner.set(key, lead.lead_id);
    }
  }
  const groups = new Map<string, Lead[]>();
  for (const lead of leads) {
    const g = uf.find(lead.lead_id);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(lead);
  }
  const register: Dict[] = [];
  const conflicts: Dict[] = [];
  for (const members of groups.values()) {
    const slugs = new Set(members.filter((m) => m.linkedin_slug).map((m) => m.linkedin_slug as string));
    const names = new Set(members.filter((m) => m.full_name).map((m) => normName(m.full_name)));
    if (slugs.size > 1 || names.size > 1) {
      conflicts.push({
        lead_ids: members.map((m) => m.lead_id),
        slugs: [...slugs].sort(),
        names: [...names].sort(),
        reason: "shared key but different people - kept separate, needs human review",
      });
      for (const m of members) register.push({ merged_from: [m.lead_id], record: m });
      continue;
    }
    register.push({
      merged_from: members.map((m) => m.lead_id),
      record: members[0],
      sources: [...new Set(members.map((m) => m.provenance.mapping_id as string))].sort(),
      rows: members.length,
    });
  }
  const byName = new Map<string, Dict[]>();
  for (const e of register) {
    const n = normName(e.record.full_name);
    if (n.length > 5) {
      if (!byName.has(n)) byName.set(n, []);
      byName.get(n)!.push(e);
    }
  }
  const review = [...byName.values()]
    .filter((es) => es.length > 1)
    .map((es) => ({
      name: es[0].record.display_name,
      candidates: es.map((e) => ({
        lead_id: e.record.lead_id,
        mapping: e.record.provenance.mapping_id,
        row: e.record.provenance.source_row,
        has_linkedin: Boolean(e.record.linkedin_url),
        email: e.record.email ?? null,
      })),
    }));
  return { register, conflicts, review };
}
