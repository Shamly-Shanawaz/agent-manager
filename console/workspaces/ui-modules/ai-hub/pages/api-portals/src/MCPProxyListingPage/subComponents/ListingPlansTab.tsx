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

import { Link as RouterLink } from "react-router-dom";
import {
  alpha,
  Alert,
  Box,
  Button,
  Chip,
  Form,
  Skeleton,
  Stack,
  Tooltip,
  Typography,
} from "@wso2/oxygen-ui";
import { Check, CreditCard } from "@wso2/oxygen-ui-icons-react";
import { StateNotice } from "@agent-management-platform/views";
import {
  blockingPlans,
  MAX_LISTING_PLANS,
  toggleAllPlans,
  toggleListingPlan,
  type ListingPlanOption,
} from "../listing";

export interface ListingPlansTabProps {
  /** The cards to show (listingPlanOptions); read-only views pass the listing's plans only. */
  options: ListingPlanOption[];
  selected: string[];
  /** Left out: read only (the published version). */
  onChange?: (selected: string[]) => void;
  disabled?: boolean;
  loading?: boolean;
  /** Where the MCP server's or agent's own plans are offered (its Subscription Plans tab). */
  serverPlansHref?: string;
  /** What the listing is of, in the texts: "MCP server" (the default) or "agent". */
  itemNoun?: string;
  /** The organization's plans can't be read: cards show handles only. */
  plansUnreadable?: boolean;
}

/** The card's colour: primary in the draft, success on the published version (as API CP). */
type Accent = "primary" | "success";

/** What a problem means on the published version, as the API Control Plane's plan card tooltips. */
const publishedHint = (
  problem: NonNullable<ListingPlanOption["problem"]>,
  itemNoun: string,
): string =>
  ({
    Deleted: "This plan was deleted. Republish to remove it from the listing.",
    Deprecated: "This plan is deprecated. Republish to remove it from the listing.",
    Inactive: "Plan is inactive. Republish to remove it from the listing.",
    "Not offered": `The ${itemNoun} no longer offers this plan. Republish to remove it from the listing.`,
  })[problem];

/** The drawn checkbox (a real one can't sit in the card's button); grey for an unusable plan. */
function SelectionSquare({
  selected,
  accent,
  unavailable,
}: {
  selected: boolean;
  accent: Accent;
  unavailable: boolean;
}) {
  const color = unavailable ? "text.disabled" : `${accent}.main`;
  return (
    <Box
      sx={{
        alignItems: "center",
        bgcolor: selected ? color : "transparent",
        border: 1.5,
        borderColor: selected ? color : "text.disabled",
        borderRadius: "6px",
        color: "common.white",
        display: "flex",
        flexShrink: 0,
        height: 20,
        justifyContent: "center",
        width: 20,
      }}
    >
      {selected && <Check size={14} strokeWidth={3} />}
    </Box>
  );
}

function PlanCard({
  option,
  selected,
  onToggle,
  readOnly,
  itemNoun,
}: {
  option: ListingPlanOption;
  selected: boolean;
  onToggle?: () => void;
  readOnly: boolean;
  itemNoun: string;
}) {
  const accent: Accent = readOnly ? "success" : "primary";
  const unavailable = !!option.problem;
  const highlighted = selected && !unavailable;
  const deleted = option.problem === "Deleted";
  const hint = readOnly && option.problem ? publishedHint(option.problem, itemNoun) : "";
  return (
    <Tooltip title={hint} describeChild>
      <Form.CardButton
        role="checkbox"
        aria-checked={selected}
        aria-disabled={readOnly}
        aria-label={option.displayName}
        data-testid={`listing-plan-${option.id}`}
        onClick={readOnly ? undefined : onToggle}
        selected={highlighted}
        tabIndex={readOnly ? -1 : 0}
        sx={(theme) => ({
          alignItems: "flex-start",
          borderColor: highlighted ? `${accent}.main` : "divider",
          display: "flex",
          flexDirection: "column",
          gap: 2,
          height: "100%",
          p: 2.5,
          width: "100%",
          ...(unavailable && { "&:hover": { borderColor: "divider" } }),
          ...(highlighted && {
            backgroundColor: alpha(theme.palette[accent].main, 0.06),
            "&:hover": { borderColor: `${accent}.main` },
          }),
          ...(readOnly && { cursor: "default" }),
        })}
      >
        <Box sx={{ alignItems: "center", display: "flex", gap: 1.5, minWidth: 0, width: "100%" }}>
          <SelectionSquare selected={selected} accent={accent} unavailable={unavailable} />
          <Typography
            noWrap
            component={deleted ? "del" : "span"}
            variant="subtitle1"
            sx={{ fontWeight: 600, minWidth: 0, color: unavailable ? "text.secondary" : undefined }}
          >
            {option.displayName}
          </Typography>
          {option.problem && !deleted && (
            <Chip
              size="small"
              variant="outlined"
              color={readOnly ? "default" : "warning"}
              label={option.problem}
              sx={{ flexShrink: 0 }}
            />
          )}
        </Box>
        <Box sx={{ minHeight: 42, textAlign: "start", width: "100%" }}>
          {deleted ? (
            <Typography variant="body2" color="text.secondary">
              {readOnly ? "Deleted since last publish" : "This plan was deleted"}
            </Typography>
          ) : option.limit ? (
            <Box sx={{ alignItems: "baseline", columnGap: 1, display: "flex" }}>
              <Typography
                variant="h4"
                sx={{ flexShrink: 0, fontSize: "1.75rem", fontVariantNumeric: "tabular-nums", fontWeight: 600, lineHeight: 1.15 }}
              >
                {option.limit.unlimited ? "Unlimited" : option.limit.count.toLocaleString()}
              </Typography>
              <Typography variant="body2" color="text.secondary" noWrap sx={{ minWidth: 0 }}>
                {option.limit.unit}
              </Typography>
            </Box>
          ) : null}
        </Box>
        {option.description && (
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{
              display: "-webkit-box",
              overflow: "hidden",
              textAlign: "start",
              WebkitBoxOrient: "vertical",
              WebkitLineClamp: 2,
              wordBreak: "break-word",
            }}
          >
            {option.description}
          </Typography>
        )}
      </Form.CardButton>
    </Tooltip>
  );
}

/** How many plans are picked (draft) or published, the number larger in the version's colour. */
function SelectionSummary({
  readOnly,
  count,
  total,
}: {
  readOnly: boolean;
  count: number;
  total: number;
}) {
  const n = (
    <Typography component="span" sx={{ color: readOnly ? "success.main" : "primary.main", fontSize: 20, fontWeight: 500 }}>
      {count}
    </Typography>
  );
  return (
    <Typography variant="body2" color="text.secondary">
      {readOnly ? (
        <>
          {n} {count === 1 ? "plan" : "plans"} published
        </>
      ) : (
        <>
          {n} of {total} plans selected
        </>
      )}
    </Typography>
  );
}

/**
 * "Subscription plans": which of the MCP server's (or agent's) plans this listing offers on the
 * portal,
 * laid out as the API Control Plane's tab (count, Select all, plan cards with their limit).
 */
export function ListingPlansTab({
  options,
  selected,
  onChange,
  disabled,
  loading,
  serverPlansHref,
  plansUnreadable,
  itemNoun = "MCP server",
}: ListingPlansTabProps) {
  if (loading) return <Skeleton variant="rounded" height={160} />;
  const readOnly = !onChange;
  const shown = readOnly ? options.filter((o) => selected.includes(o.id)) : options;
  if (shown.length === 0) {
    return (
      <StateNotice
        icon={CreditCard}
        compact
        contained={false}
        title={
          readOnly ? "This listing has no subscription plans" : `This ${itemNoun} offers no subscription plans`
        }
        description={
          readOnly
            ? "Developers find this listing and connect to it; they can't subscribe to it."
            : `A listing offers the plans its ${itemNoun} offers. Offer plans on the ${itemNoun === "MCP server" ? "server" : itemNoun} first, then pick them here.`
        }
        actions={
          !readOnly && serverPlansHref ? (
            <Button variant="outlined" component={RouterLink} to={serverPlansHref}>
              {itemNoun === "MCP server" ? "Go to the server's plans" : `Go to the ${itemNoun}'s plans`}
            </Button>
          ) : undefined
        }
      />
    );
  }
  const blocking = blockingPlans(options, selected);
  const tooMany = selected.length > MAX_LISTING_PLANS;
  const usable = options.filter((o) => o.usable);
  const selectedUsable = usable.filter((o) => selected.includes(o.id)).length;
  const allSelected = usable.length > 0 && selectedUsable === usable.length;
  // Saved plans first, as the API Control Plane orders them, so ticking a card never moves it.
  const ordered = readOnly
    ? [...shown].sort((a, b) => Number(!a.problem) - Number(!b.problem))
    : shown;
  return (
    <Stack spacing={2.5} sx={{ containerType: "inline-size" }}>
      <Box sx={{ alignItems: "center", display: "flex", gap: 2, justifyContent: "space-between", minHeight: 32 }}>
        <SelectionSummary
          readOnly={readOnly}
          count={readOnly ? shown.length : selectedUsable}
          total={usable.length}
        />
        {!readOnly && (
          <Button
            size="small"
            variant="text"
            disabled={disabled || usable.length === 0}
            onClick={() => onChange(toggleAllPlans(options, selected))}
          >
            {allSelected ? "Clear all" : "Select all"}
          </Button>
        )}
      </Box>
      {plansUnreadable && (
        <Alert severity="info">{"You can't read subscription plans, so only their handles are shown."}</Alert>
      )}
      {!readOnly && blocking.length > 0 && (
        <Alert severity="warning">
          {`Untick ${blocking.map((o) => o.displayName).join(", ")} before publishing: ${
            blocking.length === 1 ? "it can't" : "they can't"
          } be offered now.`}
        </Alert>
      )}
      {!readOnly && tooMany && <Alert severity="error">{`A listing can offer at most ${MAX_LISTING_PLANS} plans.`}</Alert>}
      <Box
        sx={{
          display: "grid",
          gap: 2,
          gridAutoRows: "1fr",
          // Four a row, fewer once a card would drop below ~250px (as the API Control Plane).
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          "@container (max-width: 1059px)": { gridTemplateColumns: "repeat(3, minmax(0, 1fr))" },
          "@container (max-width: 809px)": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
          "@container (max-width: 519px)": { gridTemplateColumns: "minmax(0, 1fr)" },
        }}
      >
        {ordered.map((option) => (
          <PlanCard
            key={option.id}
            option={option}
            readOnly={readOnly}
            itemNoun={itemNoun}
            selected={selected.includes(option.id)}
            onToggle={
              readOnly || disabled
                ? undefined
                : () => {
                    // A plan that can't be offered can only be unticked.
                    if (!option.usable && !selected.includes(option.id)) return;
                    onChange(toggleListingPlan(selected, option.id));
                  }
            }
          />
        ))}
      </Box>
    </Stack>
  );
}
