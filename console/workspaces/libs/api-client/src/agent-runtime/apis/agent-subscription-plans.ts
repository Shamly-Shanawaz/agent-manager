/**
 * Copyright (c) 2026, Choreo Labs LLC. (https://choreolabs.com).
 *
 * Choreo Labs LLC licenses this file to you under the Apache License,
 * Version 2.0 (the "License"); you may not use this file except
 * in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */

import type {
  AgentSubscriptionPlans,
  AgentSubscriptionPlansPathParams,
} from "@agent-management-platform/types";
import { agentGatewayPath, agentRequestOptions, httpGET, httpPUT } from "../../shared/utils";

const plansPath = (params: AgentSubscriptionPlansPathParams) =>
  agentGatewayPath(params, "/subscription-plans");

export async function getAgentSubscriptionPlans(
  params: AgentSubscriptionPlansPathParams,
  getToken?: () => Promise<string>,
): Promise<AgentSubscriptionPlans> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpGET(plansPath(params), agentRequestOptions(params, token));
  return res.json();
}

/** Replaces the plans the agent offers; resolves to the list stored. */
export async function setAgentSubscriptionPlans(
  params: AgentSubscriptionPlansPathParams,
  body: AgentSubscriptionPlans,
  getToken?: () => Promise<string>,
): Promise<AgentSubscriptionPlans> {
  const token = getToken ? await getToken() : undefined;
  const res = await httpPUT(plansPath(params), body, agentRequestOptions(params, token));
  return res.json();
}
