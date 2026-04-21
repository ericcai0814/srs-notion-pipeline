# srs-notion-pipeline

Claude Code skill pipeline for authoring SRS (Software Requirements Specification)
documents in Markdown and publishing them to Notion.

## What's included

| Directory | Purpose |
|-----------|---------|
| `scripts/` | Node.js / Python automation scripts |
| `skills/` | Claude Code skill definitions (SKILL.md files) |
| `templates/` | Starter templates for new projects |
| `references/` | Writing style guides |

## Skills

| Skill | Trigger | Description |
|-------|---------|-------------|
| `srs-check` | `SRS R00XX` | Review and auto-fix a single requirements file |
| `srs-sync` | `SYNC R00XX` / `SYNC ALL` | Merge individual R files into the master document |
| `srs-publish-notion` | `PUBLISH` | Publish the master document to a Notion page |
| `srs-new-batch` | `srs-new-batch` | Scaffold a new SRS batch directory |
| `srs-setup` | `srs-setup` | One-time project setup wizard |
| `srs-onboard` | `srs-onboard` | Onboard a new collaborator |
| `notion-doc-writing` | (used internally) | Notion block format rules |

## Quick start

```bash
# 1. Copy this pipeline into your project's .claude/ directory
cp -r scripts skills templates references  /path/to/your-project/.claude/

# 2. Set up your Notion token (interactive)
node scripts/setup-secret.js

# 3. Initialize mapping config
cp templates/notion-mapping.json.tmpl .claude/notion-mapping.json
# Edit .claude/notion-mapping.json with your Notion page IDs

# 4. Scaffold a new batch
node scripts/scaffold-batch.js 3-B
```

## Requirements

- Node.js >= 18
- Python 3 + `uv` (for Notion publish only: `brew install uv`)
- `NOTION_TOKEN` environment variable (Notion Integration token)

## Workflow

```
Edit src/R00XX_*.md
    ↓
SRS R00XX   ← srs-check: review & auto-fix
    ↓
SYNC R00XX  ← srs-sync: merge into master doc
    ↓
PUBLISH     ← srs-publish-notion: push to Notion
```

## Security

- Never commit `.mcp.json` with a literal token
- Run `node scripts/setup-secret.js` to write your token to `~/.zshrc` (macOS/Linux)
  or PowerShell profile (Windows)
- See `templates/mcp.json.tmpl` for the `.mcp.json` structure
