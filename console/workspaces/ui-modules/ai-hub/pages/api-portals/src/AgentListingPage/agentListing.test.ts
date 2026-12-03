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
import { cardEndpoint } from "./agentListing";

describe("cardEndpoint", () => {
  it("takes the first interface an A2A 1.0 card lists", () => {
    expect(
      cardEndpoint({ supportedInterfaces: [{ url: " " }, { url: "https://agent.example/a2a" }, { url: "https://b" }] }),
    ).toBe("https://agent.example/a2a");
  });
  it("falls back to an A2A 0.x card's url", () => {
    expect(cardEndpoint({ url: "https://agent.example/v0" })).toBe("https://agent.example/v0");
  });
  it("is undefined when the card lists none", () => {
    expect(cardEndpoint({ name: "x" })).toBeUndefined();
    expect(cardEndpoint(undefined)).toBeUndefined();
  });
});
