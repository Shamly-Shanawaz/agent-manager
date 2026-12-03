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
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/wso2/agent-manager/agent-manager-service/modules/aihub/portalclient"
	"github.com/wso2/agent-manager/agent-manager-service/pkg/httpx"
)

// withAgentPlans gives the fixture's agent the plans it offers and the service a lookup over plans.
func (f *agentFixture) withAgentPlans(offered []string, plans ...ListingPlan) AgentPublishingService {
	f.agents.agent.SubscriptionPlans = offered
	s := f.service()
	s.(*agentPublishingService).SetPlans(func(_ context.Context, _ string, handles []string) (map[string]ListingPlan, error) {
		out := map[string]ListingPlan{}
		for _, h := range handles {
			for _, p := range plans {
				if p.Handle == h {
					out[h] = p
				}
			}
		}
		return out, nil
	})
	return s
}

var (
	goldPlan   = ListingPlan{Handle: "gold", Name: "Gold", Usable: true, Limits: perMinute}
	silverPlan = ListingPlan{Handle: "silver", Name: "Silver", Usable: true}
	oldPlan    = ListingPlan{Handle: "old", Name: "Old", Usable: false}
)

func TestAgentSaveDraftStartsWithTheAgentsActivePlans(t *testing.T) {
	f := newAgentFixture(t)
	s := f.withAgentPlans([]string{"gold", "old"}, goldPlan, oldPlan)
	f.pubs.GetFunc = notFound
	var saved *Publication
	f.pubs.CreateDraftFunc = func(_ context.Context, p *Publication) error { saved = p; return nil }
	l, err := s.SaveDraft(context.Background(), testPortalOU, "partners", triage, DraftInput{DisplayName: "T", Version: "1"})
	require.NoError(t, err)
	assert.Equal(t, []string{"gold"}, saved.SubscriptionPlans, "a new draft offers the agent's usable plans")
	assert.Equal(t, []PlanRef{{Handle: "gold", Name: "Gold"}}, l.Plans)
}

func TestAgentSaveDraftPlans(t *testing.T) {
	ctx := context.Background()
	list := func(h ...string) *[]string { return &h }

	t.Run("a requested plan must be one the agent offers", func(t *testing.T) {
		f := newAgentFixture(t)
		s := f.withAgentPlans([]string{"gold"}, goldPlan, silverPlan)
		f.pubs.GetFunc = notFound
		_, err := s.SaveDraft(ctx, testPortalOU, "partners", triage,
			DraftInput{DisplayName: "T", Version: "1", SubscriptionPlans: list("silver")})
		require.ErrorIs(t, err, httpx.ErrInvalidInput)
		assert.Contains(t, err.Error(), `the agent doesn't offer subscription plan "silver"`)
	})

	t.Run("an existing draft keeps its plans unless asked; an empty list offers none", func(t *testing.T) {
		f := newAgentFixture(t)
		s := f.withAgentPlans([]string{"gold", "silver"}, goldPlan, silverPlan)
		draft := f.agentDraft(gatewayCard)
		draft.SubscriptionPlans = []string{"gold"}
		f.pubs.GetFunc = func(context.Context, string, uuid.UUID, uuid.UUID, bool) (*Publication, error) {
			cp := *draft
			return &cp, nil
		}
		var saved *Publication
		f.pubs.UpdateDraftFunc = func(_ context.Context, p *Publication, _ time.Time) error { saved = p; return nil }
		_, err := s.SaveDraft(ctx, testPortalOU, "partners", triage, DraftInput{DisplayName: "T", Version: "1"})
		require.NoError(t, err)
		assert.Equal(t, []string{"gold"}, saved.SubscriptionPlans)
		_, err = s.SaveDraft(ctx, testPortalOU, "partners", triage,
			DraftInput{DisplayName: "T", Version: "1", SubscriptionPlans: list("silver", "gold")})
		require.NoError(t, err)
		assert.Equal(t, []string{"silver", "gold"}, saved.SubscriptionPlans)
		_, err = s.SaveDraft(ctx, testPortalOU, "partners", triage,
			DraftInput{DisplayName: "T", Version: "1", SubscriptionPlans: list()})
		require.NoError(t, err)
		assert.Empty(t, saved.SubscriptionPlans)
	})
}

// agentPublishWithPlans is a draft offering gold and silver, ready to publish, with the portal answering every
// call; each test overrides what it checks.
func agentPublishWithPlans(t *testing.T) (*agentFixture, AgentPublishingService) {
	t.Helper()
	f := newAgentFixture(t)
	s := f.withAgentPlans([]string{"gold", "silver"}, goldPlan, silverPlan)
	draft := f.agentDraft(gatewayCard)
	draft.SubscriptionPlans = []string{"gold", "silver"}
	f.onlyDraft(draft)
	f.client.ExistsFunc = func(context.Context, portalclient.Target, portalclient.ListingKind, string) (bool, error) {
		return false, nil
	}
	f.client.FindPlansFunc = func(context.Context, portalclient.Target, []string) (map[string]portalclient.Plan, error) {
		return map[string]portalclient.Plan{"silver": {Handle: "silver", DisplayName: "Silver"}}, nil
	}
	f.client.CreatePlansFunc = func(context.Context, portalclient.Target, []portalclient.Plan) error { return nil }
	f.client.UpdatePlansFunc = func(context.Context, portalclient.Target, []portalclient.Plan) error { return nil }
	f.client.CreateAgentFunc = func(context.Context, portalclient.Target, portalclient.AgentListing) error { return nil }
	f.client.PutContentFunc = func(context.Context, portalclient.Target, portalclient.ListingKind, string, []byte) error {
		return nil
	}
	f.pubs.PromoteFunc = func(_ context.Context, _ string, _ uuid.UUID, _ time.Time, _ string) (*Publication, bool, error) {
		live := *draft
		live.IsDraft = false
		return &live, true, nil
	}
	return f, s
}

func TestAgentPublishCreatesThePortalsPlansBeforeTheListing(t *testing.T) {
	f, s := agentPublishWithPlans(t)
	var calls []string
	f.client.CreatePlansFunc = func(_ context.Context, _ portalclient.Target, plans []portalclient.Plan) error {
		calls = append(calls, "create plans")
		assert.Equal(t, []portalclient.Plan{{Handle: "gold", DisplayName: "Gold", Limits: perMinute}}, plans)
		return nil
	}
	f.client.CreateAgentFunc = func(_ context.Context, _ portalclient.Target, l portalclient.AgentListing) error {
		calls = append(calls, "create listing")
		assert.Equal(t, []string{"gold", "silver"}, l.SubscriptionPlans, "the listing names its plans")
		return nil
	}
	l, _, err := s.Publish(context.Background(), testPortalOU, "partners", triage)
	require.NoError(t, err)
	assert.Equal(t, []string{"create plans", "create listing"}, calls)
	assert.Equal(t, []PlanRef{{Handle: "gold", Name: "Gold"}, {Handle: "silver", Name: "Silver"}}, l.Plans)
}

func TestAgentPublishRemovesThePlansItCreatedWhenTheListingFails(t *testing.T) {
	f, s := agentPublishWithPlans(t)
	f.client.CreateAgentFunc = func(context.Context, portalclient.Target, portalclient.AgentListing) error {
		return &portalclient.Error{Failure: portalclient.FailureRejected, StatusCode: 400}
	}
	var deleted []string
	f.client.DeletePlanFunc = func(_ context.Context, _ portalclient.Target, handle string) error {
		deleted = append(deleted, handle)
		return nil
	}
	_, _, err := s.Publish(context.Background(), testPortalOU, "partners", triage)
	require.ErrorIs(t, err, ErrPortalRejected)
	assert.Equal(t, []string{"gold"}, deleted, "only the plan this publish created goes")
}

func TestAgentPublishRefusesAPlanTheAgentStoppedOffering(t *testing.T) {
	f, s := agentPublishWithPlans(t)
	f.agents.agent.SubscriptionPlans = []string{"gold"}
	_, _, err := s.Publish(context.Background(), testPortalOU, "partners", triage)
	require.ErrorIs(t, err, ErrStateConflict)
	assert.Contains(t, err.Error(), `the agent no longer offers subscription plan "silver"`)
	assert.Empty(t, f.client.CreateAgentCalls(), "nothing reaches the portal")
	assert.Empty(t, f.client.CreatePlansCalls())
}
