# Monthly flaky-test hunt (vitest)

Sapir 16/12/2026 (thread «Fix flaky sign-in resume tests», MEH-4431): once a
month, run the whole vitest suite the way a slow CI runner runs it, so a
flaky test is found on our side before it goes red on a PR.

## What runs it

[vitest-flaky](https://github.com/sansanth/vitest-flaky) 0.4.0 (MIT, no
dependencies, no network or file access in its code; read 16/12/2026). It:

- fires the app's own timeouts early (a library's too), keeps the tests' own;
- resumes the test up to 100 ms late after every `findBy` / `waitFor`;
- shuffles files and tests, and prints a seed that replays a failure;
- holds the app's intervals and clears its leftover timers at the end of a file.

It is **not** a project dependency (`frontend/package.json` is not edited from
a thread, and a two-month-old package with one maintainer stays out of the
install). The run downloads the pinned tarball into a scratch folder and
checks its integrity first:

```
sha512-rdufKAIGeDIbD+VrUP9eKGLIaEYIPnW0XQ1Y6nCHDosYMiDiciWPuAI5ybFTAi0ObheOmWnhOPO7x3GXN3QyGg==
```

A new version is read before it is used (rule 45; same check as above), and
this file gets its new integrity line.

## How to run it (cloud sandbox, from `frontend/`)

1. `mkdir -p $SCRATCH/vf && cd $SCRATCH/vf && npm pack vitest-flaky@0.4.0`,
   then compare `npm view vitest-flaky@0.4.0 dist.integrity` and the tarball's
   own hash with the line above; stop if they differ. `tar xzf` it.
2. In `frontend/qa-scratch/` (untracked, outside every test glob, rule 42):
   - `stress-setup.js`: import `holdBackgroundIntervals`, `installStress`,
     `clearAppTimersAtEnd` from `$SCRATCH/vf/package/dist/index.js` and call
     them as the package README shows (`testingLibrary: { configure, getConfig }`
     from `@testing-library/react`, `afterAll` from vitest).
   - `vitest.vf.mjs`: the normal `vitest.config.js` with coverage off and
     `setupFiles: ["./__tests__/setup.js", "./qa-scratch/stress-setup.js"]`.
3. Run three rounds, each on its own seed:
   `VITEST_FLAKY=1 VITEST_FLAKY_SEED=<n> npx vitest run --config qa-scratch/vitest.vf.mjs --sequence.shuffle --sequence.seed=<n>`
   (about 16 minutes a round in the sandbox).
4. Every failure: rerun that file alone with the same seed. Reproduced → it is
   a flaky test, and testing.md «A card is not the end» applies: find the
   cause and fix it the same day (no more retries, no longer timeout, no skip).
   Not reproduced → write down the seed and the test, run the file 10 more
   times; still nothing → report it as «חשד, לא מאומת».
5. Also read the `[waitfor-last-check] saved after N turn(s)` lines from a
   normal run (PR #6654): each names a test that lost its 1 s budget to a pause.

## Results

| Date | Seeds | Failed tests | What was fixed |
|---|---|---|---|
| 16/12/2026 | 4242 (one round, whole suite, shuffled) | 25 of 16153. 4 in register tests failed only with early timers; 21 in 12 files failed only in a shuffled order | Register: the identity check's POST (600 ms debounce) was counted as the registration POST, fixed in PR #6664. Order: each test now resets what an earlier one left (follow-up PR) |

Two kinds of failure, told apart by rerunning the failing files once with
`--sequence.shuffle --sequence.seed=<n>` and no stress setup: a test that
still fails depends on the order (state left by an earlier test); one that
passes depends on timing.
