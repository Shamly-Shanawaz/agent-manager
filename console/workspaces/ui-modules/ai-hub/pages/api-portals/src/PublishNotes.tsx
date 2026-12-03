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
import { Alert, AlertTitle, Button } from "@wso2/oxygen-ui";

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
 * Why an agent can't be published yet, from its stored card: no card URL, or
 * a card not fetched (yet). Undefined when it can be, or while unknown.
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
  if (!cardState) {
    return (
      <PublishNote
        severity="warning"
        title="Register the agent's card URL first"
        action={{ label: "Go to A2A settings", to: a2aSettingsTo }}
      >
        A listing carries the agent&apos;s Agent Card. Add its card URL for this
        environment under Configure → A2A.
      </PublishNote>
    );
  }
  if (cardState.card) return null;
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
