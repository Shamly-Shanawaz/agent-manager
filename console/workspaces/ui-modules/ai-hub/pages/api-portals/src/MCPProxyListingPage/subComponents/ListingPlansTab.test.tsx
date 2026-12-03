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

import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { ListingPlanOption } from "../listing";
import { ListingPlansTab } from "./ListingPlansTab";

vi.mock("@agent-management-platform/views", () => ({
  StateNotice: ({
    title,
    description,
    actions,
  }: {
    title: string;
    description: string;
    actions?: React.ReactNode;
  }) => (
    <div>
      <p>{title}</p>
      <p>{description}</p>
      {actions}
    </div>
  ),
}));

const options: ListingPlanOption[] = [
  { id: "gold", displayName: "Gold", usable: true },
  { id: "silver", displayName: "Silver", usable: true },
  { id: "old", displayName: "Old", usable: false, problem: "Deprecated" },
];

const renderTab = (
  props: Partial<React.ComponentProps<typeof ListingPlansTab>>,
) =>
  render(
    <MemoryRouter>
      <ListingPlansTab options={options} selected={[]} {...props} />
    </MemoryRouter>,
  );

describe("ListingPlansTab", () => {
  it("ticks and unticks plans", () => {
    const onChange = vi.fn();
    renderTab({ selected: ["gold"], onChange });
    expect(screen.getByRole("checkbox", { name: "Gold" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Silver" }));
    expect(onChange).toHaveBeenLastCalledWith(["gold", "silver"]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Gold" }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("won't tick a plan that can't be offered, and asks to untick one that is", () => {
    const onChange = vi.fn();
    const { unmount } = renderTab({ selected: [], onChange });
    fireEvent.click(screen.getByRole("checkbox", { name: "Old" }));
    expect(onChange).not.toHaveBeenCalled();
    unmount();
    renderTab({ selected: ["old"], onChange });
    expect(
      screen.getByText(/Untick Old before publishing/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Old" }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("counts the picked plans, selects or clears every usable one, and shows each plan's limit", () => {
    const onChange = vi.fn();
    const withLimits: ListingPlanOption[] = [
      { ...options[0], limit: { unlimited: false, count: 1000, unit: "requests / minute" } },
      { ...options[1], limit: { unlimited: true, unit: "no request cap" } },
      options[2],
    ];
    const { unmount } = renderTab({ options: withLimits, selected: ["gold"], onChange });
    expect(screen.getByText(/of 2 plans selected/)).toBeInTheDocument();
    expect(screen.getByText("requests / minute")).toBeInTheDocument();
    expect(screen.getByText("Unlimited")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(onChange).toHaveBeenLastCalledWith(["gold", "silver"]);
    unmount();
    renderTab({ options: withLimits, selected: ["gold", "silver"], onChange });
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("points to the server's plans when it offers none", () => {
    renderTab({
      options: [],
      onChange: vi.fn(),
      serverPlansHref: "/mcp/x?tab=subscription-plans",
    });
    expect(
      screen.getByText("This MCP server offers no subscription plans"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Go to the server's plans" }),
    ).toHaveAttribute("href", "/mcp/x?tab=subscription-plans");
  });

  it("names the agent, not a server, on an agent's listing", () => {
    renderTab({
      options: [],
      onChange: vi.fn(),
      serverPlansHref: "/agents/planner/plans",
      itemNoun: "agent",
    });
    expect(screen.getByText("This agent offers no subscription plans")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to the agent's plans" })).toHaveAttribute(
      "href",
      "/agents/planner/plans",
    );
  });

  it("shows only the listing's plans when read only", () => {
    renderTab({ selected: ["silver"] });
    expect(
      screen.queryByRole("checkbox", { name: "Gold" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Silver" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(screen.getByText(/plan published/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Select all" })).not.toBeInTheDocument();
    renderTab({ selected: [] });
    expect(screen.getByText("This listing has no subscription plans")).toBeInTheDocument();
  });
});
