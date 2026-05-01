/**
 * FSM: Time-based operating modes with manual override.
 */

export type AgentMode = 'SLEEP' | 'MONITOR' | 'ALIGN' | 'FOCUS' | 'WIND_DOWN';

export class GlobalFSM {
  getCurrentMode(now = new Date()): AgentMode {
    if ((global as any).AGENT_MODE_OVERRIDE) {
      return (global as any).AGENT_MODE_OVERRIDE as AgentMode;
    }
    const hour = now.getHours();

    if (hour >= 0 && hour < 4) return 'SLEEP';
    if (hour >= 4 && hour < 8) return 'MONITOR';
    if (hour >= 8 && hour < 12) return 'ALIGN';
    if (hour >= 12 && hour < 16) return 'FOCUS';
    if (hour >= 16 && hour < 20) return 'WIND_DOWN';
    return 'SLEEP';
  }
}

import { Capabilities } from './petri-net';

export function capabilitiesForMode(mode: AgentMode): Capabilities {
  switch (mode) {
    case 'FOCUS':
      return {
        canExecuteTasks: true,
        canSynthesize: true,
        canPublish: true,
        backgroundOnly: false,
        maxLLMCallsPerTick: 3,
      };
    case 'ALIGN':
      return {
        canExecuteTasks: true,
        canSynthesize: true,
        canPublish: true,
        backgroundOnly: false,
        maxLLMCallsPerTick: 2,
      };
    case 'MONITOR':
      return {
        canExecuteTasks: false,
        canSynthesize: true,
        canPublish: false,
        backgroundOnly: false,
        maxLLMCallsPerTick: 1,
      };
    case 'WIND_DOWN':
      return {
        canExecuteTasks: false,
        canSynthesize: true,
        canPublish: true,
        backgroundOnly: false,
        maxLLMCallsPerTick: 1,
      };
    case 'SLEEP':
      return {
        canExecuteTasks: false,
        canSynthesize: false,
        canPublish: false,
        backgroundOnly: true,
        maxLLMCallsPerTick: 0,
      };
    default:
      return {
        canExecuteTasks: false,
        canSynthesize: false,
        canPublish: false,
        backgroundOnly: true,
        maxLLMCallsPerTick: 0,
      };
  }
}
