# Documentation

## Start here

| Document | Purpose |
| --- | --- |
| [Project overview](../README.md) | Features, downloads and keyboard shortcuts |
| [Contributing](../CONTRIBUTING.md) | Setup, repository layout and verification commands |
| [Version history](../VERSIONS.md) | Release history |
| [Addon development](ADDON_DEVELOPMENT.md) | Addon protocol, security limits and native acceptance |
| [Product](../PRODUCT.md) and [design](../DESIGN.md) | Product direction and visual guidance |
| [Privacy](../PRIVACY.md) and [license](../LICENSE) | Privacy policy and licensing |

## Development

| Document | Purpose |
| --- | --- |
| [Roadmap](development/AIDEO_ROADMAP.md) | Extensibility plans and implementation checkpoints |
| [Technical debt](development/TECHDEBT.md) | Findings, corrections and unresolved work |
| [Feature reference](development/features.md) | Downloads, inspector metering and adaptive recommendations |
| [Requirements](development/requirements.md) | Original PRD and SRS, retained as historical specifications |
| [Unified sources](development/unified-sources.md) | Original implementation record and listener contract |
| [Unified-source reliability plan](development/unified-sources-reliability-plan.md) | Later proposal, acceptance matrix and evidence limits |
| [YouTube playback investigation](development/youtube-direct-playback.md) | Extraction flow and decoder investigation |
| [Reliability validation](reliability-validation.md) | Dated verification records and external acceptance limits |

The unified-source documents represent different checkpoints. They are not interchangeable descriptions of current behavior. Test counts and completed-work statements in all historical notes apply only to their recorded checkpoints.

## Release and distribution

- [Latest release notes, v0.9.12](releases/RELEASE_NOTES_v0.9.12.md)
- [All release notes](releases/)
- [Distribution guide](DISTRIBUTION_GUIDE.md)

`docs/index.html`, `style.css`, domain/SEO files, images and `store/` assets publish the website and store materials. They are not disposable documentation exports.

## Local historical material

Ignored local architecture notes are retained in `development/`: `Aideo_Space.md`, `handler.md`, `AI_CONTEXT.md` and `ARCHITECTURE.md`. These may be absent in a fresh clone and are not current engineering authority. Local audit reports, evidence and earlier plans are retained separately rather than mixed into feature documentation.

## Consolidation record

On 13 November 2026:

- Merged `prd.md` and `srs.md` into `development/requirements.md` without removing their requirement text.
- Merged `download-plan.md`, `inspector-meter-plan.md` and `recommendations.md` into `development/features.md`, preserving dated results and unverified acceptance limits.
- Grouped eight release-note documents under `releases/` and moved four local historical references into `development/`.
- Removed generated `graphify-out/` and `notebooklm_packs/` exports. The NotebookLM export scripts remain available.
- Left source code, secrets, dependencies, build outputs, installers, nested repositories, roadmap/debt work and audit evidence intact.
