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

import type { AgentPublicationDraftRequest } from "@agent-management-platform/types";
import { MAX_DESCRIPTION, MAX_DISPLAY_NAME, MAX_VERSION } from "../MCPProxyListingPage/listing";

type Json = Record<string, unknown>;

const asString = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;

/** The version a listing gets when the agent's card names none. */
/**
 * The A2A endpoint an Agent Card lists first: its first supported interface
 * (A2A 1.0), else its url (A2A 0.x); undefined when it lists none. An agent not
 * routed through the gateway is listed at this URL, as the backend does.
 */
export function cardEndpoint(card: Json | undefined): string | undefined {
  const interfaces = Array.isArray(card?.supportedInterfaces) ? card.supportedInterfaces : [];
  for (const iface of interfaces) {
    const url = typeof iface === "object" && iface !== null ? asString((iface as Json).url) : undefined;
    if (url?.trim()) return url.trim();
  }
  return asString(card?.url)?.trim() || undefined;
}

export const DEFAULT_AGENT_VERSION = "v1";

/**
 * A first draft's details from the agent's card (untrusted JSON, read
 * defensively): its name, version and description, cut to the listing's limits.
 */
export function draftFromAgentCard(
  card: Json | undefined,
  fallbackName: string,
): Pick<AgentPublicationDraftRequest, "displayName" | "version" | "description"> {
  const name = asString(card?.name) ?? fallbackName;
  const version = asString(card?.version) ?? DEFAULT_AGENT_VERSION;
  const description = asString(card?.description);
  return {
    displayName: name.slice(0, MAX_DISPLAY_NAME),
    version: version.slice(0, MAX_VERSION),
    description: description?.slice(0, MAX_DESCRIPTION),
  };
}

/** Text on one line, for a heading or list item. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Angle brackets as entities: shown as written, never read as HTML (which is stripped). */
function noTags(text: string): string {
  return text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** A name shown as it is: Markdown's emphasis, code and link characters escaped. */
function literal(text: string): string {
  return noTags(oneLine(text).replace(/[\\`*_[\]#|]/g, (c) => `\\${c}`));
}

/**
 * A starter landing page from what the listing shows: its name, description,
 * the gateway URL A2A clients call, and the skills the Agent Card lists.
 */
export function agentLandingPageFromDetails(
  details: { displayName: string; description: string },
  skills: { name: string; description?: string }[],
  endpoint?: string,
): string {
  const sections: string[] = [`# ${literal(details.displayName) || "Agent"}`];
  const description = noTags(details.description.trim());
  if (description) sections.push(description);
  if (endpoint) {
    sections.push(
      `## Connect\n\nCall this agent over A2A at its URL. Its Agent Card is at \`${endpoint.replace(/`/g, "")}/.well-known/agent-card.json\`.\n\n\`\`\`\n${endpoint}\n\`\`\``,
    );
  }
  if (skills.length > 0) {
    const items = skills.map((skill) => {
      const name = literal(skill.name);
      const text = noTags(oneLine(skill.description ?? ""));
      return text ? `- **${name}**: ${text}` : `- **${name}**`;
    });
    sections.push(`## Skills\n\n${items.join("\n")}`);
  }
  return `${sections.join("\n\n")}\n`;
}
