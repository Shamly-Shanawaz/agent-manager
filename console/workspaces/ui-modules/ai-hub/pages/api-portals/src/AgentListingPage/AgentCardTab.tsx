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

import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  Skeleton,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@wso2/oxygen-ui";
import { RefreshCw } from "@wso2/oxygen-ui-icons-react";
import { CodeBlock, getErrorMessage } from "@agent-management-platform/shared-component";
import { TextInput } from "@agent-management-platform/views";

type Json = Record<string, unknown>;

// Card content is written by whoever runs the agent: read it as untyped JSON
// and show it as text only (no HTML, no links).
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const asString = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);
const objectsIn = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObject) : []);
const stringsIn = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : [];

/** Which card the tab shows, and so what it says about it. */
export type AgentCardSource =
  /** The draft's saved card: the next Publish sends it. */
  | "draft"
  /**
   * The agent's card now (the gateway's, or its own when not routed): the next save takes it,
   * then Publish sends it.
   */
  | "gateway"
  /** The live listing's card: what the portal has now. */
  | "publication";

interface AgentCardTabProps {
  /** The whole card, as it is (or will be) sent to the portal. */
  card: Json | undefined;
  source: AgentCardSource;
  portalName: string;
  loading: boolean;
  error: unknown;
  /** Where A2A clients read the card (the gateway's, or the agent's own); the listing links it. */
  cardUrl: string;
  /** The agent isn't routed through the gateway: its card and URLs are its own. */
  direct?: boolean;
  /** The gateway serves a different card than the draft holds. */
  cardChanged: boolean;
  onTakeCurrent?: () => void;
  disabled: boolean;
}

const LEAD: Record<AgentCardSource, (portal: string, direct: boolean) => string> = {
  draft: (portal) => `The Agent Card the next Publish sends to ${portal}.`,
  gateway: (portal, direct) =>
    `The Agent Card the ${direct ? "agent" : "gateway"} serves now. Saving the draft takes it, and Publish sends it to ${portal}.`,
  publication: (portal) => `The Agent Card ${portal} has now.`,
};

/**
 * The Agent Card a listing sends to the portal, read-only and exactly as it is
 * sent: the portal shows the agent's name, skills and interfaces from it. Its
 * URLs are the gateway's when the agent is routed through the gateway, else
 * the agent's own; the card itself is changed on the agent.
 */
export function AgentCardTab({
  card,
  source,
  portalName,
  loading,
  error,
  cardUrl,
  direct = false,
  cardChanged,
  onTakeCurrent,
  disabled,
}: AgentCardTabProps) {
  const [view, setView] = useState<"card" | "json">("card");
  const name = asString(card?.name);
  const description = asString(card?.description);
  const version = asString(card?.version)?.replace(/^v/i, "");
  const provider = isObject(card?.provider) ? asString(card.provider.organization) : undefined;
  const interfaces = objectsIn(card?.supportedInterfaces);
  const skills = objectsIn(card?.skills);
  const capabilities = isObject(card?.capabilities) ? card.capabilities : {};
  const capabilityChips = [
    capabilities.streaming === true && "Streaming",
    capabilities.pushNotifications === true && "Push notifications",
  ].filter((c): c is string => !!c);

  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        {LEAD[source](portalName, direct)}{" "}
        {direct
          ? "The agent isn't routed through the gateway, so developers and A2A clients reach it at its own URLs below. Change the card on the agent itself."
          : "Developers and A2A clients reach the agent through the gateway's URLs below, never at its own address. Change the card on the agent itself."}
      </Typography>
      {cardChanged && source === "draft" && (
        <Alert
          severity="info"
          action={
            onTakeCurrent ? (
              <Button
                size="small"
                startIcon={<RefreshCw size={14} />}
                disabled={disabled}
                onClick={onTakeCurrent}
              >
                Use the current card
              </Button>
            ) : undefined
          }
        >
          The agent&apos;s card has changed since this listing was saved.
        </Alert>
      )}
      <TextInput
        label="Card URL"
        value={cardUrl || "Shown once the draft is saved"}
        copyable={!!cardUrl}
        copyTooltipText="Copy URL"
        size="small"
        slotProps={{ input: { readOnly: true, sx: { fontFamily: "monospace" } } }}
      />
      <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
        <ToggleButtonGroup
          size="small"
          exclusive
          color="primary"
          value={view}
          aria-label="Show the Agent Card as"
          onChange={(_e, next: "card" | "json" | null) => {
            if (next) setView(next);
          }}
        >
          <ToggleButton value="card" sx={{ textTransform: "none" }}>
            Preview
          </ToggleButton>
          <ToggleButton value="json" sx={{ textTransform: "none" }}>
            JSON
          </ToggleButton>
        </ToggleButtonGroup>
      </Box>
      {loading ? (
        <Skeleton variant="rounded" height={200} />
      ) : error ? (
        <Alert severity="error">Couldn&apos;t load the Agent Card: {getErrorMessage(error)}</Alert>
      ) : !card || Object.keys(card).length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          No Agent Card yet. It is taken from the {direct ? "agent" : "gateway"} when the draft is saved.
        </Typography>
      ) : view === "json" ? (
        <CodeBlock
          code={JSON.stringify(card, null, 2)}
          language="json"
          fieldId="listing-agent-card-json"
          analyticsId="listing-agent-card-json"
        />
      ) : (
        <Card variant="outlined">
          <Stack spacing={3} sx={{ p: 3 }}>
            <Box>
              <Stack direction="row" spacing={1} alignItems="baseline" useFlexGap flexWrap="wrap">
                <Typography variant="h6" sx={{ wordBreak: "break-word" }}>
                  {name || "Unnamed agent"}
                </Typography>
                {version && (
                  <Typography variant="caption" color="text.secondary">
                    v{version}
                  </Typography>
                )}
                {provider && (
                  <Typography variant="caption" color="text.secondary">
                    · by {provider}
                  </Typography>
                )}
              </Stack>
              {description && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                  {description}
                </Typography>
              )}
              {capabilityChips.length > 0 && (
                <Stack direction="row" spacing={0.75} sx={{ mt: 1.5 }}>
                  {capabilityChips.map((c) => (
                    <Chip key={c} size="small" variant="outlined" label={c} />
                  ))}
                </Stack>
              )}
            </Box>
            {interfaces.length > 0 && (
              <Box>
                <Typography variant="overline" color="text.secondary" display="block" sx={{ mb: 1 }}>
                  Interfaces
                </Typography>
                <Stack spacing={1}>
                  {interfaces.map((iface, i) => {
                    const url = asString(iface.url);
                    const binding = asString(iface.protocolBinding);
                    return (
                      <Stack key={`${i}-${url ?? ""}`} direction="row" spacing={1.5} alignItems="center">
                        {binding && (
                          <Chip size="small" label={binding} sx={{ minWidth: 96, flexShrink: 0 }} />
                        )}
                        <TextInput
                          value={url ?? ""}
                          copyable
                          copyTooltipText="Copy URL"
                          size="small"
                          aria-label={`${binding ?? "Interface"} URL`}
                          slotProps={{ input: { readOnly: true, sx: { fontFamily: "monospace" } } }}
                        />
                      </Stack>
                    );
                  })}
                </Stack>
              </Box>
            )}
            <Box>
              <Typography variant="overline" color="text.secondary" display="block" sx={{ mb: 1 }}>
                Skills
              </Typography>
              {skills.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  The card lists no skills.
                </Typography>
              ) : (
                <Stack spacing={1.5}>
                  {skills.map((skill, i) => {
                    const skillName = asString(skill.name) ?? asString(skill.id);
                    const skillDescription = asString(skill.description);
                    const tags = stringsIn(skill.tags);
                    return (
                      <Box
                        key={`${i}-${asString(skill.id) ?? skillName ?? ""}`}
                        sx={{ p: 2, border: 1, borderColor: "divider", borderRadius: 1 }}
                      >
                        <Typography variant="subtitle2">{skillName}</Typography>
                        {skillDescription && (
                          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                            {skillDescription}
                          </Typography>
                        )}
                        {tags.length > 0 && (
                          <Stack direction="row" useFlexGap flexWrap="wrap" sx={{ mt: 1.5, gap: 0.75 }}>
                            {tags.map((tag, j) => (
                              <Chip key={`${j}-${tag}`} size="small" variant="outlined" label={tag} />
                            ))}
                          </Stack>
                        )}
                      </Box>
                    );
                  })}
                </Stack>
              )}
            </Box>
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
