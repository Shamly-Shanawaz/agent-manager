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

import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Button, Skeleton, Stack, Tab, Tabs } from "@wso2/oxygen-ui";
import { ExternalLink, SearchX } from "@wso2/oxygen-ui-icons-react";
import { generatePath, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  buildConfigureTabHref,
  PageLayout,
  StateNotice,
  useReturnTo,
  useSnackBar,
} from "@agent-management-platform/views";
import {
  formatRelativeTime,
  getErrorMessage,
  useConfirmationDialog,
  useUnsavedChangesGuard,
} from "@agent-management-platform/shared-component";
import {
  useDeprecateAgent,
  useGetA2AProxy,
  useGetAgent,
  useGetAgentCard,
  useGetAgentListingCard,
  useGetAgentListingLandingPage,
  useGetAgentListingThumbnail,
  useGetAgentPublication,
  useGetAgentPublicationDraft,
  useGetAgentSubscriptionPlans,
  useListSubscriptionPlans,
  useGetAPIPortal,
  usePublishAgent,
  useSaveAgentDraftContent,
  useSaveAgentPublicationDraft,
  useUnpublishAgent,
} from "@agent-management-platform/api-client";
import { useFeatureAccess } from "@agent-management-platform/feature-management";
import { absoluteRouteMap } from "@agent-management-platform/types";
import {
  blockingPlans,
  defaultListingPlans,
  landingPageTooLarge,
  listingPlanOptions,
  MAX_LISTING_PLANS,
  samePlanIds,
  listingBanner,
  MAX_DESCRIPTION,
  MAX_DISPLAY_NAME,
  MAX_VERSION,
  MAX_AGENT_URL,
  sameDetails,
  urlProblem,
  thumbnailProblem,
  type ListingDetails,
  type VersionView,
} from "../MCPProxyListingPage/listing";
import {
  ListingDetailsTab,
  type ListingDetailsErrors,
} from "../MCPProxyListingPage/subComponents/ListingDetailsTab";
import { ListingLandingPageTab } from "../MCPProxyListingPage/subComponents/ListingLandingPageTab";
import { ListingPlansTab } from "../MCPProxyListingPage/subComponents/ListingPlansTab";
import {
  DraftActionsBar,
  PublishedActionsBar,
} from "../MCPProxyListingPage/subComponents/ListingActionsBar";
import {
  ListingVersionCard,
  ListingVersionToggle,
} from "../MCPProxyListingPage/subComponents/ListingVersion";
import { AgentCardTab, type AgentCardSource } from "./AgentCardTab";
import { agentLandingPageFromDetails, cardEndpoint, draftFromAgentCard } from "./agentListing";
import { AgentCardNote, CardUrlRemovedHint, NoCardUrlNotice, PublishNote } from "../PublishNotes";

type TabId = "details" | "card" | "plans" | "landing";

const EMPTY_DETAILS: ListingDetails = {
  displayName: "",
  version: "",
  description: "",
  agentVisible: true,
  productionUrl: "",
  sandboxUrl: "",
};
const noop = () => undefined;
const NO_THUMBNAIL = "none";
const NO_PLANS: string[] = [];
const UNSAVED_LOST = " Your unsaved changes on this page will be lost.";

function validate(details: ListingDetails): ListingDetailsErrors {
  const name = details.displayName.trim();
  const version = details.version.trim();
  return {
    displayName: !name
      ? "Enter a display name"
      : name.length > MAX_DISPLAY_NAME
        ? `Use at most ${MAX_DISPLAY_NAME} characters`
        : undefined,
    version: !version
      ? "Enter a version"
      : version.length > MAX_VERSION
        ? `Use at most ${MAX_VERSION} characters`
        : undefined,
    description:
      details.description.trim().length > MAX_DESCRIPTION
        ? `Use at most ${MAX_DESCRIPTION} characters`
        : undefined,
    productionUrl: urlProblem(details.productionUrl, MAX_AGENT_URL),
    sandboxUrl: urlProblem(details.sandboxUrl, MAX_AGENT_URL),
  };
}

/**
 * An external A2A agent's listing on one API portal: edit the draft (details,
 * thumbnail, agent visibility, landing page), see the Agent Card it uploads,
 * save, publish; deprecate or unpublish the live listing. Publishing needs the
 * agent's Agent Card (a registered card URL, fetched). The gateway is preferred,
 * not required: an agent not routed through it is listed with its own URL and
 * card (the URL field labels it "Agent" rather than "Gateway").
 */
export function AgentListingPage() {
  const {
    orgId = "",
    portalHandle = "",
    projectId = "",
    agentId = "",
    // The Publish tab's environment in the URL; only for the way back.
    envId: routeEnvId = "",
  } = useParams<{
    orgId: string;
    portalHandle: string;
    projectId: string;
    agentId: string;
    envId: string;
  }>();
  const params = { orgName: orgId, portalHandle, projectName: projectId, agentName: agentId };
  const agentParams = { orgName: orgId, projName: projectId, agentName: agentId };
  const agentNode = absoluteRouteMap.children.org.children.projects.children.agents;
  // The agent's Publish tab, where this page is opened from.
  const backHref = useReturnTo(
    generatePath(agentNode.children.environment.children.publish.path, {
      orgId,
      projectId,
      agentId,
      envId: routeEnvId,
    }),
  );
  const agentsHref = generatePath(
    absoluteRouteMap.children.org.children.projects.children.agentListing.path,
    { orgId, projectId },
  );
  // The agent's own Plans tab, where it offers plans (in the default environment, which Lite
  // routes it through).
  const agentPlansHref = generatePath(agentNode.children.environment.children.plans.path, {
    orgId,
    projectId,
    agentId,
    envId: "default",
  });
  const canPublish = useFeatureAccess("api_portal_publish");
  const canReadPlans = useFeatureAccess("subscription_plan_read");

  const portalQuery = useGetAPIPortal({ orgName: orgId, portalHandle });
  const agentQuery = useGetAgent(agentParams);
  // Lite routes agents through the organization's default environment only.
  const envId = "default";
  const proxyQuery = useGetA2AProxy({ ...agentParams, envId });
  const cardQuery = useGetAgentCard({ ...agentParams, envId }, { poll: false });
  // The plans the agent offers (its Plans tab), and the organization's plans to name and check
  // them.
  const offeredQuery = useGetAgentSubscriptionPlans(agentParams);
  const plansQuery = useListSubscriptionPlans(
    { orgName: canReadPlans ? orgId : undefined },
    { limit: 100 },
  );
  const draftQuery = useGetAgentPublicationDraft(params);
  const liveQuery = useGetAgentPublication(params);
  const draft = draftQuery.data ?? null;
  const live = liveQuery.data ?? null;
  // Until the user picks, the live version if there is one (see the MCP page).
  const [chosenView, setView] = useState<VersionView>();
  const view: VersionView =
    chosenView === "published" && !live ? "draft" : (chosenView ?? (live ? "published" : "draft"));
  const showingPublished = view === "published" && !!live;
  const navigate = useNavigate();

  const draftThumbQuery = useGetAgentListingThumbnail(params, "draft", {
    enabled: !!draft?.hasThumbnail,
  });
  const liveThumbQuery = useGetAgentListingThumbnail(params, "publication", {
    enabled: !!live?.hasThumbnail && (!draft || showingPublished),
  });
  const draftPageQuery = useGetAgentListingLandingPage(params, "draft", {
    enabled: !!draft?.hasLandingPage,
  });
  const livePageQuery = useGetAgentListingLandingPage(params, "publication", {
    enabled: !!live?.hasLandingPage && (!draft || showingPublished),
  });

  const saveDraft = useSaveAgentPublicationDraft();
  const saveContent = useSaveAgentDraftContent();
  const publish = usePublishAgent();
  const unpublish = useUnpublishAgent();
  const deprecate = useDeprecateAgent();
  const { addConfirmation } = useConfirmationDialog();
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await queryClient.invalidateQueries({ queryKey: ["agent-publications"] });
    } finally {
      setRefreshing(false);
    }
  };

  const portal = portalQuery.data;
  const agent = agentQuery.data;
  const loadError =
    portalQuery.error ??
    agentQuery.error ??
    draftQuery.error ??
    liveQuery.error ??
    draftThumbQuery.error ??
    liveThumbQuery.error ??
    draftPageQuery.error ??
    livePageQuery.error;
  const source = draft ?? live;
  const fresh = (q: { isSuccess: boolean; isFetching: boolean }, needed = true) =>
    !needed || (q.isSuccess && !q.isFetching);
  const contentReady = draft
    ? fresh(draftThumbQuery, draft.hasThumbnail) && fresh(draftPageQuery, draft.hasLandingPage)
    : live
      ? fresh(liveThumbQuery, live.hasThumbnail) && fresh(livePageQuery, live.hasLandingPage)
      : true;
  // With nothing saved yet the form starts from the Agent Card: wait for it (or its failure).
  const cardSettled = !!source || (!cardQuery.isPending && !cardQuery.isFetching);
  const ready =
    !!portal &&
    !!agent &&
    fresh(draftQuery) &&
    fresh(liveQuery) &&
    contentReady &&
    cardSettled &&
    // A new listing starts from the gateway URL, so wait for the routing.
    (!!draft || !!live || !proxyQuery.isLoading) &&
    // ...and with the agent's active plans, so wait for those too.
    (!!draft ||
      !!live ||
      ((!offeredQuery.isLoading || offeredQuery.isError) &&
        (!canReadPlans || plansQuery.isSuccess || plansQuery.isError)));

  // The agent's stored card: the gateway's when it routes the agent, else the
  // agent's own, read at its registered card URL (null: none registered).
  const gatewayCard = cardQuery.data?.card;
  const routed = proxyQuery.data?.status === "DEPLOYED";
  // Where the agent is reached now: its gateway URL, or its own (its card's first interface).
  const currentAgentUrl = routed ? (proxyQuery.data?.gatewayUrl ?? "") : (cardEndpoint(gatewayCard) ?? "");
  const newListingGatewayUrl = currentAgentUrl;
  const baselineDetails = useMemo<ListingDetails>(() => {
    if (source) {
      return {
        displayName: source.displayName,
        version: source.version,
        description: source.description ?? "",
        agentVisible: source.agentVisibility !== "HIDDEN",
        productionUrl: source.productionUrl ?? "",
        sandboxUrl: source.sandboxUrl ?? "",
      };
    }
    const fromCard = draftFromAgentCard(gatewayCard, agent?.displayName || agentId);
    return {
      ...fromCard,
      description: fromCard.description ?? "",
      agentVisible: true,
      // As AI Workspace: the gateway URL (or the agent's own), kept as saved; no sandbox.
      productionUrl: newListingGatewayUrl,
      sandboxUrl: "",
    };
  }, [source, gatewayCard, agent, agentId, newListingGatewayUrl]);
  const draftThumbnailToken = draft?.hasThumbnail ? `draft@${draft.updatedAt}` : NO_THUMBNAIL;
  const draftLandingPage = draft?.hasLandingPage ? (draftPageQuery.data ?? "") : "";
  const baselineThumbnail = draft
    ? draft.hasThumbnail
      ? (draftThumbQuery.data ?? null)
      : null
    : live?.hasThumbnail
      ? (liveThumbQuery.data ?? null)
      : null;
  const baselineThumbnailToken = draft
    ? draftThumbnailToken
    : live?.hasThumbnail
      ? `live@${live.publishedAt}`
      : NO_THUMBNAIL;
  const baselineLandingPage = draft
    ? draftLandingPage
    : live?.hasLandingPage
      ? (livePageQuery.data ?? "")
      : "";

  const orgPlans = useMemo(() => plansQuery.data?.list ?? [], [plansQuery.data]);
  const offeredPlans = offeredQuery.data?.subscriptionPlans ?? NO_PLANS;
  // The plans saved: the draft's, else the live listing's, else what a new draft starts with.
  const baselinePlans = useMemo<string[]>(
    () =>
      source
        ? (source.subscriptionPlans ?? []).map((p) => p.id)
        : defaultListingPlans(orgPlans, offeredPlans),
    [source, orgPlans, offeredPlans],
  );

  const [details, setDetails] = useState<ListingDetails>(EMPTY_DETAILS);
  const [plans, setPlans] = useState<string[]>(NO_PLANS);
  const [thumbnail, setThumbnail] = useState<Blob | null>(null);
  const [thumbnailToken, setThumbnailToken] = useState(NO_THUMBNAIL);
  const [thumbnailName, setThumbnailName] = useState("thumbnail");
  const [thumbnailError, setThumbnailError] = useState<string>();
  const [landingPage, setLandingPage] = useState("");
  const [takeCurrentCard, setTakeCurrentCard] = useState(false);
  const [tab, setTab] = useState<TabId>("details");
  // The Agent Card tab shows the card exactly as it is (or will be) sent: the
  // live listing's, the draft's, or, with no draft yet (or "Use the current
  // card"), the gateway's, which the next save takes. Read only while the tab is open.
  const cardSource: AgentCardSource = showingPublished
    ? "publication"
    : draft && !takeCurrentCard
      ? "draft"
      : "gateway";
  const draftCardQuery = useGetAgentListingCard(params, "draft", {
    enabled: tab === "card" && cardSource === "draft",
  });
  const liveCardQuery = useGetAgentListingCard(params, "publication", {
    enabled: tab === "card" && cardSource === "publication",
  });
  const cardTabQuery =
    cardSource === "draft" ? draftCardQuery : cardSource === "publication" ? liveCardQuery : null;

  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (ready) setShown(true);
  }, [ready]);

  // Whether the card was there for the first fill: a card that only arrives later (a refetch
  // after a failure) must not refill the form over what the user has typed since.
  const cardAtFirstFill = useRef<string | null>(null);
  if (shown && cardAtFirstFill.current === null) cardAtFirstFill.current = gatewayCard ? "card" : "";
  const cardPart = cardAtFirstFill.current ?? (gatewayCard ? "card" : "");
  // Refill the form whenever what is saved changes; edits in between are kept (see the MCP page).
  const sourceKey = `${draft?.updatedAt ?? ""}|${live?.publishedAt ?? ""}|${draft || live ? "" : `${agent?.name ?? ""}|${cardPart}`}`;
  const appliedKey = useRef("");
  const [holdRefill, setHoldRefill] = useState(false);
  const keepForm = useRef(false);
  // appliedKey is a ref: settling the form without refilling it must still re-render.
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!ready || holdRefill) return;
    if (keepForm.current) {
      keepForm.current = false;
      appliedKey.current = sourceKey;
      rerender();
      return;
    }
    if (appliedKey.current === sourceKey) return;
    appliedKey.current = sourceKey;
    setThumbnailName("thumbnail");
    setDetails(baselineDetails);
    setThumbnail(baselineThumbnail);
    setThumbnailToken(baselineThumbnailToken);
    setThumbnailError(undefined);
    setLandingPage(baselineLandingPage);
    setPlans(baselinePlans);
    setTakeCurrentCard(false);
    // Only a new saved state refills the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, sourceKey, holdRefill]);

  const lastDirty = useRef(false);
  if (ready && appliedKey.current === sourceKey) {
    lastDirty.current =
      !sameDetails(details, baselineDetails) ||
      thumbnailToken !== baselineThumbnailToken ||
      landingPage.trim() !== baselineLandingPage.trim() ||
      !samePlanIds(plans, baselinePlans) ||
      takeCurrentCard;
  }
  const isDirty = shown && lastDirty.current;
  const { allowNavigation } = useUnsavedChangesGuard(isDirty);

  const errors = validate(details);
  const landingPageError = landingPageTooLarge(landingPage)
    ? "The landing page can be at most 1 MB."
    : undefined;
  const planOptions = listingPlanOptions(orgPlans, offeredPlans, plans, source?.subscriptionPlans);
  // Plans publishing would refuse (deprecated, inactive, gone, no longer offered by the agent).
  const plansBlocking = canReadPlans && blockingPlans(planOptions, plans).length > 0;
  const proxy = proxyQuery.data;
  const served = !!proxy && proxy.status === "DEPLOYED";
  // No card URL registered: nothing to list (the backend refuses with AGENT_NOT_EXPOSED).
  const noCardSource = cardQuery.isSuccess && !cardQuery.data;
  const a2aSettingsTo = buildConfigureTabHref(orgId, projectId, agentId, "a2a", envId);
  const portalActive = portal?.status === "active";
  const isBusy =
    saveDraft.isPending ||
    saveContent.isPending ||
    publish.isPending ||
    unpublish.isPending ||
    deprecate.isPending ||
    refreshing;
  const deprecated = live?.status === "DEPRECATED";
  // As the API Control Plane: Save draft once there are edits; Publish always (see the MCP page).
  const canWork = canPublish && ready && !noCardSource && !isBusy;
  const canSaveDraft = canWork && isDirty;
  const canPush = canWork && portalActive;
  const isSaving = saveDraft.isPending || saveContent.isPending;

  const save = async () => {
    await saveDraft.mutateAsync({
      params,
      body: {
        displayName: details.displayName.trim(),
        version: details.version.trim(),
        description: details.description.trim() || undefined,
        agentVisibility: details.agentVisible ? "VISIBLE" : "HIDDEN",
        // Empty production means the gateway URL; empty sandbox means none.
        productionUrl: details.productionUrl.trim() || undefined,
        sandboxUrl: details.sandboxUrl.trim() || undefined,
        tags: source?.tags ?? [],
        labels: source?.labels ?? [],
        owners: source?.owners ?? {},
        refreshCard: takeCurrentCard,
        subscriptionPlanIds: plans,
      },
    });
    const thumbnailChange =
      thumbnailToken === draftThumbnailToken
        ? undefined
        : thumbnail
          ? { file: thumbnail, name: thumbnailName }
          : null;
    const pageChange = landingPage.trim() === draftLandingPage.trim() ? undefined : landingPage;
    if (thumbnailChange !== undefined || pageChange !== undefined) {
      await saveContent.mutateAsync({
        params,
        thumbnail: thumbnailChange,
        landingPage: pageChange,
      });
    }
  };

  const { pushSnackBar } = useSnackBar();
  /** Shows why the form can't be saved: takes the user to the tab with the problem. */
  const reveal = (): boolean => {
    const where: TabId | undefined =
      errors.displayName ||
      errors.version ||
      errors.description ||
      errors.productionUrl ||
      errors.sandboxUrl
        ? "details"
        : landingPageError
          ? "landing"
          : plans.length > MAX_LISTING_PLANS || plansBlocking
            ? "plans"
            : undefined;
    if (!where) return false;
    setView("draft");
    setTab(where);
    pushSnackBar({ message: "Fix the problems on this tab, then try again.", type: "error" });
    return true;
  };
  /** After Publish, Unpublish or Deprecate the page is done: back to where it was opened. */
  const done = (message: string) => {
    pushSnackBar({ message, type: "success" });
    allowNavigation(() => navigate(backHref));
  };
  const runHeld = async (work: () => Promise<void>, success?: string) => {
    setHoldRefill(true);
    try {
      await work();
      if (success) pushSnackBar({ message: success, type: "success" });
    } catch (err) {
      keepForm.current = true;
      pushSnackBar({ message: getErrorMessage(err), type: "error" });
    } finally {
      await refresh();
      setHoldRefill(false);
    }
  };

  const handleSave = () => {
    if (!reveal()) void runHeld(save, "Draft saved.");
  };
  const handlePublish = () => {
    if (reveal()) return;
    void runHeld(async () => {
      if (isDirty || !draft) await save();
      await publish.mutateAsync(params);
      done(`Published to ${portal?.name}.`);
    });
  };

  const pickThumbnail = (file: File) => {
    const problem = thumbnailProblem(file);
    setThumbnailError(problem);
    if (problem) return;
    setThumbnail(file);
    setThumbnailToken(`picked@${Date.now()}`);
    setThumbnailName(file.name);
  };

  const confirmUnpublish = () =>
    addConfirmation({
      analytics: { entity: "agent", action: "unpublish" },
      title: "Unpublish from the portal?",
      description: `"${live?.displayName}" will be removed from ${portal?.name}. Developers will no longer find it there. Its listing is kept here as a draft, so you can publish it again.${isDirty ? UNSAVED_LOST : ""}`,
      confirmButtonText: "Unpublish",
      confirmButtonColor: "error",
      confirmationText: live?.displayName,
      onConfirm: () => {
        unpublish.mutate(params, {
          onSuccess: () => done(`Unpublished from ${portal?.name}.`),
          onError: (err) => pushSnackBar({ message: getErrorMessage(err), type: "error" }),
          onSettled: () => void refresh(),
        });
      },
    });

  const confirmDeprecate = () =>
    addConfirmation({
      analytics: { entity: "agent", action: "deprecate" },
      title: "Deprecate on the portal?",
      description: `"${live?.displayName}" stays on ${portal?.name}, marked as deprecated, so developers know to move away from it. Publishing again lifts the deprecation; unpublishing removes it.${isDirty ? UNSAVED_LOST : ""}`,
      confirmButtonText: "Deprecate",
      confirmButtonColor: "warning",
      // As AI Workspace: type the name, as for Unpublish.
      confirmationText: live?.displayName,
      onConfirm: () => {
        deprecate.mutate(params, {
          onSuccess: () => done(`Deprecated on ${portal?.name}.`),
          onError: (err) => pushSnackBar({ message: getErrorMessage(err), type: "error" }),
          onSettled: () => void refresh(),
        });
      },
    });

  const title = agent ? `Publish ${agent.displayName || agent.name}` : "Publish agent";
  // Agents › <agent> › Publish to <portal>, continuing the agent's own trail; the agent's
  // name leads to its Publish tab.
  const breadcrumbs = [
    { label: "Agents", href: agentsHref },
    { label: agent ? agent.displayName || agent.name : "Agent", href: backHref },
    { label: portal ? `Publish to ${portal.name}` : "Publish" },
  ];

  if ((!ready && !shown) || !portal || !agent) {
    return (
      <PageLayout title={title} disableIcon breadcrumbs={breadcrumbs}>
        {loadError ? (
          <StateNotice
            icon={SearchX}
            tone="error"
            title="Couldn't load this listing"
            description={getErrorMessage(loadError)}
          />
        ) : (
          <Skeleton variant="rounded" height={360} />
        )}
      </PageLayout>
    );
  }

  const banner = listingBanner(
    view,
    { draftUpdatedAt: draft?.updatedAt, publishedAt: live?.publishedAt, deprecated, isDirty },
    formatRelativeTime,
  );
  // The URL the agent is reached at now (the gateway's, or its own), offered as production URL.
  const gatewayUrl = currentAgentUrl || draft?.endpointUrl || live?.endpointUrl || undefined;
  const publishedDetails: ListingDetails | undefined = live
    ? {
        displayName: live.displayName,
        version: live.version,
        description: live.description ?? "",
        agentVisible: live.agentVisibility !== "HIDDEN",
        productionUrl: live.productionUrl ?? "",
        sandboxUrl: live.sandboxUrl ?? "",
      }
    : undefined;
  const publishedThumbnail = live?.hasThumbnail ? (liveThumbQuery.data ?? null) : null;
  const publishedPage = live?.hasLandingPage ? (livePageQuery.data ?? "") : "";
  const settled = shown && appliedKey.current === sourceKey;
  const editable = canPublish && !isBusy && settled && !showingPublished;
  const shownCard = showingPublished ? live?.card : (draft?.card ?? live?.card);
  const cardUrl =
    (showingPublished ? live?.cardUrl : (draft?.cardUrl ?? live?.cardUrl)) ||
    (served && proxy?.gatewayUrl
      ? `${proxy.gatewayUrl.replace(/\/+$/, "")}/.well-known/agent-card.json`
      : (cardQuery.data?.sourceUrl ?? ""));

  // No card URL and nothing published: nothing to edit or publish, as on the Publish tab.
  if (noCardSource && !live) {
    return (
      <PageLayout
        title={title}
        disableIcon
        breadcrumbs={breadcrumbs}
        description={`To ${portal.name}`}
      >
        <NoCardUrlNotice a2aSettingsTo={a2aSettingsTo} />
      </PageLayout>
    );
  }

  return (
    <PageLayout
      title={title}
      disableIcon
      breadcrumbs={breadcrumbs}
      description={`To ${portal.name}`}
      actions={
        live?.viewUrl ? (
          <Button
            variant="outlined"
            startIcon={<ExternalLink size={16} />}
            component="a"
            href={live.viewUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            View in portal
          </Button>
        ) : undefined
      }
    >
      <Stack spacing={3}>
        {noCardSource ? (
          // Listed before the card URL was removed: it can be unpublished or deprecated.
          <CardUrlRemovedHint a2aSettingsTo={a2aSettingsTo} />
        ) : (
          !cardQuery.isError &&
          !gatewayCard && (
            <AgentCardNote
              cardState={cardQuery.data}
              loaded={cardQuery.isSuccess}
              a2aSettingsTo={a2aSettingsTo}
            />
          )
        )}
        {!portalActive && (
          <PublishNote severity="warning" title={`This API Portal is ${portal.status}`}>
            Publishing to it is possible once it is active.
          </PublishNote>
        )}
        <Stack spacing={3}>
          <Stack
            direction="row"
            alignItems="flex-end"
            justifyContent="space-between"
            flexWrap="wrap"
            useFlexGap
            columnGap={2}
            sx={{ borderBottom: 1, borderColor: "divider" }}
          >
            <Tabs
              value={tab}
              onChange={(_e, next) => setTab(next as TabId)}
              variant="scrollable"
              allowScrollButtonsMobile
              sx={{ flex: "1 1 320px", minWidth: 0 }}
            >
              <Tab label="Details" value="details" />
              <Tab label="Agent Card" value="card" />
              <Tab label="Subscription plans" value="plans" />
              <Tab label="Landing page" value="landing" />
            </Tabs>
            <ListingVersionToggle
              value={view}
              onChange={setView}
              publishedAvailable={!!live}
              disabled={isBusy}
            />
          </Stack>

          <ListingVersionCard view={view} banner={banner}>
            {tab === "details" &&
              (showingPublished && publishedDetails ? (
                <ListingDetailsTab
                  value={publishedDetails}
                  onChange={noop}
                  errors={{}}
                  gatewayUrl={live?.endpointUrl}
                  itemNoun="agent"
                  namePlaceholder="e.g. Trip planner"
                  thumbnail={publishedThumbnail}
                  disabled
                />
              ) : (
                <ListingDetailsTab
                  value={details}
                  onChange={setDetails}
                  errors={errors}
                  gatewayUrl={gatewayUrl}
                  gatewayUrlLabel={served ? "Gateway" : "Agent"}
                  itemNoun="agent"
                  namePlaceholder="e.g. Trip planner"
                  thumbnail={thumbnail}
                  onThumbnailPick={canPublish ? pickThumbnail : undefined}
                  onThumbnailRemove={
                    canPublish
                      ? () => {
                          setThumbnail(null);
                          setThumbnailToken(NO_THUMBNAIL);
                        }
                      : undefined
                  }
                  thumbnailError={thumbnailError}
                  disabled={!editable}
                />
              ))}
            {tab === "card" && (
              <AgentCardTab
                card={cardTabQuery ? cardTabQuery.data : gatewayCard}
                source={cardSource}
                portalName={portal.name}
                loading={!!cardTabQuery?.isLoading}
                error={cardTabQuery ? cardTabQuery.error : null}
                cardUrl={cardUrl}
                direct={!served}
                cardChanged={!!draft?.cardChanged}
                onTakeCurrent={canPublish ? () => setTakeCurrentCard(true) : undefined}
                disabled={!editable}
              />
            )}
            {tab === "plans" &&
              (showingPublished && live ? (
                <ListingPlansTab
                  options={listingPlanOptions(
                    orgPlans,
                    offeredPlans,
                    live.subscriptionPlans.map((p) => p.id),
                    live.subscriptionPlans,
                  )}
                  selected={live.subscriptionPlans.map((p) => p.id)}
                  plansUnreadable={!canReadPlans}
                  itemNoun="agent"
                />
              ) : (
                <ListingPlansTab
                  options={planOptions}
                  selected={plans}
                  onChange={canPublish ? setPlans : undefined}
                  disabled={!editable}
                  loading={canReadPlans && plansQuery.isLoading}
                  serverPlansHref={agentPlansHref}
                  plansUnreadable={!canReadPlans}
                  itemNoun="agent"
                />
              ))}
            {tab === "landing" &&
              (showingPublished ? (
                <ListingLandingPageTab key="published" value={publishedPage} disabled itemNoun="agent" partNoun="skill" />
              ) : (
                <ListingLandingPageTab
                  key="draft"
                  itemNoun="agent"
                  partNoun="skill"
                  value={landingPage}
                  onChange={canPublish ? setLandingPage : undefined}
                  onCreateFromDetails={() =>
                    setLandingPage(
                      agentLandingPageFromDetails(
                        details,
                        shownCard?.skills ?? [],
                        details.productionUrl.trim() || gatewayUrl,
                      ),
                    )
                  }
                  error={landingPageError}
                  disabled={!editable}
                />
              ))}
          </ListingVersionCard>

          {canPublish && showingPublished && live && (
            <PublishedActionsBar
              canDeprecate={!deprecated}
              deprecating={deprecate.isPending}
              unpublishing={unpublish.isPending}
              onDeprecate={confirmDeprecate}
              onUnpublish={confirmUnpublish}
            />
          )}
          {canPublish && !showingPublished && (
            <DraftActionsBar
              isLive={!!live}
              canDeprecate={!!live && !deprecated}
              canSaveDraft={canSaveDraft}
              canPublish={canPush}
              saving={isSaving}
              publishing={publish.isPending}
              deprecating={deprecate.isPending}
              unpublishing={unpublish.isPending}
              onSaveDraft={handleSave}
              onPublish={handlePublish}
              onDeprecate={confirmDeprecate}
              onUnpublish={confirmUnpublish}
            />
          )}
        </Stack>
      </Stack>
    </PageLayout>
  );
}

export default AgentListingPage;
