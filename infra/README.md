# RINX AWS / Infrastructure work area

**Start here** for system architecture, deployment status, and ops runbooks.

| Document | Purpose |
|----------|---------|
| [ARCHITECTURE-AND-OPS.md](./ARCHITECTURE-AND-OPS.md) | Full architecture, data flows, AWS inventory, phased rollout |
| [FUTURE-ARCHITECTURE.md](./FUTURE-ARCHITECTURE.md) | Future-proofing: Anedot donor ingest, event plane, agent swarm |
| [LATEST-STATUS.json](./LATEST-STATUS.json) | Machine-readable snapshot — last step, next step, ARNs |
| [SESSION-LATEST.json](./SESSION-LATEST.json) | Grok session ID + Anedot/Zapier capture for resume |
| [../SESSION-RETURN.md](../SESSION-RETURN.md) | One-page human session resume |
| [../docs/CONTEXT-PORT.md](../docs/CONTEXT-PORT.md) | Session handoff — bootstrap prompt + recovery checklist |
| [../docs/ANEDOT-ZAPIER-EXPLORATION.md](../docs/ANEDOT-ZAPIER-EXPLORATION.md) | Anedot + Zapier use cases; programmatic donate wiring |
| [snapshots/README.md](./snapshots/README.md) | Pre-deploy rollback snapshots (`scripts/snapshot-live-state.ps1`) |
| [terraform/README.md](./terraform/README.md) | Terraform layout and `api.rinx.win` staging commands |

**AWS copy (same content):**

```
s3://rinx-s3-nc-vote-data-bucket-1/ops/architecture/
```

Refresh S3 after local edits:

```powershell
pwsh C:\dev\rinx\scripts\publish-ops-docs.ps1
```