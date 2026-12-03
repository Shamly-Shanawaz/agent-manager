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

// Package mcpdeletionv1 is the "mcp.deletion/v1" capability: telling a module
// that keeps state about MCP proxies that one was deleted, so it can remove
// that state. The module owning MCP proxies (the AI Gateway) calls it after a
// delete; another module (the AI Hub) provides it. It cannot refuse or undo the
// delete. The AI Gateway calls it when a provider is active, as the AI Hub calls
// the gateway's subscription.plans/v1 OfferCounter.
package mcpdeletionv1

import "context"

// ID is the capability id.
const ID = "mcp.deletion/v1"

// Listener is told about deleted organization MCP proxies.
type Listener interface {
	// MCPProxyDeleted runs once the proxy is gone, with its id. It must not fail
	// the delete: it logs its own errors.
	MCPProxyDeleted(ctx context.Context, orgID, proxyID string)
}
