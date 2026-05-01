/**
 * Policy engine: pure-function rules that gate transitions.
 */

import { Capabilities } from './petri-net';

export type Initiative = {
  id: string;
  type: string;
  intent: string;
  status: 'active' | 'dormant' | 'completed' | 'failed';
  priority: 'low' | 'medium' | 'high';
  createdAt: number;
  lastTouchedAt: number;
  data: Record<string, any>;
};

export type Action =
  | { type: 'ADVANCE_TASK' }
  | { type: 'RUN_SLEEP_NET' }
  | { type: 'DO_NOTHING' };

export type PolicyContext = {
  capabilities: Capabilities;
  initiatives: Initiative[];
  now: number;
};

export type PolicyDecision =
  | { type: 'ALLOW'; action: Action }
  | { type: 'REPLACE'; action: Action; reason: string }
  | { type: 'DENY'; reason: string };

export type PolicyRule = (
  action: Action,
  ctx: PolicyContext,
) => PolicyDecision | null;

const requireExecutionCapability: PolicyRule = (action, ctx) => {
  if (action.type === 'ADVANCE_TASK' && !ctx.capabilities.canExecuteTasks) {
    return {
      type: 'REPLACE',
      action: { type: 'DO_NOTHING' },
      reason: 'Execution not permitted in current mode',
    };
  }
  return null;
};

const backgroundOnlyGuard: PolicyRule = (action, ctx) => {
  if (ctx.capabilities.backgroundOnly && action.type === 'ADVANCE_TASK') {
    return {
      type: 'REPLACE',
      action: { type: 'RUN_SLEEP_NET' },
      reason: 'Background-only mode; redirecting to maintenance',
    };
  }
  return null;
};

const POLICY_RULES: PolicyRule[] = [
  requireExecutionCapability,
  backgroundOnlyGuard,
];

export function applyPolicy(params: {
  action: Action;
  context: PolicyContext;
}): {
  action: Action;
  allowed: boolean;
  reason?: string;
} {
  const { action, context } = params;

  for (const rule of POLICY_RULES) {
    const decision = rule(action, context);
    if (!decision) continue;

    switch (decision.type) {
      case 'ALLOW':
        return { action: decision.action, allowed: true };
      case 'REPLACE':
        return { action: decision.action, allowed: true, reason: decision.reason };
      case 'DENY':
        return { action: { type: 'DO_NOTHING' }, allowed: false, reason: decision.reason };
    }
  }

  return { action, allowed: true };
}
