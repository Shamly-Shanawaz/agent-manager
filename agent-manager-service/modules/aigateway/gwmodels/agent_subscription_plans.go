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

package gwmodels

import (
	"time"

	"github.com/google/uuid"
)

// AgentSubscriptionPlans are the subscription plans an agent offers (its Plans tab), by handle. One row per
// agent, for every environment; no row offers none.
type AgentSubscriptionPlans struct {
	AgentID   uuid.UUID `gorm:"column:agent_id;primaryKey"`
	OrgID     uuid.UUID `gorm:"column:org_id"`
	Plans     []string  `gorm:"column:plans;serializer:json"`
	CreatedAt time.Time `gorm:"column:created_at"`
	UpdatedAt time.Time `gorm:"column:updated_at"`
}

// TableName names the module's table.
func (AgentSubscriptionPlans) TableName() string { return "mod_ai_gateway_agent_subscription_plans" }
