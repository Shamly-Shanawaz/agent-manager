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
	"errors"
	"fmt"
	"io"
	"net/http"

	"github.com/wso2/agent-manager/agent-manager-service/modkit"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aihub/aihubspec"
	"github.com/wso2/agent-manager/agent-manager-service/pkg/httpx"
)

// Path and query parameters of the agent publishing routes.
const (
	PathParamAgentName = "agentName"
	QueryParamProject  = "project"
)

// AgentController serves the publishing of A2A agents to API portals.
type AgentController interface {
	GetAgentDraft(w http.ResponseWriter, r *http.Request)
	SaveAgentDraft(w http.ResponseWriter, r *http.Request)
	GetAgentDraftCard(w http.ResponseWriter, r *http.Request)
	GetAgentPublication(w http.ResponseWriter, r *http.Request)
	GetAgentPublicationCard(w http.ResponseWriter, r *http.Request)
	PublishAgent(w http.ResponseWriter, r *http.Request)
	UnpublishAgent(w http.ResponseWriter, r *http.Request)
	DeprecateAgent(w http.ResponseWriter, r *http.Request)
	ListAgentPublications(w http.ResponseWriter, r *http.Request)
	GetAgentDraftThumbnail(w http.ResponseWriter, r *http.Request)
	SaveAgentDraftThumbnail(w http.ResponseWriter, r *http.Request)
	DeleteAgentDraftThumbnail(w http.ResponseWriter, r *http.Request)
	GetAgentDraftLandingPage(w http.ResponseWriter, r *http.Request)
	SaveAgentDraftLandingPage(w http.ResponseWriter, r *http.Request)
	DeleteAgentDraftLandingPage(w http.ResponseWriter, r *http.Request)
	GetAgentPublicationThumbnail(w http.ResponseWriter, r *http.Request)
	GetAgentPublicationLandingPage(w http.ResponseWriter, r *http.Request)
}

type agentController struct {
	agents AgentPublishingService
}

// NewAgentController creates the AgentController.
func NewAgentController(agents AgentPublishingService) AgentController {
	return &agentController{agents: agents}
}

// agentPath reads the organization, portal and agent an agent publishing route
// is about. The project is a query parameter, as on the AI Gateway's agent routes.
func agentPath(r *http.Request) (string, string, AgentRef) {
	return modkit.OrgID(r.Context()), r.PathValue(PathParamPortalHandle),
		AgentRef{Project: r.URL.Query().Get(QueryParamProject), Name: r.PathValue(PathParamAgentName)}
}

func (c *agentController) GetAgentDraft(w http.ResponseWriter, r *http.Request) {
	orgID, portal, agent := agentPath(r)
	l, err := c.agents.GetDraft(r.Context(), orgID, portal, agent)
	if err != nil {
		writeAPIPortalError(w, r, err, "Failed to get the draft listing")
		return
	}
	httpx.WriteSuccessResponse(w, http.StatusOK, toAgentDraftResponse(l))
}

func (c *agentController) SaveAgentDraft(w http.ResponseWriter, r *http.Request) {
	var req aihubspec.AgentPublicationDraftRequest
	if !decodeAPIPortalBody(w, r, &req) {
		return
	}
	in := DraftInput{
		DisplayName: req.DisplayName, Version: req.Version, Tags: req.Tags, Labels: req.Labels,
		Description: valueOrEmpty(req.Description), AgentVisibility: valueOrEmpty(req.AgentVisibility),
		ProductionURL: valueOrEmpty(req.ProductionUrl), SandboxURL: valueOrEmpty(req.SandboxUrl),
	}
	if o := req.Owners; o != nil {
		in.Owners = Owners{
			BusinessOwner:       valueOrEmpty(o.BusinessOwner),
			BusinessOwnerEmail:  valueOrEmpty(o.BusinessOwnerEmail),
			TechnicalOwner:      valueOrEmpty(o.TechnicalOwner),
			TechnicalOwnerEmail: valueOrEmpty(o.TechnicalOwnerEmail),
		}
	}
	// Left out (nil) keeps the draft's plans; [] decodes to an empty list and offers none.
	if req.SubscriptionPlanIds != nil {
		plans := req.SubscriptionPlanIds
		in.SubscriptionPlans = &plans
	}
	if req.RefreshCard != nil {
		in.RefreshDefinition = *req.RefreshCard
	}
	orgID, portal, agent := agentPath(r)
	l, err := c.agents.SaveDraft(r.Context(), orgID, portal, agent, in)
	if err != nil {
		writeAPIPortalError(w, r, err, "Failed to save the draft listing")
		return
	}
	httpx.WriteSuccessResponse(w, http.StatusOK, toAgentDraftResponse(l))
}

func (c *agentController) GetAgentDraftCard(w http.ResponseWriter, r *http.Request) {
	orgID, portal, agent := agentPath(r)
	card, err := c.agents.GetDraftCard(r.Context(), orgID, portal, agent)
	if err != nil {
		writeAPIPortalError(w, r, err, "Failed to get the draft's Agent Card")
		return
	}
	httpx.WriteSuccessResponse(w, http.StatusOK, card)
}

func (c *agentController) GetAgentPublication(w http.ResponseWriter, r *http.Request) {
	orgID, portal, agent := agentPath(r)
	l, err := c.agents.GetPublication(r.Context(), orgID, portal, agent)
	if err != nil {
		writeAPIPortalError(w, r, err, "Failed to get the published listing")
		return
	}
	httpx.WriteSuccessResponse(w, http.StatusOK, toAgentPublicationResponse(l))
}

func (c *agentController) GetAgentPublicationCard(w http.ResponseWriter, r *http.Request) {
	orgID, portal, agent := agentPath(r)
	card, err := c.agents.GetPublicationCard(r.Context(), orgID, portal, agent)
	if err != nil {
		writeAPIPortalError(w, r, err, "Failed to get the published Agent Card")
		return
	}
	httpx.WriteSuccessResponse(w, http.StatusOK, card)
}

func (c *agentController) PublishAgent(w http.ResponseWriter, r *http.Request) {
	orgID, portal, agent := agentPath(r)
	l, created, err := c.agents.Publish(r.Context(), orgID, portal, agent)
	if err != nil {
		writeAPIPortalError(w, r, err, "Failed to publish the agent")
		return
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	httpx.WriteSuccessResponse(w, status, toAgentPublicationResponse(l))
}

func (c *agentController) UnpublishAgent(w http.ResponseWriter, r *http.Request) {
	orgID, portal, agent := agentPath(r)
	if err := c.agents.Unpublish(r.Context(), orgID, portal, agent); err != nil {
		writeAPIPortalError(w, r, err, "Failed to unpublish the agent")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (c *agentController) DeprecateAgent(w http.ResponseWriter, r *http.Request) {
	orgID, portal, agent := agentPath(r)
	l, err := c.agents.Deprecate(r.Context(), orgID, portal, agent)
	if err != nil {
		writeAPIPortalError(w, r, err, "Failed to deprecate the agent")
		return
	}
	httpx.WriteSuccessResponse(w, http.StatusOK, toAgentPublicationResponse(l))
}

func (c *agentController) ListAgentPublications(w http.ResponseWriter, r *http.Request) {
	agent := AgentRef{Project: r.URL.Query().Get(QueryParamProject), Name: r.PathValue(PathParamAgentName)}
	list, err := c.agents.ListForAgent(r.Context(), modkit.OrgID(r.Context()), agent)
	if err != nil {
		writeAPIPortalError(w, r, err, "Failed to list the agent's listings")
		return
	}
	items := make([]aihubspec.MCPProxyPublicationSummary, 0, len(list))
	for i := range list {
		items = append(items, toPublicationSummary(&list[i]))
	}
	resp := aihubspec.AgentPublicationListResponse{Count: int32(len(items)), List: items} //nolint:gosec // at most one per portal
	httpx.WriteSuccessResponse(w, http.StatusOK, resp)
}

func (c *agentController) GetAgentDraftThumbnail(w http.ResponseWriter, r *http.Request) {
	c.writeContent(w, r, ContentThumbnail, true)
}

func (c *agentController) GetAgentDraftLandingPage(w http.ResponseWriter, r *http.Request) {
	c.writeContent(w, r, ContentLandingPage, true)
}

func (c *agentController) GetAgentPublicationThumbnail(w http.ResponseWriter, r *http.Request) {
	c.writeContent(w, r, ContentThumbnail, false)
}

func (c *agentController) GetAgentPublicationLandingPage(w http.ResponseWriter, r *http.Request) {
	c.writeContent(w, r, ContentLandingPage, false)
}

func (c *agentController) writeContent(w http.ResponseWriter, r *http.Request, kind string, draft bool) {
	orgID, portal, agent := agentPath(r)
	get := c.agents.GetPublicationContent
	if draft {
		get = c.agents.GetDraftContent
	}
	content, err := get(r.Context(), orgID, portal, agent, kind)
	if err != nil {
		writeAPIPortalError(w, r, err, "Failed to get the listing's content")
		return
	}
	serveContent(w, kind, content)
}

func (c *agentController) SaveAgentDraftThumbnail(w http.ResponseWriter, r *http.Request) {
	fileName, data, ok := readThumbnailUpload(w, r)
	if !ok {
		return
	}
	orgID, portal, agent := agentPath(r)
	if err := c.agents.SaveDraftThumbnail(r.Context(), orgID, portal, agent, fileName, data); err != nil {
		writeAPIPortalError(w, r, err, "Failed to save the draft thumbnail")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (c *agentController) SaveAgentDraftLandingPage(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, MaxLandingPageBytes))
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			writeAPIPortalError(w, r, ErrContentTooLarge, "")
			return
		}
		httpx.WriteErrorResponse(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	orgID, portal, agent := agentPath(r)
	if err := c.agents.SaveDraftLandingPage(r.Context(), orgID, portal, agent, body); err != nil {
		writeAPIPortalError(w, r, err, "Failed to save the draft landing page")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (c *agentController) DeleteAgentDraftThumbnail(w http.ResponseWriter, r *http.Request) {
	c.deleteContent(w, r, ContentThumbnail)
}

func (c *agentController) DeleteAgentDraftLandingPage(w http.ResponseWriter, r *http.Request) {
	c.deleteContent(w, r, ContentLandingPage)
}

func (c *agentController) deleteContent(w http.ResponseWriter, r *http.Request, kind string) {
	orgID, portal, agent := agentPath(r)
	if err := c.agents.DeleteDraftContent(r.Context(), orgID, portal, agent, kind); err != nil {
		writeAPIPortalError(w, r, err, "Failed to remove the draft's content")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// readThumbnailUpload reads a thumbnail sent as the multipart part "file",
// answering the error itself when it cannot.
func readThumbnailUpload(w http.ResponseWriter, r *http.Request) (string, []byte, bool) {
	// Room for the multipart framing around the image.
	limit := int64(MaxThumbnailBytes) + 64<<10
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	if err := r.ParseMultipartForm(limit); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			writeAPIPortalError(w, r, ErrContentTooLarge, "")
			return "", nil, false
		}
		writeAPIPortalError(w, r, fmt.Errorf("%w: the thumbnail must be sent as a multipart form", ErrContentInvalid), "")
		return "", nil, false
	}
	defer func() { _ = r.MultipartForm.RemoveAll() }()
	file, header, err := r.FormFile("file")
	if err != nil {
		writeAPIPortalError(w, r, fmt.Errorf("%w: the multipart part \"file\" is required", ErrContentInvalid), "")
		return "", nil, false
	}
	defer func() { _ = file.Close() }()
	data, err := io.ReadAll(io.LimitReader(file, MaxThumbnailBytes+1))
	if err != nil {
		httpx.WriteErrorResponse(w, http.StatusBadRequest, "Invalid request body")
		return "", nil, false
	}
	return header.Filename, data, true
}

// serveContent answers with a listing's thumbnail or landing page as stored,
// under its stored type (PNG, JPEG or Markdown, never what an upload claimed).
func serveContent(w http.ResponseWriter, kind string, content *Content) {
	mediaType := content.MediaType
	if kind == ContentLandingPage {
		mediaType = "text/markdown; charset=utf-8"
	}
	w.Header().Set("Content-Type", mediaType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(content.Content)
}

func toAgentCardSummary(c AgentCardInfo) aihubspec.AgentCardSummary {
	skills := make([]aihubspec.AgentCardSkill, 0, len(c.Skills))
	for _, s := range c.Skills {
		sk := aihubspec.AgentCardSkill{Id: s.ID, Name: s.Name}
		if s.Description != "" {
			d := s.Description
			sk.Description = &d
		}
		skills = append(skills, sk)
	}
	return aihubspec.AgentCardSummary{Name: c.Name, Skills: skills}
}

func toAgentDraftResponse(l *AgentListing) aihubspec.AgentPublicationDraftResponse {
	p := l.Publication
	return aihubspec.AgentPublicationDraftResponse{
		PortalHandle:      l.Portal.Handle,
		ProjectName:       l.Agent.Project,
		AgentName:         l.Agent.Name,
		PortalRef:         p.PortalRef,
		DisplayName:       p.DisplayName,
		Version:           p.Version,
		Description:       valueOrEmpty(p.Description),
		AgentVisibility:   agentVisibility(p),
		Tags:              nonNilList(p.Tags),
		Labels:            nonNilList(p.Labels),
		Owners:            toOwners(p),
		EndpointUrl:       p.EndpointURL,
		ProductionUrl:     productionURL(p),
		SandboxUrl:        valueOrEmpty(p.SandboxURL),
		CardUrl:           l.CardURL,
		Card:              toAgentCardSummary(l.Card),
		CardChanged:       l.CardChanged,
		HasThumbnail:      l.HasThumbnail,
		HasLandingPage:    l.HasLandingPage,
		SubscriptionPlans: toListingPlans(l.Plans),
		UpdatedBy:         valueOrEmpty(p.UpdatedBy),
		UpdatedAt:         p.UpdatedAt,
	}
}

func toAgentPublicationResponse(l *AgentListing) aihubspec.AgentPublicationResponse {
	p := l.Publication
	return aihubspec.AgentPublicationResponse{
		PortalHandle:      l.Portal.Handle,
		PortalName:        l.Portal.DisplayName,
		ProjectName:       l.Agent.Project,
		AgentName:         l.Agent.Name,
		PortalRef:         p.PortalRef,
		DisplayName:       p.DisplayName,
		Version:           p.Version,
		Description:       valueOrEmpty(p.Description),
		AgentVisibility:   agentVisibility(p),
		Tags:              nonNilList(p.Tags),
		Labels:            nonNilList(p.Labels),
		Owners:            toOwners(p),
		EndpointUrl:       p.EndpointURL,
		ProductionUrl:     productionURL(p),
		SandboxUrl:        valueOrEmpty(p.SandboxURL),
		CardUrl:           l.CardURL,
		Status:            valueOrEmpty(p.Status),
		Card:              toAgentCardSummary(l.Card),
		HasThumbnail:      l.HasThumbnail,
		HasLandingPage:    l.HasLandingPage,
		SubscriptionPlans: toListingPlans(l.Plans),
		ViewUrl:           l.ViewURL,
		PublishedBy:       valueOrEmpty(p.UpdatedBy),
		PublishedAt:       p.UpdatedAt,
	}
}
