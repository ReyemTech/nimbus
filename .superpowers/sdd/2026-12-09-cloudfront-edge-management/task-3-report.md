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

## Follow-up review fixes

### RED

Command: `npm test -- --run tests/unit/cloudfront.test.ts`

Result: **6 failed, 87 passed**. The new regression cases reproduced the incomplete reserved-header validation, a whitelist that would exceed 10 headers, and an overlong physical CloudFront Function name.

### GREEN

- `npm test -- --run tests/unit/cloudfront.test.ts` — **128 passed**.
- `npm run typecheck` — passed.
- `npx eslint src/aws/cloudfront.ts tests/unit/cloudfront.test.ts` — passed.
- `npx prettier --check src/aws/cloudfront.ts tests/unit/cloudfront.test.ts` — passed.
- `git diff --check` — passed.

### Fixes

Validated the full current CloudFront Functions viewer-request disallowed/read-only header list and prefixes. Reject viewer-IP policy augmentation when a typed whitelist already has 10 headers, reporting the relevant policy setting path. Physical function names retain their current values when valid and within 64 characters; longer/invalid names use a sanitized prefix and deterministic hash while Pulumi logical names remain unchanged.

AWS references: [CloudFront edge function header restrictions](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/edge-function-restrictions-all.html), [CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html), and [CloudFormation CloudFront Function name constraints](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-cloudfront-function.html).

## Final whole-branch review fixes

### RED

Command: `npm test -- --run tests/unit/cloudfront.test.ts`

Result: **3 failed, 128 passed**. The new tests exposed both hostname slug collisions and the ignored VPC Origin physical endpoint override/tags.

### GREEN

- `npm test -- --run tests/unit/cloudfront.test.ts` — **131 passed**.
- `npm run typecheck` — passed.
- `npx eslint src/cdn/interfaces.ts src/aws/cloudfront.ts tests/unit/cloudfront.test.ts` — passed.
- `npx prettier --check src/cdn/interfaces.ts src/aws/cloudfront.ts tests/unit/cloudfront.test.ts` — passed.
- `git diff --check` — passed.

### Fixes and adoption names

Added `vpcOrigin.endpointName` and per-distribution `originId` physical-name overrides while preserving their existing derived defaults and all Pulumi logical names. CAC-1 adoption must supply the already-deployed values: VPC Origin endpoint `reyemtech-public-signudoc-vpc-origin` (or `${clusterName}-signudoc-vpc-origin`) and distribution origin ID `signudoc-cac-1-traefik-origin`; omitting either retains the Nimbus-derived default and may cause an unexpected CloudFront update. Added pre-registration collision checks across primary and alias hostname slugs, plus caller tags on VPC Origins.

## Endpoint-name validation follow-up

### RED

Command: `npm test -- --run tests/unit/cloudfront.test.ts`

Result: **3 failed, 133 passed**. The tests showed invalid explicit characters were accepted and valid explicit names over 64 characters were rejected.

### GREEN

- `npm test -- --run tests/unit/cloudfront.test.ts` — **136 passed**.
- `npm run typecheck` — passed.
- `npx eslint src/aws/cloudfront.ts tests/unit/cloudfront.test.ts` — passed.
- `npx prettier --check src/aws/cloudfront.ts tests/unit/cloudfront.test.ts` — passed.
- `git diff --check` — passed.

### Fix

Explicit `vpcOrigin.endpointName` values must be non-empty and use ASCII letters, digits, hyphens, or underscores, and are passed to CloudFront unchanged. The existing derived default still truncates to 64 characters for compatibility. Explicit names longer than 64 are accepted because the VPC Origin API docs do not establish that limit; the CloudFront Function limit applies to a different resource.

## Endpoint-name contract and legacy default regression

Added matching interface documentation for ALB and NLB endpoint names, including the accepted explicit character set, unchanged pass-through, no 64-character limit for explicit names, and the legacy truncation rule for omitted defaults. Added a regression test proving a long stack-derived default is truncated to 64 characters. The focused test passed before and after the comment-only API documentation update, confirming existing runtime behavior.

- Focused CloudFront tests — **137 passed**.
- Typecheck, ESLint, Prettier, and `git diff --check` — passed.
