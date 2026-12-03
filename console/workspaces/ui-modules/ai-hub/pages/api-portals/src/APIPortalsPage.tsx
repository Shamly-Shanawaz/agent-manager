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

import React from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { APIPortalsList } from "./APIPortalsList";
import { APIPortalEditor } from "./APIPortalEditor";
import { APIPortalDetail } from "./APIPortalDetail";
import { MCPProxyListingPage } from "./MCPProxyListingPage/MCPProxyListingPage";
import { AgentListingPage } from "./AgentListingPage/AgentListingPage";

/** The organization's API portals (list, add, view, edit) and the listings on them. */
export const OrgAPIPortals: React.FC = () => (
  <Routes>
    <Route index element={<APIPortalsList />} />
    <Route path="create" element={<APIPortalEditor />} />
    <Route path=":portalHandle" element={<APIPortalDetail />} />
    <Route path=":portalHandle/edit" element={<APIPortalEditor />} />
    <Route path=":portalHandle/mcp-proxies/:proxyId" element={<MCPProxyListingPage />} />
    <Route path=":portalHandle/projects/:projectId/agents/:agentId" element={<AgentListingPage />} />
    <Route path="*" element={<Navigate to="." replace />} />
  </Routes>
);

export default OrgAPIPortals;
