// Copyright (c) 2026, Choreo Labs LLC. (https://choreolabs.com).
//
// Choreo Labs LLC licenses this file to you under the Apache License,
// Version 2.0 (the "License"); you may not use this file except
// in compliance with the License.
// You may obtain a copy of the License at
//
// http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing,
// software distributed under the License is distributed on an
// "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
// KIND, either express or implied.  See the License for the
// specific language governing permissions and limitations
// under the License.

package aihub

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"

	"github.com/google/uuid"
	"gorm.io/gorm"

	"github.com/wso2/agent-manager/agent-manager-service/modkit/contracts/agentcatalogv1"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aihub/portalclient"
	"github.com/wso2/agent-manager/agent-manager-service/pkg/httpx"
)

const (
	viewPathAgent = "/views/default/agent/"
	// agentCardPath is where the gateway serves an agent's card, below the agent's URL.
	agentCardPath = "/.well-known/agent-card.json"
	// maxAgentURL is the portal's limit on an agent's URLs.
	maxAgentURL = 255
	// maxAgentHandle is the portal's limit on an agent's handle.
	maxAgentHandle = 255
)

// AgentRef names an agent: agent names are unique within a project.
type AgentRef struct {
	Project string
	Name    string
}

// AgentCatalogLookup finds the module that describes A2A agents
// (agent.catalog/v1, provided by the AI Gateway). It is looked up on every
// call, since the active modules can change at runtime.
type AgentCatalogLookup func() (agentcatalogv1.Catalog, bool)

// AgentCardSkill is a skill an Agent Card lists.
type AgentCardSkill struct {
	ID          string
	Name        string
	Description string
}

// AgentCardInfo is what a listing's Agent Card offers.
type AgentCardInfo struct {
	Name    string
	Version string
	Desc    string
	Skills  []AgentCardSkill
}

// AgentListing is a draft or live listing of an A2A agent on a portal.
type AgentListing struct {
	Publication *Publication
	Portal      *Portal
	Agent       AgentRef
	// CardURL is where A2A clients read the listing's card (the gateway's, or the agent's own).
	CardURL string
	Card    AgentCardInfo
	// CardChanged is true for a draft whose card differs from the one the agent
	// is read with now (through the gateway, or directly).
	CardChanged bool
	// ViewURL is the listing's page on the portal; set for a live listing.
	ViewURL        string
	HasThumbnail   bool
	HasLandingPage bool
	// Plans are the subscription plans the listing offers, named as they are now.
	Plans []PlanRef
}

// AgentPublishingService publishes A2A agents the gateway serves to API
// portals, as PublishingService does MCP proxies: a listing is drafted, then
// published; a live listing can be deprecated or taken down again, and is
// then kept as a draft. The portal gets a kind: Agent document and the Agent
// Card: as the gateway serves it when the gateway serves the agent, else as
// the agent serves it at its registered card URL (the gateway is preferred,
// not required, as on the API Control Plane).
type AgentPublishingService interface {
	GetDraft(ctx context.Context, orgID, portalHandle string, agent AgentRef) (*AgentListing, error)
	// SaveDraft creates or replaces the draft. in.RefreshDefinition takes the
	// card the agent is read with now (through the gateway, or directly) into an existing draft.
	SaveDraft(ctx context.Context, orgID, portalHandle string, agent AgentRef, in DraftInput) (*AgentListing, error)
	GetDraftCard(ctx context.Context, orgID, portalHandle string, agent AgentRef) (json.RawMessage, error)
	GetPublication(ctx context.Context, orgID, portalHandle string, agent AgentRef) (*AgentListing, error)
	GetPublicationCard(ctx context.Context, orgID, portalHandle string, agent AgentRef) (json.RawMessage, error)
	// Publish pushes the draft to the portal and makes it the live listing. It
	// reports whether this is the first publish from here (a listing the portal
	// already had under the handle is updated either way).
	Publish(ctx context.Context, orgID, portalHandle string, agent AgentRef) (*AgentListing, bool, error)
	Unpublish(ctx context.Context, orgID, portalHandle string, agent AgentRef) error
	Deprecate(ctx context.Context, orgID, portalHandle string, agent AgentRef) (*AgentListing, error)
	GetDraftContent(ctx context.Context, orgID, portalHandle string, agent AgentRef, kind string) (*Content, error)
	GetPublicationContent(ctx context.Context, orgID, portalHandle string, agent AgentRef, kind string) (*Content, error)
	SaveDraftThumbnail(ctx context.Context, orgID, portalHandle string, agent AgentRef, fileName string, data []byte) error
	SaveDraftLandingPage(ctx context.Context, orgID, portalHandle string, agent AgentRef, markdown []byte) error
	DeleteDraftContent(ctx context.Context, orgID, portalHandle string, agent AgentRef, kind string) error
	ListForAgent(ctx context.Context, orgID string, agent AgentRef) ([]ListingSummary, error)
	// AgentDeleted removes a deleted agent's drafts and listing records here;
	// as in Platform API, the portals are not called.
	AgentDeleted(ctx context.Context, orgID, agentID string) error
}

type agentPublishingService struct {
	// The MCP publishing service holds the repositories, the portal client
	// and the helpers both kinds share.
	*publishingService
	agents AgentCatalogLookup
}

// describedAgent is an agent as the catalog describes it, with its id parsed.
type describedAgent struct {
	*agentcatalogv1.Agent
	itemID uuid.UUID
}

// NewAgentPublishingService creates the AgentPublishingService.
func NewAgentPublishingService(
	portals PortalRepository,
	publications PublicationRepository,
	agents AgentCatalogLookup,
	credentials Credentials,
	client portalclient.Client,
	logger *slog.Logger,
) AgentPublishingService {
	return &agentPublishingService{
		publishingService: &publishingService{
			portals: portals, publications: publications, credentials: credentials, client: client, logger: logger,
		},
		agents: agents,
	}
}

func (s *agentPublishingService) GetDraft(ctx context.Context, orgID, portalHandle string, ref AgentRef) (*AgentListing, error) {
	portal, agent, err := s.loadAgent(ctx, orgID, portalHandle, ref, false)
	if err != nil {
		return nil, err
	}
	draft, err := s.get(ctx, orgID, agent.itemID, portal.ID, true)
	if err != nil {
		return nil, err
	}
	return s.agentView(ctx, portal, agent, draft)
}

func (s *agentPublishingService) SaveDraft(
	ctx context.Context, orgID, portalHandle string, ref AgentRef, in DraftInput,
) (*AgentListing, error) {
	displayName := strings.TrimSpace(in.DisplayName)
	version := strings.TrimSpace(in.Version)
	description := strings.TrimSpace(in.Description)
	switch {
	case displayName == "" || len(displayName) > maxListingName:
		return nil, fmt.Errorf("%w: displayName is required and must be at most %d characters", httpx.ErrInvalidInput, maxListingName)
	case version == "" || len(version) > maxListingVersion:
		return nil, fmt.Errorf("%w: version is required and must be at most %d characters", httpx.ErrInvalidInput, maxListingVersion)
	case len(description) > maxListingDesc:
		return nil, fmt.Errorf("%w: description must be at most %d characters", httpx.ErrInvalidInput, maxListingDesc)
	}
	details, err := normalizeDetails(in)
	if err != nil {
		return nil, err
	}
	portal, agent, err := s.loadAgent(ctx, orgID, portalHandle, ref, true)
	if err != nil && !errors.Is(err, ErrAgentCardNotReady) {
		return nil, err
	}
	cardReady := err == nil
	if len(agent.URL) > maxAgentURL || len(agent.CardURL) > maxAgentURL {
		return nil, fmt.Errorf("%w: the agent's URL or card URL is longer than the portal takes (%d characters)",
			httpx.ErrInvalidInput, maxAgentURL)
	}
	for name, u := range map[string]*string{"productionUrl": details.productionURL, "sandboxUrl": details.sandboxURL} {
		if u != nil && len(*u) > maxAgentURL {
			return nil, fmt.Errorf("%w: %s must be at most %d characters for an agent listing", httpx.ErrInvalidInput, name, maxAgentURL)
		}
	}
	existing, err := s.publications.Get(ctx, orgID, agent.itemID, portal.ID, true)
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, fmt.Errorf("failed to read the draft listing: %w", err)
	}
	needCard := existing == nil || existing.Definition == nil || in.RefreshDefinition
	if needCard && !cardReady {
		return nil, ErrAgentCardNotReady
	}
	actor := callerID(ctx)
	var desc *string
	if description != "" {
		desc = &description
	}
	// The plans the listing offers: those the agent offers (its Plans tab), as for an MCP proxy.
	var current, requested []string
	if existing != nil {
		current = existing.SubscriptionPlans
	}
	if in.SubscriptionPlans != nil {
		requested = *in.SubscriptionPlans
	}
	plans, err := s.draftPlans(ctx, orgID, itemAgent, agent.SubscriptionPlans, current, requested,
		in.SubscriptionPlans == nil, existing == nil)
	if err != nil {
		return nil, err
	}
	if existing == nil {
		handle, herr := agentHandle(agent.ProjectName, agent.Name)
		if herr != nil {
			return nil, herr
		}
		card := string(agent.Card)
		cardURL := agent.CardURL
		draft := &Publication{
			OrgID:       orgID,
			PortalID:    portal.ID,
			ItemID:      agent.itemID,
			Kind:        KindAgent,
			IsDraft:     true,
			PortalRef:   handle,
			DisplayName: displayName,
			Version:     version,
			Description: desc,
			EndpointURL: agent.URL,
			Definition:  &card,
			CardURL:     &cardURL,
			CreatedBy:   actor,
			UpdatedBy:   actor,

			SubscriptionPlans: plans,
		}
		details.applyTo(draft)
		startWithGateway(draft)
		if err := s.publications.CreateDraft(ctx, draft); err != nil {
			if errors.Is(err, httpx.ErrConflict) {
				return nil, err
			}
			return nil, fmt.Errorf("failed to save the draft listing: %w", err)
		}
		return s.agentView(ctx, portal, agent, draft)
	}
	readAt := existing.UpdatedAt
	existing.DisplayName, existing.Version, existing.Description = displayName, version, desc
	existing.EndpointURL, existing.UpdatedBy = agent.URL, actor
	existing.SubscriptionPlans = plans
	details.applyTo(existing)
	if needCard {
		// The card and the URL it is read at go together: the gateway's, or the agent's own.
		card, cardURL := string(agent.Card), agent.CardURL
		existing.Definition, existing.CardURL = &card, &cardURL
	}
	if err := s.publications.UpdateDraft(ctx, existing, readAt); err != nil {
		switch {
		case errors.Is(err, gorm.ErrRecordNotFound):
			return nil, fmt.Errorf("%w: the draft was published or removed by another request; save it again", httpx.ErrConflict)
		case errors.Is(err, httpx.ErrConflict):
			return nil, err
		default:
			return nil, fmt.Errorf("failed to save the draft listing: %w", err)
		}
	}
	return s.agentView(ctx, portal, agent, existing)
}

func (s *agentPublishingService) GetDraftCard(ctx context.Context, orgID, portalHandle string, ref AgentRef) (json.RawMessage, error) {
	draft, err := s.GetDraft(ctx, orgID, portalHandle, ref)
	if err != nil {
		return nil, err
	}
	return cardOrEmpty(draft.Publication.Definition), nil
}

func (s *agentPublishingService) GetPublication(ctx context.Context, orgID, portalHandle string, ref AgentRef) (*AgentListing, error) {
	portal, agent, err := s.loadAgent(ctx, orgID, portalHandle, ref, false)
	if err != nil {
		return nil, err
	}
	live, err := s.get(ctx, orgID, agent.itemID, portal.ID, false)
	if err != nil {
		return nil, err
	}
	return s.agentView(ctx, portal, agent, live)
}

func (s *agentPublishingService) GetPublicationCard(
	ctx context.Context, orgID, portalHandle string, ref AgentRef,
) (json.RawMessage, error) {
	live, err := s.GetPublication(ctx, orgID, portalHandle, ref)
	if err != nil {
		return nil, err
	}
	return cardOrEmpty(live.Publication.Definition), nil
}

func (s *agentPublishingService) Publish(ctx context.Context, orgID, portalHandle string, ref AgentRef) (*AgentListing, bool, error) {
	portal, agent, err := s.loadAgent(ctx, orgID, portalHandle, ref, true)
	// The draft holds the card to upload: a card being refetched does not block.
	if err != nil && !errors.Is(err, ErrAgentCardNotReady) {
		return nil, false, err
	}
	auditListing(ctx, KindAgent, agent.itemID, agent.ProjectName+"/"+agent.Name, portal)
	draft, err := s.get(ctx, orgID, agent.itemID, portal.ID, true)
	if err != nil {
		return nil, false, err
	}
	if !validCard(draft.Definition) {
		return nil, false, fmt.Errorf("%w: the draft holds no Agent Card; save it again with refreshCard", ErrDefinitionInvalid)
	}
	archive, err := s.contentArchive(ctx, orgID, draft)
	if err != nil {
		return nil, false, err
	}
	plans, err := s.publishPlans(ctx, orgID, itemAgent, agent.SubscriptionPlans, draft.SubscriptionPlans)
	if err != nil {
		return nil, false, err
	}
	target, err := s.credentials.Target(ctx, portal)
	if err != nil {
		return nil, false, err
	}
	listing := agentPortalListing(draft, StatusPublished)
	listing.Card = []byte(*draft.Definition)
	exists, err := s.client.Exists(ctx, target, portalclient.Agent, listing.Handle)
	if err != nil {
		return nil, false, s.agentPortalError(ctx, orgID, portal, "check the listing", err)
	}
	// The portal must have the plans before a listing can name them, as for an MCP proxy.
	createdPlans, err := s.syncPlans(ctx, orgID, portal, target, plans)
	if err != nil {
		return nil, false, err
	}
	// As Platform API: a listing with this handle is updated, whoever made it, so a
	// publish whose reply was lost (or not recorded here) heals on the next one.
	if exists {
		err = s.client.UpdateAgent(ctx, target, listing)
	} else {
		err = s.client.CreateAgent(ctx, target, listing)
	}
	if err != nil {
		s.undoPlans(ctx, orgID, portal, target, createdPlans)
		return nil, false, s.agentPortalError(ctx, orgID, portal, "push the listing", err)
	}
	// The content goes after the listing, every time: an empty archive clears
	// what an earlier publish sent.
	if err := s.client.PutContent(ctx, target, portalclient.Agent, listing.Handle, archive); err != nil {
		return nil, false, s.portalError(ctx, orgID, portal, "push the listing's content", err)
	}
	promoted, created, err := s.publications.Promote(ctx, orgID, draft.ID, draft.UpdatedAt, valueOrEmpty(callerID(ctx)))
	if err != nil {
		if errors.Is(err, ErrDraftChanged) {
			return nil, false, err
		}
		return nil, false, fmt.Errorf("failed to record the published listing: %w", err)
	}
	s.logger.Info("Agent published to API portal", "orgID", orgID, "portal", portal.Handle,
		"project", agent.ProjectName, "agent", agent.Name, "first", created)
	out, err := s.agentView(ctx, portal, agent, promoted)
	if err != nil {
		s.logger.WarnContext(ctx, "failed to read a published agent listing's content flags", "orgID", orgID,
			"portal", portal.Handle, "agent", agent.Name, "error", err)
		out = &AgentListing{
			Publication: promoted, Portal: portal, Agent: AgentRef{Project: agent.ProjectName, Name: agent.Name},
			CardURL: agentCardURL(promoted), Card: parseAgentCard(promoted.Definition),
			ViewURL: agentListingViewURL(portal, promoted.PortalRef),
		}
	}
	return out, created, nil
}

func (s *agentPublishingService) Unpublish(ctx context.Context, orgID, portalHandle string, ref AgentRef) error {
	portal, agent, err := s.loadAgent(ctx, orgID, portalHandle, ref, false)
	if err != nil {
		return err
	}
	live, err := s.get(ctx, orgID, agent.itemID, portal.ID, false)
	if err != nil {
		return err
	}
	auditListing(ctx, KindAgent, agent.itemID, agent.ProjectName+"/"+agent.Name, portal)
	target, err := s.credentials.Target(ctx, portal)
	if err != nil {
		return err
	}
	if err := s.client.Delete(ctx, target, portalclient.Agent, live.PortalRef); err != nil {
		return s.agentPortalError(ctx, orgID, portal, "remove the listing", err)
	}
	if err := s.publications.Demote(ctx, orgID, live.ID, valueOrEmpty(callerID(ctx))); err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrNotPublished
		}
		return fmt.Errorf("failed to record the removed listing: %w", err)
	}
	s.logger.Info("Agent unpublished from API portal", "orgID", orgID, "portal", portal.Handle,
		"project", agent.ProjectName, "agent", agent.Name)
	return nil
}

func (s *agentPublishingService) Deprecate(ctx context.Context, orgID, portalHandle string, ref AgentRef) (*AgentListing, error) {
	portal, agent, err := s.loadAgent(ctx, orgID, portalHandle, ref, false)
	if err != nil {
		return nil, err
	}
	live, err := s.get(ctx, orgID, agent.itemID, portal.ID, false)
	if err != nil {
		return nil, err
	}
	auditListing(ctx, KindAgent, agent.itemID, agent.ProjectName+"/"+agent.Name, portal)
	if valueOrEmpty(live.Status) != StatusPublished {
		return nil, fmt.Errorf("%w: it is already deprecated on this API portal", ErrStateConflict)
	}
	target, err := s.credentials.Target(ctx, portal)
	if err != nil {
		return nil, err
	}
	// The portal has no status-only call: the live document is sent again
	// with the new status, without the card, which the portal keeps.
	if err := s.client.UpdateAgent(ctx, target, agentPortalListing(live, StatusDeprecated)); err != nil {
		return nil, s.portalError(ctx, orgID, portal, "deprecate the listing", err)
	}
	deprecated, err := s.publications.Deprecate(ctx, orgID, live.ID, valueOrEmpty(callerID(ctx)))
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, fmt.Errorf("%w: the listing changed during the request; read it again", ErrStateConflict)
		}
		return nil, fmt.Errorf("failed to record the deprecated listing: %w", err)
	}
	s.logger.Info("Agent deprecated on API portal", "orgID", orgID, "portal", portal.Handle,
		"project", agent.ProjectName, "agent", agent.Name)
	return s.agentView(ctx, portal, agent, deprecated)
}

func (s *agentPublishingService) GetDraftContent(
	ctx context.Context, orgID, portalHandle string, ref AgentRef, kind string,
) (*Content, error) {
	return s.agentContent(ctx, orgID, portalHandle, ref, kind, true)
}

func (s *agentPublishingService) GetPublicationContent(
	ctx context.Context, orgID, portalHandle string, ref AgentRef, kind string,
) (*Content, error) {
	return s.agentContent(ctx, orgID, portalHandle, ref, kind, false)
}

func (s *agentPublishingService) agentContent(
	ctx context.Context, orgID, portalHandle string, ref AgentRef, kind string, draft bool,
) (*Content, error) {
	portal, agent, err := s.loadAgent(ctx, orgID, portalHandle, ref, false)
	if err != nil {
		return nil, err
	}
	return s.itemContent(ctx, orgID, agent.itemID, portal.ID, kind, draft)
}

func (s *agentPublishingService) SaveDraftThumbnail(
	ctx context.Context, orgID, portalHandle string, ref AgentRef, fileName string, data []byte,
) error {
	c, err := thumbnailContent(fileName, data)
	if err != nil {
		return err
	}
	return s.putAgentDraftContent(ctx, orgID, portalHandle, ref, ContentThumbnail, c)
}

func (s *agentPublishingService) SaveDraftLandingPage(
	ctx context.Context, orgID, portalHandle string, ref AgentRef, markdown []byte,
) error {
	c, err := landingPageContent(markdown)
	if err != nil {
		return err
	}
	return s.putAgentDraftContent(ctx, orgID, portalHandle, ref, ContentLandingPage, c)
}

func (s *agentPublishingService) DeleteDraftContent(ctx context.Context, orgID, portalHandle string, ref AgentRef, kind string) error {
	return s.putAgentDraftContent(ctx, orgID, portalHandle, ref, kind, nil)
}

func (s *agentPublishingService) putAgentDraftContent(
	ctx context.Context, orgID, portalHandle string, ref AgentRef, kind string, c *Content,
) error {
	portal, agent, err := s.loadAgent(ctx, orgID, portalHandle, ref, false)
	if err != nil {
		return err
	}
	return s.putItemDraftContent(ctx, orgID, agent.itemID, portal.ID, kind, c)
}

func (s *agentPublishingService) ListForAgent(ctx context.Context, orgID string, ref AgentRef) ([]ListingSummary, error) {
	agent, err := s.describeAgent(ctx, orgID, ref)
	if err != nil && agent == nil {
		return nil, err
	}
	rows, err := s.publications.ListByItem(ctx, orgID, agent.itemID)
	if err != nil {
		return nil, fmt.Errorf("failed to list the agent's listings: %w", err)
	}
	return summarize(rows, agentListingViewURL), nil
}

func (s *agentPublishingService) AgentDeleted(ctx context.Context, orgID, agentID string) error {
	id, err := uuid.Parse(agentID)
	if err != nil {
		return nil // not an id this module can have stored
	}
	// As Platform API: the agent's drafts and listing records go; the portals are
	// not called, so its listings stay there. Detached with a deadline of its own,
	// so a slow database still finishes after the event's deadline; a failure is
	// returned so the event is delivered again (deleting is idempotent).
	dctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), cleanupTimeout)
	defer cancel()
	if err := s.publications.DeleteByItem(dctx, orgID, id); err != nil {
		return fmt.Errorf("failed to remove the API portal listings of deleted agent %s: %w", agentID, err)
	}
	return nil
}

// describeAgent reads an agent from the catalog. An agent with neither an A2A
// proxy nor a registered card URL, or whose card is not fetched yet, comes back
// with ErrAgentNotExposed or ErrAgentCardNotReady and what is known of it.
func (s *agentPublishingService) describeAgent(ctx context.Context, orgID string, ref AgentRef) (*describedAgent, error) {
	if s.agents == nil {
		return nil, ErrAgentCatalogUnavailable
	}
	catalog, ok := s.agents()
	if !ok {
		return nil, ErrAgentCatalogUnavailable
	}
	a, err := catalog.Describe(ctx, orgID, strings.TrimSpace(ref.Project), strings.TrimSpace(ref.Name))
	var state error
	switch {
	case errors.Is(err, agentcatalogv1.ErrNotFound):
		return nil, ErrAgentNotFound
	case errors.Is(err, agentcatalogv1.ErrNotA2A):
		return nil, fmt.Errorf("%w: only A2A agents can be published to an API portal", httpx.ErrInvalidInput)
	case errors.Is(err, agentcatalogv1.ErrNotExposed):
		state = ErrAgentNotExposed
	case errors.Is(err, agentcatalogv1.ErrCardNotReady):
		state = ErrAgentCardNotReady
	case err != nil:
		return nil, fmt.Errorf("failed to read the agent: %w", err)
	}
	if a == nil {
		return nil, ErrAgentNotFound
	}
	id, perr := uuid.Parse(a.ID)
	if perr != nil {
		return nil, fmt.Errorf("the agent has an unexpected id %q: %w", a.ID, perr)
	}
	return &describedAgent{Agent: a, itemID: id}, state
}

// loadAgent resolves the portal and the agent a call is about. forWrite
// refuses portals that cannot be published to and agents with no card to
// list; a card not fetched yet is returned as ErrAgentCardNotReady with the
// portal and agent, for the caller to decide. Reading and taking a listing
// down work whatever the agent's state.
func (s *agentPublishingService) loadAgent(
	ctx context.Context, orgID, portalHandle string, ref AgentRef, forWrite bool,
) (*Portal, *describedAgent, error) {
	portal, err := s.portals.GetByHandle(ctx, orgID, strings.TrimSpace(portalHandle))
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil, ErrPortalNotFound
		}
		return nil, nil, fmt.Errorf("failed to get API portal: %w", err)
	}
	if forWrite && portal.Status != PortalStatusActive {
		return nil, nil, fmt.Errorf("%w: its status is %s", ErrPortalNotActive, portal.Status)
	}
	agent, err := s.describeAgent(ctx, orgID, ref)
	switch {
	case err == nil:
		return portal, agent, nil
	case agent == nil:
		return nil, nil, err
	case !forWrite:
		return portal, agent, nil
	case errors.Is(err, ErrAgentCardNotReady):
		return portal, agent, err
	default:
		return nil, nil, err
	}
}

func (s *agentPublishingService) agentView(
	ctx context.Context, portal *Portal, agent *describedAgent, p *Publication,
) (*AgentListing, error) {
	out := &AgentListing{
		Publication: p,
		Portal:      portal,
		Agent:       AgentRef{Project: agent.ProjectName, Name: agent.Name},
		CardURL:     agentCardURL(p),
		Card:        parseAgentCard(p.Definition),
	}
	if p.IsDraft && len(agent.Card) > 0 && p.Definition != nil {
		out.CardChanged = !sameJSON([]byte(*p.Definition), agent.Card)
	}
	if !p.IsDraft {
		out.ViewURL = agentListingViewURL(portal, p.PortalRef)
	}
	plans, err := s.planRefs(ctx, p.OrgID, p.SubscriptionPlans)
	if err != nil {
		return nil, err
	}
	out.Plans = plans
	kinds, err := s.publications.ContentKinds(ctx, p.OrgID, p.ID)
	if err != nil {
		return nil, fmt.Errorf("failed to read the listing's content: %w", err)
	}
	for _, kind := range kinds {
		switch kind {
		case ContentThumbnail:
			out.HasThumbnail = true
		case ContentLandingPage:
			out.HasLandingPage = true
		}
	}
	return out, nil
}

// agentPortalError is portalError, except that a 404 reads as "agents are off on
// this portal". Used for the calls a portal without agents answers 404 to (check,
// create, update) and for unpublish, where the client already takes a 404 as done;
// a 404 on content or deprecate means the listing itself went, so those use
// portalError.
func (s *agentPublishingService) agentPortalError(ctx context.Context, orgID string, portal *Portal, what string, err error) error {
	var portalErr *portalclient.Error
	if errors.As(err, &portalErr) && portalErr.Failure == portalclient.FailureRejected && portalErr.StatusCode == http.StatusNotFound {
		s.logger.WarnContext(ctx, "API portal answered 404 for agents", "orgID", orgID, "portal", portal.Handle, "operation", what)
		return ErrAgentsNotEnabled
	}
	return s.portalError(ctx, orgID, portal, what, err)
}

// agentPortalListing is what the portal is sent for an agent listing, with
// status, and without its card.
// Its referenceId is the listing's handle, as Platform API sends the artifact's handle
// for every kind; portal events would name the agent by it (api.ref_id), to be
// found again through the listing's portal_ref (nothing reads agent events yet).
func agentPortalListing(p *Publication, status string) portalclient.AgentListing {
	return portalclient.AgentListing{
		Listing:     portalListing(p, status),
		ReferenceID: p.PortalRef,
		CardURL:     agentCardURL(p),
	}
}

// agentHandle is an agent's handle on a portal: its project and name, as the
// portal takes handles (lowercase letters, digits, dots and hyphens).
func agentHandle(project, name string) (string, error) {
	clean := func(v string) string {
		var b strings.Builder
		for _, r := range strings.ToLower(strings.TrimSpace(v)) {
			switch {
			case r >= 'a' && r <= 'z', r >= '0' && r <= '9', r == '.', r == '-':
				b.WriteRune(r)
			default:
				b.WriteRune('-')
			}
		}
		return strings.Trim(b.String(), ".-")
	}
	p, n := clean(project), clean(name)
	if p == "" || n == "" {
		return "", fmt.Errorf("%w: the agent's project and name make no portal handle", httpx.ErrInvalidInput)
	}
	handle := p + "-" + n
	if len(handle) > maxAgentHandle {
		return "", fmt.Errorf("%w: the agent's project and name are too long for a portal handle", httpx.ErrInvalidInput)
	}
	return handle, nil
}

func agentCardURL(p *Publication) string {
	if p.CardURL != nil {
		return *p.CardURL
	}
	if p.EndpointURL == "" {
		return ""
	}
	return strings.TrimRight(p.EndpointURL, "/") + agentCardPath
}

// agentListingViewURL is the agent listing's page on the portal.
func agentListingViewURL(portal *Portal, ref string) string {
	return strings.TrimRight(portal.LinkBase(), "/") + publicationAPIPrefix + url.PathEscape(portal.OrgHandle) +
		viewPathAgent + url.PathEscape(ref)
}

// parseAgentCard reads what a listing's card offers; empty when it holds none.
func parseAgentCard(card *string) AgentCardInfo {
	if card == nil {
		return AgentCardInfo{Skills: []AgentCardSkill{}}
	}
	var doc struct {
		Name        string `json:"name"`
		Version     string `json:"version"`
		Description string `json:"description"`
		Skills      []struct {
			ID          string `json:"id"`
			Name        string `json:"name"`
			Description string `json:"description"`
		} `json:"skills"`
	}
	out := AgentCardInfo{Skills: []AgentCardSkill{}}
	if err := json.Unmarshal([]byte(*card), &doc); err != nil {
		return out
	}
	out.Name, out.Version, out.Desc = doc.Name, doc.Version, doc.Description
	for _, sk := range doc.Skills {
		out.Skills = append(out.Skills, AgentCardSkill{ID: sk.ID, Name: sk.Name, Description: sk.Description})
	}
	return out
}

// validCard reports whether a draft holds an Agent Card: a JSON object.
func validCard(card *string) bool {
	if card == nil {
		return false
	}
	var doc map[string]json.RawMessage
	return json.Unmarshal([]byte(*card), &doc) == nil && doc != nil
}

func cardOrEmpty(card *string) json.RawMessage {
	if card == nil {
		return json.RawMessage(`{}`)
	}
	return json.RawMessage(*card)
}

// sameJSON compares two JSON documents, ignoring whitespace.
func sameJSON(a, b []byte) bool {
	var ca, cb bytes.Buffer
	if json.Compact(&ca, a) != nil || json.Compact(&cb, b) != nil {
		return bytes.Equal(a, b)
	}
	return bytes.Equal(ca.Bytes(), cb.Bytes())
}
