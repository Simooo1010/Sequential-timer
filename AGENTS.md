# Sequential timer — project instructions

This repository is the application project. Its governing external workflow is [claude-project-playbook](https://github.com/Simooo1010/claude-project-playbook) at commit `9eec0996a77b87fc35adc4530a67149ac833be05`. At each new session and implementation step, read the pinned playbook's `AGENTS.md`, `docs/WORKFLOW.md`, owner guide, and provider adapter, then inspect the current project spec and run the prescribed preflight. Report missing access or incompatible requirements; do not claim compliance without evidence.

Read `MEMORY.md`, `docs/SPEC.md`, and, for design work, `DESIGN-SYSTEM.md`. The spec is a draft until explicitly approved. Do not implement product code before approval. Record material decisions and maintain accurate status in these project documents.

The owner intends Autonomous approval mode after the detailed spec is approved. Until then, specification and design are in progress. Autonomous mode does not waive testing, independent review, dependency approval, or production authorization required by the playbook.

Apply the pinned workflow's model and subagent policy: choose the least costly adequate model and effort, normally no more than three concurrent subagents, and no effort above High without an explicit exception. Astra requires separate explicit approval for each bounded invocation. Report actual observable models and effort and any limitations. Independent production review must be performed by someone other than the implementer.

Keep secrets out of files, commits, output and chat. Do not invent product decisions, test results or approval. Keep the local repository and GitHub synchronized at appropriate verified checkpoints when authorized and possible; do not overwrite remote changes or claim continuous background synchronization. Follow the playbook's branch, draft PR, checks and release rules.
