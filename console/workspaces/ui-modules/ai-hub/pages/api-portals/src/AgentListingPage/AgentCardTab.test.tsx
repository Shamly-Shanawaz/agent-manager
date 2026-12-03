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
import { describe, expect, it, vi } from "vitest";
import { AgentCardTab } from "./AgentCardTab";

vi.mock("@agent-management-platform/views", () => ({
  TextInput: ({ label, value, ...rest }: { label?: string; value: string; "aria-label"?: string }) => (
    <input aria-label={label ?? rest["aria-label"]} value={value} readOnly />
  ),
}));
vi.mock("@agent-management-platform/shared-component", () => ({
  CodeBlock: ({ code }: { code: string }) => <pre>{code}</pre>,
  getErrorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));

const card = {
  name: "Trip Planning Agent",
  description: "Plans trips.",
  version: "v1.2.0",
  provider: { organization: "Acme" },
  capabilities: { streaming: true, pushNotifications: true },
  supportedInterfaces: [{ url: "https://gw.example/trip", protocolBinding: "JSONRPC" }],
  skills: [
    { id: "flights", name: "Search flights", description: "Lists flights.", tags: ["travel", 7] },
    { id: "book" },
  ],
};

const base = {
  card,
  source: "draft" as const,
  portalName: "Demo",
  loading: false,
  error: null,
  cardUrl: "https://gw.example/trip/.well-known/agent-card.json",
  cardChanged: false,
  disabled: false,
};

describe("AgentCardTab", () => {
  it("draws the card that is sent: name, version, provider, capabilities, interfaces, skills", () => {
    render(<AgentCardTab {...base} />);
    expect(screen.getByText(/The Agent Card the next Publish sends to Demo\./)).toBeInTheDocument();
    expect(screen.getByLabelText("Card URL")).toHaveValue(base.cardUrl);
    expect(screen.getByText("Trip Planning Agent")).toBeInTheDocument();
    expect(screen.getByText("v1.2.0")).toBeInTheDocument();
    expect(screen.getByText("· by Acme")).toBeInTheDocument();
    expect(screen.getByText("Streaming")).toBeInTheDocument();
    expect(screen.getByText("Push notifications")).toBeInTheDocument();
    expect(screen.getByLabelText("JSONRPC URL")).toHaveValue("https://gw.example/trip");
    expect(screen.getByText("Search flights")).toBeInTheDocument();
    expect(screen.getByText("travel")).toBeInTheDocument();
    // A skill without a name falls back to its id; non-string tags are dropped.
    expect(screen.getByText("book")).toBeInTheDocument();
    expect(screen.queryByText("7")).not.toBeInTheDocument();
    // The JSON view, chosen at the top, shows the same card as it is sent.
    expect(screen.getByRole("button", { name: "Preview" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "JSON" }));
    expect(screen.getByText(/"Trip Planning Agent"/)).toBeInTheDocument();
    expect(screen.queryByText("Search flights")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByText("Search flights")).toBeInTheDocument();
  });

  it("says which card it shows", () => {
    const { rerender } = render(<AgentCardTab {...base} source="publication" />);
    expect(screen.getByText(/The Agent Card Demo has now\./)).toBeInTheDocument();
    rerender(<AgentCardTab {...base} source="gateway" />);
    expect(screen.getByText(/Saving the draft takes it/)).toBeInTheDocument();
  });

  it("offers the current card when the agent's card changed", () => {
    const onTakeCurrent = vi.fn();
    render(<AgentCardTab {...base} cardChanged onTakeCurrent={onTakeCurrent} />);
    fireEvent.click(screen.getByRole("button", { name: "Use the current card" }));
    expect(onTakeCurrent).toHaveBeenCalled();
  });

  it("hides the change notice outside the draft", () => {
    render(<AgentCardTab {...base} source="gateway" cardChanged />);
    expect(screen.queryByText(/has changed since/)).not.toBeInTheDocument();
  });

  it("shows loading, errors, and an empty or odd card", () => {
    const { rerender, container } = render(<AgentCardTab {...base} loading />);
    expect(container.querySelector(".MuiSkeleton-root")).not.toBeNull();
    rerender(<AgentCardTab {...base} error={new Error("nope")} />);
    expect(screen.getByText(/Couldn't load the Agent Card: nope/)).toBeInTheDocument();
    rerender(<AgentCardTab {...base} card={{}} cardUrl="" />);
    expect(screen.getByText(/No Agent Card yet/)).toBeInTheDocument();
    expect(screen.getByLabelText("Card URL")).toHaveValue("Shown once the draft is saved");
    rerender(<AgentCardTab {...base} card={{ skills: "x", capabilities: [] }} />);
    expect(screen.getByText("Unnamed agent")).toBeInTheDocument();
    expect(screen.getByText("The card lists no skills.")).toBeInTheDocument();
  });

  it("says an agent not routed through the gateway is reached at its own URLs", () => {
    render(<AgentCardTab {...base} source="gateway" direct cardUrl="https://agent.example/.well-known/agent-card.json" />);
    expect(screen.getByText(/The Agent Card the agent serves now\./)).toBeInTheDocument();
    expect(screen.getByText(/isn't routed through the gateway/)).toBeInTheDocument();
    expect(screen.queryByText(/never at its own address/)).not.toBeInTheDocument();
  });
});
