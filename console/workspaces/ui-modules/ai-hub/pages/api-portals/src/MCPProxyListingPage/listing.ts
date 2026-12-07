/**
 * Copyright (c) 2026, Choreo Labs LLC. (https://choreolabs.com).
 *
 * Choreo Labs LLC licenses this file to you under the Apache License,
 * Version 2.0 (the "License"); you may not use this file except
 * in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */

import type {
  ListingPlan,
  MCPProxy,
  MCPProxyDefinition,
  SubscriptionPlan,
} from "@agent-management-platform/types";

/** Limits shared with the service (MCPProxyPublicationDraftRequest). */
export const MAX_DISPLAY_NAME = 255;
export const MAX_VERSION = 30;
export const MAX_DESCRIPTION = 1000;
/** The longest production or sandbox URL a listing keeps; an agent's, the portal's 255. */
export const MAX_URL = 2048;
export const MAX_AGENT_URL = 255;

export type ListingKind = "tools" | "resources" | "prompts";
export const LISTING_KINDS: ListingKind[] = ["tools", "resources", "prompts"];

/** Limits of a listing's content (the service checks them too). */
export const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
export const MAX_LANDING_PAGE_BYTES = 1024 * 1024;
export const THUMBNAIL_TYPES = ["image/png", "image/jpeg"];

/** What the form edits on the Details tab. */
export interface ListingDetails {
  displayName: string;
  version: string;
  description: string;
  /** Whether AI agents in the portal may discover and call the MCP server. */
  agentVisible: boolean;
  /** The production URL the listing shows; empty means the gateway URL. */
  productionUrl: string;
  /** The sandbox URL the listing shows; empty for none. */
  sandboxUrl: string;
}

/**
 * The endpoint the gateway serves, as the service picks it: Lite has one
 * environment per organization, so the first deployed binding is the one listed.
 */
export function servedEndpoint(proxy: MCPProxy | undefined) {
  return proxy?.endpoints?.find((endpoint) =>
    (endpoint.environments ?? []).some(
      (binding) =>
        binding.deploymentStatus === "Deployed" && !!binding.gatewayId,
    ),
  );
}

/**
 * What the MCP server offers now, in the listing's shape: its deployed
 * endpoint's capabilities, or, while it is not deployed, those stored on its
 * first endpoint that lists any (fetched when it was added), as the service does.
 */
export function definitionFromProxy(
  proxy: MCPProxy | undefined,
): MCPProxyDefinition {
  const listsAny = (caps: NonNullable<NonNullable<MCPProxy["endpoints"]>[number]["capabilities"]>) =>
    (caps.tools?.length ?? 0) + (caps.resources?.length ?? 0) + (caps.prompts?.length ?? 0) > 0;
  const caps =
    servedEndpoint(proxy)?.capabilities ??
    proxy?.endpoints?.find((endpoint) => endpoint.capabilities && listsAny(endpoint.capabilities))
      ?.capabilities;
  return {
    tools: caps?.tools ?? [],
    resources: caps?.resources ?? [],
    prompts: caps?.prompts ?? [],
  };
}

export function entryName(entry: Record<string, unknown>): string {
  return typeof entry.name === "string" ? entry.name : "";
}

export function entryDescription(entry: Record<string, unknown>): string {
  return typeof entry.description === "string" ? entry.description : "";
}

export function countEntries(def: MCPProxyDefinition | undefined): number {
  return LISTING_KINDS.reduce(
    (sum, kind) => sum + (def?.[kind]?.length ?? 0),
    0,
  );
}

/** An entry's content with its keys sorted, so entries compare the same however stored. */
function stableJSON(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJSON).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJSON(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** How an entry of the MCP server differs from what the listing was last synced with. */
export type ServerChangeKind = "new" | "changed" | "removed";

export interface ServerChange {
  kind: ListingKind;
  name: string;
  change: ServerChangeKind;
}

const byName = (entries: Record<string, unknown>[] | undefined) =>
  new Map((entries ?? []).map((entry) => [entryName(entry), entry]));

/**
 * What changed on the MCP server since the listing was synced with it: entries it
 * offers now that it didn't then (new), entries whose content changed (changed), and
 * entries the listing knew (synced or listed) that it no longer offers (removed).
 */
export function serverChanges(
  listed: MCPProxyDefinition,
  synced: MCPProxyDefinition,
  server: MCPProxyDefinition,
): ServerChange[] {
  const out: ServerChange[] = [];
  for (const kind of LISTING_KINDS) {
    const was = byName(synced[kind]);
    const listedNow = byName(listed[kind]);
    const now = byName(server[kind]);
    for (const [name, entry] of now) {
      const before = was.get(name);
      if (!before) out.push({ kind, name, change: "new" });
      else if (stableJSON(before) !== stableJSON(entry)) out.push({ kind, name, change: "changed" });
    }
    for (const name of new Set([...was.keys(), ...listedNow.keys()])) {
      if (!now.has(name)) out.push({ kind, name, change: "removed" });
    }
  }
  return out;
}

/**
 * Whether the MCP server now offers an entirely different set (for example, after its
 * endpoint changed): both offer something, and no entry is in both.
 */
export function isNewEntrySet(synced: MCPProxyDefinition, server: MCPProxyDefinition): boolean {
  if (countEntries(synced) === 0 || countEntries(server) === 0) return false;
  return LISTING_KINDS.every((kind) => {
    const was = byName(synced[kind]);
    return (server[kind] ?? []).every((entry) => !was.has(entryName(entry)));
  });
}

/**
 * The listing after syncing with the MCP server: what stays listed takes the server's
 * content, what the server dropped goes, and new entries are added, ticked. Entries
 * the user left out stay left out.
 */
export function syncDefinition(
  listed: MCPProxyDefinition,
  synced: MCPProxyDefinition,
  server: MCPProxyDefinition,
): MCPProxyDefinition {
  const out: MCPProxyDefinition = { tools: [], resources: [], prompts: [] };
  for (const kind of LISTING_KINDS) {
    const was = byName(synced[kind]);
    const listedNow = byName(listed[kind]);
    out[kind] = (server[kind] ?? []).filter((entry) => {
      const name = entryName(entry);
      return listedNow.has(name) || !was.has(name);
    });
  }
  return out;
}

/** Whether two definitions list the same entries (compared by content, any order). */
export function sameDefinition(
  a: MCPProxyDefinition,
  b: MCPProxyDefinition,
): boolean {
  return LISTING_KINDS.every((kind) => {
    const left = (a[kind] ?? []).map((e) => JSON.stringify(e)).sort();
    const right = (b[kind] ?? []).map((e) => JSON.stringify(e)).sort();
    return (
      left.length === right.length &&
      left.every((value, i) => value === right[i])
    );
  });
}

export function sameDetails(a: ListingDetails, b: ListingDetails): boolean {
  return (
    a.displayName.trim() === b.displayName.trim() &&
    a.version.trim() === b.version.trim() &&
    a.description.trim() === b.description.trim() &&
    a.agentVisible === b.agentVisible &&
    a.productionUrl.trim() === b.productionUrl.trim() &&
    a.sandboxUrl.trim() === b.sandboxUrl.trim()
  );
}

/** Why a production or sandbox URL can't be saved, or undefined when it can (empty is fine). */
export function urlProblem(value: string, max = MAX_URL): string | undefined {
  const v = value.trim();
  if (!v) return undefined;
  if (v.length > max) return `Use at most ${max} characters`;
  try {
    const u = new URL(v);
    if ((u.protocol === "http:" || u.protocol === "https:") && u.host)
      return undefined;
  } catch {
    // not a URL
  }
  return "Enter an absolute http or https URL";
}

/** Why a picked thumbnail can't be used, or undefined when it can. */
export function thumbnailProblem(file: File): string | undefined {
  if (!THUMBNAIL_TYPES.includes(file.type)) return "Pick a PNG or JPEG image.";
  if (file.size > MAX_THUMBNAIL_BYTES) return "Pick an image of at most 2 MB.";
  return undefined;
}

export function landingPageTooLarge(markdown: string): boolean {
  return new TextEncoder().encode(markdown).length > MAX_LANDING_PAGE_BYTES;
}

/** Text on one line, for a heading or list item. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Angle brackets as entities: shown as written, never read as HTML (which is stripped). */
function noTags(text: string): string {
  return text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** A name shown as it is: Markdown's emphasis, code and link characters escaped. */
function literal(text: string): string {
  return noTags(oneLine(text).replace(/[\\`*_[\]#|]/g, (c) => `\\${c}`));
}

/**
 * A starter landing page from what the listing shows: its name, description, the
 * endpoint developers connect to, and its tools, resources and prompts.
 */
export function landingPageFromDetails(
  details: ListingDetails,
  definition: MCPProxyDefinition,
  endpoint?: string,
): string {
  const sections: string[] = [
    `# ${literal(details.displayName) || "MCP server"}`,
  ];
  const description = noTags(details.description.trim());
  if (description) sections.push(description);
  if (endpoint) {
    sections.push(
      `## Connect\n\nAdd this MCP server to your MCP client with its URL:\n\n\`\`\`\n${endpoint}\n\`\`\``,
    );
  }
  const titles: Record<ListingKind, string> = {
    tools: "Tools",
    resources: "Resources",
    prompts: "Prompts",
  };
  for (const kind of LISTING_KINDS) {
    const entries = definition[kind] ?? [];
    if (entries.length === 0) continue;
    const items = entries.map((entry) => {
      const name = literal(entryName(entry));
      const text = noTags(oneLine(entryDescription(entry)));
      return text ? `- **${name}**: ${text}` : `- **${name}**`;
    });
    sections.push(`## ${titles[kind]}\n\n${items.join("\n")}`);
  }
  return `${sections.join("\n\n")}\n`;
}

/** The most plans one listing offers (the service checks it too). */
export const MAX_LISTING_PLANS = 20;

/** One plan card on the Subscription plans tab. */
export interface ListingPlanOption {
  id: string;
  displayName: string;
  description?: string;
  expiryTime?: string;
  /** Active and not deprecated: it can be added and published. */
  usable: boolean;
  /** Why it can't be published, when it can't: shown on the card. */
  problem?: "Deprecated" | "Inactive" | "Not offered" | "Deleted";
  /** The plan's first limit, as the API Control Plane's card shows it; none for a deleted plan. */
  limit?: PlanLimit;
}

/** A plan's headline limit: a count and its unit ("requests / minute"), or unlimited. */
export type PlanLimit =
  | { unlimited: true; unit: string }
  | { unlimited: false; count: number; unit: string };

const LIMIT_NOUNS: Record<string, string> = {
  "request-count": "requests",
  "tool-call-count": "tool calls",
  "token-count": "tokens",
};
const UNIT_WORDS: Record<string, [string, string]> = {
  MINUTE: ["minute", "minutes"],
  HOUR: ["hour", "hours"],
  DAY: ["day", "days"],
  MONTH: ["month", "months"],
};

/** The first window of the plan's first built-in condition; a plan without one has no cap. */
export function planLimit(plan: SubscriptionPlan): PlanLimit {
  for (const condition of plan.conditions ?? []) {
    const noun = LIMIT_NOUNS[condition.type];
    const windows = (condition.params as { limits?: unknown }).limits;
    const first = Array.isArray(windows) ? windows[0] : undefined;
    if (!noun || !first || typeof first.count !== "number") continue;
    const amount = typeof first.timeAmount === "number" && first.timeAmount > 0 ? first.timeAmount : 1;
    const raw = String(first.timeUnit).toLowerCase();
    const [one, many] = UNIT_WORDS[first.timeUnit] ?? [raw, raw];
    return {
      unlimited: false,
      count: first.count,
      unit: `${noun} / ${amount === 1 ? one : `${amount} ${many}`}`,
    };
  }
  return { unlimited: true, unit: "no request cap" };
}

/** Whether a plan can be added to a listing and published: active and not deprecated. */
export const usablePlan = (plan: SubscriptionPlan | undefined) =>
  !!plan && plan.status === "ACTIVE" && !plan.deprecated;

/**
 * The cards: every plan the MCP server offers, then any plan the listing offers that the server
 * no longer does (so it can be unticked). Names come from the organization's plans, else from
 * what the listing saved, else the handle.
 */
export function listingPlanOptions(
  orgPlans: SubscriptionPlan[],
  offered: string[],
  selected: string[],
  saved: ListingPlan[] = [],
): ListingPlanOption[] {
  const byId = new Map(orgPlans.map((p) => [p.id, p]));
  const savedNames = new Map(saved.map((p) => [p.id, p.displayName]));
  const ids = [...offered, ...selected.filter((id) => !offered.includes(id))];
  return ids.map((id) => {
    const plan = byId.get(id);
    const problem: ListingPlanOption["problem"] = !plan
      ? "Deleted"
      : plan.deprecated
        ? "Deprecated"
        : plan.status !== "ACTIVE"
          ? "Inactive"
          : !offered.includes(id)
            ? "Not offered"
            : undefined;
    return {
      id,
      displayName: plan?.displayName || savedNames.get(id) || id,
      description: plan?.description,
      expiryTime: plan?.expiryTime,
      limit: plan ? planLimit(plan) : undefined,
      usable: usablePlan(plan) && offered.includes(id),
      problem,
    };
  });
}

/** What a new listing starts with, as the service: every usable plan the server offers. */
export function defaultListingPlans(
  orgPlans: SubscriptionPlan[],
  offered: string[],
): string[] {
  const byId = new Map(orgPlans.map((p) => [p.id, p]));
  return offered.filter((id) => usablePlan(byId.get(id)));
}

/** The selected plans publishing would refuse. */
export function blockingPlans(
  options: ListingPlanOption[],
  selected: string[],
) {
  return options.filter((o) => selected.includes(o.id) && !o.usable);
}

/** The same plans, in any order. */
export function samePlanIds(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/** Toggles a plan, keeping the order plans were picked in. */
export function toggleListingPlan(selected: string[], id: string): string[] {
  return selected.includes(id)
    ? selected.filter((s) => s !== id)
    : [...selected, id];
}

/** Which version of the listing the page shows: the editable draft, or what the portal lists. */
export type VersionView = "draft" | "published";

/** The line over a version's tabs: when it last changed, and whether there are unsaved edits. */
export interface ListingBanner {
  text: string;
  unsaved: boolean;
}

/**
 * The banner as the API Control Plane words it: "Edited 5 minutes ago" over a saved draft,
 * "Updated …" or "Deprecated …" over the live listing; none over a new, untouched draft.
 */
export function listingBanner(
  view: VersionView,
  listing: {
    draftUpdatedAt?: string;
    publishedAt?: string;
    deprecated: boolean;
    isDirty: boolean;
  },
  relative: (iso: string) => string,
): ListingBanner | undefined {
  if (view === "published") {
    if (!listing.publishedAt) return undefined;
    return {
      text: `${listing.deprecated ? "Deprecated" : "Updated"} ${relative(listing.publishedAt)}`,
      unsaved: false,
    };
  }
  const edited = listing.draftUpdatedAt ? `Edited ${relative(listing.draftUpdatedAt)} ·` : "";
  if (listing.isDirty) return { text: edited, unsaved: true };
  if (!listing.draftUpdatedAt) return undefined;
  return { text: `Edited ${relative(listing.draftUpdatedAt)}`, unsaved: false };
}

/** Select all / Clear all on the plans tab: every plan that can be offered, or none. */
export function toggleAllPlans(options: ListingPlanOption[], selected: string[]): string[] {
  const usable = options.filter((o) => o.usable).map((o) => o.id);
  const allSelected = usable.length > 0 && usable.every((id) => selected.includes(id));
  // Clearing keeps nothing; selecting keeps a ticked unusable plan (it blocks until unticked).
  return allSelected ? [] : [...selected, ...usable.filter((id) => !selected.includes(id))];
}
