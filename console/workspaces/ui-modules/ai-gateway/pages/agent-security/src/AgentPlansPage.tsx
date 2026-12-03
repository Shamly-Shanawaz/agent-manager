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

import { useEffect, useMemo, useState } from "react";
import { Link as RouterLink, generatePath, useParams } from "react-router-dom";
import { Alert, Button, Grid, Skeleton, Stack, Typography } from "@wso2/oxygen-ui";
import { Layers } from "@wso2/oxygen-ui-icons-react";
import {
  extractServerErrorMessage,
  useGetAgentSubscriptionPlans,
  useListSubscriptionPlans,
  useSetAgentSubscriptionPlans,
} from "@agent-management-platform/api-client";
import { absoluteRouteMap } from "@agent-management-platform/types";
import { PageLayout, StateNotice } from "@agent-management-platform/views";
import { useFeatureAccess, useResourceAccess } from "@agent-management-platform/feature-management";
import {
  deprecatedBlockingSave,
  planOptions,
  samePlans,
  SubscriptionPlanCard,
  togglePlan,
} from "@agent-management-platform/shared-component";

const NO_PLANS: string[] = [];

/**
 * An agent's Plans tab: the subscription plans it offers, which subscribers pick from when they
 * subscribe to it in a developer portal. One list for the agent, in every environment.
 */
export function AgentPlansComponent() {
  const { orgId, projectId, agentId } = useParams();
  const params = { orgName: orgId, projName: projectId, agentName: agentId };
  const { canWrite } = useResourceAccess("agent");
  const canReadPlans = useFeatureAccess("subscription_plan_read");

  const offeredQuery = useGetAgentSubscriptionPlans(params);
  const offered = offeredQuery.data?.subscriptionPlans ?? NO_PLANS;
  const [selected, setSelected] = useState<string[]>(offered);
  const [saveError, setSaveError] = useState<string>();
  useEffect(() => setSelected(offered), [offered]);

  const plansQuery = useListSubscriptionPlans(
    { orgName: canReadPlans ? orgId : undefined },
    { limit: 100 },
  );
  const options = useMemo(
    () => planOptions(plansQuery.data?.list ?? [], offered),
    [plansQuery.data, offered],
  );
  const save = useSetAgentSubscriptionPlans();

  const editable = canWrite && canReadPlans;
  const shown = editable ? options : options.filter((o) => offered.includes(o.id));
  const dirty = !samePlans(selected, offered);
  const blocking = deprecatedBlockingSave(selected, offered, options);
  const isLoading = offeredQuery.isLoading || (canReadPlans && plansQuery.isLoading);
  const plansHref = orgId
    ? generatePath(absoluteRouteMap.children.org.children.subscriptionPlans.path, { orgId })
    : undefined;

  const onSave = async () => {
    setSaveError(undefined);
    try {
      await save.mutateAsync({ params, subscriptionPlans: selected });
    } catch (e) {
      setSaveError(
        extractServerErrorMessage(e) ?? "Couldn't save the subscription plans. Try again.",
      );
    }
  };

  return (
    <PageLayout title="Subscription Plans" disableIcon>
      <Stack spacing={2.5} data-testid="agent-subscription-plans">
        <Typography variant="body2">
          Plans subscribers can choose when they subscribe to this agent in a developer portal. They
          apply in every environment.
        </Typography>
        {offeredQuery.error || plansQuery.error ? (
          <Alert severity="error">
            Couldn&apos;t load the subscription plans. Refresh the page to try again.
          </Alert>
        ) : null}

        {isLoading ? (
          <Grid container spacing={2}>
            {[0, 1, 2].map((i) => (
              <Grid key={i} size={{ xs: 12, sm: 6, md: 4 }}>
                <Skeleton variant="rounded" height={120} />
              </Grid>
            ))}
          </Grid>
        ) : shown.length === 0 ? (
          <StateNotice
            icon={Layers}
            compact
            title={editable ? "No active subscription plans" : "No plans offered"}
            description={
              editable
                ? "Create a plan, then come back to offer it on this agent."
                : "This agent doesn't offer any subscription plans."
            }
            actions={
              editable && plansHref ? (
                <Button component={RouterLink} to={plansHref} variant="outlined">
                  Go to Subscription Plans
                </Button>
              ) : undefined
            }
          />
        ) : (
          <Grid container spacing={2}>
            {shown.map((option) => (
              <Grid key={option.id} size={{ xs: 12, sm: 6, md: 4 }}>
                <SubscriptionPlanCard
                  option={option}
                  selected={selected.includes(option.id)}
                  onToggle={
                    editable && !save.isPending
                      ? () => setSelected((s) => togglePlan(s, option.id))
                      : undefined
                  }
                />
              </Grid>
            ))}
          </Grid>
        )}

        {blocking.length > 0 && (
          <Alert severity="error">
            {blocking.length === 1
              ? `"${blocking[0].displayName}" is deprecated. Remove it to save a change to the offered plans.`
              : `${blocking.map((o) => `"${o.displayName}"`).join(", ")} are deprecated. ` +
                "Remove them to save a change to the offered plans."}
          </Alert>
        )}
        {saveError && <Alert severity="error">{saveError}</Alert>}
        {editable && (
          <Stack direction="row" spacing={1.5} justifyContent="flex-end">
            <Button
              variant="outlined"
              onClick={() => {
                setSelected(offered);
                setSaveError(undefined);
              }}
              disabled={!dirty || save.isPending}
            >
              Discard
            </Button>
            <Button
              variant="contained"
              onClick={() => void onSave()}
              disabled={!dirty || save.isPending || blocking.length > 0}
            >
              {save.isPending ? "Saving..." : "Save"}
            </Button>
          </Stack>
        )}
      </Stack>
    </PageLayout>
  );
}

/** Route entry: remounts per agent, so a selection doesn't carry over to the next agent. */
export function AgentPlansPage() {
  const { agentId } = useParams();
  return <AgentPlansComponent key={agentId} />;
}
