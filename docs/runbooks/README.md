# Runbooks

Standing operational procedures: what to run, in what order, and what you expect to see. They are not tests and not session state.

| Runbook | When |
|---|---|
| [UPTIME.md](./UPTIME.md) | GitHub opened an `uptime:` issue |
| [MEDIA-RESTORE.md](./MEDIA-RESTORE.md) | Restoring media from a Cloudinary export |
| [dr-drill.md](./dr-drill.md) | Proving a backup restores (MEH-408) |
| [admin-role-recovery.md](./admin-role-recovery.md) | An admin lost their role through the producer-upgrade path (MEH-669) |
| [cloudinary-orphan-cleanup.md](./cloudinary-orphan-cleanup.md) | Cleaning up unreferenced Cloudinary assets (MEH-375) |
| [security-incident.md](./security-incident.md) | A secret leaked, an account was taken over, or personal data was exposed (MEH-3309) |
| [owner-unavailable.md](./owner-unavailable.md) | The owner cannot be reached and something needs one of their accounts |
| [load-testing.md](./load-testing.md) | k6 baseline: before launch, and after the triggers listed inside (MEH-559); run from Actions → «Load test (manual)» (MEH-3564) |
| [skills-sweep.md](./skills-sweep.md) | Before a big release, or a month after the last run: every review skill over the whole site |
| [private-repo-switch.md](./private-repo-switch.md) | Before making the GitHub repo private: what breaks, a safe trial, how to revert (MEH-3568) |

The release checklist lives at [../RELEASE_CHECKLIST.md](../RELEASE_CHECKLIST.md).
