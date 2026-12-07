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
  AgentPublication,
  AgentPublicationDraft,
  AgentPublicationDraftRequest,
  AgentPublicationListResponse,
  AgentPublicationPathParams,
  AgentPublicationsPathParams,
  APIPortal,
  APIPortalConnectionCheck,
  APIPortalCreateRequest,
  APIPortalDocument,
  APIPortalDocumentList,
  APIPortalListResponse,
  APIPortalPathParams,
  APIPortalUpdateRequest,
  ListAPIPortalsPathParams,
  MCPProxyDefinition,
  MCPProxyPublication,
  MCPProxyPublicationDraft,
  MCPProxyPublicationDraftRequest,
  MCPProxyPublicationListResponse,
  MCPProxyPublicationPathParams,
  MCPProxyPublicationsPathParams,
  WebhookSecret,
  WebhookSecretCreateRequest,
  WebhookSecretPathParams,
  WebhookSecretVersionPathParams,
} from "@agent-management-platform/types";
import {
  encodeRequired,
  httpDELETE,
  httpGET,
  httpPOST,
  httpPUT,
  httpPUTRaw,
  PORTAL_BASE,
} from "../../shared/utils";

const API_VERSION = "ai-control-plane.choreolabs.com/v1";

/** An organization has at most 20 portals; one page of this size holds them all. */
const PORTAL_PAGE_LIMIT = 100;

/** Turns an ApiPortal document into the flat shape the console works with. */
export function portalFromDocument(doc: APIPortalDocument): APIPortal {
  const { metadata, spec } = doc;
  return {
    id: metadata.uid ?? "",
    handle: metadata.name,
    name: spec.displayName ?? "",
    description: spec.description ?? "",
    url: spec.url ?? "",
    publicUrl: spec.publicUrl,
    status: doc.status?.state ?? "pending",
    createdBy: doc.status?.createdBy ?? "",
    createdAt: metadata.creationTimestamp ?? "",
    updatedAt: doc.status?.updateTimestamp ?? "",
  };
}

export function portalListFromDocuments(list: APIPortalDocumentList): APIPortalListResponse {
  return { portals: list.list.map(portalFromDocument), count: list.count };
}

/** The document that registers a portal; metadata.name is its handle. */
export function documentFromPortalCreate(body: APIPortalCreateRequest): APIPortalDocument {
  const { handle, name, ...rest } = body;
  return {
    apiVersion: API_VERSION,
    kind: "ApiPortal",
    metadata: { name: handle },
    spec: { displayName: name, ...rest },
  };
}

/** The document that changes a portal; spec fields left out keep their stored values. */
export function documentFromPortalUpdate(
  portalHandle: string,
  body: APIPortalUpdateRequest,
): APIPortalDocument {
  const { name, ...rest } = body;
  return {
    apiVersion: API_VERSION,
    kind: "ApiPortal",
    metadata: { name: portalHandle },
    spec: { ...(name !== undefined ? { displayName: name } : {}), ...rest },
  };
}

export async function listAPIPortals(
  _params: ListAPIPortalsPathParams,
  getToken?: () => Promise<string>,
): Promise<APIPortalDocumentList> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpGET(`${PORTAL_BASE}/api-portals`, {
    searchParams: { limit: String(PORTAL_PAGE_LIMIT) },
    token,
  });
  if (!res.ok) throw await res.json();
  return res.json();
}

function portalPath(params: APIPortalPathParams): string {
  const portal = encodeRequired(params.portalHandle, "portalHandle");
  return `${PORTAL_BASE}/api-portals/${portal}`;
}

export async function getAPIPortal(
  params: APIPortalPathParams,
  getToken?: () => Promise<string>,
): Promise<APIPortalDocument> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpGET(portalPath(params), { token });
  if (!res.ok) throw await res.json();
  return res.json();
}

export async function createAPIPortal(
  _params: ListAPIPortalsPathParams,
  body: APIPortalDocument,
  getToken?: () => Promise<string>,
): Promise<APIPortalDocument> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPOST(`${PORTAL_BASE}/api-portals`, body, { token });
  if (!res.ok) throw await res.json();
  return res.json();
}

export async function updateAPIPortal(
  params: APIPortalPathParams,
  body: APIPortalDocument,
  getToken?: () => Promise<string>,
): Promise<APIPortalDocument> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPUT(portalPath(params), body, { token });
  if (!res.ok) throw await res.json();
  return res.json();
}

/** Removes a portal with its drafts and listing records; published listings stay on the portal. */
export async function deleteAPIPortal(
  params: APIPortalPathParams,
  getToken?: () => Promise<string>,
): Promise<void> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpDELETE(portalPath(params), { token });
  if (!res.ok) throw await res.json();
}

/** Calls the portal once with its credential; nothing changes on the portal. */
export async function checkAPIPortalConnection(
  params: APIPortalPathParams,
  getToken?: () => Promise<string>,
): Promise<APIPortalConnectionCheck> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPOST(`${portalPath(params)}/check-connection`, {}, { token });
  if (!res.ok) throw await res.json();
  return res.json();
}


/** Where an MCP proxy is listed or drafted, one entry per portal. */
export async function listMCPProxyPublications(
  params: MCPProxyPublicationsPathParams,
  getToken?: () => Promise<string>,
): Promise<MCPProxyPublicationListResponse> {
  const proxyId = encodeRequired(params.proxyId, "proxyId");
  const token = getToken ? await getToken() : undefined;
  const res = await httpGET(`${PORTAL_BASE}/mcp-proxies/${proxyId}/publications`, { token });
  if (!res.ok) throw await res.json();
  return res.json();
}

function publicationBase(params: MCPProxyPublicationPathParams): string {
  const portal = encodeRequired(params.portalHandle, "portalHandle");
  const proxyId = encodeRequired(params.proxyId, "proxyId");
  return `${PORTAL_BASE}/api-portals/${portal}/mcp-proxies/${proxyId}`;
}

export async function saveMCPProxyPublicationDraft(
  params: MCPProxyPublicationPathParams,
  body: MCPProxyPublicationDraftRequest,
  getToken?: () => Promise<string>,
): Promise<MCPProxyPublicationDraft> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPUT(`${publicationBase(params)}/draft`, body, { token });
  if (!res.ok) throw await res.json();
  return res.json();
}

/** Pushes the draft to the portal; the first publish creates the listing. */
export async function publishMCPProxy(
  params: MCPProxyPublicationPathParams,
  getToken?: () => Promise<string>,
): Promise<MCPProxyPublication> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPOST(`${publicationBase(params)}/publish`, {}, { token });
  if (!res.ok) throw await res.json();
  return res.json();
}

/** Removes the listing from the portal; it is kept as a draft. */
export async function unpublishMCPProxy(
  params: MCPProxyPublicationPathParams,
  getToken?: () => Promise<string>,
): Promise<void> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPOST(`${publicationBase(params)}/unpublish`, {}, { token });
  if (!res.ok) throw await res.json();
}

/** The MCP server's draft listing for a portal, or null when it has none. */
export async function getMCPProxyPublicationDraft(
  params: MCPProxyPublicationPathParams,
  getToken?: () => Promise<string>,
): Promise<MCPProxyPublicationDraft | null> {
  const token = getToken ? await getToken() : undefined;
  return noneOn404(async () => {
    const res = await httpGET(`${publicationBase(params)}/draft`, { token });
    return res.json();
  });
}

/** The tools, resources and prompts the draft will list. */
export async function getMCPProxyPublicationDraftDefinition(
  params: MCPProxyPublicationPathParams,
  getToken?: () => Promise<string>,
): Promise<MCPProxyDefinition> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpGET(`${publicationBase(params)}/draft/definition`, { token });
  if (!res.ok) throw await res.json();
  return res.json();
}

/** Replaces what the draft lists; the server checks it lists at least one named entry. */
export async function replaceMCPProxyPublicationDraftDefinition(
  params: MCPProxyPublicationPathParams,
  body: MCPProxyDefinition,
  getToken?: () => Promise<string>,
): Promise<void> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPUT(`${publicationBase(params)}/draft/definition`, body, { token });
  if (!res.ok) throw await res.json();
}

/**
 * Everything the MCP server offered (listed or not) when the draft or the live listing
 * was last synced with it; a listing saved before that was recorded returns its own
 * definition.
 */
export async function getMCPProxyListingSyncedDefinition(
  params: MCPProxyPublicationPathParams,
  which: "draft" | "publication",
  getToken?: () => Promise<string>,
): Promise<MCPProxyDefinition> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpGET(`${publicationBase(params)}/${which}/synced-definition`, { token });
  if (!res.ok) throw await res.json();
  return res.json();
}

/** Records what the MCP server offered when the draft was synced with it; may be empty. */
export async function replaceMCPProxyPublicationDraftSyncedDefinition(
  params: MCPProxyPublicationPathParams,
  body: MCPProxyDefinition,
  getToken?: () => Promise<string>,
): Promise<void> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPUT(`${publicationBase(params)}/draft/synced-definition`, body, { token });
  if (!res.ok) throw await res.json();
}

/** The live listing on a portal, or null when the MCP server isn't published there. */
export async function getMCPProxyPublication(
  params: MCPProxyPublicationPathParams,
  getToken?: () => Promise<string>,
): Promise<MCPProxyPublication | null> {
  const token = getToken ? await getToken() : undefined;
  return noneOn404(async () => {
    const res = await httpGET(`${publicationBase(params)}/publication`, { token });
    return res.json();
  });
}

/** What the live listing lists. */
export async function getMCPProxyPublicationDefinition(
  params: MCPProxyPublicationPathParams,
  getToken?: () => Promise<string>,
): Promise<MCPProxyDefinition> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpGET(`${publicationBase(params)}/publication/definition`, { token });
  if (!res.ok) throw await res.json();
  return res.json();
}

/** Marks the live listing as deprecated on the portal; publishing again lifts it. */
export async function deprecateMCPProxy(
  params: MCPProxyPublicationPathParams,
  getToken?: () => Promise<string>,
): Promise<MCPProxyPublication> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPOST(`${publicationBase(params)}/deprecate`, {}, { token });
  return res.json();
}

/** Which listing of a portal: the draft, or the live (published) one. */
export type ListingTier = "draft" | "publication";

/** A listing's thumbnail as a Blob, or null when it has none. */
export async function getMCPProxyListingThumbnail(
  params: MCPProxyPublicationPathParams,
  tier: ListingTier,
  getToken?: () => Promise<string>,
): Promise<Blob | null> {
  const token = getToken ? await getToken() : undefined;
  return noneOn404(async () => {
    const res = await httpGET(`${publicationBase(params)}/${tier}/thumbnail`, { token });
    return res.blob();
  });
}

/** A listing's Markdown landing page, or null when it has none. */
export async function getMCPProxyListingLandingPage(
  params: MCPProxyPublicationPathParams,
  tier: ListingTier,
  getToken?: () => Promise<string>,
): Promise<string | null> {
  const token = getToken ? await getToken() : undefined;
  return noneOn404(async () => {
    const res = await httpGET(`${publicationBase(params)}/${tier}/landing-page`, { token });
    return res.text();
  });
}

/** Sets the draft's thumbnail: a PNG or JPEG of at most 2 MiB. */
export async function saveMCPProxyDraftThumbnail(
  params: MCPProxyPublicationPathParams,
  file: Blob,
  fileName: string,
  getToken?: () => Promise<string>,
): Promise<void> {
  const token = getToken ? await getToken() : undefined;
  const form = new FormData();
  form.append("file", file, fileName);
  await httpPUTRaw(`${publicationBase(params)}/draft/thumbnail`, form, { token });
}

/** Sets the draft's Markdown landing page; a blank page removes it. */
export async function saveMCPProxyDraftLandingPage(
  params: MCPProxyPublicationPathParams,
  markdown: string,
  getToken?: () => Promise<string>,
): Promise<void> {
  const token = getToken ? await getToken() : undefined;
  await httpPUTRaw(`${publicationBase(params)}/draft/landing-page`, markdown, {
    token,
    contentType: "text/markdown; charset=utf-8",
  });
}

/** Removes the draft's thumbnail or landing page. */
export async function deleteMCPProxyDraftContent(
  params: MCPProxyPublicationPathParams,
  kind: "thumbnail" | "landing-page",
  getToken?: () => Promise<string>,
): Promise<void> {
  const token = getToken ? await getToken() : undefined;
  await httpDELETE(`${publicationBase(params)}/draft/${kind}`, { token });
}

// A2A agents. The agent's project is a query parameter, as on the AI Gateway's agent routes.

/** The agent's project, as the query parameter the agent routes take. */
function projectParams(params: AgentPublicationsPathParams): Record<string, string> {
  encodeRequired(params.projectName, "projectName"); // refuses a missing project
  return { project: params.projectName };
}

/** The request options of an agent route: the token and the project. */
function agentOpts(params: AgentPublicationsPathParams, token: string | undefined) {
  return { token, searchParams: projectParams(params) };
}

/**
 * The same, written into a URL, for httpPUTRaw, which takes no searchParams (the
 * other helpers add their own "?", so a query written into their URL breaks).
 */
function projectQuery(params: AgentPublicationsPathParams): string {
  return `?project=${encodeRequired(params.projectName, "projectName")}`;
}

/** Where an A2A agent is listed or drafted, one entry per portal. */
export async function listAgentPublications(
  params: AgentPublicationsPathParams,
  getToken?: () => Promise<string>,
): Promise<AgentPublicationListResponse> {
  const agent = encodeRequired(params.agentName, "agentName");
  const token = getToken ? await getToken() : undefined;
  const res = await httpGET(`${PORTAL_BASE}/agents/${agent}/publications`, agentOpts(params, token));
  if (!res.ok) throw await res.json();
  return res.json();
}

/** A path below the agent's listing on a portal (the project goes in the query). */
function agentListingURL(params: AgentPublicationPathParams, sub: string): string {
  const portal = encodeRequired(params.portalHandle, "portalHandle");
  const agent = encodeRequired(params.agentName, "agentName");
  return `${PORTAL_BASE}/api-portals/${portal}/agents/${agent}${sub}`;
}

/** The agent's draft listing for a portal, or null when it has none. */
export async function getAgentPublicationDraft(
  params: AgentPublicationPathParams,
  getToken?: () => Promise<string>,
): Promise<AgentPublicationDraft | null> {
  const token = getToken ? await getToken() : undefined;
  return noneOn404(async () => {
    const res = await httpGET(agentListingURL(params, "/draft"), agentOpts(params, token));
    return res.json();
  });
}

export async function saveAgentPublicationDraft(
  params: AgentPublicationPathParams,
  body: AgentPublicationDraftRequest,
  getToken?: () => Promise<string>,
): Promise<AgentPublicationDraft> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPUT(agentListingURL(params, "/draft"), body, agentOpts(params, token));
  if (!res.ok) throw await res.json();
  return res.json();
}

/** The live listing on a portal, or null when the agent isn't published there. */
export async function getAgentPublication(
  params: AgentPublicationPathParams,
  getToken?: () => Promise<string>,
): Promise<AgentPublication | null> {
  const token = getToken ? await getToken() : undefined;
  return noneOn404(async () => {
    const res = await httpGET(agentListingURL(params, "/publication"), agentOpts(params, token));
    return res.json();
  });
}

/** The Agent Card a listing uploads (draft) or uploaded (publication), as JSON. */
export async function getAgentListingCard(
  params: AgentPublicationPathParams,
  tier: ListingTier,
  getToken?: () => Promise<string>,
): Promise<Record<string, unknown>> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpGET(agentListingURL(params, `/${tier}/agent-card`), agentOpts(params, token));
  if (!res.ok) throw await res.json();
  return res.json();
}

/** Uploads the draft to the portal; the first publish creates the listing. */
export async function publishAgent(
  params: AgentPublicationPathParams,
  getToken?: () => Promise<string>,
): Promise<AgentPublication> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPOST(agentListingURL(params, "/publish"), {}, agentOpts(params, token));
  if (!res.ok) throw await res.json();
  return res.json();
}

/** Removes the listing from the portal; it is kept as a draft. */
export async function unpublishAgent(
  params: AgentPublicationPathParams,
  getToken?: () => Promise<string>,
): Promise<void> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPOST(agentListingURL(params, "/unpublish"), {}, agentOpts(params, token));
  if (!res.ok) throw await res.json();
}

/** Marks the live listing as deprecated on the portal; publishing again lifts it. */
export async function deprecateAgent(
  params: AgentPublicationPathParams,
  getToken?: () => Promise<string>,
): Promise<AgentPublication> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPOST(agentListingURL(params, "/deprecate"), {}, agentOpts(params, token));
  if (!res.ok) throw await res.json();
  return res.json();
}

/** An agent listing's thumbnail as a Blob, or null when it has none. */
export async function getAgentListingThumbnail(
  params: AgentPublicationPathParams,
  tier: ListingTier,
  getToken?: () => Promise<string>,
): Promise<Blob | null> {
  const token = getToken ? await getToken() : undefined;
  return noneOn404(async () => {
    const res = await httpGET(agentListingURL(params, `/${tier}/thumbnail`), agentOpts(params, token));
    return res.blob();
  });
}

/** An agent listing's Markdown landing page, or null when it has none. */
export async function getAgentListingLandingPage(
  params: AgentPublicationPathParams,
  tier: ListingTier,
  getToken?: () => Promise<string>,
): Promise<string | null> {
  const token = getToken ? await getToken() : undefined;
  return noneOn404(async () => {
    const res = await httpGET(agentListingURL(params, `/${tier}/landing-page`), agentOpts(params, token));
    return res.text();
  });
}

export async function saveAgentDraftThumbnail(
  params: AgentPublicationPathParams,
  file: Blob,
  fileName: string,
  getToken?: () => Promise<string>,
): Promise<void> {
  const token = getToken ? await getToken() : undefined;
  const form = new FormData();
  form.append("file", file, fileName);
  await httpPUTRaw(agentListingURL(params, "/draft/thumbnail") + projectQuery(params), form, { token });
}

export async function saveAgentDraftLandingPage(
  params: AgentPublicationPathParams,
  markdown: string,
  getToken?: () => Promise<string>,
): Promise<void> {
  const token = getToken ? await getToken() : undefined;
  await httpPUTRaw(agentListingURL(params, "/draft/landing-page") + projectQuery(params), markdown, {
    token,
    contentType: "text/markdown; charset=utf-8",
  });
}

export async function deleteAgentDraftContent(
  params: AgentPublicationPathParams,
  kind: "thumbnail" | "landing-page",
  getToken?: () => Promise<string>,
): Promise<void> {
  const token = getToken ? await getToken() : undefined;
  await httpDELETE(agentListingURL(params, `/draft/${kind}`), agentOpts(params, token));
}

/**
 * Runs a GET whose 404 means "there is none". httpGET throws on any non-OK
 * status before the body can be read, so the 404 is caught here.
 */
async function noneOn404<T>(get: () => Promise<T>): Promise<T | null> {
  try {
    return await get();
  } catch (err) {
    if ((err as { status?: unknown } | null)?.status === 404) return null;
    throw err;
  }
}

function webhookSecretPath(params: WebhookSecretPathParams): string {
  return `${PORTAL_BASE}/webhook-secrets/${encodeRequired(params.secretId, "secretId")}`;
}

/** A webhook secret (versions masked), or null when there is none by that id. */
export async function getWebhookSecret(
  params: WebhookSecretPathParams,
  getToken?: () => Promise<string>,
): Promise<WebhookSecret | null> {
  const token = getToken ? await getToken() : undefined;
  return noneOn404(async () => {
    const res = await httpGET(webhookSecretPath(params), { token });
    return res.json();
  });
}

/** Creates a webhook secret; the reply carries its value, once (`secret`). */
export async function createWebhookSecret(
  body: WebhookSecretCreateRequest,
  getToken?: () => Promise<string>,
): Promise<WebhookSecret> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPOST(`${PORTAL_BASE}/webhook-secrets`, body, { token });
  if (!res.ok) throw await res.json();
  return res.json();
}

/**
 * Adds a version to a webhook secret; older versions keep working. The reply
 * carries the new value, once.
 */
export async function rotateWebhookSecret(
  params: WebhookSecretPathParams,
  getToken?: () => Promise<string>,
): Promise<WebhookSecret> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPOST(`${webhookSecretPath(params)}/rotate`, {}, { token });
  if (!res.ok) throw await res.json();
  return res.json();
}

/** Deletes a webhook secret with all its versions; deliveries signed with it are refused after. */
export async function deleteWebhookSecret(
  params: WebhookSecretPathParams,
  getToken?: () => Promise<string>,
): Promise<void> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpDELETE(webhookSecretPath(params), { token });
  if (!res.ok) throw await res.json();
}

/** Deletes one version of a webhook secret; the last one can't be deleted (409). */
export async function deleteWebhookSecretVersion(
  params: WebhookSecretVersionPathParams,
  getToken?: () => Promise<string>,
): Promise<void> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpDELETE(`${webhookSecretPath(params)}/versions/${params.version}`, { token });
  if (!res.ok) throw await res.json();
}
