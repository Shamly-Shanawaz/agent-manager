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
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"github.com/wso2/agent-manager/agent-manager-service/modkit"
	"github.com/wso2/agent-manager/agent-manager-service/modkit/contracts/subplanv1"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwerr"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwtest"
	"github.com/wso2/agent-manager/agent-manager-service/pkg/httpx"
)

// agentPlansFixture is the bindings database (project "p", agent "a") with the plans gold, silver (active),
// old (inactive) and retired (deprecated) when withPlans is set.
func agentPlansFixture(t *testing.T, withPlans bool) (*AgentPlans, *gorm.DB, string, string) {
	t.Helper()
	db, org, agentID := bindingsDB(t)
	core := &gwtest.Core{
		GetAgentFunc: func(_ context.Context, _, project, name string) (*modkit.Agent, error) {
			if project == "p" && name == "a" {
				return &modkit.Agent{ID: agentID, Name: "a", ProjectName: "p"}, nil
			}
			return nil, modkit.ErrNotFound
		},
		GetProjectFunc: func(_ context.Context, _, project string) (*modkit.Project, error) {
			if project == "p" {
				return &modkit.Project{Name: "p"}, nil
			}
			return nil, modkit.ErrNotFound
		},
	}
	plans := NewSubscriptionPlans()
	if withPlans {
		plans.Use(func() (subplanv1.Source, bool) {
			return planList{
				{ID: "1", Handle: "gold", Status: "ACTIVE"},
				{ID: "2", Handle: "silver", Status: "ACTIVE"},
				{ID: "3", Handle: "old", Status: "INACTIVE"},
				{ID: "4", Handle: "retired", Status: "ACTIVE", Deprecated: true},
			}, true
		})
	}
	return NewAgentPlans(db, core, plans, nil), db, org, agentID
}

func TestAgentPlans(t *testing.T) {
	ctx := context.Background()

	t.Run("an agent offers none until set; set, read back, cleared", func(t *testing.T) {
		s, db, org, agentID := agentPlansFixture(t, true)
		got, err := s.Get(ctx, org, "p", "a")
		require.NoError(t, err)
		assert.Equal(t, []string{}, got)

		got, err = s.Set(ctx, org, "p", "a", []string{" silver", "gold", "silver"})
		require.NoError(t, err)
		assert.Equal(t, []string{"silver", "gold"}, got, "trimmed, without repeats, in the order given")
		got, err = s.Of(ctx, org, agentID)
		require.NoError(t, err)
		assert.Equal(t, []string{"silver", "gold"}, got)

		got, err = s.Set(ctx, org, "p", "a", []string{"gold"})
		require.NoError(t, err)
		assert.Equal(t, []string{"gold"}, got, "a second save replaces the list")

		got, err = s.Set(ctx, org, "p", "a", nil)
		require.NoError(t, err)
		assert.Equal(t, []string{}, got)
		var rows int64
		require.NoError(t, db.Table("mod_ai_gateway_agent_subscription_plans").Count(&rows).Error)
		assert.Zero(t, rows, "offering none keeps no row")
	})

	t.Run("refuses a plan that is unknown, inactive or deprecated", func(t *testing.T) {
		s, _, org, _ := agentPlansFixture(t, true)
		for _, h := range []string{"nope", "old", "retired"} {
			_, err := s.Set(ctx, org, "p", "a", []string{h})
			assert.ErrorIs(t, err, httpx.ErrInvalidInput, h)
		}
		got, err := s.Get(ctx, org, "p", "a")
		require.NoError(t, err)
		assert.Empty(t, got, "a refused save stores nothing")
	})

	t.Run("without the plans module a plan can't be added", func(t *testing.T) {
		s, _, org, _ := agentPlansFixture(t, false)
		_, err := s.Set(ctx, org, "p", "a", []string{"gold"})
		assert.ErrorIs(t, err, httpx.ErrInvalidInput)
		_, err = s.Set(ctx, org, "p", "a", []string{})
		assert.NoError(t, err, "offering none needs no plan")
	})

	t.Run("a missing project or agent is not found", func(t *testing.T) {
		s, _, org, _ := agentPlansFixture(t, true)
		_, err := s.Get(ctx, org, "p", "nope")
		assert.True(t, errors.Is(err, gwerr.ErrAgentNotFound), "%v", err)
		_, err = s.Set(ctx, org, "nope", "a", []string{"gold"})
		assert.True(t, errors.Is(err, gwerr.ErrProjectNotFound), "%v", err)
	})

	t.Run("plan usage counts agents and the agent's delete removes its row", func(t *testing.T) {
		s, db, org, agentID := agentPlansFixture(t, true)
		_, err := s.Set(ctx, org, "p", "a", []string{"gold"})
		require.NoError(t, err)
		offers := NewPlanOffers(db)
		n, err := offers.AgentsOffering(ctx, org, "gold")
		require.NoError(t, err)
		assert.Equal(t, 1, n)
		n, err = offers.AgentsOffering(ctx, org, "silver")
		require.NoError(t, err)
		assert.Zero(t, n)

		require.NoError(t, db.Transaction(func(tx *gorm.DB) error {
			return RecordAgentTeardown(tx, modkit.HookRequest{
				OrgID: org, ID: agentID, Object: map[string]any{"projectName": "p", "name": "a"},
			})
		}))
		got, err := s.Of(ctx, org, agentID)
		require.NoError(t, err)
		assert.Empty(t, got)
	})
}
