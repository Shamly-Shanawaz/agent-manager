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
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/wso2/agent-manager/agent-manager-service/modkit"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aihub/portalperm"
	"github.com/wso2/agent-manager/agent-manager-service/pkg/httpx"
)

// mcpPublicationBase is where an MCP proxy's listing on one portal lives. The
// organization is the caller's, from the access token, as on the AI Gateway's
// document routes.
const mcpPublicationBase = "/api-portals/{portalHandle}/mcp-proxies/{proxyId}"

// agentPublicationBase is where an A2A agent's listing on one portal lives;
// the agent's project is the "project" query parameter.
const agentPublicationBase = "/api-portals/{portalHandle}/agents/{agentName}"

// routeOptions are the options of routes that do more than need their
// permission. Registering, changing and removing a portal sets the shared key
// the portal trusts, so those routes are audited fail-closed; routes whose
// permission gates several operations name their action.
var routeOptions = map[string][]modkit.RouteOption{
	"POST /api-portals":                  {modkit.AuditFailClosed()},
	"PUT /api-portals/{portalHandle}":    {modkit.AuditFailClosed()},
	"DELETE /api-portals/{portalHandle}": {modkit.AuditFailClosed()},
	// The portal page checks the connection on every view: one record per caller every 15
	// minutes is enough.
	"POST /api-portals/{portalHandle}/check-connection":      {modkit.Audit(ActionCheckPortal), modkit.AuditCoalesce(15 * time.Minute)},
	"PUT " + mcpPublicationBase + "/draft":                   {modkit.Audit(ActionSaveDraft)},
	"PUT " + mcpPublicationBase + "/draft/definition":        {modkit.Audit(ActionReplaceDefinition)},
	"PUT " + mcpPublicationBase + "/draft/synced-definition": {modkit.Audit(ActionReplaceDefinition)},
	"POST " + mcpPublicationBase + "/unpublish":              {modkit.Audit(ActionUnpublish)},
	"POST " + mcpPublicationBase + "/deprecate":              {modkit.Audit(ActionDeprecate)},
	"PUT " + mcpPublicationBase + "/draft/thumbnail":         {modkit.Audit(ActionSaveThumbnail)},
	"DELETE " + mcpPublicationBase + "/draft/thumbnail":      {modkit.Audit(ActionDeleteThumbnail)},
	"PUT " + mcpPublicationBase + "/draft/landing-page":      {modkit.Audit(ActionSaveLandingPage)},
	"DELETE " + mcpPublicationBase + "/draft/landing-page":   {modkit.Audit(ActionDeleteLandingPage)},

	"PUT " + agentPublicationBase + "/draft":                 {modkit.Audit(ActionSaveDraft)},
	"POST " + agentPublicationBase + "/unpublish":            {modkit.Audit(ActionUnpublish)},
	"POST " + agentPublicationBase + "/deprecate":            {modkit.Audit(ActionDeprecate)},
	"PUT " + agentPublicationBase + "/draft/thumbnail":       {modkit.Audit(ActionSaveThumbnail)},
	"DELETE " + agentPublicationBase + "/draft/thumbnail":    {modkit.Audit(ActionDeleteThumbnail)},
	"PUT " + agentPublicationBase + "/draft/landing-page":    {modkit.Audit(ActionSaveLandingPage)},
	"DELETE " + agentPublicationBase + "/draft/landing-page": {modkit.Audit(ActionDeleteLandingPage)},
}

// RegisterRoutes mounts the API portal registry, below /m/ai-hub.
func RegisterRoutes(rr Router, c Controller) {
	rr.HandleFuncWithValidationAndAuthz("GET /api-portals", portalperm.PortalsRead, c.ListAPIPortals)
	rr.HandleFuncWithValidationAndAuthz("POST /api-portals", portalperm.PortalsCreate, c.CreateAPIPortal)
	rr.HandleFuncWithValidationAndAuthz("GET /api-portals/{portalHandle}", portalperm.PortalsRead, c.GetAPIPortal)
	rr.HandleFuncWithValidationAndAuthz("PUT /api-portals/{portalHandle}", portalperm.PortalsUpdate, c.UpdateAPIPortal)
	rr.HandleFuncWithValidationAndAuthz("DELETE /api-portals/{portalHandle}", portalperm.PortalsDelete, c.DeleteAPIPortal)
	rr.HandleFuncWithValidationAndAuthz("POST /api-portals/{portalHandle}/check-connection", portalperm.PortalsRead,
		c.CheckAPIPortalConnection)
}

// RegisterMCPRoutes mounts the publishing of organization MCP proxies to API
// portals, below /m/ai-hub.
func RegisterMCPRoutes(rr Router, c MCPController) {
	rr.HandleFuncWithValidationAndAuthz("GET "+mcpPublicationBase+"/draft", portalperm.PublicationsRead, c.GetMCPProxyDraft)
	rr.HandleFuncWithValidationAndAuthz("PUT "+mcpPublicationBase+"/draft", portalperm.PublicationsPublish, c.SaveMCPProxyDraft)
	rr.HandleFuncWithValidationAndAuthz("GET "+mcpPublicationBase+"/draft/definition", portalperm.PublicationsRead,
		c.GetMCPProxyDraftDefinition)
	rr.HandleFuncWithValidationAndAuthz("PUT "+mcpPublicationBase+"/draft/definition", portalperm.PublicationsPublish,
		c.ReplaceMCPProxyDraftDefinition)
	rr.HandleFuncWithValidationAndAuthz("GET "+mcpPublicationBase+"/draft/synced-definition", portalperm.PublicationsRead,
		c.GetMCPProxyDraftSyncedDefinition)
	rr.HandleFuncWithValidationAndAuthz("PUT "+mcpPublicationBase+"/draft/synced-definition", portalperm.PublicationsPublish,
		c.ReplaceMCPProxyDraftSyncedDefinition)
	rr.HandleFuncWithValidationAndAuthz("GET "+mcpPublicationBase+"/draft/thumbnail", portalperm.PublicationsRead,
		c.GetMCPProxyDraftThumbnail)
	rr.HandleFuncWithValidationAndAuthz("PUT "+mcpPublicationBase+"/draft/thumbnail", portalperm.PublicationsPublish,
		c.SaveMCPProxyDraftThumbnail)
	rr.HandleFuncWithValidationAndAuthz("DELETE "+mcpPublicationBase+"/draft/thumbnail", portalperm.PublicationsPublish,
		c.DeleteMCPProxyDraftThumbnail)
	rr.HandleFuncWithValidationAndAuthz("GET "+mcpPublicationBase+"/draft/landing-page", portalperm.PublicationsRead,
		c.GetMCPProxyDraftLandingPage)
	rr.HandleFuncWithValidationAndAuthz("PUT "+mcpPublicationBase+"/draft/landing-page", portalperm.PublicationsPublish,
		c.SaveMCPProxyDraftLandingPage)
	rr.HandleFuncWithValidationAndAuthz("DELETE "+mcpPublicationBase+"/draft/landing-page", portalperm.PublicationsPublish,
		c.DeleteMCPProxyDraftLandingPage)
	rr.HandleFuncWithValidationAndAuthz("GET "+mcpPublicationBase+"/publication", portalperm.PublicationsRead,
		c.GetMCPProxyPublication)
	rr.HandleFuncWithValidationAndAuthz("GET "+mcpPublicationBase+"/publication/definition", portalperm.PublicationsRead,
		c.GetMCPProxyPublicationDefinition)
	rr.HandleFuncWithValidationAndAuthz("GET "+mcpPublicationBase+"/publication/synced-definition", portalperm.PublicationsRead,
		c.GetMCPProxyPublicationSyncedDefinition)
	rr.HandleFuncWithValidationAndAuthz("GET "+mcpPublicationBase+"/publication/thumbnail", portalperm.PublicationsRead,
		c.GetMCPProxyPublicationThumbnail)
	rr.HandleFuncWithValidationAndAuthz("GET "+mcpPublicationBase+"/publication/landing-page", portalperm.PublicationsRead,
		c.GetMCPProxyPublicationLandingPage)
	rr.HandleFuncWithValidationAndAuthz("POST "+mcpPublicationBase+"/publish", portalperm.PublicationsPublish, c.PublishMCPProxy)
	rr.HandleFuncWithValidationAndAuthz("POST "+mcpPublicationBase+"/deprecate", portalperm.PublicationsPublish, c.DeprecateMCPProxy)
	rr.HandleFuncWithValidationAndAuthz("POST "+mcpPublicationBase+"/unpublish", portalperm.PublicationsPublish, c.UnpublishMCPProxy)
	rr.HandleFuncWithValidationAndAuthz("GET /mcp-proxies/{proxyId}/publications", portalperm.PublicationsRead,
		c.ListMCPProxyPublications)
}

// RegisterAgentRoutes mounts the publishing of A2A agents, below /m/ai-hub,
// with the same permissions and audit actions as MCP proxies.
func RegisterAgentRoutes(rr Router, c AgentController) {
	b := agentPublicationBase
	read, publish := portalperm.PublicationsRead, portalperm.PublicationsPublish
	rr.HandleFuncWithValidationAndAuthz("GET "+b+"/draft", read, c.GetAgentDraft)
	rr.HandleFuncWithValidationAndAuthz("PUT "+b+"/draft", publish, c.SaveAgentDraft)
	rr.HandleFuncWithValidationAndAuthz("GET "+b+"/draft/agent-card", read, c.GetAgentDraftCard)
	rr.HandleFuncWithValidationAndAuthz("GET "+b+"/draft/thumbnail", read, c.GetAgentDraftThumbnail)
	rr.HandleFuncWithValidationAndAuthz("PUT "+b+"/draft/thumbnail", publish, c.SaveAgentDraftThumbnail)
	rr.HandleFuncWithValidationAndAuthz("DELETE "+b+"/draft/thumbnail", publish, c.DeleteAgentDraftThumbnail)
	rr.HandleFuncWithValidationAndAuthz("GET "+b+"/draft/landing-page", read, c.GetAgentDraftLandingPage)
	rr.HandleFuncWithValidationAndAuthz("PUT "+b+"/draft/landing-page", publish, c.SaveAgentDraftLandingPage)
	rr.HandleFuncWithValidationAndAuthz("DELETE "+b+"/draft/landing-page", publish, c.DeleteAgentDraftLandingPage)
	rr.HandleFuncWithValidationAndAuthz("GET "+b+"/publication", read, c.GetAgentPublication)
	rr.HandleFuncWithValidationAndAuthz("GET "+b+"/publication/agent-card", read, c.GetAgentPublicationCard)
	rr.HandleFuncWithValidationAndAuthz("GET "+b+"/publication/thumbnail", read, c.GetAgentPublicationThumbnail)
	rr.HandleFuncWithValidationAndAuthz("GET "+b+"/publication/landing-page", read, c.GetAgentPublicationLandingPage)
	rr.HandleFuncWithValidationAndAuthz("POST "+b+"/publish", publish, c.PublishAgent)
	rr.HandleFuncWithValidationAndAuthz("POST "+b+"/deprecate", publish, c.DeprecateAgent)
	rr.HandleFuncWithValidationAndAuthz("POST "+b+"/unpublish", publish, c.UnpublishAgent)
	rr.HandleFuncWithValidationAndAuthz("GET /agents/{agentName}/publications", read, c.ListAgentPublications)
}

// Router registers the module's routes.
type Router interface {
	HandleFuncWithValidationAndAuthz(pattern string, perm string, h http.HandlerFunc)
}

// NewModuleRouter mounts routes on the module runtime with rt.Handle.
func NewModuleRouter(rt modkit.Runtime) Router { return moduleRouter{rt} }

type moduleRouter struct{ rt modkit.Runtime }

func (m moduleRouter) HandleFuncWithValidationAndAuthz(pattern string, perm string, h http.HandlerFunc) {
	method, path, _ := strings.Cut(pattern, " ")
	if method != http.MethodGet {
		h = m.ensureOrg(h)
	}
	m.rt.Handle(method, path, portalperm.Short(perm), h, routeOptions[pattern]...)
}

// ensureOrg creates the caller's organization in the core, with its default
// environment, before a write route stores the organization's first rows, as
// the core's own write routes do.
func (m moduleRouter) ensureOrg(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if _, err := m.rt.Core().EnsureOrg(r.Context(), modkit.OrgID(r.Context())); err != nil {
			slog.ErrorContext(r.Context(), "failed to ensure the organization", "error", err)
			httpx.WriteErrorResponse(w, http.StatusInternalServerError, "Failed to resolve the organization")
			return
		}
		h(w, r)
	}
}
