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

package gwctl

import (
	"encoding/json"
	"net/http"

	"github.com/wso2/agent-manager/agent-manager-service/modkit"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwspec"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwsvc"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwutil"
	"github.com/wso2/agent-manager/agent-manager-service/pkg/httpx"
)

// AgentPlansController serves the subscription plans an agent offers (its Plans tab).
type AgentPlansController interface {
	GetAgentSubscriptionPlans(w http.ResponseWriter, r *http.Request)
	SetAgentSubscriptionPlans(w http.ResponseWriter, r *http.Request)
}

type agentPlansController struct {
	plans *gwsvc.AgentPlans
}

// NewAgentPlansController creates an AgentPlansController.
func NewAgentPlansController(plans *gwsvc.AgentPlans) AgentPlansController {
	return &agentPlansController{plans: plans}
}

func (c *agentPlansController) GetAgentSubscriptionPlans(w http.ResponseWriter, r *http.Request) {
	plans, err := c.plans.Get(r.Context(), modkit.OrgID(r.Context()), gwutil.Project(r), r.PathValue(gwutil.PathParamAgentName))
	if err != nil {
		handleCommonErrors(w, err, "Failed to get the agent's subscription plans")
		return
	}
	httpx.WriteSuccessResponse(w, http.StatusOK, gwspec.NewAgentSubscriptionPlans(plans))
}

func (c *agentPlansController) SetAgentSubscriptionPlans(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var req gwspec.AgentSubscriptionPlans
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httpx.WriteErrorResponse(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	plans, err := c.plans.Set(r.Context(), modkit.OrgID(r.Context()), gwutil.Project(r),
		r.PathValue(gwutil.PathParamAgentName), req.SubscriptionPlans)
	if err != nil {
		handleCommonErrors(w, err, "Failed to set the agent's subscription plans")
		return
	}
	httpx.WriteSuccessResponse(w, http.StatusOK, gwspec.NewAgentSubscriptionPlans(plans))
}
