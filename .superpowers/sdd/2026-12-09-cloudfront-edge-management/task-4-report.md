# Task 4 report: CloudFront edge documentation

## Delivered

- Updated `src/cdn/README.md` with shared private NLB/Traefik hostname routing, cache defaults and safety, policy behavior and precedence, optional viewer-IP handling, certificate/DNS ownership, and state-safe adoption guidance.
- Expanded `docs/examples/aws.md` with multi-zone Route 53 provider mapping, existing and managed certificate usage, static-path cache opt-in, and the consumer-side Pulumi preview checklist.
- Updated `docs/examples.md` to point readers to CloudFront certificate, cache, and adoption examples.
- Follow-up: added a public custom-origin example and concrete Pulumi logical-name mappings for signudoc and imported ReyemTech DNS adoption, including the A-only signudoc behavior.
- Confirmed the API supports partial address-family name overrides, so A-only adoption does not require an invented AAAA name.
- Follow-up: documented the distinct Pulumi VPC Origin logical name, CloudFront endpoint name, and distribution origin ID; added the current CAC-1 signudoc endpoint/origin values and slug-collision/tag notes.
- Follow-up: clarified that Nimbus creates the CloudFront VPC Origin from the caller's ALB/NLB ARN and does not accept an existing CloudFront VPC Origin ID.
- Follow-up: documented explicit VPC Origin endpoint-name validation and pass-through behavior separately from legacy truncation of the omitted derived default.
- Follow-up: corrected the public-origin secret header to avoid the reserved `x-edge-` prefix and set signudoc DNS publication to A-only explicitly.

## API checks

Checked all documented configuration names and constraints against `src/cdn/interfaces.ts` and the final implementation in `src/aws/cloudfront.ts`. This includes `route53Zones`, zone `provider`, `managedCertificate.validationZones`, distribution/behavior policy fields, `viewerIpHeader`, and `resourceNames`. Confirmed ACM validation CNAME ownership is checked within one call and that certificate ARN reuse is the documented cross-call rule.

## Verification

- `npx prettier --check src/cdn/README.md docs/examples/aws.md docs/examples.md` — passed.
- `git diff --check` — passed.
- `npm run typecheck` — passed.
- No tests were run; no live AWS, CloudFront, certificate, Route 53, or consumer-stack operations were performed.

## Files

- `src/cdn/README.md`
- `docs/examples/aws.md`
- `docs/examples.md`
- `.superpowers/sdd/2026-12-09-cloudfront-edge-management/task-4-report.md`
