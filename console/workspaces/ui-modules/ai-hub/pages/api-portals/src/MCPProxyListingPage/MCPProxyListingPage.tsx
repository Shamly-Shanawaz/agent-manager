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
import {
  Button,
  Skeleton,
  Stack,
  Tab,
  Tabs,
} from "@wso2/oxygen-ui";
import { ExternalLink, SearchX } from "@wso2/oxygen-ui-icons-react";
import { generatePath, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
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
  useDeprecateMCPProxy,
  useGetAPIPortal,
  useGetMCPProxy,
  useGetMCPProxyListingLandingPage,
  useGetMCPProxyListingThumbnail,
  useGetMCPProxyPublication,
  useGetMCPProxyPublicationDefinition,
  useGetMCPProxyListingSyncedDefinition,
  useGetMCPProxyPublicationDraft,
  useListMCPProxyPublications,
  useGetMCPProxyPublicationDraftDefinition,
  usePublishMCPProxy,
  useReplaceMCPProxyPublicationDraftDefinition,
  useReplaceMCPProxyPublicationDraftSyncedDefinition,
  useSaveMCPProxyDraftContent,
  useSaveMCPProxyPublicationDraft,
  useListSubscriptionPlans,
  useUnpublishMCPProxy,
} from "@agent-management-platform/api-client";
import { useFeatureAccess } from "@agent-management-platform/feature-management";
import { absoluteRouteMap, type MCPProxyDefinition } from "@agent-management-platform/types";
import {
  blockingPlans,
  countEntries,
  defaultListingPlans,
  definitionFromProxy,
  listingPlanOptions,
  MAX_LISTING_PLANS,
  samePlanIds,
  landingPageTooLarge,
  MAX_DESCRIPTION,
  MAX_DISPLAY_NAME,
  MAX_VERSION,
  MAX_URL,
  sameDefinition,
  serverChanges,
  isNewEntrySet,
  syncDefinition,
  landingPageFromDetails,
  listingBanner,
  sameDetails,
  urlProblem,
  thumbnailProblem,
  type ListingDetails,
  type ServerChange,
  type VersionView,
} from "./listing";
import { ListingDetailsTab, type ListingDetailsErrors } from "./subComponents/ListingDetailsTab";
import { PublishNote } from "../PublishNotes";
import { ListingLandingPageTab } from "./subComponents/ListingLandingPageTab";
import { ListingToolsTab } from "./subComponents/ListingToolsTab";
import { ListingPlansTab } from "./subComponents/ListingPlansTab";
import { DraftActionsBar, PublishedActionsBar } from "./subComponents/ListingActionsBar";
import { ListingVersionCard, ListingVersionToggle } from "./subComponents/ListingVersion";

type TabId = "details" | "tools" | "plans" | "landing";

const EMPTY_DETAILS: ListingDetails = {
  displayName: "",
  version: "",
  description: "",
  agentVisible: true,
  productionUrl: "",
  sandboxUrl: "",
};
const EMPTY_DEFINITION: MCPProxyDefinition = { tools: [], resources: [], prompts: [] };
const noop = () => undefined;
const NO_THUMBNAIL = "none";
const NO_PLANS: string[] = [];
const NO_CHANGES: ServerChange[] = [];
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
    productionUrl: urlProblem(details.productionUrl, MAX_URL),
    sandboxUrl: urlProblem(details.sandboxUrl, MAX_URL),
  };
}

/**
 * An organization MCP server's listing on one API portal, as the API Control
 * Plane's publish page: edit the draft (details, thumbnail, agent visibility,
 * tools, landing page), save it, publish it; deprecate or unpublish the live
 * listing; and look at the published version next to the draft. Tabs MCP
 * listings don't support yet say so.
 */
export function MCPProxyListingPage() {
  const {
    orgId = "",
    portalHandle = "",
    proxyId = "",
  } = useParams<{ orgId: string; portalHandle: string; proxyId: string }>();
  const params = { orgName: orgId, portalHandle, proxyId };
  const serversNode = absoluteRouteMap.children.org.children.mcpProxies;
  const proxyPath = generatePath(serversNode.children.view.path, { orgId, proxyId });
  // The server's Publish tab, where this page is opened from.
  const backHref = useReturnTo(`${proxyPath}?tab=publish`);
  const canPublish = useFeatureAccess("api_portal_publish");
  const canReadPlans = useFeatureAccess("subscription_plan_read");

  const portalQuery = useGetAPIPortal(params);
  const proxyQuery = useGetMCPProxy({ orgName: orgId, proxyId });
  const draftQuery = useGetMCPProxyPublicationDraft(params);
  // Where the gateway serves the proxy now: offered as the production URL before a draft holds one.
  const listingsQuery = useListMCPProxyPublications({ orgName: orgId, proxyId });
  const liveQuery = useGetMCPProxyPublication(params);
  // The organization's plans, to name and check the plans the MCP server offers.
  const plansQuery = useListSubscriptionPlans(
    { orgName: canReadPlans ? orgId : undefined },
    { limit: 100 },
  );
  const draft = draftQuery.data ?? null;
  const live = liveQuery.data ?? null;
  // Which version the user picked; until they pick, the live one if there is one (as the API
  // Control Plane). Published falls back to the draft once nothing is live.
  const [chosenView, setView] = useState<VersionView>();
  const view: VersionView =
    chosenView === "published" && !live ? "draft" : (chosenView ?? (live ? "published" : "draft"));
  const showingPublished = view === "published" && !!live;
  const navigate = useNavigate();

  const draftDefQuery = useGetMCPProxyPublicationDraftDefinition(params, { enabled: !!draft });
  const liveDefQuery = useGetMCPProxyPublicationDefinition(params, {
    enabled: !!live && (!draft || showingPublished),
  });
  // What the server offered when the listing was last synced: the draft's, else the live
  // listing's (a new draft starts from it).
  const draftSyncedQuery = useGetMCPProxyListingSyncedDefinition(params, "draft", {
    enabled: !!draft,
  });
  const liveSyncedQuery = useGetMCPProxyListingSyncedDefinition(params, "publication", {
    enabled: !!live && !draft,
  });
  const draftThumbQuery = useGetMCPProxyListingThumbnail(params, "draft", {
    enabled: !!draft?.hasThumbnail,
  });
  const liveThumbQuery = useGetMCPProxyListingThumbnail(params, "publication", {
    enabled: !!live?.hasThumbnail && (!draft || showingPublished),
  });
  const draftPageQuery = useGetMCPProxyListingLandingPage(params, "draft", {
    enabled: !!draft?.hasLandingPage,
  });
  const livePageQuery = useGetMCPProxyListingLandingPage(params, "publication", {
    enabled: !!live?.hasLandingPage && (!draft || showingPublished),
  });

  const saveDraft = useSaveMCPProxyPublicationDraft();
  const replaceDefinition = useReplaceMCPProxyPublicationDraftDefinition();
  const replaceSynced = useReplaceMCPProxyPublicationDraftSyncedDefinition();
  const saveContent = useSaveMCPProxyDraftContent();
  const publish = usePublishMCPProxy();
  const unpublish = useUnpublishMCPProxy();
  const deprecate = useDeprecateMCPProxy();
  const { addConfirmation } = useConfirmationDialog();
  const { pushSnackBar } = useSnackBar();
  const queryClient = useQueryClient();
  // After a change, the page is read-only until it shows the saved state: editing a
  // listing that a late refresh then replaces would lose the edits.
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await queryClient.invalidateQueries({ queryKey: ["mcp-proxy-publications"] });
    } finally {
      setRefreshing(false);
    }
  };

  const portal = portalQuery.data;
  const proxy = proxyQuery.data;
  const loadError =
    portalQuery.error ?? proxyQuery.error ?? draftQuery.error ?? liveQuery.error ??
    draftDefQuery.error ?? liveDefQuery.error ?? draftSyncedQuery.error ?? liveSyncedQuery.error ??
    draftThumbQuery.error ?? liveThumbQuery.error ??
    draftPageQuery.error ?? livePageQuery.error;
  // The saved state the form starts from: the draft, else the live listing.
  const source = draft ?? live;
  // Loaded and not being fetched again: a query switched back on (the live listing's
  // content once its draft is published) first serves what it cached earlier, which a
  // refill must not take for the saved state.
  const fresh = (q: { isSuccess: boolean; isFetching: boolean }, needed = true) =>
    !needed || (q.isSuccess && !q.isFetching);
  const contentReady = draft
    ? fresh(draftThumbQuery, draft.hasThumbnail) && fresh(draftPageQuery, draft.hasLandingPage)
    : live
      ? fresh(liveThumbQuery, live.hasThumbnail) && fresh(livePageQuery, live.hasLandingPage)
      : true;
  const ready =
    !!portal &&
    !!proxy &&
    fresh(draftQuery) &&
    fresh(liveQuery) &&
    (draft ? fresh(draftDefQuery) : live ? fresh(liveDefQuery) : true) &&
    (draft ? fresh(draftSyncedQuery) : live ? fresh(liveSyncedQuery) : true) &&
    // A new listing starts from the gateway URL, so wait for it (an error leaves the field empty).
    (draft ||
      live ||
      ((listingsQuery.isSuccess || listingsQuery.isError) && !listingsQuery.isFetching)) &&
    // A new listing starts with the server's active plans, so wait for the plans too.
    (draft || live || !canReadPlans || plansQuery.isSuccess || plansQuery.isError) &&
    contentReady;

  // What is saved: the draft, else the live listing, else the server's own values.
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
    return {
      displayName: proxy?.name ?? "",
      version: proxy?.version ?? "",
      description: proxy?.description ?? "",
      agentVisible: true,
      // As AI Workspace and the API Control Plane: the gateway URL, and no sandbox.
      productionUrl: listingsQuery.data?.gatewayUrl ?? "",
      sandboxUrl: "",
    };
  }, [source, proxy, listingsQuery.data?.gatewayUrl]);
  const orgPlans = useMemo(() => plansQuery.data?.list ?? [], [plansQuery.data]);
  const offeredPlans = proxy?.subscriptionPlans ?? NO_PLANS;
  // The plans saved: the draft's, else the live listing's, else what a new draft starts with.
  const baselinePlans = useMemo<string[]>(
    () =>
      source
        ? (source.subscriptionPlans ?? []).map((p) => p.id)
        : defaultListingPlans(orgPlans, offeredPlans),
    [source, orgPlans, offeredPlans],
  );
  const serverDefinition = useMemo(() => definitionFromProxy(proxy), [proxy]);
  const baselineDefinition = useMemo<MCPProxyDefinition>(() => {
    if (draft) return draftDefQuery.data ?? EMPTY_DEFINITION;
    if (live) return liveDefQuery.data ?? EMPTY_DEFINITION;
    return serverDefinition;
  }, [draft, live, draftDefQuery.data, liveDefQuery.data, serverDefinition]);
  // A new listing is synced with the server as it is now.
  const baselineSynced = useMemo<MCPProxyDefinition>(() => {
    if (draft) return draftSyncedQuery.data ?? EMPTY_DEFINITION;
    if (live) return liveSyncedQuery.data ?? EMPTY_DEFINITION;
    return serverDefinition;
  }, [draft, live, draftSyncedQuery.data, liveSyncedQuery.data, serverDefinition]);
  // The draft's own content, which a save compares against (none when there is no draft yet).
  // A thumbnail is compared by a token naming its version, not by its Blob: every refetch
  // returns a new Blob for the same image.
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

  const [details, setDetails] = useState<ListingDetails>(EMPTY_DETAILS);
  const [definition, setDefinition] = useState<MCPProxyDefinition>(EMPTY_DEFINITION);
  const [synced, setSynced] = useState<MCPProxyDefinition>(EMPTY_DEFINITION);
  const [thumbnail, setThumbnail] = useState<Blob | null>(null);
  const [thumbnailToken, setThumbnailToken] = useState(NO_THUMBNAIL);
  const [thumbnailName, setThumbnailName] = useState("thumbnail");
  const [thumbnailError, setThumbnailError] = useState<string>();
  const [landingPage, setLandingPage] = useState("");
  const [plans, setPlans] = useState<string[]>(NO_PLANS);
  const [tab, setTab] = useState<TabId>("details");

  // Once shown, the page stays: a save or publish refetches the listing (and its content),
  // and blanking the page meanwhile would lose the user's place. Only the refill waits.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (ready) setShown(true);
  }, [ready]);

  // Refill the form whenever what is saved changes (first load, save, publish, unpublish),
  // once everything it is filled from has loaded. A refetch in between (which can leave
  // the page briefly not ready) must not refill it: that would drop the user's edits.
  const sourceKey = `${draft?.updatedAt ?? ""}|${live?.publishedAt ?? ""}|${
    draft || live ? "" : (proxy?.id ?? "")
  }`;
  const appliedKey = useRef("");
  // A save is several calls; the first already changes the draft. The refill waits until
  // the whole save is over, and after a failed one the form keeps what the user has (the
  // steps that went through now match the saved state; the rest still shows as edits).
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
    setDefinition(baselineDefinition);
    setSynced(baselineSynced);
    setThumbnail(baselineThumbnail);
    setThumbnailToken(baselineThumbnailToken);
    setThumbnailError(undefined);
    setLandingPage(baselineLandingPage);
    setPlans(baselinePlans);
    // Only a new saved state refills the form; edits in between are kept.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, sourceKey, holdRefill]);

  // Compared only once everything saved has loaded; while a refetch runs, the last answer
  // stands (a half-loaded baseline would look like edits, or hide real ones).
  const lastDirty = useRef(false);
  if (ready && appliedKey.current === sourceKey) {
    lastDirty.current =
      !sameDetails(details, baselineDetails) ||
      !sameDefinition(definition, baselineDefinition) ||
      !sameDefinition(synced, baselineSynced) ||
      thumbnailToken !== baselineThumbnailToken ||
      landingPage.trim() !== baselineLandingPage.trim() ||
      !samePlanIds(plans, baselinePlans);
  }
  const isDirty = shown && lastDirty.current;
  const { allowNavigation } = useUnsavedChangesGuard(isDirty);

  const errors = validate(details);
  const landingPageError = landingPageTooLarge(landingPage)
    ? "The landing page can be at most 1 MB."
    : undefined;
  const planOptions = listingPlanOptions(
    orgPlans,
    offeredPlans,
    plans,
    source?.subscriptionPlans,
  );
  // Plans publishing would refuse (deprecated, inactive, gone, no longer offered by the server).
  const plansBlocking = canReadPlans && blockingPlans(planOptions, plans).length > 0;
  const portalActive = portal?.status === "active";
  const hasEntries = countEntries(definition) > 0;
  const isBusy =
    saveDraft.isPending ||
    replaceDefinition.isPending ||
    replaceSynced.isPending ||
    saveContent.isPending ||
    publish.isPending ||
    unpublish.isPending ||
    deprecate.isPending ||
    refreshing;
  // What changed on the server since the listing was synced; taken in only by the user.
  const changes = useMemo(
    () => (ready ? serverChanges(definition, synced, serverDefinition) : []),
    [ready, definition, synced, serverDefinition],
  );
  const newEntrySet = ready && isNewEntrySet(synced, serverDefinition);
  const syncWithServer = () => {
    setDefinition(syncDefinition(definition, synced, serverDefinition));
    setSynced(serverDefinition);
  };
  const loadFromServer = () => {
    setDefinition(serverDefinition);
    setSynced(serverDefinition);
  };
  const confirmReplace = () =>
    addConfirmation({
      analytics: { entity: "mcp-proxy", action: "replace-tools" },
      title: "Replace the listing's tools?",
      description: `All ${countEntries(serverDefinition)} tools, resources and prompts the MCP server offers now will be listed, ticked, and the ${countEntries(definition)} listed now dropped. The portal doesn't change until you publish.`,
      confirmButtonText: "Replace",
      onConfirm: loadFromServer,
    });

  const deprecated = live?.status === "DEPRECATED";
  // As the API Control Plane: Save draft once there are edits; Publish (or Republish) always.
  // A field problem doesn't grey them out: the click shows it (see reveal). What the page can't
  // fix (nothing listed, portal not active) does. Not being deployed doesn't, as on the API
  // Control Plane: the listing then has no gateway URL, only the production URL set here.
  // A draft needs at least one tool, resource or prompt (the service refuses an empty one).
  const canWork = canPublish && ready && hasEntries && !isBusy;
  const canSaveDraft = canWork && isDirty;
  const canPush = canWork && portalActive;
  const isSaving =
    saveDraft.isPending ||
    replaceDefinition.isPending ||
    replaceSynced.isPending ||
    saveContent.isPending;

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
        // Not edited here (as on the API Control Plane): kept as they are.
        tags: source?.tags ?? [],
        labels: source?.labels ?? [],
        owners: source?.owners ?? {},
        refreshDefinition: false,
        subscriptionPlanIds: plans,
      },
    });
    await replaceDefinition.mutateAsync({ params, body: definition });
    // What the server offered at the last sync, so later changes can be told apart.
    await replaceSynced.mutateAsync({ params, body: synced });
    // Content the draft doesn't hold yet (a new draft starts with none) is sent.
    const thumbnailChange =
      thumbnailToken === draftThumbnailToken
        ? undefined
        : thumbnail
          ? { file: thumbnail, name: thumbnailName }
          : null;
    const pageChange =
      landingPage.trim() === draftLandingPage.trim() ? undefined : landingPage;
    if (thumbnailChange !== undefined || pageChange !== undefined) {
      await saveContent.mutateAsync({
        params,
        thumbnail: thumbnailChange,
        landingPage: pageChange,
      });
    }
  };

  /** Runs a save or publish with the refill held until it is over (see holdRefill). */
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
      analytics: { entity: "mcp-proxy", action: "unpublish" },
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
      analytics: { entity: "mcp-proxy", action: "deprecate" },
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

  const title = proxy ? `Publish ${proxy.name}` : "Publish MCP server";
  // MCP servers › <server> › Publish to <portal>: the server's name leads to its Publish tab.
  const breadcrumbs = [
    { label: "MCP servers", href: generatePath(serversNode.path, { orgId }) },
    { label: proxy?.name ?? "MCP server", href: backHref },
    { label: portal ? `Publish to ${portal.name}` : "Publish" },
  ];

  if ((!ready && !shown) || !portal || !proxy) {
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
    {
      draftUpdatedAt: draft?.updatedAt,
      publishedAt: live?.publishedAt,
      deprecated,
      isDirty,
    },
    formatRelativeTime,
  );
  // The gateway URL, offered for the production URL; known once a draft is saved.
  const gatewayUrl =
    draft?.endpointUrl || live?.endpointUrl || listingsQuery.data?.gatewayUrl || undefined;

  // The published version, read-only.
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
  const publishedLoading =
    showingPublished &&
    (liveDefQuery.isLoading ||
      (live?.hasThumbnail && liveThumbQuery.isLoading) ||
      (live?.hasLandingPage && livePageQuery.isLoading));
  // Editable while the form shows the saved state the page holds. A refetch that brings
  // nothing new (on window focus, say) keeps it editable; one that brings a new saved
  // state locks it until the refill.
  const settled = shown && appliedKey.current === sourceKey;
  const editable = canPublish && !isBusy && settled && !showingPublished;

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
            {/* Takes the row's spare width; when narrow, the switch wraps below the tabs. */}
            <Tabs
              value={tab}
              onChange={(_e, next) => setTab(next as TabId)}
              variant="scrollable"
              allowScrollButtonsMobile
              sx={{ flex: "1 1 320px", minWidth: 0 }}
            >
              <Tab label="Details" value="details" />
              <Tab label="Tools" value="tools" />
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
            {publishedLoading ? (
              <Skeleton variant="rounded" height={240} />
            ) : (
              <>
                {tab === "details" &&
                  (showingPublished && publishedDetails ? (
                    <ListingDetailsTab
                      value={publishedDetails}
                      onChange={noop}
                      errors={{}}
                      gatewayUrl={live?.endpointUrl}
                      thumbnail={publishedThumbnail}
                      disabled
                    />
                  ) : (
                    <ListingDetailsTab
                      value={details}
                      onChange={setDetails}
                      errors={errors}
                      gatewayUrl={gatewayUrl}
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
                {tab === "tools" && (
                  <ListingToolsTab
                    definition={
                      showingPublished ? (liveDefQuery.data ?? EMPTY_DEFINITION) : definition
                    }
                    onChange={showingPublished ? noop : setDefinition}
                    syncedDefinition={!showingPublished ? synced : undefined}
                    serverDefinition={!showingPublished ? serverDefinition : undefined}
                    changes={showingPublished ? NO_CHANGES : changes}
                    newEntrySet={!showingPublished && newEntrySet}
                    onSync={syncWithServer}
                    onReplace={confirmReplace}
                    onLoadFromServer={loadFromServer}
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
                    />
                  ) : (
                    <ListingPlansTab
                      options={planOptions}
                      selected={plans}
                      onChange={canPublish ? setPlans : undefined}
                      disabled={!editable}
                      loading={canReadPlans && plansQuery.isLoading}
                      serverPlansHref={`${proxyPath}?tab=subscription-plans`}
                      plansUnreadable={!canReadPlans}
                    />
                  ))}
                {tab === "landing" &&
                  (showingPublished ? (
                    <ListingLandingPageTab key="published" value={publishedPage} disabled />
                  ) : (
                    <ListingLandingPageTab
                      key="draft"
                      value={landingPage}
                      onChange={canPublish ? setLandingPage : undefined}
                      onCreateFromDetails={() =>
                        setLandingPage(
                          landingPageFromDetails(
                            details,
                            definition,
                            details.productionUrl.trim() || gatewayUrl,
                          ),
                        )
                      }
                      error={landingPageError}
                      disabled={!editable}
                    />
                  ))}
              </>
            )}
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

export default MCPProxyListingPage;
