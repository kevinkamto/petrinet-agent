/**
 * Architecture validation: tests the Petri Net's structural guarantees
 * without requiring an LLM.
 *
 * Usage: npm run test:arch
 */

import { PetriNet, Token, Capabilities } from './petri-net';
import { createWorkflow } from './workflow';
import { GlobalFSM, capabilitiesForMode } from './fsm';
import { LLMService } from './llm';

let pass = 0;
let fail = 0;

function ok(msg: string) { console.log(`  ✅ ${msg}`); pass++; }
function no(msg: string) { console.log(`  ❌ ${msg}`); fail++; }
function assert(cond: boolean, msg: string) { cond ? ok(msg) : no(msg); }

function makeToken(id: string): Token {
  return {
    id: `tok_${id}`,
    initiativeId: `init_${id}`,
    data: { title: `Task ${id}` },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

// Stub LLM that returns instant deterministic results
class StubLLM extends LLMService {
  constructor() {
    super('stub');
  }
  async invoke(_prompt: string): Promise<string> {
    return '["Step 1", "Step 2", "Step 3"]';
  }
}

async function main() {
  console.log('═══════════════════════════════════════');
  console.log('  Architecture Validation (no LLM)');
  console.log('═══════════════════════════════════════\n');

  const llm = new StubLLM();

  // ── Test 1: Concurrent Ingestion ──────────────────
  console.log('🧪 Test 1: Concurrent Ingestion');
  {
    (global as any).AGENT_MODE_OVERRIDE = 'FOCUS';
    const net = createWorkflow(llm);
    const caps = capabilitiesForMode('FOCUS');

    net.addToken('intake', makeToken('a'));
    net.addToken('intake', makeToken('b'));
    net.addToken('intake', makeToken('c'));

    assert(net.getTokens('intake').length === 3, '3 tokens in intake');
    assert(!net.hasTokenForInitiative('init_nonexistent'), 'Non-existent initiative returns false');

    await net.fire('t_plan'); // fires on first token
    assert(net.getTokens('intake').length === 2, '2 tokens remain in intake after one fire');
    assert(net.getTokens('planned').length === 1, '1 token moved to planned');
  }

  // ── Test 2: SLEEP Blocks Transitions ──────────────
  console.log('\n🧪 Test 2: SLEEP Blocks Transitions');
  {
    const net = createWorkflow(llm);
    const sleepCaps = capabilitiesForMode('SLEEP');

    net.addToken('intake', makeToken('d'));
    const enabled = net.enabledTransitions(sleepCaps);
    assert(enabled.length === 0, 'No transitions enabled in SLEEP mode');
    assert(net.getTokens('intake').length === 1, 'Token unchanged in intake');
  }

  // ── Test 3: Mode Switch Resumes ───────────────────
  console.log('\n🧪 Test 3: Mode Switch Resumes Execution');
  {
    const net = createWorkflow(llm);
    const sleepCaps = capabilitiesForMode('SLEEP');
    const focusCaps = capabilitiesForMode('FOCUS');

    net.addToken('intake', makeToken('e'));

    // SLEEP: blocked
    let enabled = net.enabledTransitions(sleepCaps);
    assert(enabled.length === 0, 'Blocked in SLEEP');

    // FOCUS: enabled
    enabled = net.enabledTransitions(focusCaps);
    assert(enabled.length > 0, 'Enabled in FOCUS');
    assert(enabled[0].id === 't_plan', 'First enabled is t_plan');

    await net.fire('t_plan');
    assert(net.getTokens('planned').length === 1, 'Token advanced after mode switch');
  }

  // ── Test 4: Token Conservation ────────────────────
  console.log('\n🧪 Test 4: Token Conservation');
  {
    const net = createWorkflow(llm);
    const caps = capabilitiesForMode('FOCUS');

    net.addToken('intake', makeToken('f'));
    net.addToken('intake', makeToken('g'));

    function countAll(): number {
      return net.getPlaceIds().reduce((sum, p) => sum + net.getTokens(p).length, 0);
    }

    assert(countAll() === 2, 'Start: 2 total tokens');

    await net.fire('t_plan');
    assert(countAll() === 2, 'After plan: 2 total tokens (conservation holds)');

    await net.fire('t_plan');
    assert(countAll() === 2, 'After 2nd plan: 2 total tokens (conservation holds)');
  }

  // ── Test 5: Error Recovery ────────────────────────
  console.log('\n🧪 Test 5: Error Recovery (rollback on failure)');
  {
    const net = createWorkflow(llm);

    net.addToken('intake', makeToken('h'));

    // Try to fire a transition that doesn't have input tokens
    try {
      await net.fire('t_research'); // needs 'planned' tokens
      no('Should have thrown');
    } catch (err: any) {
      assert(err.message.includes('No token'), `Correct error: ${err.message}`);
    }

    // Token should still be in intake
    assert(net.getTokens('intake').length === 1, 'Token preserved after error');
  }

  // ── Test 6: Serialization ────────────────────────
  console.log('\n🧪 Test 6: Marking Serialization');
  {
    const net = createWorkflow(llm);
    net.addToken('intake', makeToken('i'));
    net.addToken('intake', makeToken('j'));
    await net.fire('t_plan');

    const serialized = net.serializeMarking();
    assert(serialized.intake?.length === 1, 'Serialized: 1 in intake');
    assert(serialized.planned?.length === 1, 'Serialized: 1 in planned');

    // Restore into a new net
    const net2 = createWorkflow(llm);
    net2.restoreMarking(serialized);
    assert(net2.getTokens('intake').length === 1, 'Restored: 1 in intake');
    assert(net2.getTokens('planned').length === 1, 'Restored: 1 in planned');
  }

  // ── Summary ──────────────────────────────────────
  console.log('\n═══════════════════════════════════════');
  console.log(`  Results: ${pass} passed, ${fail} failed`);
  console.log('═══════════════════════════════════════');

  delete (global as any).AGENT_MODE_OVERRIDE;
  process.exit(fail);
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
