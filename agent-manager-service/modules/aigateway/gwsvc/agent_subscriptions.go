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
	"fmt"
	"sync/atomic"

	"gorm.io/gorm"

	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwconfig"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwmodels"
)

// Subscriptions to an agent are enforced at the gateway by subscription-validation on the agent's route, the
// same policy an MCP proxy's endpoint takes, written by the platform rather than the user: an agent that offers
// at least one plan gets it after its authentication, so a call needs the agent's credential and an active
// subscription key (Subscription-Key). The agent's route doesn't name its plans (spec.subscriptionPlans): an
// MCP proxy's doesn't either, and the gateway matches that list against plan names, which can change, while an
// agent offers plans by handle. A subscription is on a plan the agent offered when it was made in the portal.

// agentSubscriptions holds the module's agentSubscriptions setting; nil is off.
var agentSubscriptions atomic.Pointer[gwconfig.AgentSubscriptions]

// SetAgentSubscriptions sets whether agents that offer plans require a subscription at the gateway.
func SetAgentSubscriptions(s gwconfig.AgentSubscriptions) { agentSubscriptions.Store(&s) }

// agentSubscriptionPolicyVersion is the subscription-validation version agents get; ok is false while agent
// subscriptions are off.
func agentSubscriptionPolicyVersion() (string, bool) {
	s := agentSubscriptions.Load()
	if s == nil || !s.Enabled {
		return "", false
	}
	return s.PolicyVersion, true
}

// subscriptionKeyHeader is the header a subscriber sends its subscription key in.
const subscriptionKeyHeader = "Subscription-Key"

// subscriptionValidationPolicy is the gateway policy that refuses a call without an active subscription.
func subscriptionValidationPolicy(version string) map[string]interface{} {
	return map[string]interface{}{
		"name":    "subscription-validation",
		"version": version,
		"params":  map[string]interface{}{"subscriptionKeyHeader": subscriptionKeyHeader},
	}
}

// withAgentSubscriptionPolicy adds subscription-validation after the agent's other policies (CORS, then its
// authentication) when agent subscriptions are on and the agent offers a plan.
func withAgentSubscriptionPolicy(
	ctx context.Context, db *gorm.DB, orgID, agentID string, policies []map[string]interface{},
) ([]map[string]interface{}, error) {
	version, on := agentSubscriptionPolicyVersion()
	if !on {
		return policies, nil
	}
	offers, err := agentOffersPlans(ctx, db, orgID, agentID)
	if err != nil || !offers {
		return policies, err
	}
	return append(policies, subscriptionValidationPolicy(version)), nil
}

// agentOffersPlans reports whether the agent offers any subscription plan.
func agentOffersPlans(ctx context.Context, db *gorm.DB, orgID, agentID string) (bool, error) {
	var row gwmodels.AgentSubscriptionPlans
	err := db.WithContext(ctx).Select("plans").Where("org_id = ? AND agent_id = ?", orgID, agentID).
		Limit(1).Find(&row).Error
	if err != nil {
		return false, fmt.Errorf("failed to read the agent's subscription plans: %w", err)
	}
	return len(row.Plans) > 0, nil
}
