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

import { vi } from "vitest";
import { httpDELETE, httpGET, httpPOST, httpPUT } from "../../shared/utils";
import { describeHttpCases, getToken, type HttpMocks } from "../../test-utils/http-cases";
import { getAgentSubscriptionPlans, setAgentSubscriptionPlans } from "./agent-subscription-plans";

vi.mock("../../shared/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../shared/utils")>()),
  httpGET: vi.fn(),
  httpPOST: vi.fn(),
  httpPUT: vi.fn(),
  httpDELETE: vi.fn(),
}));

const mocks = {
  GET: vi.mocked(httpGET),
  POST: vi.mocked(httpPOST),
  PUT: vi.mocked(httpPUT),
  DELETE: vi.mocked(httpDELETE),
} as unknown as HttpMocks;

const params = { orgName: "acme", projName: "p/1", agentName: "bot" };
const URL = "/m/ai-gateway/agents/bot/subscription-plans";
const IN_PROJECT = { project: "p/1" };
const plans = { subscriptionPlans: ["gold"] };

// The http helpers throw on a non-OK status.
describeHttpCases("Agent subscription plans API", mocks, [
  {
    name: "getAgentSubscriptionPlans", call: () => getAgentSubscriptionPlans(params, getToken),
    method: "GET", url: URL, searchParams: IN_PROJECT, response: plans, checksOk: false,
  },
  {
    name: "setAgentSubscriptionPlans", call: () => setAgentSubscriptionPlans(params, plans, getToken),
    method: "PUT", url: URL, searchParams: IN_PROJECT, body: plans, response: plans, checksOk: false,
  },
]);
