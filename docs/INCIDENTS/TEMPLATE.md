# Incident: <what broke, in a user's words> (MEH-XXXX), YYYY-MM-DD

> Copy this file to `docs/INCIDENTS/YYYY-MM-<slug>.md`. When one is needed and
> why: `.claude/rules/code-change.md` rule 50. No names and no blame: write what
> the system allowed, not who did it.

## What users saw
<!-- Which screen, how many people or businesses, from when to when. -->

## How we found out
<!-- An alert, a test, or a person. If a person: what should have told us first? -->

## Root cause
<!-- Ask «why did that happen?» until the answer is something we can change in
     code, a test, a guard or a default. Evidence: file:line, log, run link. -->

## Actions

| Type | Action | Owner (thread or person) | Card or PR | Done when |
|---|---|---|---|---|
| Mitigate | <!-- what stopped the damage --> | | | |
| Repair | <!-- what fixed this case --> | | | |
| Prevent | <!-- what makes this kind of bug impossible or red in CI --> | | | |
| Detect | <!-- what tells us next time, before a user does --> | | | |

A table with no **Prevent** row is not finished. Either fill it or say why
nothing can prevent it.
