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

// The AI Hub's publishing part: an organization adds the API portals it
// publishes to, and publishes its MCP proxies and A2A agents to them as
// listings developers find in the portal. It reads MCP proxies and agents from
// the AI Gateway through mcp.catalog/v1 and agent.catalog/v1, and removes the
// records of a deleted MCP proxy or agent when the AI Gateway calls
// mcp.deletion/v1 or the core publishes agent.deleted (as Platform API, the
// portal is not called: its listings stay there). A portal
// trusts this control plane by a portal access key made in the portal, kept in
// the module's secret store. aihub.go adds these pieces to the module.

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"time"

	"github.com/wso2/agent-manager/agent-manager-service/modkit"
	"github.com/wso2/agent-manager/agent-manager-service/modkit/contracts/agentcatalogv1"
	"github.com/wso2/agent-manager/agent-manager-service/modkit/contracts/mcpcatalogv1"
	"github.com/wso2/agent-manager/agent-manager-service/modkit/contracts/mcpdeletionv1"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aihub/portalclient"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aihub/portalperm"
)

// Audit actions of routes whose permission gates more than one operation.
const (
	ActionCheckPortal       = "portals.check-connection"
	ActionSaveDraft         = "publications.save-draft"
	ActionReplaceDefinition = "publications.replace-definition"
	ActionUnpublish         = "publications.unpublish"
	ActionDeprecate         = "publications.deprecate"
	ActionSaveThumbnail     = "publications.save-thumbnail"
	ActionDeleteThumbnail   = "publications.delete-thumbnail"
	ActionSaveLandingPage   = "publications.save-landing-page"
	ActionDeleteLandingPage = "publications.delete-landing-page"
)

// Settings, read with rt.Config: MODULE_AI_HUB_<KEY> (upper case), or the
// module's config block in amp.yaml. Declared in the manifest (publishingSettings
// below), so they reach the configuration reference.
const (
	// SettingAllowPrivateAddresses lets portals resolve to non-public
	// addresses ("true"), for on-premises portals on an internal network.
	SettingAllowPrivateAddresses = "allow_private_addresses"
	// SettingCACertPath is a PEM bundle trusted besides the system roots, for
	// portals with a certificate from a private CA.
	SettingCACertPath = "ca_cert_path"
	// SettingRequestTimeoutSeconds bounds each call to a portal (1-300; 30 by default).
	SettingRequestTimeoutSeconds = "request_timeout_seconds"
)

const (
	defaultRequestTimeout = 30 * time.Second
	maxRequestTimeout     = 300 * time.Second
)

func permissions() []modkit.Permission {
	out := make([]modkit.Permission, 0, len(portalperm.Actions))
	for _, a := range portalperm.Actions {
		out = append(out, modkit.Permission{Name: a.Name, DisplayName: a.DisplayName, Description: a.Description})
	}
	return out
}

// publishingManifest is what publishing adds to the module's manifest.
func publishingManifest() (perms []modkit.Permission, audits []modkit.AuditAction, page modkit.Page) {
	portalDetails := map[string]string{
		"url":                       "url",
		"publicUrl":                 "url",
		"orgHandle":                 "name",
		"status":                    "enum",
		portalAuditKeyRotatedDetail: "flag",
		portalAuditKeyFingerprint:   "fingerprint",
	}
	audits = []modkit.AuditAction{
		{Name: portalperm.Short(portalperm.PortalsCreate), Class: "credential", Description: "Add an API portal", Details: portalDetails},
		{Name: portalperm.Short(portalperm.PortalsUpdate), Class: "credential", Description: "Update an API portal or replace its key", Details: portalDetails},
		{Name: portalperm.Short(portalperm.PortalsDelete), Class: "credential", Description: "Remove an API portal", Details: portalDetails},
		{Name: ActionCheckPortal, Description: "Check that an API portal accepts this control plane's key"},
		{Name: portalperm.Short(portalperm.PublicationsPublish), Class: "deployment", Description: "Publish an MCP proxy or an A2A agent to an API portal"},
		{Name: ActionSaveDraft, Description: "Save the draft listing of an MCP proxy or an A2A agent for an API portal"},
		{Name: ActionReplaceDefinition, Description: "Replace the tools of an MCP proxy's draft listing"},
		{Name: ActionUnpublish, Class: "deployment", Description: "Take an MCP proxy's or A2A agent's listing off an API portal"},
		{Name: ActionDeprecate, Class: "deployment", Description: "Mark an MCP proxy's or A2A agent's listing on an API portal as deprecated"},
		{Name: ActionSaveThumbnail, Description: "Set the thumbnail of a draft listing"},
		{Name: ActionDeleteThumbnail, Description: "Remove the thumbnail of a draft listing"},
		{Name: ActionSaveLandingPage, Description: "Set the landing page of a draft listing"},
		{Name: ActionDeleteLandingPage, Description: "Remove the landing page of a draft listing"},
	}
	return permissions(), audits, modkit.Page{ID: "ai-hub/api-portals", Permission: portalperm.Short(portalperm.PortalsRead)}
}

// activatePublishing wires publishing on the runtime. It only builds and
// registers; nothing here writes.
func activatePublishing(rt modkit.Runtime) error {
	settings, err := loadSettings(rt.Config)
	if err != nil {
		return fmt.Errorf("ai-hub settings: %w", err)
	}
	client, err := portalclient.New(portalclient.Config{
		CACertPath:            settings.caCertPath,
		AllowPrivateAddresses: settings.allowPrivate,
		Timeout:               settings.timeout,
	})
	if err != nil {
		return fmt.Errorf("ai-hub client: %w", err)
	}
	portals := NewPortalRepository(rt.DB())
	registry := NewRegistryService(portals, rt.Secrets(), settings.allowPrivate, rt.Logger())
	publishing := NewPublishingService(portals, NewPublicationRepository(rt.DB()),
		func() (mcpcatalogv1.Catalog, bool) { return modkit.Lookup[mcpcatalogv1.Catalog](rt, mcpcatalogv1.ID) },
		registry, client, rt.Logger())
	// Listings offer the organization's subscription plans, read from the plans this module keeps.
	publishing.(*publishingService).SetPlans((&planService{db: rt.DB, log: rt.Logger(), now: time.Now}).listingPlans)
	// The AI Gateway tells it about deleted MCP proxies (mcp.deletion/v1): their drafts and listing records go,
	// as for agents below; the portal is not called, as Platform API.
	rt.Provide(mcpdeletionv1.ID, publishing)
	agents := NewAgentPublishingService(portals, NewPublicationRepository(rt.DB()),
		func() (agentcatalogv1.Catalog, bool) {
			return modkit.Lookup[agentcatalogv1.Catalog](rt, agentcatalogv1.ID)
		},
		registry, client, rt.Logger())
	// Agent listings offer the plans the agent offers, from the same plans as MCP proxies' listings.
	agents.(*agentPublishingService).SetPlans((&planService{db: rt.DB, log: rt.Logger(), now: time.Now}).listingPlans)
	// A deleted agent's drafts and listing records go (as Platform API, the portal is not called).
	rt.Subscribe(modkit.EventAgentDeleted, func(ctx context.Context, e modkit.Event) error {
		var d struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(e.Data, &d); err != nil {
			return err
		}
		return agents.AgentDeleted(ctx, e.OrgID, d.ID)
	})
	router := NewModuleRouter(rt)
	RegisterRoutes(router, NewController(registry, NewConnectionService(portals, registry, client, rt.Logger())))
	RegisterMCPRoutes(router, NewMCPController(publishing))
	RegisterAgentRoutes(router, NewAgentController(agents))
	return nil
}

// publishingManifestSettings document the publishing settings in the manifest.
var publishingManifestSettings = []modkit.Setting{
	{Key: SettingAllowPrivateAddresses, Default: "false", Description: "Let API portals resolve to private, loopback or link-local addresses (an on-premises portal on an internal network). Off, a portal URL must reach a public address."},
	{Key: SettingCACertPath, Default: "", Description: "A PEM bundle trusted besides the system roots when calling API portals (a portal with a certificate from a private CA)."},
	{Key: SettingRequestTimeoutSeconds, Default: strconv.Itoa(int(defaultRequestTimeout / time.Second)), Description: "How long each call to an API portal may take, in seconds (1 to 300)."},
}

type publishingSettings struct {
	allowPrivate bool
	caCertPath   string
	timeout      time.Duration
}

func loadSettings(config func(string) string) (publishingSettings, error) {
	s := publishingSettings{
		caCertPath: config(SettingCACertPath),
		timeout:    defaultRequestTimeout,
	}
	if v := config(SettingAllowPrivateAddresses); v != "" {
		b, err := strconv.ParseBool(v)
		if err != nil {
			return s, fmt.Errorf("%s must be true or false", SettingAllowPrivateAddresses)
		}
		s.allowPrivate = b
	}
	if v := config(SettingRequestTimeoutSeconds); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || time.Duration(n)*time.Second > maxRequestTimeout {
			return s, fmt.Errorf("%s must be a number of seconds from 1 to %d", SettingRequestTimeoutSeconds, int(maxRequestTimeout/time.Second))
		}
		s.timeout = time.Duration(n) * time.Second
	}
	return s, nil
}
