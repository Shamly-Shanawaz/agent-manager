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

package gwsvc

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"gorm.io/gorm"

	"github.com/wso2/agent-manager/agent-manager-service/modkit/contracts/mcpcatalogv1"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwerr"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwmodels"
)

// MCPCatalog provides mcp.catalog/v1: it describes an organization MCP proxy
// as it is served, for modules that list it elsewhere (an API portal).
type MCPCatalog struct{ proxies *MCPProxyService }

// NewMCPCatalog creates the catalog over the MCP proxy service.
func NewMCPCatalog(proxies *MCPProxyService) *MCPCatalog { return &MCPCatalog{proxies: proxies} }

var _ mcpcatalogv1.Catalog = (*MCPCatalog)(nil)

// Describe returns the organization MCP proxy with the handle. A proxy that is
// not deployed is returned with mcpcatalogv1.ErrNotDeployed, no URL, and the
// capabilities stored when it was added, so it can still be listed.
func (c *MCPCatalog) Describe(ctx context.Context, orgID, handle string) (*mcpcatalogv1.Proxy, error) {
	s := c.proxies
	if s == nil {
		return nil, errors.New("MCP proxies are not available")
	}
	handle = strings.TrimSpace(handle)
	if handle == "" {
		return nil, mcpcatalogv1.ErrNotFound
	}
	proxy, err := s.repo.GetByHandle(ctx, handle, orgID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) || errors.Is(err, gwerr.ErrMCPProxyNotFound) {
			return nil, mcpcatalogv1.ErrNotFound
		}
		return nil, fmt.Errorf("failed to get MCP proxy: %w", err)
	}
	if proxy.ProjectUUID != nil {
		return nil, mcpcatalogv1.ErrProjectOwned
	}
	dto, err := s.Get(ctx, orgID, handle)
	if err != nil {
		if errors.Is(err, gwerr.ErrMCPProxyNotFound) {
			return nil, mcpcatalogv1.ErrNotFound
		}
		return nil, err
	}
	out := &mcpcatalogv1.Proxy{
		ID:          proxy.UUID.String(),
		Handle:      handle,
		Name:        dto.Name,
		Version:     dto.Version,
		Description: valueOrEmpty(dto.Description),
		// The plans it offers, as stored: they are offered on every endpoint.
		SubscriptionPlans: append([]string(nil), proxy.Configuration.SubscriptionPlans...),
	}
	// Lite has one environment per organization, so the first deployed
	// binding is the one served.
	for i := range dto.Endpoints {
		endpoint := &dto.Endpoints[i]
		for j := range endpoint.Environments {
			binding := &endpoint.Environments[j]
			if binding.DeploymentStatus != gwmodels.MCPDeploymentStatusDeployed || binding.GatewayID == nil {
				continue
			}
			gateway, err := s.gatewayRepo.GetByUUID(*binding.GatewayID)
			if err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					continue
				}
				return nil, fmt.Errorf("failed to get the MCP proxy's gateway: %w", err)
			}
			// A deployment never points at another organization's gateway; check anyway.
			if gateway.OUID != orgID || strings.TrimSpace(gateway.Vhost) == "" {
				continue
			}
			out.URL = buildMCPProxyURL(gateway, proxy.Configuration)
			if caps := endpoint.Capabilities; caps != nil {
				out.Tools, out.Resources, out.Prompts = listOf(caps.Tools), listOf(caps.Resources), listOf(caps.Prompts)
			}
			return out, nil
		}
	}
	// Not deployed: the capabilities fetched from the upstream when the proxy was
	// added or edited are stored on its endpoints, whatever their deployment.
	for i := range dto.Endpoints {
		if caps := dto.Endpoints[i].Capabilities; caps != nil && hasCapabilities(caps) {
			out.Tools, out.Resources, out.Prompts = listOf(caps.Tools), listOf(caps.Resources), listOf(caps.Prompts)
			break
		}
	}
	return out, mcpcatalogv1.ErrNotDeployed
}

// hasCapabilities reports whether caps lists any tool, resource or prompt.
func hasCapabilities(caps *gwmodels.MCPProxyCapabilities) bool {
	count := func(items *[]map[string]interface{}) int {
		if items == nil {
			return 0
		}
		return len(*items)
	}
	return count(caps.Tools)+count(caps.Resources)+count(caps.Prompts) > 0
}

func listOf(items *[]map[string]interface{}) []map[string]any {
	if items == nil {
		return nil
	}
	out := make([]map[string]any, len(*items))
	copy(out, *items)
	return out
}
