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

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SubscriptionPlan } from "@agent-management-platform/types";
import { AgentPlansPage } from "./AgentPlansPage";

const state = vi.hoisted(() => ({
  canWrite: true,
  canReadPlans: true,
  plans: [] as SubscriptionPlan[],
  offered: [] as string[],
  save: vi.fn(),
  isPending: false,
}));

vi.mock("@agent-management-platform/views", () => ({
  PageLayout: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <div>
      <h1>{title}</h1>
      {children}
    </div>
  ),
  StateNotice: ({ title, description }: { title: string; description: string }) => (
    <div>
      <p>{title}</p>
      <p>{description}</p>
    </div>
  ),
}));
vi.mock("@agent-management-platform/feature-management", () => ({
  useResourceAccess: () => ({ canRead: true, canWrite: state.canWrite }),
  useFeatureAccess: (key: string) => (key === "subscription_plan_read" ? state.canReadPlans : false),
}));
vi.mock("@agent-management-platform/api-client", () => ({
  useGetAgentSubscriptionPlans: () => ({
    data: { subscriptionPlans: state.offered },
    isLoading: false,
    error: null,
  }),
  useListSubscriptionPlans: () => ({
    data: { list: state.plans, count: state.plans.length },
    isLoading: false,
    error: null,
  }),
  useSetAgentSubscriptionPlans: () => ({ mutateAsync: state.save, isPending: state.isPending }),
  extractServerErrorMessage: (e: unknown) => (e instanceof Error ? e.message : undefined),
}));

const plan = (
  id: string,
  displayName: string,
  extra: Partial<SubscriptionPlan> = {},
): SubscriptionPlan => ({
  id,
  displayName,
  status: "ACTIVE",
  conditions: [],
  deprecated: false,
  ...extra,
});

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/org/acme/project/travel/agents/planner/environment/dev/plans"]}>
      <Routes>
        <Route
          path="/org/:orgId/project/:projectId/agents/:agentId/environment/:envId/plans"
          element={<AgentPlansPage />}
        />
      </Routes>
    </MemoryRouter>,
  );

const card = (name: string) => screen.getByRole("checkbox", { name });

beforeEach(() => {
  state.canWrite = true;
  state.canReadPlans = true;
  state.plans = [plan("gold", "Gold"), plan("silver", "Silver"), plan("old", "Old", { status: "INACTIVE" })];
  state.offered = [];
  state.save = vi.fn().mockResolvedValue({ subscriptionPlans: [] });
  state.isPending = false;
});

describe("AgentPlansPage", () => {
  it("offers the active plans and saves the agent's choice", async () => {
    state.offered = ["gold"];
    renderPage();
    expect(card("Gold")).toHaveAttribute("aria-checked", "true");
    expect(card("Silver")).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByRole("checkbox", { name: "Old" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    fireEvent.click(card("Silver"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(state.save).toHaveBeenCalledWith({
        params: { orgName: "acme", projName: "travel", agentName: "planner" },
        subscriptionPlans: ["gold", "silver"],
      }),
    );
  });

  it("shows the server's reason when a save is refused, and discards the change", async () => {
    state.save = vi.fn().mockRejectedValue(new Error('subscription plan "silver" was not found or is not active'));
    renderPage();
    fireEvent.click(card("Silver"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/was not found or is not active/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(card("Silver")).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByText(/was not found or is not active/)).toBeNull();
  });

  it("blocks a change that keeps a deprecated plan", () => {
    state.plans = [plan("gold", "Gold"), plan("retired", "Retired", { deprecated: true })];
    state.offered = ["retired"];
    renderPage();
    fireEvent.click(card("Gold"));
    expect(screen.getByText(/"Retired" is deprecated/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("is read only without the right to change the agent", () => {
    state.canWrite = false;
    state.offered = ["gold"];
    renderPage();
    expect(card("Gold")).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("checkbox", { name: "Silver" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("points to the plans page when there is no plan to offer", () => {
    state.plans = [];
    renderPage();
    expect(screen.getByText("No active subscription plans")).toBeInTheDocument();
  });
});
