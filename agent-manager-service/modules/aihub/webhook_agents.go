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
	"context"
	"errors"
	"fmt"
	"slices"

	"gorm.io/gorm"

	"github.com/wso2/agent-manager/agent-manager-service/modkit"
	"github.com/wso2/agent-manager/agent-manager-service/modkit/contracts/agentcatalogv1"
	"github.com/wso2/agent-manager/agent-manager-service/modkit/contracts/subplanv1"
)

// A developer portal names a subscription's agent by its listing's reference (api.ref_id): the listing's handle,
// <project>-<agent>, which is the same on every portal the agent is listed on. The receiver finds the agent
// through its live listings (their portal_ref), not by reading the handle back, which loses the boundary between
// project and agent, and stores the subscription under the agent's subplanv1.AgentHandle, as the AI Gateway
// names it. The gateway takes a subscription to an agent on any active plan, so the receiver refuses one on a
// plan the agent doesn't offer.

var (
	errSubscriptionAgentUnknown = errors.New("the subscription's agent is not listed on a portal of the organization")
	errPlanNotOffered           = errors.New("the agent doesn't offer the subscription's plan")
)

// webhookAgents finds a subscription's agent, and the plans it offers, for the receiver.
type webhookAgents struct {
	db      func() *gorm.DB
	core    modkit.CoreAPI
	catalog AgentCatalogLookup
}

// resolve names the agent a portal listing reference stands for, as subscriptions name it, with the plans it
// offers now.
func (a webhookAgents) resolve(ctx context.Context, orgID, listingRef string) (handle string, plans []string, err error) {
	var itemIDs []string
	if err := a.db().WithContext(ctx).Raw(`SELECT DISTINCT item_id FROM mod_ai_hub_publications `+
		`WHERE org_id = ? AND kind = ? AND portal_ref = ? AND is_draft = ?`, orgID, KindAgent, listingRef, false).
		Scan(&itemIDs).Error; err != nil {
		return "", nil, fmt.Errorf("find the agent listed as %s: %w", listingRef, err)
	}
	switch len(itemIDs) {
	case 0:
		return "", nil, fmt.Errorf("%w: no agent is listed as %q", errSubscriptionAgentUnknown, listingRef)
	case 1:
	default:
		return "", nil, fmt.Errorf("%w: %q is the listing of more than one agent", errSubscriptionAgentUnknown, listingRef)
	}
	if a.core == nil {
		return "", nil, fmt.Errorf("%w: agents can't be read", errSubscriptionAgentUnknown)
	}
	agent, err := a.core.GetAgent(ctx, orgID, itemIDs[0])
	if errors.Is(err, modkit.ErrNotFound) {
		return "", nil, fmt.Errorf("%w: the agent listed as %q is gone", errSubscriptionAgentUnknown, listingRef)
	}
	if err != nil {
		return "", nil, fmt.Errorf("read the agent listed as %s: %w", listingRef, err)
	}
	var catalog agentcatalogv1.Catalog
	ok := false
	if a.catalog != nil {
		catalog, ok = a.catalog()
	}
	if !ok {
		return "", nil, fmt.Errorf("%w: agents take subscriptions only with the AI Gateway", errSubscriptionAgentUnknown)
	}
	described, err := catalog.Describe(ctx, orgID, agent.ProjectName, agent.Name)
	switch {
	case errors.Is(err, agentcatalogv1.ErrNotFound), errors.Is(err, agentcatalogv1.ErrNotA2A):
		return "", nil, fmt.Errorf("%w: the agent listed as %q is not an A2A agent", errSubscriptionAgentUnknown, listingRef)
	case err != nil && !errors.Is(err, agentcatalogv1.ErrNotExposed) && !errors.Is(err, agentcatalogv1.ErrCardNotReady):
		return "", nil, fmt.Errorf("read the plans of the agent listed as %s: %w", listingRef, err)
	case described == nil:
		return "", nil, fmt.Errorf("%w: the agent listed as %q is gone", errSubscriptionAgentUnknown, listingRef)
	}
	// Not exposed or its card not ready yet: the subscription is still the agent's, and reaches the gateway
	// once the agent is served there.
	return subplanv1.AgentHandle(agent.ProjectName, agent.Name), described.SubscriptionPlans, nil
}

// agentSubscription rewrites a subscription event about an agent for the store: its artifact as the AI Gateway
// names it, and, when the event sets a plan, the plan checked against those the agent offers. A deleted
// subscription is found by its portal id, so it needs neither.
func (r *webhookReceiver) agentSubscription(ctx context.Context, orgID string, ch subscriptionChange) (subscriptionChange, error) {
	if ch.ArtifactKind != subplanv1.ArtifactKindAgent || ch.Event == "deleted" {
		return ch, nil
	}
	handle, offered, err := r.agents.resolve(ctx, orgID, ch.ArtifactHandle)
	if err != nil {
		return ch, err
	}
	ch.ArtifactHandle = handle
	if ch.PlanHandle != "" && (ch.Event == "created" || ch.Event == "plan_changed") && !slices.Contains(offered, ch.PlanHandle) {
		return ch, fmt.Errorf("%w: %s doesn't offer %s", errPlanNotOffered, handle, ch.PlanHandle)
	}
	return ch, nil
}
