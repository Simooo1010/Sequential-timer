# Sequential timer — project instructions

This repository is the application project. Its governing external workflow is [claude-project-playbook](https://github.com/Simooo1010/claude-project-playbook) at commit `9eec0996a77b87fc35adc4530a67149ac833be05`. At each new session and implementation step, read the pinned playbook's `AGENTS.md`, `docs/WORKFLOW.md`, owner guide, and provider adapter, then inspect the current project spec and run the prescribed preflight. Report missing access or incompatible requirements; do not claim compliance without evidence.

Read `MEMORY.md`, `docs/SPEC.md`, and, for design work, `DESIGN-SYSTEM.md`. The spec is a draft until explicitly approved. Do not implement product code before approval. Record material decisions and maintain accurate status in these project documents.

The owner intends Autonomous approval mode after the detailed spec is approved. Until then, specification and design are in progress. Autonomous mode does not waive testing, independent review, dependency approval, or production authorization required by the playbook.

Apply the pinned workflow's model and subagent policy: choose the least costly adequate model and effort, normally no more than three concurrent subagents, and no effort above High without an explicit exception. Astra requires separate explicit approval for each bounded invocation. Report actual observable models and effort and any limitations. Independent production review must be performed by someone other than the implementer.

Keep secrets out of files, commits, output and chat. Do not invent product decisions, test results or approval. Keep the local repository and GitHub synchronized at appropriate verified checkpoints when authorized and possible; do not overwrite remote changes or claim continuous background synchronization. Follow the playbook's branch, draft PR, checks and release rules.

## Communication and Visual Explanations

### Writing style

Explain reasoning summaries, decisions, technical findings, and progress reports in English, approximately 80% of the way to ASD-STE100 Simplified Technical English. Use short, clear sentences, consistent terminology, and direct explanations. Avoid unnecessary jargon, verbosity, and ambiguity. Preserve technical accuracy and necessary depth. This is a readability preference, not a requirement for strict ASD-STE100 compliance.

Reply in the user's language when they communicate in another language. Apply the same clarity principles without forcing English. Do not modify source code, tests, commands, logs, API names, or technical identifiers to match this writing style.

### Visual-first explanations for software engineering

Frequently and proactively use visual explanations when they improve understanding, especially for complex coding tasks. Prefer diagrams alongside concise prose rather than long text-only explanations.

Prioritize visuals for:
- Software architecture, components, and dependencies.
- Data flows, synchronization, APIs, and asynchronous operations.
- Algorithms, state machines, and transitions.
- Debugging, root-cause analysis, and execution paths.
- Complex implementation plans and important before/after changes.

Prefer Mermaid flowcharts, sequence diagrams, and state diagrams when supported. Otherwise, use clear ASCII diagrams, tables, or annotated code excerpts.

Create diagrams proactively when useful; do not ask permission for ordinary diagrams. Ground every diagram in inspected code or clearly label it as a proposal. Distinguish verified behavior from assumptions.

For complex implementation steps, consider a diagram during planning, debugging, or final handoff. Skip unnecessary or decorative visuals for trivial changes.

Consider interactive HTML explanations or small visual simulations when static diagrams are insufficient and interaction materially improves understanding. Use them only when supported and within the authorized scope. Do not add project dependencies, files, external API calls, or costs solely for explanations without authorization.

Create explainer videos only when explicitly requested.

### Engineering priorities

Visuals support engineering work; they never replace implementation, testing, verification, technical evidence, required reports, security checks, or approval gates. Keep the communication useful and proportional to the complexity of the task.

## Language

Chat with me in Italian. Write all code, comments, commit messages, docs, config files, skills and subagent prompts in English. Exception: deliverables explicitly meant for Italian readers stay in Italian.
