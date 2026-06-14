# Pre-deploy rollback snapshots

Capture live production state before risky deploys (API + Aurora + Cloudflare bundles).

## Create

```powershell
pwsh C:\dev\rinx\scripts\snapshot-live-state.ps1 -Label <tag>
```

Output: `infra/snapshots/<tag>-<YYYY-MM-DDTHHMMSS>/`

| Artifact | Purpose |
|----------|---------|
| `http-probes.json` | api / www / ops endpoint baselines |
| `ecs-service.json` / `ecs-task-definition.json` | ECS rollback pin |
| `ecr-image-latest.json` | Pre-push image digest |
| `aurora-staff-ops.json` | Job queue + audit summary |
| `bundles-www` / `bundles-ops` | Full CF deploy folder copies |
| `ROLLBACK.md` | Hot rollback commands |
| `post-deploy-verify.json` | Optional post-deploy probe log |

## Latest (PR-16)

`pr-16-pre-deploy-2026-06-12T015516` — taken before PR-16 production deploy (2026-06-13).

Referenced in `infra/LATEST-STATUS.json` → `rollbackSnapshot`.