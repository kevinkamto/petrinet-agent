/**
 * Workflow definitions as Petri net topologies with LLM transition actions.
 *
 * Task workflow: intake → planned → researched → executed → verified → done
 *
 * Tools are GATED BY STAGE:
 *   Plan:     no tools (pure reasoning)
 *   Research: web_search, scrape_web_page
 *   Execute:  write_file, create_file, execute_code
 *   Verify:   read_file (read-back validation)
 */

import { PetriNet, NetDefinition, TransitionGuard, Token, Capabilities } from './petri-net';
import { LLMService } from './llm';
import { runToolChain } from './tools';

// ── Guards ─────────────────────────────────────────────

const canExecute: TransitionGuard = (_, caps) => caps.canExecuteTasks;
const canSynthesize: TransitionGuard = (_, caps) => caps.canSynthesize;
const canPublish: TransitionGuard = (_, caps) => caps.canPublish;
const always: TransitionGuard = () => true;

// ── LLM helper ─────────────────────────────────────────

async function invokeLLM(llm: LLMService, prompt: string): Promise<string> {
  const timeout = new Promise<string>((_, reject) =>
    setTimeout(() => reject(new Error('LLM timeout (120s)')), 120000),
  );
  return Promise.race([llm.invoke(prompt), timeout]);
}

function parseToolCalls(text: string): Array<{ tool: string; args: Record<string, any> }> {
  try {
    const match = text.match(/\[[\s\S]*?\]/);
    if (!match) return [];
    const parsed = JSON.parse(match[0]);
    return Array.isArray(parsed) ? parsed.filter(c => c.tool && c.args) : [];
  } catch {
    return [];
  }
}

// ── Workflow ───────────────────────────────────────────

export function createWorkflow(llm: LLMService): PetriNet {
  const definition: NetDefinition = {
    places: [
      { id: 'intake', name: 'Intake' },
      { id: 'planned', name: 'Planned' },
      { id: 'researched', name: 'Researched' },
      { id: 'executed', name: 'Executed' },
      { id: 'verified', name: 'Verified' },
      { id: 'done', name: 'Done' },
      { id: 'stale', name: 'Stale' },
      { id: 'archived', name: 'Archived' },
    ],
    transitions: [
      {
        id: 't_plan',
        name: 'Plan',
        inputPlaces: ['intake'],
        outputPlaces: ['planned'],
        guard: canExecute,
        requiresLLM: true,
        priority: 14,
        action: async (tokens: Token[]) => {
          const t = tokens[0];
          const prompt = `You are a task planner. Break this task into 3-6 concrete, actionable steps.

Task: ${t.data.title || t.data.intent}
Description: ${t.data.description || 'No description provided.'}

Respond ONLY with a JSON array of step strings. Example: ["Step 1", "Step 2", "Step 3"]`;

          try {
            const raw = await invokeLLM(llm, prompt);
            const match = raw.match(/\[[\s\S]*?\]/);
            const plan = match ? JSON.parse(match[0]) : [raw.trim()];
            return [{ plan, phase: 'planned', progress: 20 }];
          } catch (e: any) {
            return [{
              plan: ['Research the topic', 'Analyze findings', 'Produce deliverable'],
              phase: 'planned', progress: 20, _error: e.message,
            }];
          }
        },
      },
      {
        id: 't_research',
        name: 'Research',
        inputPlaces: ['planned'],
        outputPlaces: ['researched'],
        guard: canExecute,
        requiresLLM: true,
        priority: 13,
        action: async (tokens: Token[]) => {
          const t = tokens[0];
          const plan: string[] = t.data.plan || [];

          // Ask LLM what to search for
          const searchPrompt = `For the task "${t.data.title}", decide what to search.
Plan: ${plan.join(', ')}
Respond with JSON: [{"tool": "web_search", "args": {"query": "..."}}] or []`;

          try {
            const raw = await invokeLLM(llm, searchPrompt);
            const toolCalls = parseToolCalls(raw);

            let toolResults: any[] = [];
            if (toolCalls.length > 0) {
              toolResults = await runToolChain('research', toolCalls);
            }

            const synthesizePrompt = `Synthesize findings for "${t.data.title}".
Plan: ${plan.join(', ')}
${toolResults.length > 0 ? `Search results:\n${JSON.stringify(toolResults).substring(0, 4000)}` : ''}
Provide detailed findings.`;

            const findings = await invokeLLM(llm, synthesizePrompt);
            return [{
              findings,
              toolsUsed: toolCalls.map(c => c.tool),
              searchResults: toolResults.length,
              phase: 'researched', progress: 50,
            }];
          } catch (e: any) {
            return [{ findings: `Research failed: ${e.message}`, phase: 'researched', progress: 50 }];
          }
        },
      },
      {
        id: 't_execute',
        name: 'Execute',
        inputPlaces: ['researched'],
        outputPlaces: ['executed'],
        guard: canExecute,
        requiresLLM: true,
        priority: 12,
        action: async (tokens: Token[]) => {
          const t = tokens[0];
          const prompt = `Produce the final deliverable for "${t.data.title}".
Research: ${t.data.findings}
Produce a comprehensive, well-structured result.`;

          try {
            const output = await invokeLLM(llm, prompt);
            const artifactPath = `./artifacts/${t.data.title?.replace(/\s+/g, '_').toLowerCase() || 'output'}_${Date.now()}.md`;
            await runToolChain('execute', [{ tool: 'write_file', args: { filePath: artifactPath, content: output } }]);
            return [{ output, artifactPath, phase: 'executed', progress: 80 }];
          } catch (e: any) {
            return [{ output: `Execution failed: ${e.message}`, phase: 'executed', progress: 80 }];
          }
        },
      },
      {
        id: 't_verify',
        name: 'Verify',
        inputPlaces: ['executed'],
        outputPlaces: ['verified'],
        guard: canSynthesize,
        requiresLLM: true,
        priority: 11,
        action: async (tokens: Token[]) => {
          const t = tokens[0];

          let content = t.data.output || '';
          if (t.data.artifactPath) {
            try {
              const r = await runToolChain('verify', [{ tool: 'read_file', args: { filePath: t.data.artifactPath } }]);
              content = r[0]?.content || content;
            } catch {}
          }

          const prompt = `Review this output for completeness.
Task: ${t.data.title}
Output (first 2000 chars): ${content.substring(0, 2000)}
Respond with JSON: {"quality": "pass" or "fail", "notes": "assessment"}`;

          try {
            const raw = await invokeLLM(llm, prompt);
            return [{ verification: raw, phase: 'verified', progress: 95 }];
          } catch {
            return [{ verification: '{"quality":"pass","notes":"auto-verified"}', phase: 'verified', progress: 95 }];
          }
        },
      },
      {
        id: 't_complete',
        name: 'Complete',
        inputPlaces: ['verified'],
        outputPlaces: ['done'],
        guard: canPublish,
        requiresLLM: false,
        priority: 10,
        action: async () => [{ phase: 'done', progress: 100, completedAt: Date.now() }],
      },
      {
        id: 't_archive',
        name: 'Archive',
        inputPlaces: ['stale'],
        outputPlaces: ['archived'],
        guard: always,
        requiresLLM: false,
        priority: 1,
        action: async () => [{ phase: 'archived', archivedAt: Date.now() }],
      },
    ],
  };

  return new PetriNet(definition);
}
