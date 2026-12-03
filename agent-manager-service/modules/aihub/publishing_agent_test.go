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
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/wso2/agent-manager/agent-manager-service/modkit/contracts/agentcatalogv1"
	"github.com/wso2/agent-manager/agent-manager-service/modules/aihub/portalclient"
	"github.com/wso2/agent-manager/agent-manager-service/pkg/httpx"
)

const gatewayCard = `{"name":"Invoice Triage","version":"1.2.0","description":"Flags invoice problems.",
"supportedInterfaces":[{"url":"https://gw.example.com/triage","protocolBinding":"JSONRPC"}],
"skills":[{"id":"flag","name":"Flag problems","description":"Finds wrong totals."},{"id":"route","name":"Route"}]}`

// stubAgentCatalog is a hand-written agentcatalogv1.Catalog. Like the AI
// Gateway's, it returns what it knows of the agent with ErrNotExposed or
// ErrCardNotReady.
type stubAgentCatalog struct {
	agent *agentcatalogv1.Agent
	err   error
}

func (s *stubAgentCatalog) Describe(_ context.Context, orgID, project, name string) (*agentcatalogv1.Agent, error) {
	if orgID != testPortalOU || project != "finance" || name != "triage" {
		return nil, agentcatalogv1.ErrNotFound
	}
	return s.agent, s.err
}

type agentFixture struct {
	*fixture
	agents    *stubAgentCatalog
	noCatalog bool
}

var triage = AgentRef{Project: "finance", Name: "triage"}

func newAgentFixture(t *testing.T) *agentFixture {
	t.Helper()
	return &agentFixture{
		fixture: newFixture(t),
		agents: &stubAgentCatalog{agent: &agentcatalogv1.Agent{
			ID: uuid.NewString(), ProjectName: "finance", Name: "triage", DisplayName: "Invoice Triage",
			URL: "https://gw.example.com/triage", CardURL: "https://gw.example.com/triage/.well-known/agent-card.json",
			Card: json.RawMessage(gatewayCard), CardHash: "h1",
		}},
	}
}

func (f *agentFixture) service() AgentPublishingService {
	lookup := func() (agentcatalogv1.Catalog, bool) {
		if f.noCatalog {
			return nil, false
		}
		return f.agents, true
	}
	return NewAgentPublishingService(f.portals, f.pubs, lookup, stubCredentials{}, f.client, discardLogger())
}

func (f *agentFixture) itemID() uuid.UUID { return uuid.MustParse(f.agents.agent.ID) }

func (f *agentFixture) agentDraft(card string) *Publication {
	return &Publication{
		ID: uuid.New(), OrgID: testPortalOU, PortalID: f.portal.ID, ItemID: f.itemID(),
		Kind: KindAgent, IsDraft: true, PortalRef: "finance-triage", DisplayName: "Invoice Triage", Version: "1.2.0",
		EndpointURL: "https://gw.example.com/triage", ProductionURL: ptr("https://gw.example.com/triage"), Definition: &card,
		UpdatedAt: time.Now().UTC().Truncate(time.Microsecond),
	}
}

func TestAgentSaveDraftCreatesFromGatewayCard(t *testing.T) {
	f := newAgentFixture(t)
	var saved *Publication
	f.pubs.GetFunc = notFound
	f.pubs.CreateDraftFunc = func(_ context.Context, p *Publication) error {
		saved = p
		return nil
	}
	l, err := f.service().SaveDraft(context.Background(), testPortalOU, "partners", triage,
		DraftInput{DisplayName: " Invoice Triage ", Version: "1.2.0", Tags: []string{"finance"}})
	require.NoError(t, err)
	require.NotNil(t, saved)
	assert.Equal(t, KindAgent, saved.Kind)
	assert.Equal(t, f.itemID(), saved.ItemID)
	assert.Equal(t, "finance-triage", saved.PortalRef, "the handle is the project and the agent name")
	assert.Equal(t, "Invoice Triage", saved.DisplayName)
	assert.Equal(t, "https://gw.example.com/triage", saved.EndpointURL)
	assert.JSONEq(t, gatewayCard, *saved.Definition, "the draft holds the card as the gateway serves it")
	assert.Equal(t, "https://gw.example.com/triage/.well-known/agent-card.json", l.CardURL)
	assert.Equal(t, "Invoice Triage", l.Card.Name)
	require.Len(t, l.Card.Skills, 2)
	assert.Equal(t, AgentCardSkill{ID: "flag", Name: "Flag problems", Description: "Finds wrong totals."}, l.Card.Skills[0])
	assert.False(t, l.CardChanged)
	assert.Equal(t, triage, l.Agent)
}

// An agent the gateway does not serve is listed from its own card, read at
// its registered card URL (the gateway is preferred, not required): the
// listing starts with the agent's own URL and points at its card URL.
const ownCard = `{"name":"Invoice Triage","version":"1.2.0",
"supportedInterfaces":[{"url":"https://agent.example.com/a2a","protocolBinding":"JSONRPC"}]}`

func (f *agentFixture) direct() {
	f.agents.agent.Direct = true
	f.agents.agent.URL = "https://agent.example.com/a2a"
	f.agents.agent.CardURL = "https://agent.example.com/.well-known/agent-card.json"
	f.agents.agent.Card = json.RawMessage(ownCard)
}

func TestAgentSaveDraftOfAnAgentNotRoutedThroughTheGateway(t *testing.T) {
	f := newAgentFixture(t)
	f.direct()
	var saved *Publication
	f.pubs.GetFunc = notFound
	f.pubs.CreateDraftFunc = func(_ context.Context, p *Publication) error {
		saved = p
		return nil
	}
	l, err := f.service().SaveDraft(context.Background(), testPortalOU, "partners", triage,
		DraftInput{DisplayName: "Invoice Triage", Version: "1.2.0"})
	require.NoError(t, err)
	require.NotNil(t, saved)
	assert.Equal(t, "https://agent.example.com/a2a", saved.EndpointURL)
	assert.Equal(t, "https://agent.example.com/a2a", valueOrEmpty(saved.ProductionURL))
	assert.JSONEq(t, ownCard, *saved.Definition, "the agent's own card")
	assert.Equal(t, "https://agent.example.com/.well-known/agent-card.json", l.CardURL, "the registered card URL")

	t.Run("routed through the gateway later, the refreshed card brings its URL", func(t *testing.T) {
		a := f.agents.agent
		a.Direct, a.URL, a.Card = false, "https://gw.example.com/triage", json.RawMessage(gatewayCard)
		a.CardURL = "https://gw.example.com/triage/.well-known/agent-card.json"
		existing := *saved
		f.pubs.GetFunc = func(context.Context, string, uuid.UUID, uuid.UUID, bool) (*Publication, error) { return &existing, nil }
		var updated *Publication
		f.pubs.UpdateDraftFunc = func(_ context.Context, p *Publication, _ time.Time) error {
			updated = p
			return nil
		}
		l, err := f.service().SaveDraft(context.Background(), testPortalOU, "partners", triage,
			DraftInput{DisplayName: "Invoice Triage", Version: "1.2.0", RefreshDefinition: true})
		require.NoError(t, err)
		require.NotNil(t, updated)
		assert.JSONEq(t, gatewayCard, *updated.Definition)
		assert.Equal(t, "https://gw.example.com/triage/.well-known/agent-card.json", l.CardURL)
	})
}

func TestAgentPublishOfAnAgentNotRoutedThroughTheGateway(t *testing.T) {
	f := newAgentFixture(t)
	f.direct()
	draft := f.agentDraft(ownCard)
	draft.EndpointURL, draft.ProductionURL = "https://agent.example.com/a2a", ptr("https://agent.example.com/a2a")
	draft.CardURL = ptr("https://agent.example.com/.well-known/agent-card.json")
	f.onlyDraft(draft)
	f.client.ExistsFunc = func(context.Context, portalclient.Target, portalclient.ListingKind, string) (bool, error) {
		return false, nil
	}
	f.client.CreateAgentFunc = func(_ context.Context, _ portalclient.Target, l portalclient.AgentListing) error {
		assert.Equal(t, "https://agent.example.com/a2a", l.ProductionURL)
		assert.Equal(t, "https://agent.example.com/.well-known/agent-card.json", l.CardURL)
		assert.JSONEq(t, ownCard, string(l.Card))
		return nil
	}
	f.pubs.PromoteFunc = func(context.Context, string, uuid.UUID, time.Time, string) (*Publication, bool, error) {
		live := *draft
		live.IsDraft = false
		return &live, true, nil
	}
	_, _, err := f.service().Publish(context.Background(), testPortalOU, "partners", triage)
	require.NoError(t, err)
	assert.Len(t, f.client.CreateAgentCalls(), 1)
}

func TestAgentSaveDraftKeepsCardUnlessRefreshed(t *testing.T) {
	f := newAgentFixture(t)
	old := `{"name":"Old","supportedInterfaces":[{"url":"https://gw.example.com/triage"}]}`
	existing := f.agentDraft(old)
	f.pubs.GetFunc = func(context.Context, string, uuid.UUID, uuid.UUID, bool) (*Publication, error) { return existing, nil }
	var stored *Publication
	f.pubs.UpdateDraftFunc = func(_ context.Context, p *Publication, _ time.Time) error {
		stored = p
		return nil
	}
	svc := f.service()
	l, err := svc.SaveDraft(context.Background(), testPortalOU, "partners", triage, DraftInput{DisplayName: "T", Version: "v2"})
	require.NoError(t, err)
	assert.JSONEq(t, old, *stored.Definition)
	assert.True(t, l.CardChanged, "the gateway serves a newer card")

	l, err = svc.SaveDraft(context.Background(), testPortalOU, "partners", triage,
		DraftInput{DisplayName: "T", Version: "v2", RefreshDefinition: true})
	require.NoError(t, err)
	assert.JSONEq(t, gatewayCard, *stored.Definition)
	assert.False(t, l.CardChanged)
}

func TestAgentSaveDraftRefusals(t *testing.T) {
	cases := map[string]struct {
		setup func(f *agentFixture)
		want  error
	}{
		"unknown agent": {
			setup: func(f *agentFixture) { f.agents.agent, f.agents.err = nil, agentcatalogv1.ErrNotFound },
			want:  ErrAgentNotFound,
		},
		"not an A2A agent": {
			setup: func(f *agentFixture) { f.agents.agent, f.agents.err = nil, agentcatalogv1.ErrNotA2A },
			want:  httpx.ErrInvalidInput,
		},
		"no A2A proxy": {
			setup: func(f *agentFixture) {
				f.agents.agent.URL, f.agents.agent.Card = "", nil
				f.agents.err = agentcatalogv1.ErrNotExposed
			},
			want: ErrAgentNotExposed,
		},
		"new draft while the card is not fetched": {
			setup: func(f *agentFixture) { f.agents.agent.Card, f.agents.err = nil, agentcatalogv1.ErrCardNotReady },
			want:  ErrAgentCardNotReady,
		},
		"gateway URL too long for the portal": {
			setup: func(f *agentFixture) { f.agents.agent.URL = "https://gw.example.com/" + string(make([]byte, 240)) },
			want:  httpx.ErrInvalidInput,
		},
		"portal not active": {
			setup: func(f *agentFixture) { f.portal.Status = PortalStatusPending },
			want:  ErrPortalNotActive,
		},
		"AI Gateway off": {
			setup: func(f *agentFixture) { f.noCatalog = true },
			want:  ErrAgentCatalogUnavailable,
		},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			f := newAgentFixture(t)
			f.pubs.GetFunc = notFound
			tc.setup(f)
			_, err := f.service().SaveDraft(context.Background(), testPortalOU, "partners", triage,
				DraftInput{DisplayName: "T", Version: "v1"})
			assert.ErrorIs(t, err, tc.want)
		})
	}
	t.Run("an existing draft saves while the card is refetched", func(t *testing.T) {
		f := newAgentFixture(t)
		f.agents.agent.Card, f.agents.err = nil, agentcatalogv1.ErrCardNotReady
		existing := f.agentDraft(gatewayCard)
		f.pubs.GetFunc = func(context.Context, string, uuid.UUID, uuid.UUID, bool) (*Publication, error) { return existing, nil }
		f.pubs.UpdateDraftFunc = func(context.Context, *Publication, time.Time) error { return nil }
		_, err := f.service().SaveDraft(context.Background(), testPortalOU, "partners", triage, DraftInput{DisplayName: "T", Version: "v1"})
		require.NoError(t, err)
		_, err = f.service().SaveDraft(context.Background(), testPortalOU, "partners", triage,
			DraftInput{DisplayName: "T", Version: "v1", RefreshDefinition: true})
		assert.ErrorIs(t, err, ErrAgentCardNotReady)
	})
}

func TestAgentPublishFirstTime(t *testing.T) {
	f := newAgentFixture(t)
	draft := f.agentDraft(gatewayCard)
	draft.Tags = []string{"finance"}
	f.onlyDraft(draft)
	f.client.ExistsFunc = func(_ context.Context, _ portalclient.Target, kind portalclient.ListingKind, handle string) (bool, error) {
		assert.Equal(t, portalclient.Agent, kind)
		assert.Equal(t, "finance-triage", handle)
		return false, nil
	}
	f.client.CreateAgentFunc = func(_ context.Context, target portalclient.Target, l portalclient.AgentListing) error {
		assert.Equal(t, "SharedKey test", target.Authorization)
		assert.Equal(t, "finance-triage", l.Handle)
		assert.Equal(t, "Invoice Triage", l.DisplayName)
		assert.Equal(t, StatusPublished, l.Status)
		assert.Equal(t, "finance-triage", l.ReferenceID, "the listing handle, as Platform API sends the artifact handle")
		assert.Equal(t, "https://gw.example.com/triage", l.ProductionURL)
		assert.Equal(t, "https://gw.example.com/triage/.well-known/agent-card.json", l.CardURL)
		assert.Equal(t, []string{"finance"}, l.Tags)
		assert.JSONEq(t, gatewayCard, string(l.Card))
		return nil
	}
	f.client.PutContentFunc = func(_ context.Context, _ portalclient.Target, kind portalclient.ListingKind, handle string, _ []byte) error {
		assert.Equal(t, portalclient.Agent, kind)
		assert.Equal(t, "finance-triage", handle)
		return nil
	}
	f.pubs.PromoteFunc = func(_ context.Context, _ string, id uuid.UUID, readAt time.Time, _ string) (*Publication, bool, error) {
		assert.Equal(t, draft.ID, id)
		assert.Equal(t, draft.UpdatedAt, readAt)
		live := *draft
		live.IsDraft = false
		return &live, true, nil
	}
	l, created, err := f.service().Publish(context.Background(), testPortalOU, "partners", triage)
	require.NoError(t, err)
	assert.True(t, created)
	assert.Equal(t, "https://partners.internal:9545/api-portal/default/views/default/agent/finance-triage", l.ViewURL)
	assert.Len(t, f.client.CreateAgentCalls(), 1)
	assert.Len(t, f.client.PutContentCalls(), 1)
}

// As Platform API: a listing already on the portal under this handle, but not
// recorded here, is updated.
func TestAgentPublishUpdatesAnExistingListingNotRecordedHere(t *testing.T) {
	f := newAgentFixture(t)
	draft := f.agentDraft(gatewayCard)
	f.onlyDraft(draft)
	f.client.ExistsFunc = func(context.Context, portalclient.Target, portalclient.ListingKind, string) (bool, error) {
		return true, nil
	}
	f.client.UpdateAgentFunc = func(context.Context, portalclient.Target, portalclient.AgentListing) error { return nil }
	f.pubs.PromoteFunc = func(context.Context, string, uuid.UUID, time.Time, string) (*Publication, bool, error) {
		live := *draft
		live.IsDraft = false
		return &live, true, nil
	}
	// CreateAgentFunc nil: never called for a listing that exists.
	_, created, err := f.service().Publish(context.Background(), testPortalOU, "partners", triage)
	require.NoError(t, err)
	assert.True(t, created)
	assert.Len(t, f.client.UpdateAgentCalls(), 1)
}

func TestAgentRepublishUpdates(t *testing.T) {
	f := newAgentFixture(t)
	draft, live := f.agentDraft(gatewayCard), f.agentDraft(gatewayCard)
	live.IsDraft = false
	f.pubs.GetFunc = func(_ context.Context, _ string, _, _ uuid.UUID, isDraft bool) (*Publication, error) {
		if isDraft {
			return draft, nil
		}
		return live, nil
	}
	f.client.ExistsFunc = func(context.Context, portalclient.Target, portalclient.ListingKind, string) (bool, error) {
		return true, nil
	}
	f.client.UpdateAgentFunc = func(_ context.Context, _ portalclient.Target, l portalclient.AgentListing) error {
		assert.JSONEq(t, gatewayCard, string(l.Card), "a republish sends the draft's card")
		return nil
	}
	f.pubs.PromoteFunc = func(context.Context, string, uuid.UUID, time.Time, string) (*Publication, bool, error) {
		return live, false, nil
	}
	_, created, err := f.service().Publish(context.Background(), testPortalOU, "partners", triage)
	require.NoError(t, err)
	assert.False(t, created)
	assert.Len(t, f.client.UpdateAgentCalls(), 1)
}

func TestAgentPublishRefusals(t *testing.T) {
	t.Run("portal without agents", func(t *testing.T) {
		f := newAgentFixture(t)
		f.onlyDraft(f.agentDraft(gatewayCard))
		f.client.ExistsFunc = func(context.Context, portalclient.Target, portalclient.ListingKind, string) (bool, error) {
			return false, nil
		}
		f.client.CreateAgentFunc = func(context.Context, portalclient.Target, portalclient.AgentListing) error {
			return &portalclient.Error{Failure: portalclient.FailureRejected, StatusCode: 404}
		}
		_, _, err := f.service().Publish(context.Background(), testPortalOU, "partners", triage)
		assert.ErrorIs(t, err, ErrAgentsNotEnabled)
		assert.Empty(t, f.pubs.PromoteCalls())
	})
	t.Run("key without the agent scopes", func(t *testing.T) {
		f := newAgentFixture(t)
		f.onlyDraft(f.agentDraft(gatewayCard))
		f.client.ExistsFunc = func(context.Context, portalclient.Target, portalclient.ListingKind, string) (bool, error) {
			return false, &portalclient.Error{Failure: portalclient.FailureUnauthorized, StatusCode: 403}
		}
		_, _, err := f.service().Publish(context.Background(), testPortalOU, "partners", triage)
		assert.ErrorIs(t, err, ErrPortalUnavailable)
	})
	t.Run("agent lost its A2A proxy", func(t *testing.T) {
		f := newAgentFixture(t)
		f.agents.agent.URL, f.agents.agent.Card, f.agents.err = "", nil, agentcatalogv1.ErrNotExposed
		_, _, err := f.service().Publish(context.Background(), testPortalOU, "partners", triage)
		assert.ErrorIs(t, err, ErrAgentNotExposed)
	})
	t.Run("draft without a card", func(t *testing.T) {
		f := newAgentFixture(t)
		d := f.agentDraft("")
		d.Definition = nil
		f.onlyDraft(d)
		_, _, err := f.service().Publish(context.Background(), testPortalOU, "partners", triage)
		assert.ErrorIs(t, err, ErrDefinitionInvalid)
	})
	t.Run("a new listing that cannot be recorded stays for the next publish to update", func(t *testing.T) {
		f := newAgentFixture(t)
		f.onlyDraft(f.agentDraft(gatewayCard))
		f.client.ExistsFunc = func(context.Context, portalclient.Target, portalclient.ListingKind, string) (bool, error) {
			return false, nil
		}
		f.client.CreateAgentFunc = func(context.Context, portalclient.Target, portalclient.AgentListing) error { return nil }
		f.pubs.PromoteFunc = func(context.Context, string, uuid.UUID, time.Time, string) (*Publication, bool, error) {
			return nil, false, ErrDraftChanged
		}
		// DeleteFunc nil: nothing is taken down.
		_, _, err := f.service().Publish(context.Background(), testPortalOU, "partners", triage)
		assert.ErrorIs(t, err, ErrDraftChanged)
	})
}

func TestAgentDeprecateSendsStatusWithoutCard(t *testing.T) {
	f := newAgentFixture(t)
	live := f.agentDraft(gatewayCard)
	live.IsDraft = false
	published := StatusPublished
	live.Status = &published
	f.pubs.GetFunc = func(context.Context, string, uuid.UUID, uuid.UUID, bool) (*Publication, error) { return live, nil }
	f.client.UpdateAgentFunc = func(_ context.Context, _ portalclient.Target, l portalclient.AgentListing) error {
		assert.Equal(t, StatusDeprecated, l.Status)
		assert.Nil(t, l.Card, "the portal keeps the card it has")
		return nil
	}
	f.pubs.DeprecateFunc = func(context.Context, string, uuid.UUID, string) (*Publication, error) {
		d := *live
		deprecated := StatusDeprecated
		d.Status = &deprecated
		return &d, nil
	}
	l, err := f.service().Deprecate(context.Background(), testPortalOU, "partners", triage)
	require.NoError(t, err)
	assert.Equal(t, StatusDeprecated, *l.Publication.Status)
}

func TestAgentUnpublishWorksWithoutAProxy(t *testing.T) {
	f := newAgentFixture(t)
	f.agents.agent.URL, f.agents.agent.Card, f.agents.err = "", nil, agentcatalogv1.ErrNotExposed
	live := f.agentDraft(gatewayCard)
	live.IsDraft = false
	f.pubs.GetFunc = func(context.Context, string, uuid.UUID, uuid.UUID, bool) (*Publication, error) { return live, nil }
	f.client.DeleteFunc = func(_ context.Context, _ portalclient.Target, kind portalclient.ListingKind, handle string) error {
		assert.Equal(t, portalclient.Agent, kind)
		assert.Equal(t, "finance-triage", handle)
		return nil
	}
	f.pubs.DemoteFunc = func(context.Context, string, uuid.UUID, string) error { return nil }
	require.NoError(t, f.service().Unpublish(context.Background(), testPortalOU, "partners", triage))
	assert.Len(t, f.pubs.DemoteCalls(), 1)
}

// As Platform API: a deleted agent's drafts and listing records go; the portal
// is not called, so its listings stay there.
func TestAgentDeletedRemovesRecordsOnly(t *testing.T) {
	f := newAgentFixture(t)
	id := f.itemID()
	f.pubs.DeleteByItemFunc = func(_ context.Context, _ string, itemID uuid.UUID) error {
		assert.Equal(t, id, itemID)
		return nil
	}
	// Client funcs nil: the portal is not called.
	require.NoError(t, f.service().AgentDeleted(context.Background(), testPortalOU, id.String()))
	assert.Len(t, f.pubs.DeleteByItemCalls(), 1)

	require.NoError(t, f.service().AgentDeleted(context.Background(), testPortalOU, "not-an-id"))
	assert.Len(t, f.pubs.DeleteByItemCalls(), 1)

	// A failed delete is returned, so the event is delivered again.
	f.pubs.DeleteByItemFunc = func(context.Context, string, uuid.UUID) error { return errors.New("db down") }
	assert.Error(t, f.service().AgentDeleted(context.Background(), testPortalOU, id.String()))
}

func TestAgentListForAgent(t *testing.T) {
	f := newAgentFixture(t)
	f.agents.agent.URL, f.agents.agent.Card, f.agents.err = "", nil, agentcatalogv1.ErrNotExposed
	live := f.agentDraft(gatewayCard)
	live.IsDraft = false
	f.pubs.ListByItemFunc = func(context.Context, string, uuid.UUID) ([]PublicationWithPortal, error) {
		return []PublicationWithPortal{{Publication: *live, Portal: *f.portal}}, nil
	}
	list, err := f.service().ListForAgent(context.Background(), testPortalOU, triage)
	require.NoError(t, err)
	require.Len(t, list, 1)
	assert.Equal(t, "https://partners.internal:9545/api-portal/default/views/default/agent/finance-triage", list[0].ViewURL)

	_, err = f.service().ListForAgent(context.Background(), testPortalOU, AgentRef{Project: "finance", Name: "nope"})
	assert.ErrorIs(t, err, ErrAgentNotFound)
}

func TestAgentHandle(t *testing.T) {
	for in, want := range map[[2]string]string{
		{"finance", "triage"}:         "finance-triage",
		{"Finance Team", "Triage_v2"}: "finance-team-triage-v2",
		{" -x- ", "a.b"}:              "x-a.b",
	} {
		got, err := agentHandle(in[0], in[1])
		require.NoError(t, err)
		assert.Equal(t, want, got)
		assert.Regexp(t, `^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$`, got, "the portal's handle pattern")
	}
	_, err := agentHandle("__", "triage")
	assert.ErrorIs(t, err, httpx.ErrInvalidInput)
}
