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
import { generatePath, Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Alert, Button, Skeleton, Stack } from "@wso2/oxygen-ui";
import { Clock, FileQuestion, ServerCrash, Store } from "@wso2/oxygen-ui-icons-react";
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

/**
 * An external A2A agent's Publish tab: the same portals card as an MCP
 * server's (status per portal, one-click Publish, Configure & publish, View in
 * portal). An agent can be published once its Agent Card URL is registered and
 * its card fetched. The gateway is preferred, not required (as on the API
 * Control Plane): routed through it, the listing shows the gateway URL and the
 * card as the gateway serves it; otherwise the agent's own URL and card, and a
 * note says what routing would add. Until a card exists a notice says why
 * above the portals; existing listings can still be opened.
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

  const a2aAction = (
    <Button
      variant="contained"
      component={Link}
      to={buildConfigureTabHref(orgId, projectId, agentId, "a2a", envId)}
    >
      Go to A2A settings
    </Button>
  );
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
          description: "Publishing lists an A2A agent the gateway serves on your portals.",
        }
      : null;
  // Above the portals: why the agent can't be published yet. Existing listings stay reachable.
  const publishNotice: Notice | null =
    proxyQuery.isError || cardQuery.isError
      ? {
          icon: ServerCrash,
          tone: "error",
          title: "Could not load the agent's A2A settings",
          description: "Its gateway routing or Agent Card failed to load.",
          actions: reloadAction,
        }
      : !cardSource
        ? {
            icon: FileQuestion,
            tone: "warning",
            title: "Register the agent's card URL first",
            description:
              "A listing carries the agent's Agent Card. Add its card URL for this environment under Configure → A2A.",
            actions: a2aAction,
          }
        : !card
          ? {
              icon: Clock,
              tone: "warning",
              title:
                cardSource.status === "failed"
                  ? "The agent card couldn't be fetched"
                  : "The agent card hasn't been fetched yet",
              description:
                cardSource.status === "failed" && cardSource.lastError
                  ? `${cardSource.lastError}. Check the card URL under Configure → A2A, then reload.`
                  : "Publishing sends the agent's Agent Card. Try again once it has been fetched.",
              actions: cardSource.status === "failed" ? a2aAction : reloadAction,
            }
          : null;
  // Publishable, but not through the gateway: say what routing would add.
  const directNote = !publishNotice && !served && (
    <Alert
      severity="info"
      action={
        <Button
          color="inherit"
          size="small"
          component={Link}
          to={buildConfigureTabHref(orgId, projectId, agentId, "a2a", envId)}
        >
          Go to A2A settings
        </Button>
      }
    >
      This agent isn&apos;t routed through the gateway, so its listings show the agent&apos;s own
      URL and card. Route it through the gateway to list the gateway URL and let developers call
      it with gateway API keys and subscription plans.
    </Alert>
  );

  return (
    <PageLayout title="Publish" disableIcon>
      {isLoading ? (
        <Skeleton variant="rectangular" width="100%" height={200} />
      ) : pageNotice ? (
        <StateNotice {...pageNotice} />
      ) : (
        <Stack spacing={3}>
          {directNote}
          {publishNotice && (
            <StateNotice
              icon={publishNotice.icon}
              tone={publishNotice.tone}
              title={publishNotice.title}
              description={publishNotice.description}
              actions={publishNotice.actions}
            />
          )}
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
