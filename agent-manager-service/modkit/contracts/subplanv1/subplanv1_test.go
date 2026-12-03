// Copyright (c) 2026, Choreo Labs LLC. (https://choreolabs.com).
//
// Choreo Labs LLC licenses this file to you under the Apache License,
// Version 2.0 (the "License"); you may not use this file except
// in compliance with the License.
// You may obtain a copy of the License at
//
// http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing,
// software distributed under the License is distributed on an
// "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
// KIND, either express or implied.  See the License for the
// specific language governing permissions and limitations
// under the License.


package subplanv1

import "testing"

func TestAgentHandleRoundTrip(t *testing.T) {
	handle := AgentHandle("travel", "trip-planner")
	if handle != "travel/trip-planner" {
		t.Fatalf("AgentHandle = %q", handle)
	}
	project, agent, ok := SplitAgentHandle(handle)
	if !ok || project != "travel" || agent != "trip-planner" {
		t.Fatalf("SplitAgentHandle(%q) = %q, %q, %v", handle, project, agent, ok)
	}
}

func TestSplitAgentHandleRefusesOtherForms(t *testing.T) {
	for _, handle := range []string{"", "trip-planner", "/trip-planner", "travel/", "travel/trip/planner", "/"} {
		if p, a, ok := SplitAgentHandle(handle); ok {
			t.Errorf("SplitAgentHandle(%q) = %q, %q, true; want not ok", handle, p, a)
		}
	}
}
