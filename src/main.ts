/**
 * Main entry point: standalone Petri Net agent.
 *
 * Drives a single initiative through all 5 stages:
 *   intake → planned → researched → executed → verified → done
 *
 * Usage: npm start
 */

import { PetriNet, Token } from './petri-net';
import { createWorkflow } from './workflow';
import { GlobalFSM, capabilitiesForMode } from './fsm';
import { LLMService } from './llm';

async function main() {
  console.log('═══════════════════════════════════════');
  console.log('  Petri Net Agent — Standalone Runner');
  console.log('═══════════════════════════════════════\n');

  // 1. Bootstrap
  const llm = new LLMService();
  const fsm = new GlobalFSM();

  // Force FOCUS mode for full capability
  (global as any).AGENT_MODE_OVERRIDE = 'FOCUS';
  const mode = fsm.getCurrentMode();
  const caps = capabilitiesForMode(mode);
  console.log(`Mode: ${mode} | Execute=${caps.canExecuteTasks} Publish=${caps.canPublish}\n`);

  // 2. Build net
  const net = createWorkflow(llm);

  // 3. Inject task
  const task = process.argv[2] || 'Write a 3-paragraph summary of quantum computing';

  const token: Token = {
    id: 'tok_1',
    initiativeId: 'init_1',
    data: {
      title: task,
      description: task,
    },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  net.addToken('intake', token);
  console.log(`📋 Task: "${task}"`);
  console.log(`   Marking: ${net.describeMarking()}\n`);

  // 4. Fire transitions sequentially
  const transitions = ['t_plan', 't_research', 't_execute', 't_verify', 't_complete'];

  for (const tid of transitions) {
    const enabled = net.enabledTransitions(caps);
    const t = enabled.find(e => e.id === tid);

    if (!t) {
      console.log(`❌ ${tid} not enabled. Available: ${enabled.map(e => e.id).join(', ') || 'none'}`);
      break;
    }

    console.log(`⏳ ${t.name}...`);
    const start = Date.now();

    try {
      const { produced } = await net.fire(tid);
      const elapsed = ((Date.now() - start) / 1000).toFixed(1);
      const data = produced[0]?.data || {};

      console.log(`✅ ${t.name} (${elapsed}s) → ${net.describeMarking()}`);

      if (data.plan) console.log(`   Plan: ${JSON.stringify(data.plan).substring(0, 200)}`);
      if (data.toolsUsed?.length) console.log(`   Tools: ${data.toolsUsed.join(', ')}`);
      if (data.findings) console.log(`   Findings: ${data.findings.substring(0, 120)}...`);
      if (data.output) console.log(`   Output: ${data.output.substring(0, 120)}...`);
      if (data.artifactPath) console.log(`   Saved: ${data.artifactPath}`);
      if (data.verification) console.log(`   Verify: ${data.verification.substring(0, 120)}`);
      if (data.completedAt) console.log(`   🏁 DONE`);
      console.log('');
    } catch (err: any) {
      console.log(`❌ ${t.name} failed: ${err.message}\n`);
      break;
    }
  }

  // 5. Report
  console.log('═══════════════════════════════════════');
  const done = net.getTokens('done');
  if (done.length > 0) {
    const r = done[0].data;
    console.log(`Plan: ${r.plan?.length || 0} steps`);
    console.log(`Research: ${r.findings?.length || 0} chars`);
    console.log(`Output: ${r.output?.length || 0} chars`);
    console.log(`Artifact: ${r.artifactPath || 'none'}`);
    console.log(`\n📄 Full Output:\n${r.output || 'none'}`);
  } else {
    console.log('Token did not reach done.');
    console.log(`Final marking: ${net.describeMarking()}`);
  }

  delete (global as any).AGENT_MODE_OVERRIDE;
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
