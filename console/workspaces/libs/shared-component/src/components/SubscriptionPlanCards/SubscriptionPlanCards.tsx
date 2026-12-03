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


import { useState, type MouseEvent } from "react";
import { alpha, Box, Chip, Form, Tooltip, Typography } from "@wso2/oxygen-ui";
import { Check } from "@wso2/oxygen-ui-icons-react";
import type { SubscriptionPlan } from "@agent-management-platform/types";

// The subscription plan cards that an MCP server's and an agent's Plans tabs share:
// what to show, the selection rules the server applies, and the card itself.

/** One card: a plan of the organization, or a handle the artifact offers that isn't listed. */
export type PlanOption = {
  id: string;
  displayName: string;
  description?: string;
  expiryTime?: string;
  status?: SubscriptionPlan["status"];
  /** A deprecated plan can't be offered again; one already offered stays until unticked. */
  deprecated?: boolean;
  conditions?: SubscriptionPlan["conditions"];
};

/**
 * The cards: active plans that aren't deprecated, plus the plans already offered,
 * whatever their status.
 */
export function planOptions(plans: SubscriptionPlan[], offered: string[]): PlanOption[] {
  const byId = new Map(plans.map((p) => [p.id, p]));
  const options: PlanOption[] = plans
    .filter((p) => (p.status === "ACTIVE" && !p.deprecated) || offered.includes(p.id))
    .map((p) => ({
      id: p.id,
      displayName: p.displayName,
      description: p.description,
      expiryTime: p.expiryTime,
      status: p.status,
      deprecated: p.deprecated,
      conditions: p.conditions,
    }));
  for (const id of offered) {
    if (!byId.has(id)) options.push({ id, displayName: id });
  }
  return options;
}

/**
 * The deprecated plans that stop a save: a changed selection can't keep a deprecated plan (the
 * server refuses it), while the offered plans sent back unchanged may.
 */
export function deprecatedBlockingSave(
  selected: string[],
  offered: string[],
  options: PlanOption[],
): PlanOption[] {
  if (samePlans(selected, offered)) return [];
  return options.filter((o) => o.deprecated && selected.includes(o.id));
}

export function samePlans(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/** Toggles a plan, keeping the order plans were picked in. */
export function togglePlan(selected: string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
}

/** "Jan 1, 2030", as the API control plane shows a plan's expiry. */
export const shortDate = (value: string) =>
  new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

const CHECK_SIZE = 20;
const NAME_LINE_HEIGHT = 28;

/** The plan's name on one line; the whole name on hover, only when it is cut short. */
function PlanName({ name }: { name: string }) {
  const [cut, setCut] = useState(false);
  return (
    <Tooltip describeChild disableHoverListener={!cut} title={name}>
      <Typography
        noWrap
        variant="subtitle1"
        onMouseEnter={(e: MouseEvent<HTMLElement>) =>
          setCut(e.currentTarget.scrollWidth > e.currentTarget.clientWidth)
        }
        sx={{ fontWeight: 600, minWidth: 0 }}
      >
        {name}
      </Typography>
    </Tooltip>
  );
}

/** Up to two lines of description; the whole text on hover, only when it is cut short. */
function PlanDescription({ text }: { text: string }) {
  const [cut, setCut] = useState(false);
  return (
    <Tooltip describeChild disableHoverListener={!cut} title={text} placement="bottom-start">
      <Typography
        variant="body2"
        color="text.secondary"
        onMouseEnter={(e: MouseEvent<HTMLElement>) =>
          setCut(e.currentTarget.scrollHeight > e.currentTarget.clientHeight)
        }
        sx={{
          display: "-webkit-box",
          overflow: "hidden",
          WebkitBoxOrient: "vertical",
          WebkitLineClamp: 2,
          wordBreak: "break-word",
        }}
      >
        {text}
      </Typography>
    </Tooltip>
  );
}

/** The drawn checkbox: a real one can't sit inside the card's button. */
function SelectionSquare({ selected }: { selected: boolean }) {
  return (
    <Box
      sx={{
        alignItems: "center",
        bgcolor: selected ? "primary.main" : "transparent",
        border: 1.5,
        borderColor: selected ? "primary.main" : "text.disabled",
        borderRadius: "6px",
        color: "primary.contrastText",
        display: "flex",
        flexShrink: 0,
        height: CHECK_SIZE,
        justifyContent: "center",
        width: CHECK_SIZE,
      }}
    >
      {selected && <Check size={14} strokeWidth={3} />}
    </Box>
  );
}

/** One plan: the whole card is the checkbox. Name, expiry, then the description. */
export function SubscriptionPlanCard({
  option,
  selected,
  onToggle,
}: {
  option: PlanOption;
  selected: boolean;
  onToggle?: () => void;
}) {
  const readOnly = !onToggle;
  return (
    <Form.CardButton
      role="checkbox"
      aria-checked={selected}
      aria-disabled={readOnly}
      aria-label={option.displayName}
      data-testid={`plan-card-${option.id}`}
      onClick={onToggle}
      selected={selected}
      tabIndex={readOnly ? -1 : 0}
      sx={(theme) => ({
        alignItems: "flex-start",
        borderColor: selected ? "primary.main" : "divider",
        display: "flex",
        flexDirection: "column",
        gap: 1.5,
        height: "100%",
        p: 2.5,
        width: "100%",
        ...(selected && { backgroundColor: alpha(theme.palette.primary.main, 0.06) }),
        ...(readOnly && { cursor: "default" }),
      })}
    >
      <Box sx={{ alignItems: "flex-start", display: "flex", gap: 1.5, minWidth: 0, width: "100%" }}>
        <Box sx={{ alignItems: "center", display: "flex", height: NAME_LINE_HEIGHT }}>
          <SelectionSquare selected={selected} />
        </Box>
        <Box sx={{ display: "flex", flex: 1, flexDirection: "column", gap: 0.75, minWidth: 0 }}>
          <Box
            sx={{ alignItems: "center", display: "flex", gap: 1, minHeight: NAME_LINE_HEIGHT }}
          >
            <PlanName name={option.displayName} />
            {option.deprecated ? (
              <Chip size="small" variant="outlined" label="Deprecated" sx={{ flexShrink: 0 }} />
            ) : (
              option.status === "INACTIVE" && (
                <Chip size="small" variant="outlined" label="Inactive" sx={{ flexShrink: 0 }} />
              )
            )}
          </Box>
          {option.expiryTime && (
            <Chip
              size="small"
              label={`Expires ${shortDate(option.expiryTime)}`}
              sx={{ alignSelf: "flex-start" }}
            />
          )}
        </Box>
      </Box>
      <Box sx={{ minHeight: 40, textAlign: "start", width: "100%" }}>
        {option.description && <PlanDescription text={option.description} />}
      </Box>
    </Form.CardButton>
  );
}
