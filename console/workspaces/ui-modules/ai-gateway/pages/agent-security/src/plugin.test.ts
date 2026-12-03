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

import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const routeAgent = vi.hoisted(() => vi.fn());
const moduleInstalled = vi.hoisted(() => vi.fn());
const featureAccess = vi.hoisted(() => vi.fn());

vi.mock("@agent-management-platform/api-client", () => ({
  useRouteAgent: routeAgent,
}));
vi.mock("@agent-management-platform/views", () => ({
  useIsUIModuleInstalled: moduleInstalled,
}));
vi.mock("@agent-management-platform/feature-management", () => ({
  useFeatureAccess: featureAccess,
}));

vi.mock("./SecurityPage", () => ({ SecurityPage: () => null }));
vi.mock("./AgentPlansPage", () => ({ AgentPlansPage: () => null }));

import { agentSecurityPlugin } from "./plugin";

const navItem = agentSecurityPlugin.contributions.find((c) => c.type === "agent-tab");
const useActivation = (navItem as { useActivation: () => boolean | undefined }).useActivation;

const activationFor = (result: { data?: unknown; isLoading: boolean }) => {
  routeAgent.mockReturnValue(result);
  return renderHook(() => useActivation()).result.current;
};

beforeEach(() => {
  routeAgent.mockReset();
  moduleInstalled.mockReset().mockReturnValue(true);
  featureAccess.mockReset().mockReturnValue(true);
});

describe("Credentials menu entry", () => {
  it("waits while the agent loads", () => {
    expect(activationFor({ isLoading: true })).toBeUndefined();
  });

  it("is hidden when there is no agent", () => {
    expect(activationFor({ data: undefined, isLoading: false })).toBe(false);
  });

  it("is shown for external agents and agent-api agents only", () => {
    expect(
      activationFor({ data: { provisioning: { type: "external" } }, isLoading: false }),
    ).toBe(true);
    expect(
      activationFor({
        data: { provisioning: { type: "internal" }, agentType: { type: "agent-api" } },
        isLoading: false,
      }),
    ).toBe(true);
    expect(
      activationFor({
        data: { provisioning: { type: "internal" }, agentType: { type: "chat-api" } },
        isLoading: false,
      }),
    ).toBe(false);
  });

  it("routes to the credentials page", async () => {
    const route = agentSecurityPlugin.contributions.find((c) => c.type === "route") as {
      path: string;
      load: () => Promise<{ default: unknown }>;
    };
    expect(route.path).toMatch(/security/);
    const { SecurityPage } = await import("./SecurityPage");
    await expect(route.load()).resolves.toEqual({ default: SecurityPage });
  });
});

describe("Plans tab", () => {
  const plansTab = agentSecurityPlugin.contributions.find(
    (c) => c.type === "agent-tab" && c.id === "plans-nav",
  ) as { useActivation: () => boolean | undefined; order: number };
  const plansFor = (result: { data?: unknown; isLoading: boolean }) => {
    routeAgent.mockReturnValue(result);
    return renderHook(() => plansTab.useActivation()).result.current;
  };
  const external = { data: { provisioning: { type: "external" } }, isLoading: false };

  it("is shown for external agents while the AI Hub is installed", () => {
    expect(plansFor(external)).toBe(true);
    expect(
      plansFor({
        data: { provisioning: { type: "internal" }, agentType: { type: "agent-api" } },
        isLoading: false,
      }),
    ).toBe(false);
    expect(plansFor({ isLoading: true })).toBeUndefined();
  });

  it("is hidden without the AI Hub or the right to read plans", () => {
    moduleInstalled.mockReturnValue(false);
    expect(plansFor(external)).toBe(false);
    moduleInstalled.mockReturnValue(undefined); // still detecting
    expect(plansFor(external)).toBe(false);
    moduleInstalled.mockReturnValue(true);
    featureAccess.mockReturnValue(false);
    expect(plansFor(external)).toBe(false);
  });

  it("sits after Credentials and routes to the plans page", async () => {
    expect(plansTab.order).toBeGreaterThan(10);
    const route = agentSecurityPlugin.contributions.find(
      (c) => c.type === "route" && c.id === "plans-page",
    ) as { path: string; load: () => Promise<{ default: unknown }> };
    expect(route.path).toMatch(/plans$/);
    const { AgentPlansPage } = await import("./AgentPlansPage");
    await expect(route.load()).resolves.toEqual({ default: AgentPlansPage });
  });
});
