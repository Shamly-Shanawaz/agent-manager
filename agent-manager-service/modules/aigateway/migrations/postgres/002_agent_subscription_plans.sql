-- Code generated from modules/aigateway/schema/002_agent_subscription_plans.yaml by `make schema`. DO NOT EDIT.

CREATE TABLE mod_ai_gateway_agent_subscription_plans (
    agent_id UUID NOT NULL,
    org_id UUID NOT NULL,
    plans JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    CONSTRAINT pk_mod_ai_gateway_agent_subscription_plans PRIMARY KEY (agent_id)
);
CREATE INDEX idx_mod_ai_gateway_agent_subscription_plans_org_id ON mod_ai_gateway_agent_subscription_plans (org_id);
