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
	"log/slog"
	"slices"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"

	"github.com/wso2/agent-manager/agent-manager-service/modkit"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwmodels"
	"github.com/wso2/agent-manager/agent-manager-service/pkg/dbx"
)

// AgentPlans keeps the subscription plans an agent offers (its Plans tab), checked the way an MCP proxy's are
// (checkOfferedPlans). A subscription is to the agent as a whole, so the list is the same in every
// environment. Plans come from the module that owns them (subscription.plans/v1).
type AgentPlans struct {
	db    *gorm.DB
	core  modkit.CoreAPI
	plans *SubscriptionPlans
	// stale re-renders the agent's gateway deployments when its route's subscription-validation comes or goes;
	// nil for a reader (the catalog).
	stale artifactStaler
}

// artifactStaler marks an artifact's gateway deployments for a re-render (AgentExposurePublisher).
type artifactStaler interface {
	MarkStale(ctx context.Context, artifact gwmodels.ArtifactRef, reason string) error
}

// NewAgentPlans creates the store.
func NewAgentPlans(db *gorm.DB, core modkit.CoreAPI, plans *SubscriptionPlans, stale *AgentExposurePublisher) *AgentPlans {
	s := &AgentPlans{db: db, core: core, plans: plans}
	if stale != nil {
		s.stale = stale
	}
	return s
}

// Get returns the handles of the plans the project's agent offers; an agent that offers none has an empty list.
// It returns gwerr.ErrProjectNotFound or gwerr.ErrAgentNotFound for a missing project or agent.
func (s *AgentPlans) Get(ctx context.Context, orgID, projectName, agentName string) ([]string, error) {
	agent, err := LookupAgent(ctx, s.core, orgID, projectName, agentName)
	if err != nil {
		return nil, err
	}
	return s.Of(ctx, orgID, agent.ID)
}

// Of returns the handles of the plans the agent with this id offers.
func (s *AgentPlans) Of(ctx context.Context, orgID, agentID string) ([]string, error) {
	var row gwmodels.AgentSubscriptionPlans
	err := s.db.WithContext(ctx).Where("org_id = ? AND agent_id = ?", orgID, agentID).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return []string{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("failed to read the agent's subscription plans: %w", err)
	}
	return append([]string{}, row.Plans...), nil
}

// Set replaces the plans the project's agent offers and returns the list stored. The list is checked as an MCP
// proxy's is: each added plan must be active and not deprecated, and an empty list offers none.
func (s *AgentPlans) Set(ctx context.Context, orgID, projectName, agentName string, requested []string) ([]string, error) {
	agent, err := LookupAgent(ctx, s.core, orgID, projectName, agentName)
	if err != nil {
		return nil, err
	}
	current, err := s.Of(ctx, orgID, agent.ID)
	if err != nil {
		return nil, err
	}
	if requested == nil {
		requested = []string{}
	}
	handles, err := checkOfferedPlans(ctx, s.plans, orgID, &requested, current)
	if err != nil {
		return nil, err
	}
	agentUUID, err := uuid.Parse(agent.ID)
	if err != nil {
		return nil, fmt.Errorf("the agent has an unexpected id %q: %w", agent.ID, err)
	}
	orgUUID, err := uuid.Parse(orgID)
	if err != nil {
		return nil, fmt.Errorf("the organization has an unexpected id %q: %w", orgID, err)
	}
	db := s.db.WithContext(ctx)
	if len(handles) == 0 {
		if err := db.Where("org_id = ? AND agent_id = ?", orgID, agent.ID).
			Delete(&gwmodels.AgentSubscriptionPlans{}).Error; err != nil {
			return nil, fmt.Errorf("failed to remove the agent's subscription plans: %w", err)
		}
		s.rerender(ctx, orgID, agent.ID, len(current) > 0)
		return []string{}, nil
	}
	now := time.Now().UTC()
	row := gwmodels.AgentSubscriptionPlans{AgentID: agentUUID, OrgID: orgUUID, Plans: handles, CreatedAt: now, UpdatedAt: now}
	if _, err := dbx.Upsert(db, &row, func(db *gorm.DB) error {
		return db.Model(&gwmodels.AgentSubscriptionPlans{}).Where("agent_id = ?", agent.ID).
			Updates(map[string]any{"plans": dbx.JSON(handles), "updated_at": now}).Error
	}); err != nil {
		return nil, fmt.Errorf("failed to save the agent's subscription plans: %w", err)
	}
	s.rerender(ctx, orgID, agent.ID, len(current) == 0)
	return slices.Clone(handles), nil
}

// rerender re-renders the agent's gateway deployments when changed says whether it started or stopped offering
// plans, which adds or removes subscription-validation on its route while agent subscriptions are on. The saved
// plans stand if this fails: the next change to the agent re-renders them.
func (s *AgentPlans) rerender(ctx context.Context, orgID, agentID string, changed bool) {
	if !changed || s.stale == nil {
		return
	}
	if _, on := agentSubscriptionPolicyVersion(); !on {
		return
	}
	var artifactIDs []uuid.UUID
	err := s.db.WithContext(ctx).Raw(`SELECT artifact_id FROM mod_ai_gateway_a2a_proxies WHERE org_id = ? AND agent_id = ?`,
		orgID, agentID).Scan(&artifactIDs).Error
	for _, id := range artifactIDs {
		ref := gwmodels.ArtifactRef{OUID: orgID, ArtifactUUID: id, Kind: gwmodels.KindAgent}
		if err == nil {
			err = s.stale.MarkStale(ctx, ref, "the agent's subscription plans changed")
		}
	}
	if err != nil {
		slog.WarnContext(ctx, "Saved the agent's subscription plans but couldn't re-render its gateway deployments",
			"orgId", orgID, "agentId", agentID, "error", err)
	}
}

// AgentsOffering counts the organization's agents whose Plans tab lists the plan.
func (o PlanOffers) AgentsOffering(ctx context.Context, orgID, handle string) (int, error) {
	var rows []gwmodels.AgentSubscriptionPlans
	if err := o.db.WithContext(ctx).Select("agent_id", "plans").Where("org_id = ?", orgID).Find(&rows).Error; err != nil {
		return 0, fmt.Errorf("failed to read agent plans: %w", err)
	}
	n := 0
	for _, r := range rows {
		if slices.Contains(r.Plans, handle) {
			n++
		}
	}
	return n, nil
}
