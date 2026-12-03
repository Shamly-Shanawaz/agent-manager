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

import { afterEach, describe, expect, it, vi } from "vitest";
import type * as Utils from "../../shared/utils";

const http = vi.hoisted(() => ({
  httpGET: vi.fn(),
  httpPOST: vi.fn(),
  httpPUT: vi.fn(),
  httpDELETE: vi.fn(),
  httpPUTRaw: vi.fn(),
}));
vi.mock("../../shared/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof Utils>()),
  ...http,
}));

import { PORTAL_BASE } from "../../shared/utils";
import {
  deleteAgentDraftContent,
  deprecateAgent,
  getAgentListingCard,
  getAgentListingThumbnail,
  getAgentPublication,
  getAgentPublicationDraft,
  listAgentPublications,
  publishAgent,
  saveAgentDraftLandingPage,
  saveAgentPublicationDraft,
  unpublishAgent,
} from "./api-portals";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const httpError = (status: number) =>
  Object.assign(new Error(`HTTP error! status: ${status}`), { status });
const params = { orgName: "acme", portalHandle: "partners", projectName: "finance", agentName: "triage" };
// The organization comes from the token; the project is a query parameter, as on the AI Gateway.
const base = `${PORTAL_BASE}/api-portals/partners/agents/triage`;
const q = "?project=finance";
// GET, POST, PUT and DELETE take the project as searchParams; httpPUTRaw in the URL.
const opts = { token: undefined, searchParams: { project: "finance" } };

afterEach(() => vi.resetAllMocks());

describe("agent listings", () => {
  it("lists the agent's listings by project", async () => {
    http.httpGET.mockResolvedValue(json({ count: 0, list: [] }));
    await listAgentPublications(params);
    expect(http.httpGET).toHaveBeenCalledWith(`${PORTAL_BASE}/agents/triage/publications`, opts);
  });

  it("reads the draft, and null when there is none", async () => {
    http.httpGET.mockResolvedValueOnce(json({ displayName: "Triage" }));
    await expect(getAgentPublicationDraft(params)).resolves.toEqual({ displayName: "Triage" });
    expect(http.httpGET).toHaveBeenCalledWith(`${base}/draft`, opts);
    http.httpGET.mockRejectedValueOnce(httpError(404));
    await expect(getAgentPublicationDraft(params)).resolves.toBeNull();
    http.httpGET.mockRejectedValueOnce(httpError(500));
    await expect(getAgentPublicationDraft(params)).rejects.toMatchObject({ status: 500 });
  });

  it("returns null for the live listing of an agent not published there", async () => {
    http.httpGET.mockRejectedValue(httpError(404));
    await expect(getAgentPublication(params)).resolves.toBeNull();
    expect(http.httpGET).toHaveBeenCalledWith(`${base}/publication`, opts);
  });

  it("saves the draft with refreshCard and throws a refusal", async () => {
    const body = { displayName: "Triage", version: "v1", refreshCard: true };
    http.httpPUT.mockResolvedValueOnce(json({ displayName: "Triage" }));
    await saveAgentPublicationDraft(params, body);
    expect(http.httpPUT).toHaveBeenCalledWith(`${base}/draft`, body, opts);
    http.httpPUT.mockResolvedValueOnce(json({ code: "AGENT_NOT_EXPOSED" }, 409));
    await expect(saveAgentPublicationDraft(params, body)).rejects.toEqual({ code: "AGENT_NOT_EXPOSED" });
  });

  it("publishes, deprecates and unpublishes", async () => {
    http.httpPOST.mockImplementation(async () => json({ status: "PUBLISHED" }));
    await publishAgent(params);
    await deprecateAgent(params);
    await unpublishAgent(params);
    expect(http.httpPOST.mock.calls.every((c) => c[2].searchParams.project === "finance")).toBe(true);
    expect(http.httpPOST.mock.calls.map((c) => c[0])).toEqual([
      `${base}/publish`,
      `${base}/deprecate`,
      `${base}/unpublish`,
    ]);
  });

  it("throws when the portal does not take agents", async () => {
    http.httpPOST.mockResolvedValue(json({ code: "PORTAL_AGENTS_NOT_ENABLED" }, 409));
    await expect(publishAgent(params)).rejects.toEqual({ code: "PORTAL_AGENTS_NOT_ENABLED" });
  });

  it("reads the Agent Card of the draft or the publication", async () => {
    http.httpGET.mockResolvedValue(json({ name: "Triage" }));
    await expect(getAgentListingCard(params, "publication")).resolves.toEqual({ name: "Triage" });
    expect(http.httpGET).toHaveBeenCalledWith(`${base}/publication/agent-card`, opts);
  });

  it("reads and changes the listing's content", async () => {
    http.httpGET.mockRejectedValueOnce(httpError(404));
    await expect(getAgentListingThumbnail(params, "draft")).resolves.toBeNull();
    await saveAgentDraftLandingPage(params, "# Triage");
    expect(http.httpPUTRaw).toHaveBeenCalledWith(`${base}/draft/landing-page${q}`, "# Triage", {
      token: undefined,
      contentType: "text/markdown; charset=utf-8",
    });
    await deleteAgentDraftContent(params, "thumbnail");
    expect(http.httpDELETE).toHaveBeenCalledWith(`${base}/draft/thumbnail`, opts);
  });

  it("encodes the agent name and passes the project raw (URLSearchParams encodes it)", async () => {
    http.httpGET.mockResolvedValue(json({ count: 0, list: [] }));
    await listAgentPublications({ orgName: "acme", projectName: "a b", agentName: "x/y" });
    expect(http.httpGET).toHaveBeenCalledWith(`${PORTAL_BASE}/agents/x%2Fy/publications`, {
      token: undefined,
      searchParams: { project: "a b" },
    });
  });

  it("never writes a query into a URL the GET helper adds its own ? to", async () => {
    http.httpGET.mockImplementation(async () => json({}));
    await getAgentPublicationDraft(params);
    await getAgentListingCard(params, "draft");
    for (const [url] of http.httpGET.mock.calls) expect(url).not.toContain("?");
  });
});
