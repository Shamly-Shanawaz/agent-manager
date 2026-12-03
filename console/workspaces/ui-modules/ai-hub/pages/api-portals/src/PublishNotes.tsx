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

import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Alert, AlertTitle, Button, Link as MuiLink, Stack, Typography } from "@wso2/oxygen-ui";
import { AlertTriangle, FileQuestion } from "@wso2/oxygen-ui-icons-react";
import { StateNotice } from "@agent-management-platform/views";

/** The one action a note offers: a link to the page that fixes it, or a click. */
export type PublishNoteAction = { label: string } & (
  | { to: string }
  | { onClick: () => void }
);

interface PublishNoteProps {
  /** error: what publishing needs failed to load; warning: it can't go ahead yet; info: it can. */
  severity: "error" | "warning" | "info";
  title: string;
  children: ReactNode;
  action?: PublishNoteAction;
}

/**
 * A note an agent's Publish tab and listing page show above their content when
 * the agent can't be published yet. The page stays usable (portals, existing
 * listings), so it is an inline note, not a StateNotice. Not being on a gateway
 * gets no note: as on the API Control Plane, the gateway is preferred, not required.
 */
export function PublishNote({
  severity,
  title,
  children,
  action,
}: PublishNoteProps) {
  return (
    <Alert
      severity={severity}
      action={
        action ? (
          "to" in action ? (
            <Button
              color="inherit"
              size="small"
              component={Link}
              to={action.to}
            >
              {action.label}
            </Button>
          ) : (
            <Button color="inherit" size="small" onClick={action.onClick}>
              {action.label}
            </Button>
          )
        ) : undefined
      }
    >
      <AlertTitle>{title}</AlertTitle>
      {children}
    </Alert>
  );
}

/** The agent's stored card, as useGetAgentCard gives it (null: no card URL registered). */
interface AgentCardState {
  status?: string;
  lastError?: string;
  card?: unknown;
}

/**
 * Why an agent with a card URL can't be published yet: its card isn't fetched
 * (yet). Nothing when it is, while unknown, or when no card URL is registered.
 */
export function AgentCardNote({
  cardState,
  loaded,
  a2aSettingsTo,
}: {
  cardState: AgentCardState | null | undefined;
  /** The card query has answered (so null means "none registered"). */
  loaded: boolean;
  a2aSettingsTo: string;
}) {
  if (!loaded) return null;
  // No card URL at all is NoCardUrlNotice's / CardUrlRemovedNote's case.
  if (!cardState || cardState.card) return null;
  const failed = cardState.status === "failed";
  return (
    <PublishNote
      severity="warning"
      title={
        failed
          ? "The Agent Card couldn't be fetched"
          : "The Agent Card hasn't been fetched yet"
      }
      action={
        failed
          ? { label: "Go to A2A settings", to: a2aSettingsTo }
          : { label: "Reload page", onClick: () => window.location.reload() }
      }
    >
      {failed && cardState.lastError
        ? `${cardState.lastError}. Check the card URL under Configure → A2A.`
        : "A listing carries the agent's Agent Card. Try again once it has been fetched."}
    </PublishNote>
  );
}

/**
 * Instead of the portals (or the listing): the agent has no card URL and
 * nothing published, so there is nothing to show. Worded and styled like the
 * Credentials tab's "not routed through the gateway" notice. A listing needs
 * the card: the portal refuses an A2A listing without one.
 */
export function NoCardUrlNotice({ a2aSettingsTo }: { a2aSettingsTo: string }) {
  return (
    <StateNotice
      icon={FileQuestion}
      tone="warning"
      title="Register the agent's card URL first"
      description="A listing carries the agent's Agent Card. Add its card URL for this environment under Configure → A2A."
      actions={
        <Button variant="contained" component={Link} to={a2aSettingsTo}>
          Go to A2A settings
        </Button>
      }
    />
  );
}

/** What a listing published before the agent's card URL was removed can still do. */
export const CARD_URL_REMOVED_HINT =
  "Card URL removed: this listing can only be unpublished or deprecated until it is registered again.";

/**
 * One quiet line (no box) beside a listing published before the agent's card
 * URL was removed: it stays on its portal as it is, and can be unpublished or
 * deprecated, not updated, until a card URL is registered again.
 */
export function CardUrlRemovedHint({ a2aSettingsTo }: { a2aSettingsTo?: string }) {
  return (
    <Stack direction="row" spacing={1} alignItems="flex-start" sx={{ color: "warning.main" }}>
      <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 3 }} />
      <Typography variant="caption" color="text.secondary">
        {CARD_URL_REMOVED_HINT}
        {a2aSettingsTo && (
          <>
            {" "}
            <MuiLink component={Link} to={a2aSettingsTo} underline="hover">
              A2A settings
            </MuiLink>
          </>
        )}
      </Typography>
    </Stack>
  );
}
