# UI suite

These specs drive the real app: Vite serves the client and Agamemnon answers the
API. They are kept from the Worker version and adapted where the harness changed,
but **the full suite cannot run yet** — see the gap at the end.

```shell
# 1. Run the API
cd ../.. && cd agamemnon && go run . migrate && go run . serve

# 2. Install a browser once
cd ../odysseus && bunx playwright install chromium

# 3. Capture a signed-in session (sign in, then close the window)
bunx playwright codegen --save-storage=tests/e2e/.auth/member.json http://127.0.0.1:5173

# 4. Run the specs
bun run test:e2e
```

`E2E_API_URL` and `E2E_BASE_URL` point the suite at another API or origin, and
`E2E_STATE_DIR` at a different directory of captured sessions. Without a session
file the specs run signed out.

## What changed from the Worker harness

- `setup-auth.ts` was deleted. It built Better Auth sessions straight into D1;
  Agamemnon issues sessions through provider sign-in and has no test-only
  endpoint, so a session is captured once with `playwright codegen` instead.
- Session paths moved from `.wrangler/test-state/` to `tests/e2e/.auth/`, read
  through the shared `state()` helper in `fixtures.ts`.
- `playwright.config.ts` starts `bun run dev` with `VITE_API_URL`, instead of
  applying D1 migrations and starting `wrangler dev`.
- `invitation-delivery.spec.ts` was deleted: it inspected the D1
  `invitation_mail` table through miniflare. Delivery is covered where it now
  happens, by `oracle/agamemnon/tests/feature/mail_test.go`.

## The remaining gap

The specs act as many different people, so they need many sessions at once:

```text
boardonly  contributor  departing  directory  directory-presence  expired-guest
joiner     late         links      links-presence  outside         peer
pending    policyAdmin  policyMember  policyOwner  sharingadmin    sharingowner
unverified unverifiedadmin  visitor
```

Capturing 22 sessions by hand is not practical, and the Worker version did not
have to: it inserted rows into D1 directly. Making this suite run means giving
Agamemnon a seeding path for local and test environments — a guarded command
that creates users, memberships and sessions — and then generating this list.

Until that exists: `bun run check` runs the unit tests and skips this suite, and
the API's own behaviour is covered by the Go feature tests.
