-- Code generated from modules/aigateway/schema/002_agent_subscription_plans.yaml by `make schema`. DO NOT EDIT.

CREATE TABLE mod_ai_gateway_agent_subscription_plans (
    agent_id TEXT NOT NULL,
    org_id TEXT NOT NULL,
    plans TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL,
    updated_at TIMESTAMP NOT NULL,
    CONSTRAINT pk_mod_ai_gateway_agent_subscription_plans PRIMARY KEY (agent_id),
    CONSTRAINT ck_mod_ai_gateway_agent_subscription_plans_1 CHECK (json_valid(plans))
);
CREATE INDEX idx_mod_ai_gateway_agent_subscription_plans_org_id ON mod_ai_gateway_agent_subscription_plans (org_id);
