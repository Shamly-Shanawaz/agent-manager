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

import React from "react";
import { generatePath, useLocation, useNavigate, useParams } from "react-router-dom";
import { Button, Skeleton, Stack } from "@wso2/oxygen-ui";
import { ServerCrash, Store } from "@wso2/oxygen-ui-icons-react";
import { useFeatureAccess } from "@agent-management-platform/feature-management";
import { getErrorMessage } from "@agent-management-platform/shared-component";
import {
  buildConfigureTabHref,
  PageLayout,
  returnToState,
  StateNotice,
} from "@agent-management-platform/views";
import {
  useGetA2AProxy,
  useGetAgent,
  useGetAgentCard,
  useListAgentPublications,
} from "@agent-management-platform/api-client";
import { absoluteRouteMap } from "@agent-management-platform/types";
import { PortalsPublishCard } from "./PortalsPublishCard";
import { AgentCardNote, NotOnGatewayNote, PublishNote } from "./PublishNotes";

/**
 * An external A2A agent's Publish tab: the same portals card as an MCP
 * server's (status per portal, one-click Publish, Configure & publish, View in
 * portal). An agent can be published once its Agent Card URL is registered and
 * its card fetched. The gateway is preferred, not required (as on the API
 * Control Plane): routed through it, the listing shows the gateway URL and the
 * card as the gateway serves it; otherwise the agent's own URL and card, and a
 * note says what routing would add. Until a card exists a note says why
 * above the portals; existing listings can still be opened. The notes are the
 * MCP server's Publish tab's (PublishNotes).
 */
export function AgentPublishPage() {
  const { agentId } = useParams();
  // Remount per agent so per-agent state (open menu, failure) doesn't leak.
  return <AgentPublishContent key={agentId} />;
}

// Lite routes agents through the organization's default environment only, and
// the backend publishes from it (ai-gateway's agent catalog); the listing page
// uses the same. Kept as one constant so an environment choice can come back.
const PUBLISH_ENV_ID = "default";

function AgentPublishContent() {
  const { orgId = "", projectId = "", agentId = "" } = useParams();
  const envId = PUBLISH_ENV_ID;
  const canReadPortals = useFeatureAccess("api_portal_read");
  const canPublish = useFeatureAccess("api_portal_publish") && canReadPortals;
  const navigate = useNavigate();
  const location = useLocation();
  const agentParams = { orgName: orgId, projName: projectId, agentName: agentId };
  const agentQuery = useGetAgent(agentParams);
  const agent = agentQuery.data;
  // Same test as the agent's overview and its Credentials tab.
  const external = agent?.provisioning?.type === "external";
  const proxyQuery = useGetA2AProxy({ ...agentParams, envId }, { enabled: external });
  const proxy = proxyQuery.data;
  const served = !!proxy && proxy.status === "DEPLOYED";
  // The stored card: fetched through the gateway when it serves the agent, else
  // from the agent's registered card URL. null: no card URL is registered.
  const cardQuery = useGetAgentCard({ ...agentParams, envId }, { enabled: external, poll: false });
  const cardSource = cardQuery.data;
  const card = cardSource?.card;
  const listingsQuery = useListAgentPublications(
    { orgName: orgId, projectName: projectId, agentName: agentId },
    { enabled: external },
  );

  const listingNode = absoluteRouteMap.children.org.children.apiPortals.children.agentPortalListing;
  const openListing = (portalHandle: string) =>
    navigate(generatePath(listingNode.path, { orgId, portalHandle, projectId, agentId }), {
      state: returnToState(location),
    });

  const a2aSettingsTo = buildConfigureTabHref(orgId, projectId, agentId, "a2a", envId);
  const reloadAction = (
    <Button variant="outlined" onClick={() => window.location.reload()}>
      Reload page
    </Button>
  );

  const isLoading =
    agentQuery.isLoading ||
    (external && proxyQuery.isLoading) ||
    (external && cardQuery.isLoading);

  type Notice = Omit<React.ComponentProps<typeof StateNotice>, "contained" | "compact">;
  // Instead of the portals: nothing to show at all.
  const pageNotice: Notice | null = agentQuery.isError
    ? {
        icon: ServerCrash,
        tone: "error",
        title: "Could not load the agent",
        description: getErrorMessage(agentQuery.error),
        actions: reloadAction,
      }
    : !external
      ? {
          icon: Store,
          title: "Only external A2A agents can be published",
          description: "Publishing lists an external A2A agent on your portals.",
        }
      : null;
  // Above the portals, as on an MCP server's Publish tab: one note at most. Why the agent
  // can't be published yet, else what the gateway would add. Existing listings stay reachable.
  const note =
    proxyQuery.isError || cardQuery.isError ? (
      <PublishNote
        severity="error"
        title="Could not load the agent's A2A settings"
        action={{ label: "Reload page", onClick: () => window.location.reload() }}
      >
        Its gateway routing or Agent Card failed to load.
      </PublishNote>
    ) : !card ? (
      <AgentCardNote
        cardState={cardSource}
        loaded={cardQuery.isSuccess}
        a2aSettingsTo={a2aSettingsTo}
      />
    ) : !served ? (
      <NotOnGatewayNote kind="agent" to={a2aSettingsTo} />
    ) : null;

  return (
    <PageLayout title="Publish" disableIcon>
      {isLoading ? (
        <Skeleton variant="rectangular" width="100%" height={200} />
      ) : pageNotice ? (
        <StateNotice {...pageNotice} />
      ) : (
        <Stack spacing={3}>
          {note}
          <PortalsPublishCard
            orgName={orgId}
            itemNoun="agent"
            listings={listingsQuery.data?.list}
            listingsLoading={listingsQuery.isLoading}
            listingsError={listingsQuery.error}
            canPublish={canPublish}
            canReadPortals={canReadPortals}
            onOpenListing={openListing}
          />
        </Stack>
      )}
    </PageLayout>
  );
}

export default AgentPublishPage;
