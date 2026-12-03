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

import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AgentCardNote, CardUrlRemovedHint, NoCardUrlNotice } from "./PublishNotes";

const inRouter = (ui: React.ReactElement) =>
  render(<MemoryRouter>{ui}</MemoryRouter>);

describe("AgentCardNote", () => {
  it("names a failed fetch with its error", () => {
    inRouter(
      <AgentCardNote
        cardState={{ status: "failed", lastError: "404 Not Found" }}
        loaded
        a2aSettingsTo="/a2a"
      />,
    );
    expect(
      screen.getByText("The Agent Card couldn't be fetched"),
    ).toBeInTheDocument();
    expect(screen.getByText(/404 Not Found/)).toBeInTheDocument();
  });
  it("asks to wait while the card is pending, with no button", () => {
    inRouter(
      <AgentCardNote
        cardState={{ status: "pending" }}
        loaded
        a2aSettingsTo="/a2a"
      />,
    );
    expect(screen.getByText(/Wait a few minutes and try again/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
  it("says nothing once the card is there, or before the query answers", () => {
    const { container } = inRouter(
      <>
        <AgentCardNote
          cardState={{ status: "fetched", card: { name: "x" } }}
          loaded
          a2aSettingsTo="/a2a"
        />
        <AgentCardNote cardState={null} loaded={false} a2aSettingsTo="/a2a" />
      </>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("no card URL", () => {
  it("blocks with one action when nothing is published", () => {
    inRouter(<NoCardUrlNotice a2aSettingsTo="/a2a" />);
    expect(screen.getByText("Register the agent's card URL first")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to A2A settings" })).toHaveAttribute("href", "/a2a");
  });
  it("says published listings can only be unpublished or deprecated, with the fix in the banner", () => {
    inRouter(<CardUrlRemovedHint a2aSettingsTo="/a2a" />);
    expect(screen.getByText("The agent's card URL was removed")).toBeInTheDocument();
    expect(screen.getByText(/only be unpublished or deprecated/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to A2A settings" })).toHaveAttribute("href", "/a2a");
  });
});
