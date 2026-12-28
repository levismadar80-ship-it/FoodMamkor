# Pass the branch name into the CI shell as data

State: applied on feature branch via the authorized GitHub browser editor in `20c578ad45e07c3cf57ace88a13ba9adb49cc5a3`. Staging has not been changed. The committed file matched the local candidate exactly (SHA-256 `bebb514ce809ffc240034f216286854a2840d36f4eab908fc8db7debbfb57eff`).

The existing branch-name gate interpolated the GitHub expression in its shell script. Use the step environment for this value, following [GitHub's Actions guidance](https://docs.github.com/en/actions/reference/security/secure-use#good-practices-for-mitigating-script-injection-attacks); the quoted shell variable is still matched against the original branch convention. Triggers, condition, required context, pattern, error path and permissions are unchanged.

Checks: pinned actionlint 1.7.12 (release checksum verified) reports no findings on the resulting workflow with optional external linters disabled; it reported the pre-existing input warning on the base. Six local branch-name fixtures verify existing allowed shapes and ordinary rejection. YAML parsing confirms all other jobs and workflow settings are unchanged. No attempts to reproduce attacks and no production action.
