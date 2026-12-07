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

import { useQueryClient } from "@tanstack/react-query";
import { useAuthHooks } from "@agent-management-platform/auth";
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
  checkAPIPortalConnection,
  createAPIPortal,
  getWebhookSecret,
  createWebhookSecret,
  rotateWebhookSecret,
  deleteWebhookSecretVersion,
  deleteWebhookSecret,
  deleteAPIPortal,
  getAPIPortal,
  listAPIPortals,
  updateAPIPortal,
  listMCPProxyPublications,
  getMCPProxyPublication,
  getMCPProxyPublicationDefinition,
  getMCPProxyPublicationDraft,
  getMCPProxyPublicationDraftDefinition,
  replaceMCPProxyPublicationDraftDefinition,
  getMCPProxyListingSyncedDefinition,
  replaceMCPProxyPublicationDraftSyncedDefinition,
  publishMCPProxy,
  saveMCPProxyPublicationDraft,
  unpublishMCPProxy,
  deprecateMCPProxy,
  getMCPProxyListingThumbnail,
  getMCPProxyListingLandingPage,
  saveMCPProxyDraftThumbnail,
  saveMCPProxyDraftLandingPage,
  deleteMCPProxyDraftContent,
  listAgentPublications,
  getAgentPublicationDraft,
  saveAgentPublicationDraft,
  getAgentPublication,
  getAgentListingCard,
  publishAgent,
  unpublishAgent,
  deprecateAgent,
  getAgentListingThumbnail,
  getAgentListingLandingPage,
  saveAgentDraftThumbnail,
  saveAgentDraftLandingPage,
  deleteAgentDraftContent,
  documentFromPortalCreate,
  documentFromPortalUpdate,
  portalFromDocument,
  portalListFromDocuments,
  type ListingTier,
} from "../apis/api-portals";
import { useApiMutation, useApiQuery } from "../../shared/react-query-notifications";
import { useUIModulePresent } from "../../shared/useUIModulePresent";

export function useListAPIPortals(
  params: ListAPIPortalsPathParams,
  options?: { enabled?: boolean },
) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<APIPortalListResponse>({
    queryKey: ["api-portals", params],
    queryFn: () => listAPIPortals(params, getToken).then(portalListFromDocuments),
    enabled: portalPresent && !!params.orgName && (options?.enabled ?? true),
  });
}

export function useGetAPIPortal(params: APIPortalPathParams) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<APIPortal>({
    queryKey: ["api-portal", params],
    queryFn: () => getAPIPortal(params, getToken).then(portalFromDocument),
    enabled: portalPresent && !!params.orgName && !!params.portalHandle,
  });
}

export function useCreateAPIPortal() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<
    APIPortal,
    unknown,
    { params: ListAPIPortalsPathParams; body: APIPortalCreateRequest }
  >({
    action: { verb: "create", target: "API portal" },
    // The page shows the server's full reason inline (a toast is one line and cuts it off).
    showError: false,
    mutationFn: ({ params, body }) =>
      createAPIPortal(params, documentFromPortalCreate(body), getToken).then(portalFromDocument),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["api-portals"] });
    },
  });
}

export function useUpdateAPIPortal() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<
    APIPortal,
    unknown,
    { params: APIPortalPathParams; body: APIPortalUpdateRequest }
  >({
    action: { verb: "update", target: "API portal" },
    // The page shows the server's full reason inline (a toast is one line and cuts it off).
    showError: false,
    mutationFn: ({ params, body }) =>
      updateAPIPortal(params, documentFromPortalUpdate(params.portalHandle, body), getToken)
        .then(portalFromDocument),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["api-portals"] });
      queryClient.invalidateQueries({ queryKey: ["api-portal"] });
      queryClient.invalidateQueries({ queryKey: ["api-portal-connection"] });
    },
  });
}

export function useDeleteAPIPortal() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<void, unknown, APIPortalPathParams>({
    action: { verb: "delete", target: "API portal" },
    mutationFn: (params) => deleteAPIPortal(params, getToken),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["api-portals"] });
      queryClient.invalidateQueries({ queryKey: ["mcp-proxy-publications"] });
      queryClient.invalidateQueries({ queryKey: ["agent-publications"] });
    },
  });
}

/**
 * The portal's live connection: calls it once with its key (read only) when the
 * page opens, and again on refetch. Not retried: a refusal is an answer.
 */
export function useAPIPortalConnection(params: APIPortalPathParams) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<APIPortalConnectionCheck>({
    queryKey: ["api-portal-connection", params],
    queryFn: () => checkAPIPortalConnection(params, getToken),
    enabled: portalPresent && !!params.orgName && !!params.portalHandle,
    retry: false,
    staleTime: 30_000,
  });
}

/** A webhook secret by id, or null when the organization has none by that id. */
export function useWebhookSecret(params: WebhookSecretPathParams, enabled = true) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<WebhookSecret | null>({
    queryKey: ["webhook-secret", params],
    queryFn: () => getWebhookSecret(params, getToken),
    enabled: enabled && portalPresent && !!params.orgName && !!params.secretId,
  });
}

/** Creates a webhook secret. The caller shows the value from the reply; it never comes back. */
export function useCreateWebhookSecret() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<WebhookSecret, unknown, WebhookSecretCreateRequest>({
    showSuccess: false,
    mutationFn: (body) => createWebhookSecret(body, getToken),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["webhook-secret"] }),
  });
}

/** Rotates a webhook secret. The caller shows the new value from the reply. */
export function useRotateWebhookSecret() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<WebhookSecret, unknown, WebhookSecretPathParams>({
    showSuccess: false,
    errorMessage: (err) => {
      // Write calls throw an Error with the server's reply in body (finalizeHttpWriteResponse).
      const e = err as { message?: string; body?: { code?: string } } | null;
      if (e?.body?.code === "WEBHOOK_SECRET_VERSION_LIMIT") {
        return "This secret has the most versions it can keep. Delete an old version, then rotate.";
      }
      return e?.message || "Couldn't rotate the webhook secret.";
    },
    mutationFn: (params) => rotateWebhookSecret(params, getToken),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["webhook-secret"] }),
  });
}

export function useListMCPProxyPublications(params: MCPProxyPublicationsPathParams) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<MCPProxyPublicationListResponse>({
    queryKey: ["mcp-proxy-publications", params],
    queryFn: () => listMCPProxyPublications(params, getToken),
    enabled: portalPresent && !!params.orgName && !!params.proxyId,
  });
}

export function useSaveMCPProxyPublicationDraft() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<
    MCPProxyPublicationDraft,
    unknown,
    { params: MCPProxyPublicationPathParams; body: MCPProxyPublicationDraftRequest }
  >({
    // A step of the publish flow, which announces its own outcome.
    action: { verb: "update", target: "listing draft" },
    showSuccess: false,
    // The page shows the server's full reason inline (a toast is one line and cuts it off).
    showError: false,
    mutationFn: ({ params, body }) => saveMCPProxyPublicationDraft(params, body, getToken),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["mcp-proxy-publications"] });
    },
  });
}

export function usePublishMCPProxy() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<MCPProxyPublication, unknown, MCPProxyPublicationPathParams>({
    action: { verb: "publish", target: "MCP server" },
    successMessage: "MCP server published successfully",
    // The page shows the server's full reason inline (a toast is one line and cuts it off).
    showError: false,
    mutationFn: (params) => publishMCPProxy(params, getToken),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["mcp-proxy-publications"] });
    },
  });
}

export function useUnpublishMCPProxy() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<void, unknown, MCPProxyPublicationPathParams>({
    action: { verb: "unpublish", target: "MCP server" },
    successMessage: "MCP server unpublished successfully",
    // The page shows the server's full reason inline (a toast is one line and cuts it off).
    showError: false,
    mutationFn: (params) => unpublishMCPProxy(params, getToken),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["mcp-proxy-publications"] });
    },
  });
}

// One MCP server's listing on one portal. The keys sit under
// "mcp-proxy-publications", so every publishing mutation refreshes them too.
function listingEnabled(params: MCPProxyPublicationPathParams): boolean {
  return !!params.orgName && !!params.portalHandle && !!params.proxyId;
}

export function useGetMCPProxyPublicationDraft(params: MCPProxyPublicationPathParams) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<MCPProxyPublicationDraft | null>({
    queryKey: ["mcp-proxy-publications", "draft", params],
    queryFn: () => getMCPProxyPublicationDraft(params, getToken),
    enabled: portalPresent && listingEnabled(params),
  });
}

export function useGetMCPProxyPublicationDraftDefinition(
  params: MCPProxyPublicationPathParams,
  options?: { enabled?: boolean },
) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<MCPProxyDefinition>({
    queryKey: ["mcp-proxy-publications", "draft-definition", params],
    queryFn: () => getMCPProxyPublicationDraftDefinition(params, getToken),
    enabled: portalPresent && listingEnabled(params) && (options?.enabled ?? true),
  });
}

export function useGetMCPProxyPublication(params: MCPProxyPublicationPathParams) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<MCPProxyPublication | null>({
    queryKey: ["mcp-proxy-publications", "live", params],
    queryFn: () => getMCPProxyPublication(params, getToken),
    enabled: portalPresent && listingEnabled(params),
  });
}

export function useGetMCPProxyPublicationDefinition(
  params: MCPProxyPublicationPathParams,
  options?: { enabled?: boolean },
) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<MCPProxyDefinition>({
    queryKey: ["mcp-proxy-publications", "live-definition", params],
    queryFn: () => getMCPProxyPublicationDefinition(params, getToken),
    enabled: portalPresent && listingEnabled(params) && (options?.enabled ?? true),
  });
}

export function useReplaceMCPProxyPublicationDraftDefinition() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<
    void,
    unknown,
    { params: MCPProxyPublicationPathParams; body: MCPProxyDefinition }
  >({
    // A step of saving the draft, which announces its own outcome.
    action: { verb: "update", target: "listing tools" },
    showSuccess: false,
    // The page shows the server's full reason inline (a toast is one line and cuts it off).
    showError: false,
    mutationFn: ({ params, body }) =>
      replaceMCPProxyPublicationDraftDefinition(params, body, getToken),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["mcp-proxy-publications"] });
    },
  });
}

/** What the MCP server offered when the draft or live listing was last synced with it. */
export function useGetMCPProxyListingSyncedDefinition(
  params: MCPProxyPublicationPathParams,
  which: "draft" | "publication",
  options?: { enabled?: boolean },
) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<MCPProxyDefinition>({
    queryKey: ["mcp-proxy-publications", `${which}-synced-definition`, params],
    queryFn: () => getMCPProxyListingSyncedDefinition(params, which, getToken),
    enabled: portalPresent && listingEnabled(params) && (options?.enabled ?? true),
  });
}

export function useReplaceMCPProxyPublicationDraftSyncedDefinition() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<
    void,
    unknown,
    { params: MCPProxyPublicationPathParams; body: MCPProxyDefinition }
  >({
    // A step of saving the draft, which announces its own outcome.
    action: { verb: "update", target: "listing tools" },
    showSuccess: false,
    showError: false,
    mutationFn: ({ params, body }) =>
      replaceMCPProxyPublicationDraftSyncedDefinition(params, body, getToken),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["mcp-proxy-publications"] });
    },
  });
}

export function useDeprecateMCPProxy() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<MCPProxyPublication, unknown, MCPProxyPublicationPathParams>({
    action: { verb: "deprecate", target: "MCP server" },
    successMessage: "MCP server deprecated successfully",
    // The page shows the server's full reason inline (a toast is one line and cuts it off).
    showError: false,
    mutationFn: (params) => deprecateMCPProxy(params, getToken),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["mcp-proxy-publications"] });
    },
  });
}

/** A listing's thumbnail (null when it has none); only fetched when the listing says it has one. */
export function useGetMCPProxyListingThumbnail(
  params: MCPProxyPublicationPathParams,
  tier: ListingTier,
  options?: { enabled?: boolean },
) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<Blob | null>({
    queryKey: ["mcp-proxy-publications", `${tier}-thumbnail`, params],
    queryFn: () => getMCPProxyListingThumbnail(params, tier, getToken),
    enabled: portalPresent && listingEnabled(params) && (options?.enabled ?? true),
  });
}

/** A listing's Markdown landing page (null when it has none). */
export function useGetMCPProxyListingLandingPage(
  params: MCPProxyPublicationPathParams,
  tier: ListingTier,
  options?: { enabled?: boolean },
) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<string | null>({
    queryKey: ["mcp-proxy-publications", `${tier}-landing-page`, params],
    queryFn: () => getMCPProxyListingLandingPage(params, tier, getToken),
    enabled: portalPresent && listingEnabled(params) && (options?.enabled ?? true),
  });
}

/**
 * Saves the draft's thumbnail and landing page: a step of saving the draft,
 * which announces its own outcome.
 */
export function useSaveMCPProxyDraftContent() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<
    void,
    unknown,
    {
      params: MCPProxyPublicationPathParams;
      /** A new thumbnail, or null to remove it; undefined leaves it. */
      thumbnail?: { file: Blob; name: string } | null;
      /** The landing page; blank removes it; undefined leaves it. */
      landingPage?: string;
    }
  >({
    action: { verb: "update", target: "listing content" },
    showSuccess: false,
    // The page shows the server's full reason inline (a toast is one line and cuts it off).
    showError: false,
    mutationFn: async ({ params, thumbnail, landingPage }) => {
      if (thumbnail === null) {
        await deleteMCPProxyDraftContent(params, "thumbnail", getToken);
      } else if (thumbnail) {
        await saveMCPProxyDraftThumbnail(params, thumbnail.file, thumbnail.name, getToken);
      }
      if (landingPage !== undefined) {
        await saveMCPProxyDraftLandingPage(params, landingPage, getToken);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["mcp-proxy-publications"] });
    },
  });
}

// A2A agents. Every key sits under "agent-publications", so each publishing
// mutation refreshes the agent's listings.

function agentListingEnabled(params: AgentPublicationPathParams): boolean {
  return !!params.orgName && !!params.projectName && !!params.agentName && !!params.portalHandle;
}

export function useListAgentPublications(
  params: AgentPublicationsPathParams,
  options?: { enabled?: boolean },
) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<AgentPublicationListResponse>({
    queryKey: ["agent-publications", params],
    queryFn: () => listAgentPublications(params, getToken),
    enabled:
      portalPresent && !!params.orgName && !!params.projectName && !!params.agentName &&
      (options?.enabled ?? true),
  });
}

export function useGetAgentPublicationDraft(params: AgentPublicationPathParams) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<AgentPublicationDraft | null>({
    queryKey: ["agent-publications", "draft", params],
    queryFn: () => getAgentPublicationDraft(params, getToken),
    enabled: portalPresent && agentListingEnabled(params),
  });
}

export function useGetAgentPublication(params: AgentPublicationPathParams) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<AgentPublication | null>({
    queryKey: ["agent-publications", "live", params],
    queryFn: () => getAgentPublication(params, getToken),
    enabled: portalPresent && agentListingEnabled(params),
  });
}

export function useGetAgentListingCard(
  params: AgentPublicationPathParams,
  tier: ListingTier,
  options?: { enabled?: boolean },
) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<Record<string, unknown>>({
    queryKey: ["agent-publications", `${tier}-card`, params],
    queryFn: () => getAgentListingCard(params, tier, getToken),
    enabled: portalPresent && agentListingEnabled(params) && (options?.enabled ?? true),
  });
}

export function useSaveAgentPublicationDraft() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<
    AgentPublicationDraft,
    unknown,
    { params: AgentPublicationPathParams; body: AgentPublicationDraftRequest }
  >({
    // A step of the publish flow, which announces its own outcome.
    action: { verb: "update", target: "listing draft" },
    showSuccess: false,
    // The page shows the server's full reason inline (a toast is one line and cuts it off).
    showError: false,
    mutationFn: ({ params, body }) => saveAgentPublicationDraft(params, body, getToken),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["agent-publications"] });
    },
  });
}

export function usePublishAgent() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<AgentPublication, unknown, AgentPublicationPathParams>({
    action: { verb: "publish", target: "agent" },
    // The page shows the server's full reason inline (a toast is one line and cuts it off).
    showError: false,
    mutationFn: (params) => publishAgent(params, getToken),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["agent-publications"] });
    },
  });
}

export function useUnpublishAgent() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<void, unknown, AgentPublicationPathParams>({
    action: { verb: "unpublish", target: "agent" },
    // The page shows the server's full reason inline (a toast is one line and cuts it off).
    showError: false,
    mutationFn: (params) => unpublishAgent(params, getToken),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["agent-publications"] });
    },
  });
}

export function useDeprecateAgent() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<AgentPublication, unknown, AgentPublicationPathParams>({
    action: { verb: "deprecate", target: "agent" },
    // The page shows the server's full reason inline (a toast is one line and cuts it off).
    showError: false,
    mutationFn: (params) => deprecateAgent(params, getToken),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["agent-publications"] });
    },
  });
}

export function useGetAgentListingThumbnail(
  params: AgentPublicationPathParams,
  tier: ListingTier,
  options?: { enabled?: boolean },
) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<Blob | null>({
    queryKey: ["agent-publications", `${tier}-thumbnail`, params],
    queryFn: () => getAgentListingThumbnail(params, tier, getToken),
    enabled: portalPresent && agentListingEnabled(params) && (options?.enabled ?? true),
  });
}

export function useGetAgentListingLandingPage(
  params: AgentPublicationPathParams,
  tier: ListingTier,
  options?: { enabled?: boolean },
) {
  const portalPresent = useUIModulePresent("ai-hub");
  const { getToken } = useAuthHooks();
  return useApiQuery<string | null>({
    queryKey: ["agent-publications", `${tier}-landing-page`, params],
    queryFn: () => getAgentListingLandingPage(params, tier, getToken),
    enabled: portalPresent && agentListingEnabled(params) && (options?.enabled ?? true),
  });
}

/** Saves the draft's thumbnail and landing page: a step of saving the draft. */
export function useSaveAgentDraftContent() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<
    void,
    unknown,
    {
      params: AgentPublicationPathParams;
      thumbnail?: { file: Blob; name: string } | null;
      landingPage?: string;
    }
  >({
    action: { verb: "update", target: "listing content" },
    showSuccess: false,
    // The page shows the server's full reason inline (a toast is one line and cuts it off).
    showError: false,
    mutationFn: async ({ params, thumbnail, landingPage }) => {
      if (thumbnail === null) {
        await deleteAgentDraftContent(params, "thumbnail", getToken);
      } else if (thumbnail) {
        await saveAgentDraftThumbnail(params, thumbnail.file, thumbnail.name, getToken);
      }
      if (landingPage !== undefined) {
        await saveAgentDraftLandingPage(params, landingPage, getToken);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["agent-publications"] });
    },
  });
}

/** Deletes a webhook secret with all its versions. */
export function useDeleteWebhookSecret() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<void, unknown, WebhookSecretPathParams>({
    showSuccess: false,
    mutationFn: (params) => deleteWebhookSecret(params, getToken),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["webhook-secret"] }),
  });
}

/** Deletes one version of a webhook secret; deliveries signed with it are refused from then on. */
export function useDeleteWebhookSecretVersion() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  return useApiMutation<void, unknown, WebhookSecretVersionPathParams>({
    showSuccess: false,
    mutationFn: (params) => deleteWebhookSecretVersion(params, getToken),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["webhook-secret"] }),
  });
}
