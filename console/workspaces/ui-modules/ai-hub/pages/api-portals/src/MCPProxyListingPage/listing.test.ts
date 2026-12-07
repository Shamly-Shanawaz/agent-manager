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

import { describe, expect, it } from "vitest";
import type { MCPProxy, SubscriptionPlan } from "@agent-management-platform/types";
import {
  blockingPlans,
  defaultListingPlans,
  definitionFromProxy,
  listingBanner,
  listingPlanOptions,
  MAX_AGENT_URL,
  planLimit,
  toggleAllPlans,
  sameDetails,
  samePlanIds,
  toggleListingPlan,
  urlProblem,
  serverChanges,
  isNewEntrySet,
  syncDefinition,
  type ListingDetails,
} from "./listing";

describe("urlProblem", () => {
  it("takes empty and absolute http(s) URLs", () => {
    expect(urlProblem("")).toBeUndefined();
    expect(urlProblem("  ")).toBeUndefined();
    expect(urlProblem("https://api.example.com/mcp")).toBeUndefined();
    expect(urlProblem(" http://localhost:8080 ")).toBeUndefined();
  });

  it("refuses others", () => {
    for (const bad of [
      "/mcp",
      "api.example.com",
      "ftp://x.example.com",
      "javascript:alert(1)",
      "https://",
    ]) {
      expect(urlProblem(bad), bad).toBe("Enter an absolute http or https URL");
    }
    expect(
      urlProblem(
        `https://example.com/${"a".repeat(MAX_AGENT_URL)}`,
        MAX_AGENT_URL,
      ),
    ).toBe(`Use at most ${MAX_AGENT_URL} characters`);
  });
});

describe("sameDetails", () => {
  const base: ListingDetails = {
    displayName: "A",
    version: "v1",
    description: "",
    agentVisible: true,
    productionUrl: "",
    sandboxUrl: "",
  };
  it("sees a changed URL, not surrounding spaces", () => {
    expect(sameDetails(base, { ...base, sandboxUrl: " " })).toBe(true);
    expect(
      sameDetails(base, { ...base, productionUrl: "https://x.example.com" }),
    ).toBe(false);
    expect(
      sameDetails(base, { ...base, sandboxUrl: "https://x.example.com" }),
    ).toBe(false);
  });
});

const plan = (
  id: string,
  over: Partial<SubscriptionPlan> = {},
): SubscriptionPlan => ({
  id,
  displayName: id.toUpperCase(),
  conditions: [],
  status: "ACTIVE",
  deprecated: false,
  ...over,
});

describe("listing plans", () => {
  const orgPlans = [
    plan("gold"),
    plan("silver", { status: "INACTIVE" }),
    plan("bronze", { deprecated: true }),
    plan("other"),
  ];

  it("starts a new listing with the server's usable plans", () => {
    expect(
      defaultListingPlans(orgPlans, ["gold", "silver", "bronze", "gone"]),
    ).toEqual(["gold"]);
  });

  it("shows the server's plans, then the listing's others, with why one can't be offered", () => {
    const options = listingPlanOptions(
      orgPlans,
      ["gold", "silver"],
      ["bronze", "other", "gone"],
      [{ id: "gone", displayName: "Gone plan" }],
    );
    expect(
      options.map((o) => [o.id, o.displayName, o.usable, o.problem]),
    ).toEqual([
      ["gold", "GOLD", true, undefined],
      ["silver", "SILVER", false, "Inactive"],
      ["bronze", "BRONZE", false, "Deprecated"],
      ["other", "OTHER", false, "Not offered"],
      ["gone", "Gone plan", false, "Deleted"],
    ]);
    expect(blockingPlans(options, ["gold", "other"]).map((o) => o.id)).toEqual([
      "other",
    ]);
    expect(blockingPlans(options, ["gold"])).toEqual([]);
  });

  it("compares and toggles", () => {
    expect(samePlanIds(["a", "b"], ["b", "a"])).toBe(true);
    expect(samePlanIds(["a"], ["a", "b"])).toBe(false);
    expect(toggleListingPlan(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleListingPlan(["a", "b"], "a")).toEqual(["b"]);
  });
});

describe("API Control Plane parity helpers", () => {
  const rel = (iso: string) => `at ${iso}`;
  it("words the version banner as the API Control Plane", () => {
    const base = { deprecated: false, isDirty: false };
    expect(listingBanner("draft", base, rel)).toBeUndefined();
    expect(listingBanner("draft", { ...base, isDirty: true }, rel)).toEqual({ text: "", unsaved: true });
    expect(listingBanner("draft", { ...base, draftUpdatedAt: "t1" }, rel)).toEqual({
      text: "Edited at t1",
      unsaved: false,
    });
    expect(listingBanner("draft", { ...base, draftUpdatedAt: "t1", isDirty: true }, rel)).toEqual({
      text: "Edited at t1 ·",
      unsaved: true,
    });
    expect(listingBanner("published", { ...base, publishedAt: "t2" }, rel)?.text).toBe("Updated at t2");
    expect(
      listingBanner("published", { ...base, publishedAt: "t2", deprecated: true }, rel)?.text,
    ).toBe("Deprecated at t2");
  });

  it("shows a plan's first limit, or no cap", () => {
    const withConditions = (conditions: SubscriptionPlan["conditions"]) =>
      ({ id: "p", displayName: "P", status: "ACTIVE", deprecated: false, conditions }) as SubscriptionPlan;
    expect(planLimit(withConditions([]))).toEqual({ unlimited: true, unit: "no request cap" });
    expect(
      planLimit(withConditions([{ type: "request-count", params: { limits: [{ count: 100, timeUnit: "MINUTE" }] } }])),
    ).toEqual({ unlimited: false, count: 100, unit: "requests / minute" });
    expect(
      planLimit(
        withConditions([
          { type: "custom", params: {} },
          { type: "tool-call-count", params: { limits: [{ count: 5, timeAmount: 2, timeUnit: "HOUR" }] } },
        ]),
      ),
    ).toEqual({ unlimited: false, count: 5, unit: "tool calls / 2 hours" });
  });

  it("selects every usable plan, or clears them all", () => {
    const options = [
      { id: "a", displayName: "A", usable: true },
      { id: "b", displayName: "B", usable: true },
      { id: "x", displayName: "X", usable: false },
    ];
    expect(toggleAllPlans(options, ["x"])).toEqual(["x", "a", "b"]);
    expect(toggleAllPlans(options, ["a", "b"])).toEqual([]);
  });
});

describe("definitionFromProxy", () => {
  const tools = [{ name: "read_wiki" }, { name: "ask" }];
  it("takes the deployed endpoint's capabilities", () => {
    const proxy = {
      endpoints: [
        { capabilities: { tools: [{ name: "other" }] }, environments: [] },
        { capabilities: { tools }, environments: [{ deploymentStatus: "Deployed", gatewayId: "gw" }] },
      ],
    } as unknown as MCPProxy;
    expect(definitionFromProxy(proxy).tools).toEqual(tools);
  });
  it("takes the stored capabilities while the server is not deployed", () => {
    const proxy = {
      endpoints: [
        { capabilities: { tools: [] }, environments: [] },
        { capabilities: { tools }, environments: [{ deploymentStatus: "NotDeployed" }] },
      ],
    } as unknown as MCPProxy;
    expect(definitionFromProxy(proxy)).toEqual({ tools, resources: [], prompts: [] });
  });
});

describe("syncing a listing with its MCP server", () => {
  const def = (...tools: Record<string, unknown>[]) => ({ tools, resources: [], prompts: [] });
  const ask = { name: "ask", description: "Ask" };
  const read = { name: "read_wiki", description: "Read" };
  const askV2 = { description: "Ask anything", name: "ask" };
  const search = { name: "search" };

  it("finds new, changed and removed entries against what was synced", () => {
    // Synced with ask + read_wiki; read_wiki left out on purpose; now ask changed,
    // read_wiki is gone and search is new.
    expect(serverChanges(def(ask), def(ask, read), def(askV2, search))).toEqual([
      { kind: "tools", name: "ask", change: "changed" },
      { kind: "tools", name: "search", change: "new" },
      { kind: "tools", name: "read_wiki", change: "removed" },
    ]);
  });

  it("sees no change when only the user left entries out, or keys are in another order", () => {
    const sorted = { description: "Read", name: "read_wiki" };
    expect(serverChanges(def(ask), def(ask, read), def(ask, sorted))).toEqual([]);
  });

  it("takes the server's changes, keeps what was left out out, and ticks new entries", () => {
    expect(syncDefinition(def(ask), def(ask, read), def(askV2, read, search))).toEqual(
      def(askV2, search),
    );
  });

  it("tells an entirely different set from a few changes", () => {
    expect(isNewEntrySet(def(ask, read), def(search))).toBe(true);
    expect(isNewEntrySet(def(ask, read), def(ask, search))).toBe(false);
    expect(isNewEntrySet(def(), def(search)), "nothing synced yet").toBe(false);
    expect(isNewEntrySet(def(ask), def()), "the server offers nothing").toBe(false);
  });
});
