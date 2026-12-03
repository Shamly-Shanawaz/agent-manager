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
	"testing"

	"github.com/google/uuid"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/wso2/agent-manager/agent-manager-service/modkit"
	"github.com/wso2/agent-manager/agent-manager-service/modkit/contracts/mcpcatalogv1"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwmodels"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwrepo/gwrepomocks"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwtest"
)

// A deleted proxy is passed on with its id (the module calls mcp.deletion/v1).
func TestDeleteMCPProxyNotifiesOtherModules(t *testing.T) {
	proxy := orgPickerOrgProxy()
	svc := orgPickerSvc(nil, proxy)
	var got []string
	svc.UseDeleteNotifier(func(_ context.Context, org, id string) { got = append(got, org, id) })
	svc.notifyDeleted(context.Background(), "org", proxy)
	assert.Equal(t, []string{"org", proxy.UUID.String()}, got)

	// No notifier set: nothing to tell.
	orgPickerSvc(nil, proxy).notifyDeleted(context.Background(), "org", proxy)
}

// A successful Delete passes the deleted proxy's id on, after the delete.
func TestDeleteMCPProxyCallsTheNotifierAfterDeleting(t *testing.T) {
	envUUID := uuid.New()
	proxy := newDeleteTestProxy("gh-proxy", envUUID)
	deleted := false
	svc := &MCPProxyService{
		repo: &gwrepomocks.MCPProxyRepositoryMock{
			GetByHandleFunc: func(context.Context, string, string) (*gwmodels.MCPProxy, error) { return proxy, nil },
			DeleteFunc:      func(context.Context, string, string) error { deleted = true; return nil },
		},
		endpointRepo: &gwrepomocks.MCPProxyEndpointRepositoryMock{
			ListEndpointEnvironmentsByProxyFunc: func(context.Context, uuid.UUID) ([]gwmodels.MCPProxyEndpointEnvironment, error) {
				return nil, nil
			},
		},
		mcpProxyScopeRepo: &gwrepomocks.MCPProxyScopeRepositoryMock{
			ListByProxyFunc: func(context.Context, uuid.UUID) ([]gwmodels.MCPProxyScope, error) { return nil, nil },
		},
		coreAPI: &gwtest.Core{ListEnvironmentsFunc: func(context.Context, string) ([]*modkit.Environment, error) { return nil, nil }},
		logger:  discardLogger(),
	}
	var got []string
	svc.UseDeleteNotifier(func(_ context.Context, org, id string) {
		assert.True(t, deleted, "told only after the proxy is gone")
		got = append(got, org, id)
	})
	require.NoError(t, svc.Delete(context.Background(), "org-uuid", "gh-proxy"))
	assert.Equal(t, []string{"org-uuid", proxy.UUID.String()}, got)
}

// A project proxy is refused before anything is torn down or announced.
func TestDeleteMCPProxyProjectRefusedIsNotAnnounced(t *testing.T) {
	svc := orgPickerSvc(nil, orgPickerProjectProxy())
	called := false
	svc.UseDeleteNotifier(func(context.Context, string, string) { called = true })
	require.Error(t, svc.Delete(context.Background(), "org", "p1-mcp"))
	assert.False(t, called)
}

// The catalog describes an organization proxy and refuses a project one.
func TestMCPCatalogDescribe(t *testing.T) {
	c := NewMCPCatalog(orgPickerSvc(nil, orgPickerProjectProxy()))
	_, err := c.Describe(context.Background(), "org", "p1-mcp")
	assert.ErrorIs(t, err, mcpcatalogv1.ErrProjectOwned)
	_, err = c.Describe(context.Background(), "org", "missing")
	assert.ErrorIs(t, err, mcpcatalogv1.ErrNotFound)
	_, err = c.Describe(context.Background(), "org", " ")
	assert.ErrorIs(t, err, mcpcatalogv1.ErrNotFound)
	_, err = NewMCPCatalog(nil).Describe(context.Background(), "org", "org-mcp")
	assert.Error(t, err)
}

// A proxy not deployed is still described, without a URL but with the
// capabilities stored when it was added, so it can be listed on a portal.
func TestMCPCatalogDescribesAProxyNotDeployed(t *testing.T) {
	tools := []map[string]interface{}{{"name": "read_wiki"}, {"name": "ask"}}
	proxy := orgPickerOrgProxy()
	proxy.Endpoints = []gwmodels.MCPProxyEndpoint{
		{UUID: uuid.New(), Handle: "empty", Configuration: gwmodels.MCPEndpointConfig{
			Capabilities: &gwmodels.MCPProxyCapabilities{},
		}},
		{UUID: uuid.New(), Handle: "primary", Configuration: gwmodels.MCPEndpointConfig{
			Capabilities: &gwmodels.MCPProxyCapabilities{Tools: &tools},
		}},
	}
	got, err := NewMCPCatalog(orgPickerSvc(nil, proxy)).Describe(context.Background(), "org", "org-mcp")
	assert.ErrorIs(t, err, mcpcatalogv1.ErrNotDeployed)
	require.NotNil(t, got)
	assert.Empty(t, got.URL)
	assert.Equal(t, []map[string]any{{"name": "read_wiki"}, {"name": "ask"}}, got.Tools,
		"the first endpoint that lists capabilities")
}
