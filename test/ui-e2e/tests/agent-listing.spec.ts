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

import { expect, test } from '../support/fixtures';
import { orgName, uniqueName } from '../support/env';

// Publishing an external A2A agent to an API portal. Needs a reachable portal (PORTAL_URL,
// default: a portal on the host) with agents turned on that accepts PORTAL_SHARED_KEY (a Portal
// Access Key made in it, whose role grants the agent scopes). Skipped without PORTAL_SHARED_KEY.
//
// The full publish needs an agent the gateway serves: an A2A proxy in front of a public A2A
// 1.0 agent, whose card URL is A2A_AGENT_CARD_URL (the AI Gateway accepts only public card
// URLs). Without it, only the "not served by the gateway" path runs.
const portalUrl = process.env.PORTAL_URL ?? 'https://host.docker.internal:19543';
const publicUrl = process.env.PORTAL_PUBLIC_URL ?? 'https://localhost:19543';
const sharedKey = process.env.PORTAL_SHARED_KEY;
const cardUrl = process.env.A2A_AGENT_CARD_URL;

const portalHandle = uniqueName('portal');
const portalName = `UI e2e ${portalHandle}`;
const agentName = uniqueName('agent');
const hub = '/m/ai-hub';
const gw = '/m/ai-gateway';

test.describe.configure({ mode: 'serial' });

test.describe('A2A agent listing', () => {
  let project = '';
  const listing = () => `${hub}/api-portals/${portalHandle}/agents/${agentName}`;
  const q = () => `?project=${project}`;

  test.beforeAll(async ({ api, workerProject }) => {
    test.skip(!sharedKey, 'set PORTAL_SHARED_KEY to a portal access key the portal accepts');
    project = workerProject;
    const res = await api.ctx.post(`${hub}/api-portals`, {
      data: {
        apiVersion: 'ai-control-plane.choreolabs.com/v1',
        kind: 'ApiPortal',
        metadata: { name: portalHandle },
        spec: { displayName: portalName, url: portalUrl, publicUrl, sharedKey },
      },
    });
    expect(res.status(), await res.text()).toBe(201);
    const check = await (await api.ctx.post(`${hub}/api-portals/${portalHandle}/check-connection`)).json();
    test.skip(!check.ok, `the portal is not reachable: ${check.message}`);
    await api.createExternalAgent(project, agentName, `UI e2e ${agentName}`);
  });

  test.afterAll(async ({ api }) => {
    if (!project) return;
    await api.ctx.post(`${listing()}/unpublish${q()}`);
    await api.delete(api.agentPath(project, agentName));
    const res = await api.ctx.delete(`${hub}/api-portals/${portalHandle}`);
    expect([204, 404], await res.text()).toContain(res.status());
  });

  test('an agent without a card URL cannot be published', async ({ page, api }) => {
    // The agent has no card URL registered, so there is no card to list (routing through the
    // gateway is optional; the card is not). The Publish tab says so; the cards only open the listing page.
    await page.goto(`/org/${orgName}/project/${project}/agents/${agentName}`);
    await page.getByRole('tab', { name: 'Publish' }).click();
    await expect(page).toHaveURL(/\/environment\/[^/]+\/publish$/);
    await expect(page.getByText("Register the agent's card URL first")).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go to A2A settings' })).toBeVisible();
    // The portals still show under the notice, as on an MCP server's Publish tab.
    await expect(page.getByText(portalName, { exact: true })).toBeVisible();
    // Other specs' portals may show too: look at this portal's card only.
    await expect(page.getByRole('button', { name: `Configure & publish on ${portalName}` })).toBeVisible();

    // The listing page, opened directly, says the same and saves nothing.
    await page.goto(
      `/org/${orgName}/api-portals/${portalHandle}/projects/${project}/agents/${agentName}`,
    );
    await expect(page.getByText("Register the agent's card URL first")).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Publish', exact: true })).toBeDisabled();

    // The API refuses a draft too, naming why.
    const draft = await api.ctx.put(`${listing()}/draft${q()}`, {
      data: { displayName: 'Agent', version: 'v1' },
    });
    expect(draft.status(), await draft.text()).toBe(409);
    expect((await draft.json()).code ?? '').toContain('AGENT_NOT_EXPOSED');
    // Positive control: the agent's (empty) list of listings reads fine.
    const list = await api.get(`${hub}/agents/${agentName}/publications${q()}`);
    expect(list.status).toBe(200);
    expect(list.body.count).toBe(0);
  });

  test('publish through the gateway from the listing page, then unpublish', async ({ page, api }) => {
    test.skip(!cardUrl, 'set A2A_AGENT_CARD_URL to a public A2A 1.0 agent card');
    // Route the agent through the gateway and wait for its card, fetched through it.
    const src = await api.ctx.put(`${gw}/agents/${agentName}/agent-card/source${q()}`, {
      data: { url: cardUrl },
    });
    expect(src.status(), await src.text()).toBeLessThan(300);
    const proxy = await api.ctx.put(`${gw}/agents/${agentName}/a2a-proxy${q()}`, { data: {} });
    expect(proxy.status(), await proxy.text()).toBeLessThan(300);
    await expect
      .poll(async () => (await api.get(`${gw}/agents/${agentName}/a2a-proxy${q()}`)).body?.status, {
        timeout: 60_000,
      })
      .toBe('DEPLOYED');

    await page.goto(`/org/${orgName}/project/${project}/agents/${agentName}`);
    await page.getByRole('tab', { name: 'Publish' }).click();
    await page.getByRole('button', { name: `Configure & publish on ${portalName}` }).click();
    const publish = page.getByRole('button', { name: 'Publish', exact: true });
    await expect(publish).toBeEnabled({ timeout: 60_000 });
    await publish.click();
    // Done: back to the agent's Publish tab, as the API Control Plane.
    await expect(page.getByText(`Published to ${portalName}.`)).toBeVisible({ timeout: 30_000 });

    // The listing shows the gateway URL, never the agent's own.
    const live = await api.get(`${listing()}/publication${q()}`);
    expect(live.status).toBe(200);
    expect(live.body.status).toBe('PUBLISHED');
    expect(live.body.endpointUrl).not.toBe('');
    expect(new URL(cardUrl!).host).not.toBe(new URL(live.body.endpointUrl).host);
    expect(live.body.viewUrl).toContain(`/views/default/agent/${live.body.portalRef}`);

    const off = await api.ctx.post(`${listing()}/unpublish${q()}`);
    expect(off.status(), await off.text()).toBe(204);
    expect((await api.get(`${listing()}/publication${q()}`)).status).toBe(404);
  });
});
