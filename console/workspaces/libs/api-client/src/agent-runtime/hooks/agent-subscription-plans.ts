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

import { useQueryClient } from "@tanstack/react-query";
import { useAuthHooks } from "@agent-management-platform/auth";
import type {
  AgentSubscriptionPlans,
  AgentSubscriptionPlansPathParams,
} from "@agent-management-platform/types";
import { useApiMutation, useApiQuery } from "../../shared/react-query-notifications";
import {
  getAgentSubscriptionPlans,
  setAgentSubscriptionPlans,
} from "../apis/agent-subscription-plans";

export const agentSubscriptionPlansQueryKey = (params: AgentSubscriptionPlansPathParams) => [
  "agent-subscription-plans",
  params.orgName,
  params.projName,
  params.agentName,
];

/** The plans the agent offers; an agent that offers none has an empty list. */
export function useGetAgentSubscriptionPlans(
  params: AgentSubscriptionPlansPathParams,
  options: { enabled?: boolean } = {},
) {
  const { getToken } = useAuthHooks();
  return useApiQuery<AgentSubscriptionPlans>({
    queryKey: agentSubscriptionPlansQueryKey(params),
    queryFn: () => getAgentSubscriptionPlans(params, getToken),
    enabled: (options.enabled ?? true) && !!(params.orgName && params.projName && params.agentName),
  });
}

export function useSetAgentSubscriptionPlans() {
  const { getToken } = useAuthHooks();
  const queryClient = useQueryClient();
  type Vars = { params: AgentSubscriptionPlansPathParams; subscriptionPlans: string[] };
  return useApiMutation<AgentSubscriptionPlans, unknown, Vars>({
    action: { verb: "update", target: "subscription plans" },
    successMessage: "Subscription plans saved",
    // The page shows its own error under the plans, so the default toast stays off.
    showError: false,
    mutationFn: async ({ params, subscriptionPlans }) => {
      const saved = await setAgentSubscriptionPlans(params, { subscriptionPlans }, getToken);
      queryClient.setQueryData(agentSubscriptionPlansQueryKey(params), saved);
      return saved;
    },
  });
}
