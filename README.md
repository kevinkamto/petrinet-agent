# Petri Net Agent

A deterministic, observable, stage-gated AI agent architecture using **Colored Petri Nets**.

This is not a chatbot. This is a **business process engine** that uses LLMs as transition functions. Every task flows through a deterministic pipeline with policy-controlled gates, tool access restrictions per stage, and full state persistence.

## Why This Exists

Traditional AI agents are stateless — they forget everything between messages, have no concept of "energy management," and mix reasoning with execution in unpredictable ways.

This architecture solves three problems:

1. **State Management**: If the system crashes mid-task, it resumes exactly where it stopped.
2. **Safety**: Tools are gated by stage. Research can search the web but can't write files. Execution can write files but can't search. Verification can only read.
3. **Observability**: You can inspect the "marking" (token positions) at any time to see exactly what the agent is doing.

## Architecture

```
┌──────────┐    ┌──────────┐    ┌────────────┐    ┌──────────┐    ┌──────────┐    ┌──────┐
│  INTAKE  │───▶│ PLANNED  │───▶│ RESEARCHED │───▶│ EXECUTED │───▶│ VERIFIED │───▶│ DONE │
└──────────┘    └──────────┘    └────────────┘    └──────────┘    └──────────┘    └──────┘
   t_plan          t_research       t_execute        t_verify       t_complete
   (LLM)           (LLM+Web)       (LLM+Files)      (LLM+Read)    (no LLM)
```

### Components

| Component | File | Purpose |
|-----------|------|---------|
| **Petri Net Engine** | `src/petri-net.ts` | Core engine: places, tokens, transitions, guards, firing logic |
| **Workflow** | `src/workflow.ts` | Task pipeline definition with stage-gated tool access |
| **FSM** | `src/fsm.ts` | Time-based operating modes (SLEEP, MONITOR, ALIGN, FOCUS, WIND_DOWN) |
| **Policy** | `src/policy.ts` | Pure-function rules that gate what transitions can fire |
| **Tools** | `src/tools.ts` | Tool registry with stage-level access control |
| **LLM** | `src/llm.ts` | Ollama integration (pluggable to any provider) |

### Operating Modes (FSM)

The agent's capabilities change based on the current mode:

| Mode | Hours | Can Execute | Can Publish | Purpose |
|------|-------|-------------|-------------|---------|
| SLEEP | 0-4 | ❌ | ❌ | Background maintenance only |
| MONITOR | 4-8 | ❌ | ❌ | Observation, no action |
| ALIGN | 8-12 | ✅ | ✅ | Planning and research |
| FOCUS | 12-16 | ✅ | ✅ | Full execution capability |
| WIND_DOWN | 16-20 | ❌ | ✅ | Wrapping up, publishing results |

### Stage-Gated Tools

Each workflow stage has a strict allowlist of tools:

| Stage | Allowed Tools | Rationale |
|-------|--------------|-----------|
| **Plan** | *none* | Pure reasoning — no side effects |
| **Research** | `web_search`, `scrape_web_page` | Can gather info, can't modify anything |
| **Execute** | `write_file`, `create_file`, `execute_code` | Can produce artifacts, can't search |
| **Verify** | `read_file` | Read-back validation only |

## Quick Start

```bash
# Install
npm install

# Run architecture tests (no LLM required)
npm run test:arch

# Run a task through the full pipeline (requires Ollama)
npm start

# Run with a custom task
npx ts-node src/main.ts "Research the history of the internet"
```

### Prerequisites

- **Node.js** 18+
- **Ollama** running locally with a model loaded (default: `qwen3:14b`)

```bash
# Start Ollama with a model
ollama run qwen3:14b
```

## How It Works

### 1. Token Injection
A task enters the system as a **token** placed in the `intake` position. The token carries the task's title, description, and accumulated data.

### 2. Transition Firing
Each tick evaluates which transitions are **enabled** (their input places have tokens AND their guard function passes). The highest-priority enabled transition fires.

### 3. Guard Functions
Guards check the current **capabilities** (derived from the FSM mode). In SLEEP mode, `canExecuteTasks` is false, so no work transitions fire.

### 4. Actions
When a transition fires, it:
1. **Consumes** tokens from input places
2. **Runs** its action function (LLM call + optional tools)
3. **Produces** new tokens in output places with enriched data

### 5. Rollback
If an action throws, consumed tokens are **returned to their original places**. No data is lost.

### 6. Persistence
The marking (token positions + data) can be serialized to JSON and restored later. This enables crash recovery and distributed execution.

## Key Properties

- **Deterministic**: Given the same marking and capabilities, the same transitions are enabled.
- **Conservative**: Tokens are never created or destroyed — only moved between places.
- **Observable**: The marking is a complete snapshot of system state at any point.
- **Interruptible**: Mode changes take effect immediately. A task in mid-execution freezes until the mode allows it to continue.
- **Resilient**: Failed transitions roll back. The system never enters an inconsistent state.

## Example Output

```
═══════════════════════════════════════
  Petri Net Agent — Standalone Runner
═══════════════════════════════════════

Mode: FOCUS | Execute=true Publish=true

📋 Task: "Write a 3-paragraph summary of quantum computing"
   Marking: intake(1)

⏳ Plan...
[FIRE] Plan | consumed=1 produced=1
✅ Plan (12.3s) → planned(1)
   Plan: ["Define quantum computing","Compare with classical","List applications"]

⏳ Research...
[FIRE] Research | consumed=1 produced=1
✅ Research (18.7s) → researched(1)
   Tools: web_search
   Findings: Quantum computing uses qubits that can exist in superposition...

⏳ Execute...
[FIRE] Execute | consumed=1 produced=1
✅ Execute (15.2s) → executed(1)
   Output: Quantum computing represents a fundamental shift...
   Saved: ./artifacts/quantum_computing_summary_1717649000.md

⏳ Verify...
[FIRE] Verify | consumed=1 produced=1
✅ Verify (8.1s) → verified(1)
   Verify: {"quality":"pass","notes":"Clear, well-structured..."}

⏳ Complete...
[FIRE] Complete | consumed=1 produced=1
✅ Complete (0.0s) → done(1)
   🏁 DONE
```

## License

MIT
