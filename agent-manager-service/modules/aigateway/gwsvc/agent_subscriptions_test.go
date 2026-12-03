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
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gopkg.in/yaml.v3"
	"gorm.io/gorm"

	"github.com/wso2/agent-manager/agent-manager-service/modkit"
	"github.com/wso2/agent-manager/agent-manager-service/modkit/contracts/subplanv1"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwconfig"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwmodels"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aigateway/gwtest"
)

// agentCore is a core that knows one agent, "a" in project "p".
func agentCore(agentID string) *gwtest.Core {
	agent := &modkit.Agent{ID: agentID, Name: "a", ProjectName: "p"}
	return &gwtest.Core{
		GetAgentFunc: func(_ context.Context, _, project, name string) (*modkit.Agent, error) {
			if project == "p" && name == "a" {
				return agent, nil
			}
			return nil, modkit.ErrNotFound
		},
		GetAgentByIDFunc: func(_ context.Context, _, id string) (*modkit.Agent, error) {
			if id == agentID {
				return agent, nil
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
}

// proxyAgentIn records the agent as proxied in a new environment: its Agent artifact and A2A proxy row.
func proxyAgentIn(t *testing.T, db *gorm.DB, org, agentID string) string {
	t.Helper()
	artifact, env := uuid.NewString(), uuid.NewString()
	now := time.Now().UTC()
	require.NoError(t, db.Exec(`INSERT INTO mod_ai_gateway_artifacts (id, org_id, kind, handle, name, version, in_catalog,
		created_at, updated_at) VALUES (?, ?, 'Agent', ?, ?, 'v1.0', 0, ?, ?)`,
		artifact, org, "a-"+env[:8], "a-"+env[:8], now, now).Error)
	require.NoError(t, db.Exec(`INSERT INTO mod_ai_gateway_a2a_proxies (id, org_id, agent_id, environment_id, artifact_id,
		created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`, uuid.NewString(), org, agentID, env, artifact, now, now).Error)
	return artifact
}

func TestSubscriptionArtifactsKnowAgents(t *testing.T) {
	ctx := context.Background()
	db, org, agentID := bindingsDB(t)
	artifacts := NewSubscriptionArtifacts(db, agentCore(agentID))
	handle := subplanv1.AgentHandle("p", "a")

	ids, err := artifacts.DeployedArtifactIDs(ctx, org, subplanv1.ArtifactKindAgent, handle)
	require.NoError(t, err)
	assert.Empty(t, ids, "an agent without an A2A proxy isn't served by a gateway")
	agents, err := artifacts.DeployedAgents(ctx, org)
	require.NoError(t, err)
	assert.Empty(t, agents)

	dev, prod := proxyAgentIn(t, db, org, agentID), proxyAgentIn(t, db, org, agentID)
	ids, err = artifacts.DeployedArtifactIDs(ctx, org, subplanv1.ArtifactKindAgent, handle)
	require.NoError(t, err)
	assert.ElementsMatch(t, []string{dev, prod}, ids, "one artifact per proxied environment")
	agents, err = artifacts.DeployedAgents(ctx, org)
	require.NoError(t, err)
	assert.Equal(t, []string{"p/a"}, agents)

	kind, got, found, err := artifacts.ProxyOf(ctx, org, prod)
	require.NoError(t, err)
	assert.True(t, found)
	assert.Equal(t, subplanv1.ArtifactKindAgent, kind)
	assert.Equal(t, handle, got)

	for name, h := range map[string]string{"another project": "q/a", "another agent": "p/b", "not a handle": "a"} {
		ids, err := artifacts.DeployedArtifactIDs(ctx, org, subplanv1.ArtifactKindAgent, h)
		require.NoError(t, err, name)
		assert.Empty(t, ids, name)
	}
	ids, err = artifacts.DeployedArtifactIDs(ctx, uuid.NewString(), subplanv1.ArtifactKindAgent, handle)
	require.NoError(t, err)
	assert.Empty(t, ids, "another organization's lookup finds nothing")
	_, _, found, err = artifacts.ProxyOf(ctx, uuid.NewString(), prod)
	require.NoError(t, err)
	assert.False(t, found, "an artifact is found only in its own organization")

	withoutCore := NewSubscriptionArtifacts(db, nil)
	ids, err = withoutCore.DeployedArtifactIDs(ctx, org, subplanv1.ArtifactKindAgent, handle)
	require.NoError(t, err)
	assert.Empty(t, ids, "without the core, agents take no subscriptions")
}

func TestAgentSubscriptionPolicy(t *testing.T) {
	ctx := context.Background()
	db, org, agentID := bindingsDB(t)
	t.Cleanup(func() { SetAgentSubscriptions(gwconfig.AgentSubscriptions{}) })
	base := []map[string]interface{}{apiKeyAuthPolicy()}
	offer := func(plans string) {
		require.NoError(t, db.Exec(`DELETE FROM mod_ai_gateway_agent_subscription_plans`).Error)
		if plans != "" {
			now := time.Now().UTC()
			require.NoError(t, db.Exec(`INSERT INTO mod_ai_gateway_agent_subscription_plans (agent_id, org_id, plans,
				created_at, updated_at) VALUES (?, ?, ?, ?, ?)`, agentID, org, plans, now, now).Error)
		}
	}

	offer(`["gold"]`)
	SetAgentSubscriptions(gwconfig.AgentSubscriptions{Enabled: false, PolicyVersion: "v1"})
	got, err := withAgentSubscriptionPolicy(ctx, db, org, agentID, base)
	require.NoError(t, err)
	assert.Equal(t, base, got, "off: the route is unchanged")

	SetAgentSubscriptions(gwconfig.AgentSubscriptions{Enabled: true, PolicyVersion: "v1"})
	got, err = withAgentSubscriptionPolicy(ctx, db, org, agentID, base)
	require.NoError(t, err)
	require.Len(t, got, 2)
	assert.Equal(t, "api-key-auth", got[0]["name"], "authentication stays first")
	assert.Equal(t, map[string]interface{}{
		"name": "subscription-validation", "version": "v1",
		"params": map[string]interface{}{"subscriptionKeyHeader": "Subscription-Key"},
	}, got[1])

	offer("")
	got, err = withAgentSubscriptionPolicy(ctx, db, org, agentID, base)
	require.NoError(t, err)
	assert.Equal(t, base, got, "an agent that offers no plan takes no subscription")
}

// With agent subscriptions on, an external agent that offers a plan renders the same route plus
// subscription-validation after its other policies; one that offers none renders as before.
func TestA2AAgentKindRendersSubscriptionValidationForAnAgentThatOffersPlans(t *testing.T) {
	ctx := context.Background()
	t.Cleanup(func() { SetAgentSubscriptions(gwconfig.AgentSubscriptions{}) })
	db, _, agentID := bindingsDB(t)
	org := goldenA2AProxy().OUID // the render reads the organization from the proxy
	fetcher := &fakeA2ACardFetcher{
		FetchOriginFunc: func(context.Context, string, *A2ACardFetchHeader) (json.RawMessage, error) {
			return json.RawMessage(goldenA2ACardBody), nil
		},
	}
	cfg := goldenA2AConfig()
	kind := goldenA2AKind(t, goldenA2AProxy(), fetcher)
	kind.db = db
	kind.ocClient = &gwtest.Core{
		GetAgentFunc: func(_ context.Context, _, project, name string) (*modkit.Agent, error) {
			if project == cfg.ProjectName && name == cfg.AgentName {
				return &modkit.Agent{ID: agentID, Name: name, ProjectName: project}, nil
			}
			return nil, modkit.ErrNotFound
		},
	}
	artifact := goldenA2AArtifact()
	policies := func() []map[string]interface{} {
		t.Helper()
		rendered, err := kind.Render(ctx, artifact)
		require.NoError(t, err)
		var doc A2AAgentDeploymentYAML
		require.NoError(t, yaml.Unmarshal(rendered.Content, &doc))
		return doc.Spec.A2A.OperationConfigs.Policies
	}

	before := policies()
	require.NotEmpty(t, before)
	SetAgentSubscriptions(gwconfig.AgentSubscriptions{Enabled: true, PolicyVersion: "v1"})
	assert.Equal(t, before, policies(), "an agent that offers no plan is unchanged")

	now := time.Now().UTC()
	require.NoError(t, db.Exec(`INSERT INTO mod_ai_gateway_agent_subscription_plans (agent_id, org_id, plans,
		created_at, updated_at) VALUES (?, ?, '["gold"]', ?, ?)`, agentID, org, now, now).Error)
	after := policies()
	require.Len(t, after, len(before)+1)
	assert.Equal(t, before, after[:len(before)], "the agent's own policies stay first, authentication included")
	assert.Equal(t, "subscription-validation", after[len(before)]["name"])
	assert.Equal(t, "v1", after[len(before)]["version"])

	SetAgentSubscriptions(gwconfig.AgentSubscriptions{Enabled: false, PolicyVersion: "v1"})
	assert.Equal(t, before, policies(), "turning agent subscriptions off removes it")
}

// A subscription to an agent reaches the gateways once for each environment the agent is proxied in, after its
// plan, through the real lookup of the agent's deployments.
func TestSubscriptionChangeHandlerSendsAnAgentsSubscriptionToEachDeployment(t *testing.T) {
	ctx := context.Background()
	db, org, agentID := bindingsDB(t)
	dev, prod := proxyAgentIn(t, db, org, agentID), proxyAgentIn(t, db, org, agentID)
	sub := subplanv1.Subscription{
		ID: uuid.NewString(), ArtifactKind: subplanv1.ArtifactKindAgent, ArtifactHandle: "p/a", PlanID: "p-1",
		Token: "k-1", Status: subplanv1.SubscriptionActive, CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}
	plan := subplanv1.Plan{ID: "p-1", Handle: "gold", Name: "Gold", Status: "ACTIVE"}
	owner := func() (subplanv1.Source, bool) { return subscriptionSource{planList: planList{plan}, sub: &sub}, true }
	event := func(handle string) modkit.Event {
		e := subscriptionEvent(t, subplanv1.SubscriptionChange{
			SubscriptionID: sub.ID, ArtifactKind: subplanv1.ArtifactKindAgent, ArtifactHandle: handle,
			Action: subplanv1.Created,
		})
		e.OrgID = org
		return e
	}

	rec := &subscriptionRecorder{}
	require.NoError(t, SubscriptionChangeHandler(owner, NewSubscriptionArtifacts(db, agentCore(agentID)), rec, rec)(ctx, event("p/a")))
	assert.Equal(t, []sentChange{{org, subplanv1.Created, plan}}, rec.plans)
	sent := map[string]string{}
	for _, s := range rec.sent {
		sent[s.apiID] = s.sub.ID
	}
	assert.Equal(t, map[string]string{
		dev: GatewaySubscriptionID(sub.ID, dev), prod: GatewaySubscriptionID(sub.ID, prod),
	}, sent, "once per proxied environment, under a per-deployment id")

	rec = &subscriptionRecorder{}
	require.NoError(t, SubscriptionChangeHandler(owner, NewSubscriptionArtifacts(db, agentCore(agentID)), rec, rec)(ctx, event("p/other")))
	assert.Empty(t, rec.sent, "an agent the gateways don't serve gets nothing")
	assert.Empty(t, rec.plans)
}

type staleRecorder struct{ refs []gwmodels.ArtifactRef }

func (r *staleRecorder) MarkStale(_ context.Context, ref gwmodels.ArtifactRef, _ string) error {
	r.refs = append(r.refs, ref)
	return nil
}

// While agent subscriptions are on, starting or stopping to offer plans re-renders each of the agent's gateway
// deployments (subscription-validation comes or goes); changing which plans it offers doesn't.
func TestAgentPlansReRenderTheAgentWhenItStartsOrStopsOfferingPlans(t *testing.T) {
	ctx := context.Background()
	t.Cleanup(func() { SetAgentSubscriptions(gwconfig.AgentSubscriptions{}) })
	s, db, org, agentID := agentPlansFixture(t, true)
	rec := &staleRecorder{}
	s.stale = rec
	dev := proxyAgentIn(t, db, org, agentID)
	set := func(plans ...string) {
		t.Helper()
		_, err := s.Set(ctx, org, "p", "a", plans)
		require.NoError(t, err)
	}

	set("gold")
	set()
	assert.Empty(t, rec.refs, "with agent subscriptions off the route never changes")

	SetAgentSubscriptions(gwconfig.AgentSubscriptions{Enabled: true, PolicyVersion: "v1"})
	set("gold")
	require.Len(t, rec.refs, 1)
	assert.Equal(t, gwmodels.ArtifactRef{OUID: org, ArtifactUUID: uuid.MustParse(dev), Kind: gwmodels.KindAgent}, rec.refs[0])
	set("gold", "silver")
	assert.Len(t, rec.refs, 1, "another plan leaves the route as it is")
	set()
	assert.Len(t, rec.refs, 2, "offering none removes subscription-validation")
}
