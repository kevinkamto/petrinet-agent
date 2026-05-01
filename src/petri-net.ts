/**
 * General-purpose Colored Petri Net engine.
 *
 * Tokens carry initiative data through places.
 * Transitions have guards (capability checks) and actions (LLM calls).
 * Marking is serializable for persistence across ticks/restarts.
 */

// ── Token ──────────────────────────────────────────────

export interface Token {
  id: string;
  initiativeId: string;
  data: Record<string, any>;
  createdAt: number;
  updatedAt: number;
}

// ── Net definition types ───────────────────────────────

export type TransitionGuard = (
  inputTokens: Token[],
  capabilities: Capabilities,
) => boolean;

export type TransitionAction = (
  inputTokens: Token[],
) => Promise<Record<string, any>[]>;

export interface PlaceDef {
  id: string;
  name: string;
}

export interface TransitionDef {
  id: string;
  name: string;
  inputPlaces: string[];
  outputPlaces: string[];
  guard?: TransitionGuard;
  action: TransitionAction;
  requiresLLM?: boolean;
  priority?: number;
}

export interface NetDefinition {
  places: PlaceDef[];
  transitions: TransitionDef[];
}

export type Marking = Record<string, Token[]>;

// ── Capabilities ───────────────────────────────────────

export type Capabilities = {
  canExecuteTasks: boolean;
  canSynthesize: boolean;
  canPublish: boolean;
  backgroundOnly: boolean;
  maxLLMCallsPerTick: number;
};

// ── PetriNet ───────────────────────────────────────────

export class PetriNet {
  private marking: Map<string, Token[]>;
  private readonly transitions: TransitionDef[];
  private readonly placeIds: Set<string>;

  constructor(private readonly definition: NetDefinition) {
    this.placeIds = new Set(definition.places.map(p => p.id));
    this.transitions = definition.transitions;
    this.marking = new Map();
    for (const p of definition.places) {
      this.marking.set(p.id, []);
    }
  }

  getPlaceIds(): string[] {
    return Array.from(this.placeIds);
  }

  // ── Token management ─────────────────────────────────

  addToken(placeId: string, token: Token): void {
    const tokens = this.marking.get(placeId);
    if (!tokens) throw new Error(`Place "${placeId}" not found`);
    tokens.push(token);
  }

  getTokens(placeId: string): Token[] {
    return this.marking.get(placeId) || [];
  }

  getAllTokens(): { placeId: string; token: Token }[] {
    const result: { placeId: string; token: Token }[] = [];
    for (const [placeId, tokens] of this.marking) {
      for (const token of tokens) {
        result.push({ placeId, token });
      }
    }
    return result;
  }

  hasTokenForInitiative(initiativeId: string): boolean {
    for (const tokens of this.marking.values()) {
      if (tokens.some(t => t.initiativeId === initiativeId)) return true;
    }
    return false;
  }

  findInitiativePlace(initiativeId: string): string | null {
    for (const [placeId, tokens] of this.marking) {
      if (tokens.some(t => t.initiativeId === initiativeId)) return placeId;
    }
    return null;
  }

  // ── Transition logic ─────────────────────────────────

  enabledTransitions(capabilities: Capabilities): TransitionDef[] {
    return this.transitions
      .filter(t => {
        const hasInputs = t.inputPlaces.every(
          p => (this.marking.get(p)?.length || 0) > 0,
        );
        if (!hasInputs) return false;

        if (t.guard) {
          const inputTokens = t.inputPlaces.flatMap(
            p => this.marking.get(p) || [],
          );
          if (!t.guard(inputTokens, capabilities)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.priority || 0) - (a.priority || 0));
  }

  async fire(
    transitionId: string,
  ): Promise<{ consumed: Token[]; produced: Token[] }> {
    const transition = this.transitions.find(t => t.id === transitionId);
    if (!transition)
      throw new Error(`Transition "${transitionId}" not found`);

    const consumed: Token[] = [];
    for (const placeId of transition.inputPlaces) {
      const tokens = this.marking.get(placeId)!;
      const token = tokens.shift();
      if (!token)
        throw new Error(
          `No token in "${placeId}" for transition "${transitionId}"`,
        );
      consumed.push(token);
    }

    let outputDataList: Record<string, any>[];
    try {
      outputDataList = await transition.action(consumed);
    } catch (err) {
      for (let i = 0; i < consumed.length; i++) {
        this.marking.get(transition.inputPlaces[i])!.unshift(consumed[i]);
      }
      throw err;
    }

    const produced: Token[] = [];
    const source = consumed[0];
    for (let i = 0; i < transition.outputPlaces.length; i++) {
      const placeId = transition.outputPlaces[i];
      const extra = outputDataList[i] || {};
      const newToken: Token = {
        id: `${source.id}:${transition.id}`,
        initiativeId: source.initiativeId,
        data: { ...source.data, ...extra },
        createdAt: source.createdAt,
        updatedAt: Date.now(),
      };
      this.marking.get(placeId)!.push(newToken);
      produced.push(newToken);
    }

    console.log(
      `[FIRE] ${transition.name} | consumed=${consumed.length} produced=${produced.length}`,
    );
    return { consumed, produced };
  }

  // ── Persistence ──────────────────────────────────────

  serializeMarking(): Marking {
    const m: Marking = {};
    for (const [placeId, tokens] of this.marking) {
      if (tokens.length > 0) m[placeId] = tokens;
    }
    return m;
  }

  restoreMarking(m: Marking): void {
    for (const p of this.placeIds) {
      this.marking.set(p, []);
    }
    for (const [placeId, tokens] of Object.entries(m)) {
      if (this.placeIds.has(placeId)) {
        this.marking.set(placeId, tokens);
      }
    }
  }

  describeMarking(): string {
    const parts: string[] = [];
    for (const [placeId, tokens] of this.marking) {
      if (tokens.length > 0) {
        parts.push(`${placeId}(${tokens.length})`);
      }
    }
    return parts.join(' | ') || '(empty)';
  }
}
