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
  createAPIPortal,
  deleteMCPProxyDraftContent,
  documentFromPortalCreate,
  documentFromPortalUpdate,
  listAPIPortals,
  listMCPProxyPublications,
  portalFromDocument,
  portalListFromDocuments,
  deprecateMCPProxy,
  getMCPProxyListingLandingPage,
  getMCPProxyListingThumbnail,
  saveMCPProxyDraftLandingPage,
  saveMCPProxyDraftThumbnail,
  getMCPProxyPublication,
  getMCPProxyPublicationDraft,
  replaceMCPProxyPublicationDraftDefinition,
  getMCPProxyListingSyncedDefinition,
  replaceMCPProxyPublicationDraftSyncedDefinition,
} from "./api-portals";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
// What httpGET throws for a non-OK status: an Error carrying the status, no body.
const httpError = (status: number) =>
  Object.assign(new Error(`HTTP error! status: ${status}`), { status });
const params = { orgName: "acme", portalHandle: "partners", proxyId: "deepwiki" };
// The organization comes from the token, so it is not in the path.
const base = `${PORTAL_BASE}/api-portals/partners/mcp-proxies/deepwiki`;

afterEach(() => vi.resetAllMocks());

describe("getMCPProxyPublicationDraft", () => {
  it("reads the draft", async () => {
    http.httpGET.mockResolvedValue(json({ displayName: "DeepWiki" }));
    await expect(getMCPProxyPublicationDraft(params)).resolves.toEqual({ displayName: "DeepWiki" });
    expect(http.httpGET).toHaveBeenCalledWith(`${base}/draft`, { token: undefined });
  });

  it("returns null when there is no draft", async () => {
    http.httpGET.mockRejectedValue(httpError(404));
    await expect(getMCPProxyPublicationDraft(params)).resolves.toBeNull();
  });

  it("throws any other failure", async () => {
    http.httpGET.mockRejectedValue(httpError(500));
    await expect(getMCPProxyPublicationDraft(params)).rejects.toMatchObject({ status: 500 });
  });
});

describe("getMCPProxyPublication", () => {
  it("returns null when it isn't published", async () => {
    http.httpGET.mockRejectedValue(httpError(404));
    await expect(getMCPProxyPublication(params)).resolves.toBeNull();
    expect(http.httpGET).toHaveBeenCalledWith(`${base}/publication`, { token: undefined });
  });
});

describe("synced definitions", () => {
  it("reads the draft's or the live listing's", async () => {
    http.httpGET.mockImplementation(async () => json({ tools: [{ name: "ask" }] }));
    await expect(getMCPProxyListingSyncedDefinition(params, "draft")).resolves.toEqual({
      tools: [{ name: "ask" }],
    });
    expect(http.httpGET).toHaveBeenCalledWith(`${base}/draft/synced-definition`, {
      token: undefined,
    });
    await getMCPProxyListingSyncedDefinition(params, "publication");
    expect(http.httpGET).toHaveBeenCalledWith(`${base}/publication/synced-definition`, {
      token: undefined,
    });
  });

  it("records the draft's", async () => {
    http.httpPUT.mockResolvedValue(new Response(null, { status: 204 }));
    const body = { tools: [], resources: [], prompts: [] };
    await replaceMCPProxyPublicationDraftSyncedDefinition(params, body);
    expect(http.httpPUT).toHaveBeenCalledWith(`${base}/draft/synced-definition`, body, {
      token: undefined,
    });
  });
});

describe("replaceMCPProxyPublicationDraftDefinition", () => {
  it("sends the definition and throws a refusal", async () => {
    // httpPUT throws the service's message, with its status and body.
    http.httpPUT.mockRejectedValue(
      Object.assign(httpError(400), { body: { code: "DEFINITION_INVALID" } }),
    );
    const body = { tools: [] };
    await expect(replaceMCPProxyPublicationDraftDefinition(params, body)).rejects.toMatchObject({
      status: 400,
      body: { code: "DEFINITION_INVALID" },
    });
    expect(http.httpPUT).toHaveBeenCalledWith(`${base}/draft/definition`, body, {
      token: undefined,
    });
  });
});

describe("deprecateMCPProxy", () => {
  it("posts to deprecate and returns the listing", async () => {
    http.httpPOST.mockResolvedValue(json({ status: "DEPRECATED" }));
    await expect(deprecateMCPProxy(params)).resolves.toEqual({ status: "DEPRECATED" });
    expect(http.httpPOST).toHaveBeenCalledWith(`${base}/deprecate`, {}, { token: undefined });
  });
});

describe("listing content", () => {
  it("reads a thumbnail as a Blob, and null when there is none", async () => {
    http.httpGET.mockResolvedValueOnce(
      new Response("png", { headers: { "Content-Type": "image/png" } }),
    );
    const blob = await getMCPProxyListingThumbnail(params, "publication");
    expect(blob?.type).toBe("image/png");
    expect(http.httpGET).toHaveBeenCalledWith(`${base}/publication/thumbnail`, { token: undefined });

    http.httpGET.mockRejectedValueOnce(httpError(404));
    await expect(getMCPProxyListingThumbnail(params, "draft")).resolves.toBeNull();
  });

  it("reads a landing page as text", async () => {
    http.httpGET.mockResolvedValue(new Response("# Hi"));
    await expect(getMCPProxyListingLandingPage(params, "draft")).resolves.toBe("# Hi");
    expect(http.httpGET).toHaveBeenCalledWith(`${base}/draft/landing-page`, { token: undefined });
  });

  it("uploads a thumbnail as the multipart part file", async () => {
    http.httpPUTRaw.mockResolvedValue(new Response(null, { status: 204 }));
    await saveMCPProxyDraftThumbnail(params, new Blob(["png"], { type: "image/png" }), "icon.png");
    const [path, body, opts] = http.httpPUTRaw.mock.calls[0];
    expect(path).toBe(`${base}/draft/thumbnail`);
    expect(body).toBeInstanceOf(FormData);
    expect(((body as FormData).get("file") as File).name).toBe("icon.png");
    expect(opts).toEqual({ token: undefined });
  });

  it("sends the landing page as Markdown", async () => {
    http.httpPUTRaw.mockResolvedValue(new Response(null, { status: 204 }));
    await saveMCPProxyDraftLandingPage(params, "# Hi");
    expect(http.httpPUTRaw).toHaveBeenCalledWith(`${base}/draft/landing-page`, "# Hi", {
      token: undefined,
      contentType: "text/markdown; charset=utf-8",
    });
  });

  it("removes content", async () => {
    http.httpDELETE.mockResolvedValue(new Response(null, { status: 204 }));
    await deleteMCPProxyDraftContent(params, "thumbnail");
    expect(http.httpDELETE).toHaveBeenCalledWith(`${base}/draft/thumbnail`, { token: undefined });
  });
});

describe("API portal documents", () => {
  const doc = {
    apiVersion: "ai-control-plane.choreolabs.com/v1" as const,
    kind: "ApiPortal" as const,
    metadata: {
      name: "partners",
      uid: "6f1c",
      creationTimestamp: "2026-11-26T10:00:00Z",
    },
    spec: {
      displayName: "Partners",
      description: "For partners",
      url: "https://p.internal",
      publicUrl: "https://p.example.com/api-portal/default",
    },
    status: { state: "active" as const, createdBy: "admin", updateTimestamp: "2026-11-26T11:00:00Z" },
  };

  it("reads a document as the flat portal", () => {
    expect(portalFromDocument(doc)).toEqual({
      id: "6f1c",
      handle: "partners",
      name: "Partners",
      description: "For partners",
      url: "https://p.internal",
      publicUrl: "https://p.example.com/api-portal/default",
      status: "active",
      createdBy: "admin",
      createdAt: "2026-11-26T10:00:00Z",
      updatedAt: "2026-11-26T11:00:00Z",
    });
    expect(portalListFromDocuments({ count: 1, list: [doc] })).toMatchObject({
      count: 1,
      portals: [{ handle: "partners" }],
    });
  });

  it("registers with metadata.name as the handle", () => {
    expect(
      documentFromPortalCreate({
        name: "Partners",
        handle: "partners",
        url: "https://p.internal",
        sharedKey: "ab",
      }),
    ).toEqual({
      apiVersion: "ai-control-plane.choreolabs.com/v1",
      kind: "ApiPortal",
      metadata: { name: "partners" },
      spec: { displayName: "Partners", url: "https://p.internal", sharedKey: "ab" },
    });
  });

  it("sends only the changed fields on update", () => {
    expect(documentFromPortalUpdate("partners", { sharedKey: "cd" })).toEqual({
      apiVersion: "ai-control-plane.choreolabs.com/v1",
      kind: "ApiPortal",
      metadata: { name: "partners" },
      spec: { sharedKey: "cd" },
    });
    expect(documentFromPortalUpdate("partners", { name: "New" }).spec).toEqual({
      displayName: "New",
    });
  });

  it("calls the routes without the organization in the path", async () => {
    // A Response body is read once, so each call gets its own.
    http.httpGET.mockImplementation(async () => json({ count: 0, list: [] }));
    await listAPIPortals({ orgName: "acme" });
    expect(http.httpGET).toHaveBeenCalledWith(`${PORTAL_BASE}/api-portals`, {
      searchParams: { limit: "100" },
      token: undefined,
    });

    http.httpPOST.mockResolvedValue(json(doc, 201));
    await createAPIPortal({ orgName: "acme" }, doc);
    expect(http.httpPOST).toHaveBeenCalledWith(`${PORTAL_BASE}/api-portals`, doc, {
      token: undefined,
    });

    await listMCPProxyPublications({ orgName: "acme", proxyId: "deepwiki" });
    expect(http.httpGET).toHaveBeenLastCalledWith(
      `${PORTAL_BASE}/mcp-proxies/deepwiki/publications`,
      { token: undefined },
    );
  });
});
