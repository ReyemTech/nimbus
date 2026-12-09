# Task 3 implementation report

## RED

Command: `npm test -- --run tests/unit/cloudfront.test.ts`

Result: **4 failed, 83 passed**. The new assertions failed because ordered policy creation/validation and viewer-IP Function support were missing.

## GREEN

- `npm run typecheck` — passed.
- `npx eslint src/cdn/interfaces.ts src/aws/cloudfront.ts tests/unit/cloudfront.test.ts` — passed.
- `npm test -- --run tests/unit/cloudfront.test.ts` — **87 passed**.
- `npx prettier --check src/cdn/interfaces.ts src/aws/cloudfront.ts tests/unit/cloudfront.test.ts` — passed.
- `git diff --check` — passed.

## Changes

Added ordered-behavior policy definitions and IDs with typed-resource creation, precedence, and ID/object mutual exclusion. Added viewer-IP header injection from `event.viewer.ip`, behavior-wide association, header validation/collision checks, and policy forwarding for Nimbus-managed typed policies. Existing managed origin-request policy behavior forwards the injected header by its `allExcept Host` configuration. External origin-request policy IDs carry a caller-forwarding contract in the interface comments.

Commit: `feat: configure CloudFront behavior policies`
