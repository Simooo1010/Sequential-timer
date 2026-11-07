# Sequential timer — project instructions

This repository is the application project. Its governing external workflow is [claude-project-playbook](https://github.com/Simooo1010/claude-project-playbook) at commit `9eec0996a77b87fc35adc4530a67149ac833be05`. At each new session and implementation step, read the pinned playbook's `AGENTS.md`, `docs/WORKFLOW.md`, owner guide, and provider adapter, then inspect the current project spec and run the prescribed preflight. Report missing access or incompatible requirements; do not claim compliance without evidence.

Read `MEMORY.md`, `docs/SPEC.md`, and, for design work, `DESIGN-SYSTEM.md`. The spec is a draft until explicitly approved. Do not implement product code before approval. Record material decisions and maintain accurate status in these project documents.

The owner intends Autonomous approval mode after the detailed spec is approved. Until then, specification and design are in progress. Autonomous mode does not waive testing, independent review, dependency approval, or production authorization required by the playbook.

Apply the pinned workflow's model and subagent policy: choose the least costly adequate model and effort, normally no more than three concurrent subagents, and no effort above High without an explicit exception. Astra requires separate explicit approval for each bounded invocation. Report actual observable models and effort and any limitations. Independent production review must be performed by someone other than the implementer.

Keep secrets out of files, commits, output and chat. Do not invent product decisions, test results or approval. Keep the local repository and GitHub synchronized at appropriate verified checkpoints when authorized and possible; do not overwrite remote changes or claim continuous background synchronization. Follow the playbook's branch, draft PR, checks and release rules.

## ASD-STE100-inspired communication style

For owner-facing explanations, reasoning summaries, decisions, and progress reports, follow this writing prompt when responding in English:

> Explain your reasoning and results in English, approximately 80% of the way to ASD-STE100 Simplified Technical English. Use clear, short sentences, consistent terminology, and direct explanations. Preserve technical precision and necessary detail. Avoid unnecessary jargon and verbosity.

This is an approximate readability preference, not a claim of formal ASD-STE100 compliance. When the owner communicates in another language, respond in that language as required by the pinned playbook's `docs/WORKFLOW.md` §11, while using equivalent clarity principles; do not force English. Apply the style to explanatory prose, not to source code, tests, commands, raw logs, API names, technical identifiers, or quoted material. Preserve all mandatory workflow details, technical evidence, approval gates, and hand-off requirements.

## Visual explanations for software engineering

Use explanatory visuals frequently when they improve understanding of complex coding work: architecture, component interactions, data and synchronization flows, timer state transitions, asynchronous behavior, debugging paths, and important before/after changes. Prefer compact Mermaid flowcharts, sequence/state diagrams, or readable ASCII diagrams grounded in inspected code or clearly labeled proposals. Explain decisions in prose too. Skip diagrams for trivial fixes; avoid redundant or decorative visuals. Interactive HTML explanations are optional only when static visuals are insufficient and their creation is within the authorized scope; video explanations require an explicit owner request. Do not add dependencies, costs, app features, or external calls solely for explanation without authorization. The canonical guidance is in the playbook's `docs/WORKFLOW.md` §11.1 on the new playbook revision; because this project pins an older playbook commit, this local paragraph is effective independently until an explicit pin upgrade.
