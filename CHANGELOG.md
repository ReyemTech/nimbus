# [4.0.0](https://github.com/ReyemTech/nimbus/compare/v3.36.0...v4.0.0) (2026-12-19)


### Features

* remove Rackspace Spot provider ([6eaf0da](https://github.com/ReyemTech/nimbus/commit/6eaf0da8d7b2b9019c664242cc69d7e1a5c849ad))


### BREAKING CHANGES

* Remove the Rackspace Spot provider and its public API.

# [3.36.0](https://github.com/ReyemTech/nimbus/compare/v3.35.0...v3.36.0) (2026-12-16)


### Features

* support Argo CD delivery for Headlamp and Tailscale ([2ee0a94](https://github.com/ReyemTech/nimbus/commit/2ee0a943188eb37f508cc936dda34563eb6f81cc))

# [3.35.0](https://github.com/ReyemTech/nimbus/compare/v3.34.0...v3.35.0) (2026-12-16)


### Bug Fixes

* **observability:** show per-alert status in HTML emails ([32499ef](https://github.com/ReyemTech/nimbus/commit/32499ef99ffb6ad23b8c1944ad2f6ba5e8a38a6d))


### Features

* **observability:** add readable Alertmanager email templates ([19e7878](https://github.com/ReyemTech/nimbus/commit/19e78785dd18d69d412afcdff8ecf44221874c53))

# [3.34.0](https://github.com/ReyemTech/nimbus/compare/v3.33.0...v3.34.0) (2026-12-16)


### Bug Fixes

* **observability:** preserve Prometheus PVC mount settings ([e1ff34f](https://github.com/ReyemTech/nimbus/commit/e1ff34fa33ac5bf96c481331f068282746df8455))


### Features

* **observability:** add Prometheus retention and safe PVC resize ([d413892](https://github.com/ReyemTech/nimbus/commit/d413892a4fb43f5b7707536ea8737a9b8ed1572b))

# [3.33.0](https://github.com/ReyemTech/nimbus/compare/v3.32.0...v3.33.0) (2026-12-11)


### Bug Fixes

* **cdn:** preserve viewer function snippet source ([d8de2b2](https://github.com/ReyemTech/nimbus/commit/d8de2b264df5d7f322f63536458c5255436d5e32))


### Features

* **cdn:** support custom viewer request functions ([f1c8160](https://github.com/ReyemTech/nimbus/commit/f1c8160d8a2169e32ae4133c0d14355339ffdf7a))

# [3.32.0](https://github.com/ReyemTech/nimbus/compare/v3.31.0...v3.32.0) (2026-12-11)


### Features

* **cdn:** preserve adopted CloudFront settings ([4999ff5](https://github.com/ReyemTech/nimbus/commit/4999ff50a7012c02fb4e60fa7a527accfe9062cd))

# [3.31.0](https://github.com/ReyemTech/nimbus/compare/v3.30.0...v3.31.0) (2026-12-10)


### Bug Fixes

* validate CloudFront origin ingress configuration ([2104b41](https://github.com/ReyemTech/nimbus/commit/2104b4159cf25679fc3ab33730be24792f692eb8))


### Features

* support external CloudFront origin ingress ([3fe049b](https://github.com/ReyemTech/nimbus/commit/3fe049ba47be36345a1243a8acb0d97564818a83))

# [3.30.0](https://github.com/ReyemTech/nimbus/compare/v3.29.0...v3.30.0) (2026-12-10)


### Bug Fixes

* allow partial CloudFront DNS name overrides ([2dd7211](https://github.com/ReyemTech/nimbus/commit/2dd721181ba026320a76ccece33cd1d6344da558))
* harden CloudFront viewer IP handling ([a8d415d](https://github.com/ReyemTech/nimbus/commit/a8d415d6c9bfb6b6b641a4180e37a87afe5cfe15))
* preserve CloudFront adoption identities ([f50362e](https://github.com/ReyemTech/nimbus/commit/f50362e3cfaa44a075a0b3b3aeba10e9bc89aa68))
* preserve private origin host headers ([c898aa3](https://github.com/ReyemTech/nimbus/commit/c898aa38aec45ba5ee23b7d92c7308b32adf7f65))
* validate CloudFront DNS ownership ([6c437a1](https://github.com/ReyemTech/nimbus/commit/6c437a13b3c12eef5271777e77c2342b93e70229))
* validate CloudFront origin listeners and auth headers ([37a7021](https://github.com/ReyemTech/nimbus/commit/37a702166054f25a3c4b927aa47981cf302b2750))
* validate explicit VPC origin endpoint names ([6947ea7](https://github.com/ReyemTech/nimbus/commit/6947ea79c3a1ffa652bc468e51d2324f3c3c24c6))


### Features

* add CloudFront edge configuration options ([5cd41e8](https://github.com/ReyemTech/nimbus/commit/5cd41e8930dfc955276d0dafff78c3a40d87ea72))
* configure CloudFront behavior policies ([4798cfe](https://github.com/ReyemTech/nimbus/commit/4798cfec86143053d8f5401ba2269541a6286e37))
* manage CloudFront certificates and DNS ([e5628f1](https://github.com/ReyemTech/nimbus/commit/e5628f145319fa154b7b0da2a410274b15f77253))

# [3.29.0](https://github.com/ReyemTech/nimbus/compare/v3.28.0...v3.29.0) (2026-12-09)


### Bug Fixes

* **platform:** align the CloudFront listener and container ports ([5a90ef3](https://github.com/ReyemTech/nimbus/commit/5a90ef3f0be761b7202c51a0ba2a509d51f604c1))
* **platform:** apply robots block to CloudFront entrypoint ([3cfdbc7](https://github.com/ReyemTech/nimbus/commit/3cfdbc7df0f3dd13723c3d47316cc72574e9cd35))
* **platform:** harden CloudFront CIDRs and resolve Helm ports ([1f05ead](https://github.com/ReyemTech/nimbus/commit/1f05ead8e0365874db21762d0f905620299a408f))
* **platform:** keep the opted-in CloudFront entrypoint active ([ee355de](https://github.com/ReyemTech/nimbus/commit/ee355dedb19f2a7f01aeb54a48c006afe158d928))
* **platform:** preserve HTTP on the CloudFront entrypoint ([f2715c8](https://github.com/ReyemTech/nimbus/commit/f2715c84250f26fb90b8bcb6fcf6b598bb972c03))


### Features

* **aws:** expose private subnet CIDRs on EKS clusters ([010c674](https://github.com/ReyemTech/nimbus/commit/010c6749a64c97185c132c0aa09f3d4a9c459a7e))
* **platform:** add trusted CloudFront Traefik entrypoint ([48c36db](https://github.com/ReyemTech/nimbus/commit/48c36db6d6fe10844d0033724a1154db33f69ced))

# [3.28.0](https://github.com/ReyemTech/nimbus/compare/v3.27.0...v3.28.0) (2026-12-08)


### Features

* **operator/cnpg:** expose secret connection URI output ([362060e](https://github.com/ReyemTech/nimbus/commit/362060e587545c581f262d1b2bf49c6c2d151a7c))

# [3.27.0](https://github.com/ReyemTech/nimbus/compare/v3.26.1...v3.27.0) (2026-12-08)


### Features

* **operator/cnpg:** manage database extensions declaratively ([12c7bb6](https://github.com/ReyemTech/nimbus/commit/12c7bb654df4c3e2f7a053c4cd4b926cf5d19985))

## [3.26.1](https://github.com/ReyemTech/nimbus/compare/v3.26.0...v3.26.1) (2026-12-07)


### Bug Fixes

* **aws:** propagate CA node metadata to ASGs ([5fb1e1c](https://github.com/ReyemTech/nimbus/commit/5fb1e1cd74bb3c80c247ea6581fd0e63e9b250a8))
* **aws:** validate CA ASG tag quotas ([97d6c72](https://github.com/ReyemTech/nimbus/commit/97d6c728388d21d816bdcae31da69ebc4d2d0b93))

# [3.26.0](https://github.com/ReyemTech/nimbus/compare/v3.25.0...v3.26.0) (2026-12-07)


### Features

* **aws:** configure Karpenter root volumes ([9aacafd](https://github.com/ReyemTech/nimbus/commit/9aacafd4faa17e33de36be11f55692d5343a8ecb))

# [3.25.0](https://github.com/ReyemTech/nimbus/compare/v3.24.1...v3.25.0) (2026-12-07)


### Bug Fixes

* **aws:** validate Karpenter consolidation durations ([b3edc3e](https://github.com/ReyemTech/nimbus/commit/b3edc3ec1ac4758ca359a9a3e215aed093e9e08b))


### Features

* **aws:** expose Karpenter consolidation controls ([d006c35](https://github.com/ReyemTech/nimbus/commit/d006c35147527fe8a3695ab271b27d605746d7c5))
* **aws:** expose Karpenter disruption budgets ([8cdcbd9](https://github.com/ReyemTech/nimbus/commit/8cdcbd9111e78d60a0b425cf9f84d82be30e1966))

## [3.24.1](https://github.com/ReyemTech/nimbus/compare/v3.24.0...v3.24.1) (2026-12-07)


### Bug Fixes

* **aws:** apply managed node pool taints ([27cc43b](https://github.com/ReyemTech/nimbus/commit/27cc43b6bbc2abcc171674e1ff7d36efb402b771))
* **aws:** validate node pool taints ([1c46aa0](https://github.com/ReyemTech/nimbus/commit/1c46aa0127cf4080da44f8b3d8a2bad347963db3))

# [3.24.0](https://github.com/ReyemTech/nimbus/compare/v3.23.0...v3.24.0) (2026-12-05)


### Features

* **aws:** expose unready-node scale-down control ([6d3d953](https://github.com/ReyemTech/nimbus/commit/6d3d953217b37adb576bc6b08fe71619e66e7f12))

# [3.23.0](https://github.com/ReyemTech/nimbus/compare/v3.22.0...v3.23.0) (2026-12-04)


### Bug Fixes

* **platform:** export Vault policy types from root ([6eb61cc](https://github.com/ReyemTech/nimbus/commit/6eb61cc6a2d28c69f19f43e40c5382770498d0cb))
* **vault:** reject normalized policy name collisions ([a9a71b9](https://github.com/ReyemTech/nimbus/commit/a9a71b951326c7c4b792b1e16e368ad56e10158c))


### Features

* **platform:** add declared Vault ACL policies ([5753bb6](https://github.com/ReyemTech/nimbus/commit/5753bb6e17625c6cf0c2a622d7e37b7b5a27974d))
* **vault:** add opt-in ESO read-all access ([aeeba04](https://github.com/ReyemTech/nimbus/commit/aeeba04b11bc145018193ae810f83c0a1f40a429))

# Unreleased

### Features

* **platform:** support declared Vault userpass ACL policies
* **vault:** add opt-in read access for ESO across the KV-v2 mount

# [3.22.0](https://github.com/ReyemTech/nimbus/compare/v3.21.0...v3.22.0) (2026-12-01)


### Features

* **vault:** persist recovery shares in Secrets Manager ([bcf7072](https://github.com/ReyemTech/nimbus/commit/bcf70720de801d88aa119b72505e0fc050267f3f))

# [3.21.0](https://github.com/ReyemTech/nimbus/compare/v3.20.0...v3.21.0) (2026-11-30)


### Features

* **vault:** retain managed KMS key for rollback ([289cd45](https://github.com/ReyemTech/nimbus/commit/289cd4547bcfb6744d30eb6f551be0a7b02bf9c2))

# [3.20.0](https://github.com/ReyemTech/nimbus/compare/v3.19.1...v3.20.0) (2026-11-28)


### Bug Fixes

* **vault:** allow scoped userpass auth enable ([cccf225](https://github.com/ReyemTech/nimbus/commit/cccf225e3ca8811314368b5041f502ba4ce26278))
* **vault:** match exact secrets mount ([12e36a5](https://github.com/ReyemTech/nimbus/commit/12e36a57945966c89dd0197f27da612de1a65816))
* **vault:** match exact userpass auth mount ([c2a3b91](https://github.com/ReyemTech/nimbus/commit/c2a3b91d0e41da227270d6df8a6138cff0ac011a))


### Features

* **vault:** reconcile userpass and break-glass access ([8d9237f](https://github.com/ReyemTech/nimbus/commit/8d9237f4a68891bf059ddb36c1e29bcb9e0fd7e2))

## [3.19.1](https://github.com/ReyemTech/nimbus/compare/v3.19.0...v3.19.1) (2026-11-28)


### Bug Fixes

* **vault:** keep bootstrap service account stable ([936a2a5](https://github.com/ReyemTech/nimbus/commit/936a2a5f0b1c74a484ea77a80c09d743699307ad))
* **vault:** make initial bootstrap resumable ([a4dcc3a](https://github.com/ReyemTech/nimbus/commit/a4dcc3aa84dff3c9c60ddc059b32db35268c7d94))
* **vault:** scope ESO Kubernetes authentication ([4ba90ac](https://github.com/ReyemTech/nimbus/commit/4ba90ac4e9b58c749123a0191bb5b0b10427afde))
* **vault:** separate bootstrap and ESO audiences ([2298360](https://github.com/ReyemTech/nimbus/commit/229836028d9ab2e8ee0b5b1a9d4f81bd1c02feb3))

# [3.19.0](https://github.com/ReyemTech/nimbus/compare/v3.18.0...v3.19.0) (2026-11-27)


### Bug Fixes

* **cache:** address Valkey review findings ([47e321b](https://github.com/ReyemTech/nimbus/commit/47e321b9c6994e370722d6fc6d15618b76912c67))
* **cache:** update Valkey connection Secrets ([8758bcd](https://github.com/ReyemTech/nimbus/commit/8758bcd9847182b9362040872d8a833612db3f8e))


### Features

* **cache:** add Valkey Helm engine ([ab10489](https://github.com/ReyemTech/nimbus/commit/ab10489c6902b88c43cc1a876a7c33a9f35e04d7))

# [3.18.0](https://github.com/ReyemTech/nimbus/compare/v3.17.0...v3.18.0) (2026-11-27)


### Bug Fixes

* address Task 3B review findings ([40235e4](https://github.com/ReyemTech/nimbus/commit/40235e4dab110303e90c60fc7b93f34acdff3353))
* check merged kube-state-metrics helm values ([32f2648](https://github.com/ReyemTech/nimbus/commit/32f2648c7e76140370724b23c1cac19e5afee2e6))
* close Task 3B round two findings ([6532e18](https://github.com/ReyemTech/nimbus/commit/6532e182ca84fb40f06615763cf09ba7ec141478))
* complete default PDB coverage and access spread mapping ([aeb3e4b](https://github.com/ReyemTech/nimbus/commit/aeb3e4b207d05b3e0b48d01f479c86e05e5519e3))
* correct access workload availability counts ([ba0bfe7](https://github.com/ReyemTech/nimbus/commit/ba0bfe7a4617406608ca979583b616f60a481385))
* correct workload PDB selectors and Loki replicas ([90edb95](https://github.com/ReyemTech/nimbus/commit/90edb958bde551073ddd43e915ac70246e363925))
* map distributed Loki budgets to microservices ([e123d4f](https://github.com/ReyemTech/nimbus/commit/e123d4fdcaa91ae7688bba5fd5382516a89b67ba))
* merge optional Loki availability settings ([92c4da4](https://github.com/ReyemTech/nimbus/commit/92c4da432d3ac9d29ca577d903dc17d61742ba9a))
* preserve platform chart scheduling values ([f7b165c](https://github.com/ReyemTech/nimbus/commit/f7b165c605c741d882a4cfd8b9e186e5149629e8))
* protect default kube-state-metrics deployment ([0274f37](https://github.com/ReyemTech/nimbus/commit/0274f3758c7a388fed8b107414c8cc673b742704))
* reconcile MariaDB disruption budget changes ([5e225e5](https://github.com/ReyemTech/nimbus/commit/5e225e506ee88b987bb26e02d721173d90467971))
* validate EKS add-on PDB schemas ([7152fbf](https://github.com/ReyemTech/nimbus/commit/7152fbf889699aed8a01b16c1ed3760b4708591a))


### Features

* add disruption budgets to database operators ([d011160](https://github.com/ReyemTech/nimbus/commit/d011160da9f112de80d91744066ee28e4c2f00f2))
* add disruption budgets to observability controllers ([cfd1fcb](https://github.com/ReyemTech/nimbus/commit/cfd1fcb5ceb590bb9c458827f5fa7c7a9b8a7ffe))
* add disruption budgets to observability controllers ([7f94c9e](https://github.com/ReyemTech/nimbus/commit/7f94c9e16f50b5d69e16d131a930674a64f15c7e))
* add platform controller disruption budgets ([0854bc1](https://github.com/ReyemTech/nimbus/commit/0854bc17d7ff3a1e6ceb0678c93f2069ce29ae05))
* add remaining controller disruption budgets ([0b356c2](https://github.com/ReyemTech/nimbus/commit/0b356c2ef5e106a812abcb6dae7daa516a24194a))
* add typed pod disruption budget policy ([2fee0f1](https://github.com/ReyemTech/nimbus/commit/2fee0f136a4f38a5fa3dc58b201a24dfa8a1b2b8))
* protect EKS controllers from voluntary eviction ([bedb20f](https://github.com/ReyemTech/nimbus/commit/bedb20f30e321a177c77ee2909db134e42a323a1))

# [3.17.0](https://github.com/ReyemTech/nimbus/compare/v3.16.2...v3.17.0) (2026-11-26)


### Bug Fixes

* **aws:** handle split DNS cert-manager challenges ([d03f2f2](https://github.com/ReyemTech/nimbus/commit/d03f2f226164f90d5bfb4ad6f0c319757a4d385d))
* **aws:** scope split DNS ownership safely ([760faa8](https://github.com/ReyemTech/nimbus/commit/760faa88dec4aeeb65a323fc0b5ab0a6c31af38d))


### Features

* **aws:** add private Route 53 DNS visibility ([a8d3a6e](https://github.com/ReyemTech/nimbus/commit/a8d3a6e85b10adfcea0ca798202e5277219aff78))

## [3.16.2](https://github.com/ReyemTech/nimbus/compare/v3.16.1...v3.16.2) (2026-11-26)


### Bug Fixes

* **headlamp:** grant comprehensive read-only API access ([8a2bab9](https://github.com/ReyemTech/nimbus/commit/8a2bab96e5b39d0bd0772b8e8d5ef216ed9aed19))

## [3.16.1](https://github.com/ReyemTech/nimbus/compare/v3.16.0...v3.16.1) (2026-11-26)


### Bug Fixes

* **headlamp:** bootstrap dashboard service account auth ([bf33932](https://github.com/ReyemTech/nimbus/commit/bf33932150906d06668d54588af210bd7103b0d9))

# [3.16.0](https://github.com/ReyemTech/nimbus/compare/v3.15.0...v3.16.0) (2026-11-26)


### Bug Fixes

* decode ServiceAccount token Secret data ([7a9bd92](https://github.com/ReyemTech/nimbus/commit/7a9bd920b92abdc2511d778d67c8249036c08c90))
* reject empty namespaced access scopes ([343b279](https://github.com/ReyemTech/nimbus/commit/343b279b1bf8c90c1d7a1c14ebd239c82f80e8e8))


### Features

* add portable ServiceAccount cluster access ([25951a6](https://github.com/ReyemTech/nimbus/commit/25951a6d1be818b11546acb5776049d26ebebf8c))

# [3.15.0](https://github.com/ReyemTech/nimbus/compare/v3.14.1...v3.15.0) (2026-11-25)


### Bug Fixes

* **kubernetes:** scope namespace URNs by provider ([b70a963](https://github.com/ReyemTech/nimbus/commit/b70a9636eef969bbc7e409bf3016dbbba8fa2eff))


### Features

* **platform:** add Headlamp dashboard ([249b674](https://github.com/ReyemTech/nimbus/commit/249b6745df42b41a0eaf07bf8e87baf00feee196))

## [3.14.1](https://github.com/ReyemTech/nimbus/compare/v3.14.0...v3.14.1) (2026-11-25)


### Bug Fixes

* **aws:** allow external-dns zone discovery reads ([d17a3bc](https://github.com/ReyemTech/nimbus/commit/d17a3bcaf65fa9526c65ed6bbddb2c3118e74396))
* **aws:** remove unsupported external-dns addon setting ([68e835f](https://github.com/ReyemTech/nimbus/commit/68e835f491b245e3b9566ec77c2146680075be7e))

# [3.14.0](https://github.com/ReyemTech/nimbus/compare/v3.13.0...v3.14.0) (2026-11-25)


### Bug Fixes

* **aws:** honor provider region and instance tags ([601c1cf](https://github.com/ReyemTech/nimbus/commit/601c1cf11d7437c8d7bac71be39831c9780689f5))


### Features

* **aws:** tag cluster resources for cost allocation ([60f4b0e](https://github.com/ReyemTech/nimbus/commit/60f4b0e68475be8fcb631ddf270bc231cd668f35))

# [3.13.0](https://github.com/ReyemTech/nimbus/compare/v3.12.0...v3.13.0) (2026-11-25)


### Bug Fixes

* **observability:** disable exporter chart dependencies ([328e0c4](https://github.com/ReyemTech/nimbus/commit/328e0c4250d74e45ac5a0300a969a592b98f1839))
* **platform:** create issuer with EKS cert-manager add-on ([656ed36](https://github.com/ReyemTech/nimbus/commit/656ed361b3560d0b0a69be3020b0cd15682d56df))
* **platform:** restart cert-manager after Route53 identity ([3427ad7](https://github.com/ReyemTech/nimbus/commit/3427ad70da13a9e2b5fc8d57ba768db325a8aa07))


### Features

* **eks:** add AWS managed EKS add-ons ([46d086a](https://github.com/ReyemTech/nimbus/commit/46d086aee9b6a8e7b5242110655d18b42a742094))
* **eks:** support community observability add-ons ([a9ef43f](https://github.com/ReyemTech/nimbus/commit/a9ef43f3f343f654c669b954e78921518df5561b))

# [3.12.0](https://github.com/ReyemTech/nimbus/compare/v3.11.0...v3.12.0) (2026-11-25)


### Bug Fixes

* **eks:** address autoscaler review findings ([300c740](https://github.com/ReyemTech/nimbus/commit/300c7403c39fdb59e7640882c23078087f182785))
* **eks:** scope autoscaler discovery to selected pools ([0ff06cb](https://github.com/ReyemTech/nimbus/commit/0ff06cb32296a491efbf7c8fad3278e9b89d763a))
* **eks:** support zero-node fixed pools ([24e8caf](https://github.com/ReyemTech/nimbus/commit/24e8cafd1b6850a79a5ffcaf95b12098194fc7c6))
* **eks:** use deployed region for autoscalers ([34f8dcf](https://github.com/ReyemTech/nimbus/commit/34f8dcfdb8dc2dde9a2dc014ae63d966418b7f94))
* **eks:** use IRSA for Cluster Autoscaler ([f82f528](https://github.com/ReyemTech/nimbus/commit/f82f5283893aa00d210f03c31659fff8b5b5f3b6))


### Features

* **eks:** add opt-in Metrics Server add-on ([bb7a758](https://github.com/ReyemTech/nimbus/commit/bb7a758891db31c4275e5c0a28656c5ee1cff7f5))
* **eks:** add per-pool autoscaling modes ([b0abfa4](https://github.com/ReyemTech/nimbus/commit/b0abfa4746af09d6dda3b64120d0af0b1b2bce2b))

# [3.11.0](https://github.com/ReyemTech/nimbus/compare/v3.10.1...v3.11.0) (2026-11-25)


### Bug Fixes

* align EKS DNS Pod Identity configuration ([3ba2d5f](https://github.com/ReyemTech/nimbus/commit/3ba2d5fde6458fec08f0ed34629129e050562245))


### Features

* **eks:** add Route53 ExternalDNS community add-on ([5d814bb](https://github.com/ReyemTech/nimbus/commit/5d814bb31cfc9c9338ab83f8122da306a02c36d0))

## [3.10.1](https://github.com/ReyemTech/nimbus/compare/v3.10.0...v3.10.1) (2026-11-25)


### Bug Fixes

* **aws:** align EKS provider identity ([839a971](https://github.com/ReyemTech/nimbus/commit/839a9719e7609681547fe61ee98e8b40c0c3152f))
* **aws:** harden EKS foundation provisioning ([3327591](https://github.com/ReyemTech/nimbus/commit/33275912aae5784cbade9cc7ac4f986bf6299d4c))

# [3.10.0](https://github.com/ReyemTech/nimbus/compare/v3.9.0...v3.10.0) (2026-11-24)


### Bug Fixes

* **cdn:** address CloudFront origin review findings ([63c156c](https://github.com/ReyemTech/nimbus/commit/63c156c365533f5529c21174ee3841c22a81af08))


### Features

* **cdn:** add CloudFront VPC Origins ([d929909](https://github.com/ReyemTech/nimbus/commit/d929909ea317124318040dc18bca93412102f89a))
* **cdn:** support NLB VPC Origins ([d1ebf80](https://github.com/ReyemTech/nimbus/commit/d1ebf806f84260cdf6a44ca8dd226c2bebc4b5ad))

# [3.9.0](https://github.com/ReyemTech/nimbus/compare/v3.8.1...v3.9.0) (2026-11-24)


### Features

* **aws:** add EKS access and storage options ([785a5ba](https://github.com/ReyemTech/nimbus/commit/785a5ba3fbacc28dd1b2013fad6de8ca415dd0f8))

## [3.8.1](https://github.com/ReyemTech/nimbus/compare/v3.8.0...v3.8.1) (2026-11-24)


### Bug Fixes

* **operator/cnpg:** raise admission webhook timeouts for hosted control planes ([52bf898](https://github.com/ReyemTech/nimbus/commit/52bf898389705abaa1c2c850fac3085111530b4a))

# [3.8.0](https://github.com/ReyemTech/nimbus/compare/v3.7.0...v3.8.0) (2026-11-23)


### Features

* **release:** publish SPDX SBOM ([4707fbc](https://github.com/ReyemTech/nimbus/commit/4707fbc5e6b094c0b3bf9118ab79da9c8519b2a9))

# [3.7.0](https://github.com/ReyemTech/nimbus/compare/v3.6.3...v3.7.0) (2026-11-20)


### Bug Fixes

* **rackspace:** honor kubeconfig context ([b1337a6](https://github.com/ReyemTech/nimbus/commit/b1337a6082e2517f140d509953079f94d5ad667d))


### Features

* **rackspace:** support existing cluster connections ([5b476ba](https://github.com/ReyemTech/nimbus/commit/5b476bad3848e0193274aaa32e2e3a3706f851f5))

## [3.6.3](https://github.com/ReyemTech/nimbus/compare/v3.6.2...v3.6.3) (2026-09-18)


### Bug Fixes

* **minio:** pull mc from quay.io on a pinned release ([20db3e7](https://github.com/ReyemTech/nimbus/commit/20db3e7c2ecd182f3761a5b68ed7905e7c4a855f))

## [3.6.2](https://github.com/ReyemTech/nimbus/compare/v3.6.1...v3.6.2) (2026-09-05)


### Bug Fixes

* **operator:** let a new MinIO bucket be previewed ([4cd0804](https://github.com/ReyemTech/nimbus/commit/4cd0804e86d5f978c5921c2ea60f0a13fbff6956))

## [3.6.1](https://github.com/ReyemTech/nimbus/compare/v3.6.0...v3.6.1) (2026-09-02)


### Bug Fixes

* **platform:** merge Argo CD Helm values ([bfc5c66](https://github.com/ReyemTech/nimbus/commit/bfc5c66d78682f9143cdeab9630298f5ee209089))

# [3.6.0](https://github.com/ReyemTech/nimbus/compare/v3.5.1...v3.6.0) (2026-09-02)


### Features

* **platform:** classify ReplicaSet vulnerability reports ([fda36e4](https://github.com/ReyemTech/nimbus/commit/fda36e4bb79c02eddda65455622f8f32db9763c3))

## [3.5.1](https://github.com/ReyemTech/nimbus/compare/v3.5.0...v3.5.1) (2026-09-02)


### Bug Fixes

* **platform:** tolerate missing workload kinds ([8b48b7c](https://github.com/ReyemTech/nimbus/commit/8b48b7c66a04462227ce3bfb33b78fc1b42d8a21))

# [3.5.0](https://github.com/ReyemTech/nimbus/compare/v3.4.0...v3.5.0) (2026-09-02)


### Features

* **observability:** show Trivy exposure ([767fe45](https://github.com/ReyemTech/nimbus/commit/767fe4525c3edc47b64602d1a869bfad0f8b5efc))
* **platform:** classify Trivy finding exposure ([ca7ad66](https://github.com/ReyemTech/nimbus/commit/ca7ad66f3c6a49fb6a1b81bc179b997c06f28f46))

# [3.4.0](https://github.com/ReyemTech/nimbus/compare/v3.3.0...v3.4.0) (2026-09-02)


### Features

* **observability:** add Trivy security dashboard ([33015ed](https://github.com/ReyemTech/nimbus/commit/33015edaae7b935fc0aabf41a23219bb4d5b5244))

# [3.3.0](https://github.com/ReyemTech/nimbus/compare/v3.2.1...v3.3.0) (2026-09-02)


### Features

* **platform:** add Trivy Operator scanning ([b6f99af](https://github.com/ReyemTech/nimbus/commit/b6f99af4bb9ed1c6f6cc6beec6db05188c0719e5))

## [3.2.1](https://github.com/ReyemTech/nimbus/compare/v3.2.0...v3.2.1) (2026-08-20)


### Bug Fixes

* **operator:** avoid credential reads during preview ([f5f57f9](https://github.com/ReyemTech/nimbus/commit/f5f57f91a50c951990f88f811531c6e2d7cc6ba3))

# [3.2.0](https://github.com/ReyemTech/nimbus/compare/v3.1.3...v3.2.0) (2026-08-20)


### Features

* **edge:** support ordered cache behaviors ([56037c0](https://github.com/ReyemTech/nimbus/commit/56037c059daa6c6d58b49da61f686226eaae66ab))

## [3.1.3](https://github.com/ReyemTech/nimbus/compare/v3.1.2...v3.1.3) (2026-08-15)


### Bug Fixes

* **edge:** support CloudFront web ACLs ([22f22b3](https://github.com/ReyemTech/nimbus/commit/22f22b3530fd566a7170ba6395a91d8ff805c4ce))

## [3.1.2](https://github.com/ReyemTech/nimbus/compare/v3.1.1...v3.1.2) (2026-08-15)


### Bug Fixes

* **edge:** allow dynamic request methods ([d702a88](https://github.com/ReyemTech/nimbus/commit/d702a88f2a409e70cdd04b68f107725e2200cf15))

## [3.1.1](https://github.com/ReyemTech/nimbus/compare/v3.1.0...v3.1.1) (2026-08-14)


### Bug Fixes

* **edge:** create Route 53 aliases ([ed22697](https://github.com/ReyemTech/nimbus/commit/ed22697777646a9035a1fe5bb8afd6a8ae15e6c8))

# [3.1.0](https://github.com/ReyemTech/nimbus/compare/v3.0.0...v3.1.0) (2026-08-14)


### Features

* **edge:** add trusted CloudFront support ([c7a6bb5](https://github.com/ReyemTech/nimbus/commit/c7a6bb53c3bcac90713822c0bc82c535c17c772e))

# [3.0.0](https://github.com/ReyemTech/nimbus/compare/v2.12.6...v3.0.0) (2026-07-31)


* feat(operator)!: make addRole() required on IDatabaseInstance ([96e0a1b](https://github.com/ReyemTech/nimbus/commit/96e0a1bb5c96b18a13d8dc68ab95eb95e0a0ffd9))


### Bug Fixes

* **cli:** check every attribute DatabaseRole adoption resets ([c3e73a6](https://github.com/ReyemTech/nimbus/commit/c3e73a6580216f10fa37d77e00b0b223886c7420))
* **cli:** parse migrate pre-flight query output as JSON ([0d3c16f](https://github.com/ReyemTech/nimbus/commit/0d3c16f0052a1266096857954f12993909ddc96b))
* **operator/cnpg:** reject addRole() for the database owner ([b9a58b5](https://github.com/ReyemTech/nimbus/commit/b9a58b582eec5e1b675fd652e1322608935bb3b9))
* **operator/cnpg:** reject role names claimed twice on one cluster ([368e377](https://github.com/ReyemTech/nimbus/commit/368e3772d129698d88777a7e24d89bcb1c7f3a74))
* **operator/cnpg:** serialize grant Jobs within a database ([8fab68f](https://github.com/ReyemTech/nimbus/commit/8fab68f8acdbbb65d2c957aa1a3d4ea1007d1813))
* **operator/grants:** grant sequences back for write grants ([e632390](https://github.com/ReyemTech/nimbus/commit/e6323909f293552c8f6900571b3bb4bcf44735b6))
* **operator/grants:** render sequence grants and revokes from one constant ([24c7bb2](https://github.com/ReyemTech/nimbus/commit/24c7bb2a615c027e12d19932a3e32261f5785372))
* **operator/mariadb:** keep Grant CR names distinct after sanitizing ([073861d](https://github.com/ReyemTech/nimbus/commit/073861d37230b831344677e56cd52ffd0cb30adc))
* **operator/mariadb:** key addRole() names on the user@host account ([2228cdf](https://github.com/ReyemTech/nimbus/commit/2228cdfb20a7669afd1dffa6e947b22fa826d66b))
* **operator/mariadb:** merge grants targeting the same table ([dfdd296](https://github.com/ReyemTech/nimbus/commit/dfdd296c1eea9ae279e7abb5d2cafac60a3e370f))
* **operator/mariadb:** reject account identities claimed twice on one instance ([5eb7966](https://github.com/ReyemTech/nimbus/commit/5eb79666e784f83b95d0f6a3ee4bf2d4eaa004db))
* **operator/mariadb:** reject config.owner, name Grant CRs by table ([a38e201](https://github.com/ReyemTech/nimbus/commit/a38e201b75f905c7bac2dcdcbf856ac5c46ed419))
* **operator/mariadb:** resolve a blank host to the operator's default ([cf37aa1](https://github.com/ReyemTech/nimbus/commit/cf37aa10f08e181f979e0fe688e63fc798151b56))
* **operator/mariadb:** validate grant privileges ([dd72666](https://github.com/ReyemTech/nimbus/commit/dd72666fee0448227b51b973a9f254545f67b9a5))
* **operator/neo4j:** reject usernames claimed twice on one deployment ([6c935e1](https://github.com/ReyemTech/nimbus/commit/6c935e16779077f1faf5a8eb2c5b4e0f94700721))
* **operator/neo4j:** sanitize role names used as label values ([52a7f20](https://github.com/ReyemTech/nimbus/commit/52a7f201373fdab5b458fc7cecbbb33fcdf4968a))
* **operator/neo4j:** set a provisioned user's password unconditionally ([ffe3c70](https://github.com/ReyemTech/nimbus/commit/ffe3c70dd734d838b187908fb92d39c88ddb1c5e))
* **operator:** bound derived resource names to the limits Kubernetes enforces ([10fc918](https://github.com/ReyemTech/nimbus/commit/10fc91855fa362e4e2469719b7ed69b8b6e9a1fc))
* **operator:** close dollar-quote injection and revoke-scan gaps in grant compiler ([e380e30](https://github.com/ReyemTech/nimbus/commit/e380e304ad7034619bc9239364786d0d4f19eb22))
* **operator:** keep addRole() resource names distinct after sanitizing ([ab61208](https://github.com/ReyemTech/nimbus/commit/ab61208d0c380351f3d251a9b10afb42510aa4b0))
* **operator:** make credentials username optional, readonly dependsOn ([7e0b231](https://github.com/ReyemTech/nimbus/commit/7e0b231b257f545cd582ffa9d0339908302db19c))
* **operator:** make encoded and unchanged role identities disjoint ([057c8fc](https://github.com/ReyemTech/nimbus/commit/057c8fc54a85429eb91a1fdbd71d487b437d0d4e))
* **operator:** percent-encode connection URI components on all backends ([f675caa](https://github.com/ReyemTech/nimbus/commit/f675caaa7d3592f05c34865493682c54f6656900))
* **operator:** reject blank role and database names ([20702fa](https://github.com/ReyemTech/nimbus/commit/20702fa44eb465fd5505f51f77315cb2f638dd91))
* **operator:** reject engineOptions blocks the running engine cannot honour ([1a027c6](https://github.com/ReyemTech/nimbus/commit/1a027c6e726449efea2eb3f2af78ff6376795e04))
* **operator:** rename misleading test, use ERROR_CODES constant ([5100461](https://github.com/ReyemTech/nimbus/commit/51004616bae15660276531678bdfe8d45e784569))
* **operator:** scope grant Job checksum to full resource identity ([b9c8a51](https://github.com/ReyemTech/nimbus/commit/b9c8a51707c450d86ec4e06941de570fb61d5ed7))
* **operator:** validate grants before claiming the account name ([cab33ec](https://github.com/ReyemTech/nimbus/commit/cab33ecac241de2b0e842ef4155e5ac5b55ec0dc))
* **operator:** validate role names and reject Neo4j environments ([6087a29](https://github.com/ReyemTech/nimbus/commit/6087a29dca69f0afa8048028aa0d53072c3d25d0))


### Features

* **cli:** add read-only migrate pre-flight command ([638ca70](https://github.com/ReyemTech/nimbus/commit/638ca70b1006b9dc3743bc0c2f76e3809d5ee660))
* **operator/cnpg:** add addRole() and reimplement createDatabase on it ([c67bfb2](https://github.com/ReyemTech/nimbus/commit/c67bfb200ad30fa4870fe3ed2926a6f33b1a8e13))
* **operator/cnpg:** replace psql bootstrap Job with Database/DatabaseRole CRDs ([682a950](https://github.com/ReyemTech/nimbus/commit/682a9505adde7d49e8783f247d7d8c658c2bc2b2))
* **operator/mariadb:** add addRole() and reimplement createDatabase on it ([399de49](https://github.com/ReyemTech/nimbus/commit/399de49d4860e2c39d2fe64642b87f8c0c851cd8))
* **operator/neo4j:** add addRole() and stop swallowing GRANT ROLE failures ([c850c42](https://github.com/ReyemTech/nimbus/commit/c850c42604c88188b9a7a0a5f526b5bd34259c44))
* **operator:** add PostgreSQL grant reconciliation job ([e329498](https://github.com/ReyemTech/nimbus/commit/e329498396fd7ba82c4da2203d091fb04bfdeabc))
* **operator:** add PostgreSQL grant SQL compiler ([59cdfa0](https://github.com/ReyemTech/nimbus/commit/59cdfa0e58c06713db70ed1d5ad841ba429ed03d))
* **operator:** add role interfaces and config defaults ([0a8d4d2](https://github.com/ReyemTech/nimbus/commit/0a8d4d2023863b292cd46fedf2af9c08acfcef93))


### BREAKING CHANGES

* `IDatabaseInstance.addRole()` is required. Only code that
implements the interface is affected — realistically test mocks and hand-rolled
fakes; every call site gets strictly better types.

## [2.12.6](https://github.com/ReyemTech/nimbus/compare/v2.12.5...v2.12.6) (2026-07-24)


### Bug Fixes

* **backup:** make replica bucket name globally unique with account ID suffix ([44da6c5](https://github.com/ReyemTech/nimbus/commit/44da6c5f081edd8b1885f04186287b75ebb1a403))
* **image-pruner:** repair crashloop and self-deletion in pruner script ([f711429](https://github.com/ReyemTech/nimbus/commit/f7114292e5036d433bca734cacc249c6f6d57176))

## [2.12.5](https://github.com/ReyemTech/nimbus/compare/v2.12.4...v2.12.5) (2026-05-22)


### Bug Fixes

* populate ArgoCD notification recipient email in app annotations and ConfigMap ([813c993](https://github.com/ReyemTech/nimbus/commit/813c9936b2267bf850fc16a65d2c28a73d04c0a3))

## [2.12.4](https://github.com/ReyemTech/nimbus/compare/v2.12.3...v2.12.4) (2026-05-22)


### Bug Fixes

* also disable notifications.secret.create to avoid Helm/nimbus conflict ([454731f](https://github.com/ReyemTech/nimbus/commit/454731fcbd3c1018b8a255109cbb6892a8af6b8a))
* enable ArgoCD notifications controller in Helm deployment ([9da32b4](https://github.com/ReyemTech/nimbus/commit/9da32b41635080d61e809f641b85702235126ae5))
* image pruner self-image protection, lower thresholds, mariadb backup ephemeral storage ([5967b0d](https://github.com/ReyemTech/nimbus/commit/5967b0d78a85a442010f65207b31e89ac38f05bd))

## [2.12.3](https://github.com/ReyemTech/nimbus/compare/v2.12.2...v2.12.3) (2026-05-02)


### Bug Fixes

* disk-pressure-aware image pruner + lower ephemeral defaults ([94839e1](https://github.com/ReyemTech/nimbus/commit/94839e16d80106012d278eda4e5af41604c2e4eb))
* update image-pruner tests for disk-pressure-aware script ([24ddd01](https://github.com/ReyemTech/nimbus/commit/24ddd01f847f883a8b99557675802d91c582a1e7))

## [2.12.2](https://github.com/ReyemTech/nimbus/compare/v2.12.1...v2.12.2) (2026-04-21)


### Bug Fixes

* **external-secrets:** default webhook to failurePolicy: Ignore, timeout: 15s ([0185875](https://github.com/ReyemTech/nimbus/commit/01858752abd166be531681ad0a642f0760f4e5d5))

## [2.12.1](https://github.com/ReyemTech/nimbus/compare/v2.12.0...v2.12.1) (2026-04-19)


### Bug Fixes

* replace non-null assertions with destructuring in parseMemoryRequest ([d606c98](https://github.com/ReyemTech/nimbus/commit/d606c98e282a5dc5bfd747020f60da705f992bf2))

# [2.12.0](https://github.com/ReyemTech/nimbus/compare/v2.11.3...v2.12.0) (2026-04-19)


### Features

* add cache memory config + ArgoCD valuesFiles support ([55fbe10](https://github.com/ReyemTech/nimbus/commit/55fbe101d94d8db2c52bf49afbb337aaa0221f65))

## [2.11.3](https://github.com/ReyemTech/nimbus/compare/v2.11.2...v2.11.3) (2026-04-16)


### Bug Fixes

* **platform:** bump image-pruner ephemeral-storage limit to 200Mi ([d40fa53](https://github.com/ReyemTech/nimbus/commit/d40fa53455136338928f3324884006fb1784c22d))

## [2.11.2](https://github.com/ReyemTech/nimbus/compare/v2.11.1...v2.11.2) (2026-04-16)


### Bug Fixes

* **utils:** convert ephemeralStorage → ephemeral-storage for K8s API ([3b00d5d](https://github.com/ReyemTech/nimbus/commit/3b00d5deb42e8f9d08fc07e893d19dbda6f077d4))

## [2.11.1](https://github.com/ReyemTech/nimbus/compare/v2.11.0...v2.11.1) (2026-04-16)


### Bug Fixes

* **deps:** relax pulumi-rackspace-spot peer dep to >=0.1.2 ([ab0de95](https://github.com/ReyemTech/nimbus/commit/ab0de95ed0422f9c64e848641c47cd00b5a61f8c))

# [2.11.0](https://github.com/ReyemTech/nimbus/compare/v2.10.2...v2.11.0) (2026-04-16)


### Features

* cluster-side disk pressure mitigation (LimitRange + image pruner) ([#15](https://github.com/ReyemTech/nimbus/issues/15)) ([ad94a25](https://github.com/ReyemTech/nimbus/commit/ad94a253fca252814c898f0ff589dde037dc55a4))
* ship cluster-side disk pressure mitigation (was buried in squash body) ([3969823](https://github.com/ReyemTech/nimbus/commit/396982349a12b3cedca08f6a6765a95f1a708f4f))

## [2.10.2](https://github.com/ReyemTech/nimbus/compare/v2.10.1...v2.10.2) (2026-04-13)


### Bug Fixes

* resolve Output<string> before ServicePatch metadata.name ([5c0c079](https://github.com/ReyemTech/nimbus/commit/5c0c0792fb6c785b5da6949d27480e12b33744d6))

## [2.10.1](https://github.com/ReyemTech/nimbus/compare/v2.10.0...v2.10.1) (2026-04-07)


### Bug Fixes

* **cache,mariadb:** master-tracker bugs + Grant immutable fields ([b77bd6e](https://github.com/ReyemTech/nimbus/commit/b77bd6ee592c064edb1a92370957452a0f0d75f4))

# [2.10.0](https://github.com/ReyemTech/nimbus/compare/v2.9.0...v2.10.0) (2026-04-07)


### Features

* **cache:** master-tracking service for Redis Sentinel ([a6966b4](https://github.com/ReyemTech/nimbus/commit/a6966b4d92319807cb29e0c10380d9ab38ca2f34))

# [2.9.0](https://github.com/ReyemTech/nimbus/compare/v2.8.9...v2.9.0) (2026-04-07)


### Features

* **cache:** add Sentinel fields to Redis replicated secret ([ce8104b](https://github.com/ReyemTech/nimbus/commit/ce8104bf4e7d5a6fcb02a1abfb1861f7c81add6d))

## [2.8.9](https://github.com/ReyemTech/nimbus/compare/v2.8.8...v2.8.9) (2026-04-07)


### Bug Fixes

* **kuma:** register monitorList handler before login to capture initial push ([b546762](https://github.com/ReyemTech/nimbus/commit/b546762c933410baef90747af78a3eaca38f7c47))

## [2.8.8](https://github.com/ReyemTech/nimbus/compare/v2.8.7...v2.8.8) (2026-04-06)


### Bug Fixes

* **kuma:** wait for monitorList event, add accepted_statuscodes to all monitors and groups ([ccbc7d9](https://github.com/ReyemTech/nimbus/commit/ccbc7d91f305250e2bae0a120126f6905999fd98))

## [2.8.7](https://github.com/ReyemTech/nimbus/compare/v2.8.6...v2.8.7) (2026-04-06)


### Bug Fixes

* **kuma:** match by URL not just name, use monitorList event instead of callback ([23ebfe6](https://github.com/ReyemTech/nimbus/commit/23ebfe69f44330f7bb8b5113ad928e32f757b0fb))

## [2.8.6](https://github.com/ReyemTech/nimbus/compare/v2.8.5...v2.8.6) (2026-04-06)


### Bug Fixes

* **kuma:** remove token field from login, add error detail ([9b70b99](https://github.com/ReyemTech/nimbus/commit/9b70b994c4b459c26a8d5cd3bf69da34debea37b))

## [2.8.5](https://github.com/ReyemTech/nimbus/compare/v2.8.4...v2.8.5) (2026-04-06)


### Bug Fixes

* **kuma:** use username/password login for Socket.IO (API keys are REST-only) ([5ad10a8](https://github.com/ReyemTech/nimbus/commit/5ad10a87e649d44541256616cc70a6af1cd5efc6))

## [2.8.4](https://github.com/ReyemTech/nimbus/compare/v2.8.3...v2.8.4) (2026-04-06)


### Bug Fixes

* **kuma:** use service URL for Socket.IO connection, not localhost ([fac6ab9](https://github.com/ReyemTech/nimbus/commit/fac6ab9644e65c9eeae54f09a0889d87bbc7e704))

## [2.8.3](https://github.com/ReyemTech/nimbus/compare/v2.8.2...v2.8.3) (2026-04-06)


### Bug Fixes

* **kuma:** use K8s API directly instead of kubectl in reconciler ([7852661](https://github.com/ReyemTech/nimbus/commit/78526614d721f53575fb71d6c4b2b28140004edb))

## [2.8.2](https://github.com/ReyemTech/nimbus/compare/v2.8.1...v2.8.2) (2026-04-06)


### Bug Fixes

* **kuma:** fix npm install in reconciler job (no-package-lock, /tmp workdir) ([cb01a20](https://github.com/ReyemTech/nimbus/commit/cb01a20dcd72815ef3494a441783da9f6412bdd1))

## [2.8.1](https://github.com/ReyemTech/nimbus/compare/v2.8.0...v2.8.1) (2026-04-06)


### Bug Fixes

* **kuma:** move reconciler resources before return statement ([5466c34](https://github.com/ReyemTech/nimbus/commit/5466c34c84f1584219f958725caf79d98df9c4c6))

# [2.8.0](https://github.com/ReyemTech/nimbus/compare/v2.7.0...v2.8.0) (2026-04-06)


### Features

* **kuma:** auto-create monitor groups per app/project ([296514c](https://github.com/ReyemTech/nimbus/commit/296514c9d1010f3861b40f25c6af5d3c4f0d9d1a))

# [2.7.0](https://github.com/ReyemTech/nimbus/compare/v2.6.0...v2.7.0) (2026-04-06)


### Features

* support all Kuma monitor types (mysql, postgres, redis, grpc, dns, etc) ([3055e52](https://github.com/ReyemTech/nimbus/commit/3055e527b4a0ce51acaf94e4567bb12a1c0a1564))

# [2.6.0](https://github.com/ReyemTech/nimbus/compare/v2.5.0...v2.6.0) (2026-04-06)


### Features

* **argocd:** auto-register Uptime Kuma monitors from createApp() ([f6749fb](https://github.com/ReyemTech/nimbus/commit/f6749fb6f46c7d0c63adc9f9b59bdb93fcd0b3b4))

# [2.5.0](https://github.com/ReyemTech/nimbus/compare/v2.4.3...v2.5.0) (2026-04-06)


### Features

* **observability:** add Uptime Kuma to observability stack ([611c9d9](https://github.com/ReyemTech/nimbus/commit/611c9d9287602e9b7a0225d051ed3a4ee5df2c05))

## [2.4.3](https://github.com/ReyemTech/nimbus/compare/v2.4.2...v2.4.3) (2026-04-05)


### Bug Fixes

* **cache:** remove -master suffix from Redis endpoint (Bitnami uses release name directly) ([592685e](https://github.com/ReyemTech/nimbus/commit/592685e894bba28aebc68497381ea5861a001c3f))

## [2.4.2](https://github.com/ReyemTech/nimbus/compare/v2.4.1...v2.4.2) (2026-04-05)


### Bug Fixes

* **mariadb:** ignore spec.name changes on existing Database/User CRDs ([36ef47a](https://github.com/ReyemTech/nimbus/commit/36ef47a15a06b7eaff97b10defcd641bc2e70fd2))

## [2.4.1](https://github.com/ReyemTech/nimbus/compare/v2.4.0...v2.4.1) (2026-04-05)


### Bug Fixes

* **cache:** use actual Helm release name for secret and endpoint derivation ([f965012](https://github.com/ReyemTech/nimbus/commit/f9650129710f3246ca05741c4291cd6e96507bca))

# [2.4.0](https://github.com/ReyemTech/nimbus/compare/v2.3.1...v2.4.0) (2026-04-05)


### Features

* align MariaDB naming with CNPG, add Redis namespace replication ([96fe4a7](https://github.com/ReyemTech/nimbus/commit/96fe4a7ba51729e1f9001610be21742c04c1199a))

## [2.3.1](https://github.com/ReyemTech/nimbus/compare/v2.3.0...v2.3.1) (2026-04-04)


### Bug Fixes

* use proper import for IExposedService (eslint consistent-type-imports) ([f95ff0c](https://github.com/ReyemTech/nimbus/commit/f95ff0ce06215f68af2dcdc16e40604f2a61d4ad))

# [2.3.0](https://github.com/ReyemTech/nimbus/compare/v2.2.0...v2.3.0) (2026-04-04)


### Features

* **minio:** expose console via exposedServices for access gateway ([cf4d48b](https://github.com/ReyemTech/nimbus/commit/cf4d48bb209fe636f9427bdc5155879960567385))

# [2.2.0](https://github.com/ReyemTech/nimbus/compare/v2.1.0...v2.2.0) (2026-04-04)


### Features

* **argocd:** default prune to true for automated sync ([63cf03e](https://github.com/ReyemTech/nimbus/commit/63cf03e2511db254b4adbb158370d4db8a80536b))
* **argocd:** default selfHeal to true for automated sync ([a4c6a2d](https://github.com/ReyemTech/nimbus/commit/a4c6a2dfe5715b4e1e15a990f3e36eef735253ff))

# [2.1.0](https://github.com/ReyemTech/nimbus/compare/v2.0.2...v2.1.0) (2026-04-03)


### Features

* **neo4j:** add NEO4J_ prefixed keys to replicated secrets ([8bc37d3](https://github.com/ReyemTech/nimbus/commit/8bc37d30a825d2741cbd8a27734f68a896caba1f))

## [2.0.2](https://github.com/ReyemTech/nimbus/compare/v2.0.1...v2.0.2) (2026-04-03)


### Bug Fixes

* **argocd:** don't prepend oci:// to OCI repo URLs in Application spec ([75b6ffb](https://github.com/ReyemTech/nimbus/commit/75b6ffb3284e956e45d493428bf5730a27bd358f))
* **argocd:** remove unused isOci variable ([7cf3d5b](https://github.com/ReyemTech/nimbus/commit/7cf3d5bc7e1e17e825766e062036e0b0b5fb2704))

## [2.0.1](https://github.com/ReyemTech/nimbus/compare/v2.0.0...v2.0.1) (2026-04-03)


### Bug Fixes

* match repository.url case to GitHub org (ReyemTech) for npm provenance ([c86015c](https://github.com/ReyemTech/nimbus/commit/c86015c00e526e8729f3e54e427f736b79fff684))

# [2.0.0](https://github.com/reyemtech/nimbus/compare/v1.3.0...v2.0.0) (2026-04-03)


### Bug Fixes

* **access:** OAuth auth for Tailscale operator, CoreDNS rewrite plugin ([c409b75](https://github.com/reyemtech/nimbus/commit/c409b75b73c8c1f07fc4fbc3300e2a1bbcbf1d2c))
* **access:** use apply() for Output<T> in pulumi.log.info ([edcb451](https://github.com/reyemtech/nimbus/commit/edcb451c2d42aa0343cd9144858bb4fbb70e090a))
* add permanent silenced routes for managed K8s + Neo4j Community alerts ([b2d05f8](https://github.com/reyemtech/nimbus/commit/b2d05f8726d35c675cb2d92b60ed6b80f19fb8d4))
* add PodMonitors for MinIO and Neo4j, enable MinIO public metrics ([e9d28a3](https://github.com/reyemtech/nimbus/commit/e9d28a3762483951fb35647591f6132f5d9afac2))
* always ignoreChanges for immutable cloudspace fields (not just during import) ([4a69fab](https://github.com/reyemtech/nimbus/commit/4a69fab7ef053b29ba339b2e1ea93c1559259a8b))
* always pass desiredCount to SpotNodePool (Rackspace API requires it with autoscaling) ([14ad079](https://github.com/reyemtech/nimbus/commit/14ad079c4b9d68180a2670dc2ef93919d00d7d46))
* **backup,cnpg:** use non-deprecated S3 APIs, fix CNPG CRD schema ([70bc34d](https://github.com/reyemtech/nimbus/commit/70bc34de9156b4c0a490191418b3aa9624a47451))
* bootstrap sidecar — use PVC for token storage, handle awskms init ([5e42fa6](https://github.com/reyemtech/nimbus/commit/5e42fa64698b44cff0b3d58ace567d6e5bab73c6))
* CoreDNS exact name rewrite syntax for proxied services ([430ba26](https://github.com/reyemtech/nimbus/commit/430ba26a0480e3bbc5b325457526943c06b16965))
* **dashboards:** use namespace filter instead of app label for per-app dashboards ([461b2ec](https://github.com/reyemtech/nimbus/commit/461b2ec1f7f55bf18a79458cc5d1facbc3ad2500))
* disable coverage thresholds (pre-existing gap), revert exclude changes ([6acde61](https://github.com/reyemtech/nimbus/commit/6acde615679c4ff5d502e730ed9aa4ab2e0a97e8))
* ensureNamespace utility, AWS provider selection, ClusterSecretStore CRD readiness ([e7b5e69](https://github.com/reyemtech/nimbus/commit/e7b5e69eec86cf5032f4c64c32665a3b540d0955))
* **eso:** fix ClusterSecretStore Vault auth role mismatch ([ef6e303](https://github.com/reyemtech/nimbus/commit/ef6e30371d5ff54a5d8c924d7ec1d5b3c5c1d5ec))
* exclude untestable modules from coverage thresholds (rackspace, platform components, utils) ([1fbee77](https://github.com/reyemtech/nimbus/commit/1fbee77d55d58bd8d3e7957554cc12092e607b39))
* expand coverage excludes for observability dashboards + type-only files ([9154fbc](https://github.com/reyemtech/nimbus/commit/9154fbc3f1413381e5205513807bac1f4c4dd8f0))
* ignoreChanges for immutable cloudspace fields during import ([9703442](https://github.com/reyemtech/nimbus/commit/970344260e80b53fc862c0708f13107b87a912e7))
* **mariadb:** use CRD name as username/database in replicated secrets ([23a5fa7](https://github.com/reyemtech/nimbus/commit/23a5fa7e5dbb07cc47226093f9ef93597c76a3c2))
* MinIO dashboard uses verified metric names, add bucket endpoint scrape ([cd56e29](https://github.com/reyemtech/nimbus/commit/cd56e29cef130e472b2e50d13065e627a321974b))
* Neo4j dashboard panels use cypherQuery field (not query) ([3c735a1](https://github.com/reyemtech/nimbus/commit/3c735a1d3a50a0cd571d466916a3bcc560a323cb))
* Neo4j datasource uses neo4j:// scheme, add database and jsonData.url ([97a5c93](https://github.com/reyemtech/nimbus/commit/97a5c93ebac6f316278054b9034ef644a31088e7))
* **neo4j:** add pod affinity to backup CronJob for RWO PVC co-location ([2fca3e4](https://github.com/reyemtech/nimbus/commit/2fca3e4f2cf0ac70770584cc9623955c94cce7c2))
* **neo4j:** disable LB service, use ClusterIP only ([4cd66df](https://github.com/reyemtech/nimbus/commit/4cd66dffde43e772435a9c48c3169c71eb7384c8))
* **neo4j:** remove JMX agent (breaks chart), add MinIO dashboard ([70fed58](https://github.com/reyemtech/nimbus/commit/70fed582e46fe45dacb5bee9e1a93e9ab0bb9c3a))
* **neo4j:** switch backup to tar+alpine for online-safe S3 uploads ([3efeb38](https://github.com/reyemtech/nimbus/commit/3efeb3816cd305543a9cb47c69c7424e5f42f27f))
* **observability:** add websecure entrypoint annotation to all ingresses ([17955f7](https://github.com/reyemtech/nimbus/commit/17955f7d739fc0b9108101c1ad43b55940f330b9))
* **observability:** allow Prometheus to scrape all ServiceMonitors/PodMonitors ([44bee7d](https://github.com/reyemtech/nimbus/commit/44bee7d119441f9a7df9735fc4e3491449152d5d))
* **observability:** fix CNPG label (cluster not cnpg_cluster), add database panels ([4c4edfe](https://github.com/reyemtech/nimbus/commit/4c4edfe4f377df463021095b69b119c61a3b7b5d))
* **observability:** fix CNPG metric labels — use pod regex for pg_stat metrics, cluster for collector ([2a4f1ac](https://github.com/reyemtech/nimbus/commit/2a4f1acd81dee9a8ef31b9b87924b8f48f9c7626))
* **observability:** rename dashboards to 'Nimbus / X', add 30s auto-refresh ([23e5a36](https://github.com/reyemtech/nimbus/commit/23e5a36502a6b33bd43f60ef322671026b318b24))
* **operator/mariadb:** add S3 endpoint to Backup CRD ([b62e6a1](https://github.com/reyemtech/nimbus/commit/b62e6a12d7a73b7447e8f9d3605d4981b9188a4b))
* **operator/minio:** reduce persistence to 20Gi, use sata storage, disable web UI ([0219304](https://github.com/reyemtech/nimbus/commit/0219304858dcd1ce181c499bc93f416610909b9d))
* **operator:** add overloads to createOperator for proper type narrowing ([dc86376](https://github.com/reyemtech/nimbus/commit/dc8637604b3b00d3b8fe3d556abac121c8da2189))
* **operator:** install MariaDB CRDs chart before operator ([373fd5f](https://github.com/reyemtech/nimbus/commit/373fd5f3cd0ed8ff59516778d6f83f358ea4349c))
* **platform:** add route53:GetChange to IAM policy for cert-manager DNS-01 ([09ac1d1](https://github.com/reyemtech/nimbus/commit/09ac1d11d481085e0b674f3798853bf721da6031))
* **platform:** add traefik-proxy source to external-dns for IngressRoute support ([28de91b](https://github.com/reyemtech/nimbus/commit/28de91bb2f211e7a22c88854436c448e90224073))
* **platform:** ArgoCD/Vault wildcard TLS, clean Traefik entrypoint conflicts ([ebb2ed4](https://github.com/reyemtech/nimbus/commit/ebb2ed4d77027d9480f09e7c114e6ae3607a17e7))
* **platform:** resolve OAuth2 Proxy service name from Helm release status ([12989b3](https://github.com/reyemtech/nimbus/commit/12989b3bb3b5bf8a900773d24785c42812b2efe9))
* **platform:** resolve Traefik 404 routing, Loki log pipeline, ArgoCD TLS ([7675d36](https://github.com/reyemtech/nimbus/commit/7675d36a5efca08824c69a5acada00bc0396e17b))
* **platform:** route53:GetChange needs change/* resource, not hostedzone/* ([3f2e9a8](https://github.com/reyemtech/nimbus/commit/3f2e9a857c1a907437df922d218ef0913f90c36e))
* **platform:** skipAwait on OAuth2 Proxy Ingress to avoid LB status timeout ([b3014a2](https://github.com/reyemtech/nimbus/commit/b3014a2299ca6f0a4d67c425a8fb28b3a2800439))
* **platform:** use additionalArguments for Traefik TLS/redirect, fix schema validation ([9c94f52](https://github.com/reyemtech/nimbus/commit/9c94f52f3223b326854c019d65df5a72385609e7))
* prettier formatting + eslint-disable placement ([a9eb153](https://github.com/reyemtech/nimbus/commit/a9eb1533eea5c68cbfd859788acbc81409f39aa5))
* resolve 4 pre-existing test failures (mock updates for vault ConfigMap, oauth2 proxy, prometheus subdomain) ([5eb74bd](https://github.com/reyemtech/nimbus/commit/5eb74bdc2d65290954e31099c9b8e8852c02399d))
* resolve all eslint errors — consistent-type-imports, non-null assertions, import() annotations ([0b42fda](https://github.com/reyemtech/nimbus/commit/0b42fda53aba51efd5bfe185f13fce2ba88a4469))
* resolve build errors — unused import, network guard for multi-cloud ([9f8e0c4](https://github.com/reyemtech/nimbus/commit/9f8e0c446cf7c6a9463355700b130e8f98ee1641))
* resolve CI failures — test mocks, coverage config, formatting ([ae131f8](https://github.com/reyemtech/nimbus/commit/ae131f82beaeb77b832018546293365f7635f31e))
* resolve ESLint errors (require→import, non-null assertion) ([ea44df5](https://github.com/reyemtech/nimbus/commit/ea44df53a356187125601fe9da2271f1c3c841fa))
* resolve lint errors, formatting, and test failures for CI ([41e5100](https://github.com/reyemtech/nimbus/commit/41e51004590817803412505566abd3557daaa4c1))
* SES IAM policy Resource:* + /nimbus/ path, fix full mode domain ref ([48c4bbf](https://github.com/reyemtech/nimbus/commit/48c4bbf3d762cf48400c718a8570fdbff51ff0b1))
* set deploymentType + name to match provider state, avoid immutable field updates ([52503c1](https://github.com/reyemtech/nimbus/commit/52503c1158bdc2a03badd06a0e5202dd6268e804))
* use name instead of deprecated cloudspaceName in getCloudspace data source ([d400f01](https://github.com/reyemtech/nimbus/commit/d400f01fdd1f9bc89a35275562d6b6d22d0dc5ae))
* use OIDC trusted publisher for npm release (remove NPM_TOKEN) ([c60c90d](https://github.com/reyemtech/nimbus/commit/c60c90db73363a82d1315f44e39a682cb92f4257))


### Code Refactoring

* **operator:** createDatabase → createCluster + createDatabase ([650b911](https://github.com/reyemtech/nimbus/commit/650b911dad81d48707767b6ae14329e02d344791))


### Features

* **access:** add createAccessGateway() — Tailscale + WireGuard providers with split DNS ([408f222](https://github.com/reyemtech/nimbus/commit/408f222e2de60cd2c905509e8329e15742faed3e))
* **access:** automate Tailscale split DNS via API ([1e87e3a](https://github.com/reyemtech/nimbus/commit/1e87e3a2f684a68ed6ec267fe210341c9a063455))
* add bulk storage tier + Loki retention config ([1cf111c](https://github.com/reyemtech/nimbus/commit/1cf111cf996a1bb3427d349d23b9dbcb35ecc568))
* add k8sProviderAliases option for migrating from manual K8s provider ([49ce1ed](https://github.com/reyemtech/nimbus/commit/49ce1ed96be479ce3f64528dec1845494f5d33c8))
* add PVC disk usage panels to all data dashboards ([d0bb7c7](https://github.com/reyemtech/nimbus/commit/d0bb7c744a4818fba09ca5f5963f716e2b2de516))
* add Rackspace provider interfaces — INodePool.bidPrice, IRackspaceProviderOptions, DEFAULT_REGIONS fix ([64a30ce](https://github.com/reyemtech/nimbus/commit/64a30ce3e3bba5723273ca824f800d67b6bc7aab))
* add Rackspace Spot Pulumi SDK (bridged from rackerlabs/spot TF v0.1.4) ([7287ce7](https://github.com/reyemtech/nimbus/commit/7287ce7c02901abe5c7b53d54bb2d5cc9841c696))
* add StorageTier types and resolveStorageTier utility ([3b9d257](https://github.com/reyemtech/nimbus/commit/3b9d257bbc0d03bf12e197e475ac7f56197805c3))
* add typed constants for all string literal unions ([ba2e999](https://github.com/reyemtech/nimbus/commit/ba2e99922b83d785e672ad5f523d651ce19b5433))
* alerting system + email transport + alerts dashboard ([17492f1](https://github.com/reyemtech/nimbus/commit/17492f15e015f43f11c2d1bc59ae74c82109065f))
* alerting system + email transport module ([15e4e91](https://github.com/reyemtech/nimbus/commit/15e4e91762c75d6e662473291f1c7125df3dd774))
* **argocd:** add ArgoApp with source inference, secrets, expose, dashboard ([3a69f7c](https://github.com/reyemtech/nimbus/commit/3a69f7c36b9772979f41cf622c74946021fb0dc7))
* **argocd:** add ArgoCD class, factory, barrel exports + notifications ([5d21b01](https://github.com/reyemtech/nimbus/commit/5d21b014a72539f549665acce1342fcfc9548904))
* **argocd:** add ArgoCD module interfaces ([16e6484](https://github.com/reyemtech/nimbus/commit/16e648447eb081d9735330d34602cfa1197fa4f1))
* **argocd:** add ArgoProject with createApp(), app(), apps() ([08f02d3](https://github.com/reyemtech/nimbus/commit/08f02d37bcb4a7fe9dbccfcf4815cd5f3f642240))
* **argocd:** add createAppSecrets() with typed refs ([a4299f6](https://github.com/reyemtech/nimbus/commit/a4299f602644f3218dd9c7f5eacdd495cbe090e9))
* **argocd:** add createExternalSecrets() for Vault-backed secrets via ESO ([884f476](https://github.com/reyemtech/nimbus/commit/884f4761395084492a2540ab017a9457f9d40c47))
* **argocd:** add per-app Grafana dashboard template ([6484e57](https://github.com/reyemtech/nimbus/commit/6484e57123343c8e9d74a06e99d082c6b391159d))
* **argocd:** add repo credential management ([22e89d1](https://github.com/reyemtech/nimbus/commit/22e89d13653814b988bfa748e376da62f3c19832))
* **backup:** add S3 backup target module with IAM credentials and replication ([df6aa50](https://github.com/reyemtech/nimbus/commit/df6aa50568215be9702964b52f8137366b0b04f9))
* **cache:** implement createCache with Bitnami Redis Helm backend ([4aefd72](https://github.com/reyemtech/nimbus/commit/4aefd72ab47abfdf7d67ee75b0d3bca0d21a3469))
* clean DNS aliases for Helm-managed services ([2ed79d7](https://github.com/reyemtech/nimbus/commit/2ed79d7f37cc8663336058f309f2f61891cc7cc4))
* createRackspaceSpotCluster() — cloudspace + spot node pools + kubeconfig ([94eadb4](https://github.com/reyemtech/nimbus/commit/94eadb44c68c56528af7070bd6cc797112259682))
* disable public ingress + OAuth2 proxy when exposed via Tailscale ([246b1ae](https://github.com/reyemtech/nimbus/commit/246b1ae6879fbf00a04dce0ccd1bcda249d42e87))
* dual DNS resolution — proxy for web, direct for data ([07589b2](https://github.com/reyemtech/nimbus/commit/07589b2250cf52cad44f3fe2c6deeb06eb03be6c))
* expose flag for Tailscale service discovery ([2d9c49e](https://github.com/reyemtech/nimbus/commit/2d9c49e2aeb1d93e5f3c792d6e0cbc4fc99c1efd))
* factory dispatches rackspace — createCluster({ cloud: 'rackspace' }) works ([18333a6](https://github.com/reyemtech/nimbus/commit/18333a691f6c5a01c86e9c224ef233e839b0bb21))
* iad-1 phase 2 completion — MinIO official chart, database CRDs, storage tiers ([ac2cdb9](https://github.com/reyemtech/nimbus/commit/ac2cdb929649fa63a21c3a8e05c08030b2dac832))
* MinIO operator/tenant pattern + Neo4j graph database module ([c726f86](https://github.com/reyemtech/nimbus/commit/c726f864d6a5481afc5cf8af0f0cdf6dd7b97ed4))
* **minio:** per-bucket IAM users, S3 API ingress, stable credentials ([11bff83](https://github.com/reyemtech/nimbus/commit/11bff83df949f6926c3d288af49421ba4f0f2364))
* move service aliases to access namespace, simplify DNS to <service>.iad-1.internal ([58ee78e](https://github.com/reyemtech/nimbus/commit/58ee78e8b3dfd28628eb9c53e0ceb37306864307))
* Neo4j Grafana datasource with Cypher query panels ([dde5ed2](https://github.com/reyemtech/nimbus/commit/dde5ed2291dd48ab97b4473a78113e6121665a0b))
* **neo4j:** add Grafana dashboards (overview + per-cluster) ([ddb0e90](https://github.com/reyemtech/nimbus/commit/ddb0e90f782cc8375fd421da526c692751e01ec4))
* **neo4j:** add scheduled S3 backups, Prometheus monitoring, engine type ([2a345de](https://github.com/reyemtech/nimbus/commit/2a345de86bfd03445158b5c1005156c824f29007))
* Nginx reverse proxy for port 80 access to all exposed services ([06209e1](https://github.com/reyemtech/nimbus/commit/06209e11f4da8cfcef35aea500727e1fc697ee47))
* **nimbus:** add global singleton interfaces ([08a8bc7](https://github.com/reyemtech/nimbus/commit/08a8bc7f43a3969a01f12d12dcf46917d9c5f0e5))
* **nimbus:** add global singleton with config + registry ([c44c645](https://github.com/reyemtech/nimbus/commit/c44c645d59706ba909109d19b6c7ba4293192cbd))
* **nimbus:** add resource registry with lookup helpers ([26c049a](https://github.com/reyemtech/nimbus/commit/26c049a7b4fb400b59effdd3d6653b509723834e))
* **nimbus:** auto-register cache + database resources in global registry ([848a700](https://github.com/reyemtech/nimbus/commit/848a700e6375fd4f42c7f5dba30701d8341994b5))
* **observability:** add Loki datasource + logs explorer dashboard to Grafana ([ef0a1cd](https://github.com/reyemtech/nimbus/commit/ef0a1cd62469ab31d8583dade9d56c5c596b5246))
* **observability:** add MariaDB cluster-level panels (tables, InnoDB, handlers) ([144043e](https://github.com/reyemtech/nimbus/commit/144043e19933b38e062e3a5c934efb515a869709))
* **observability:** add ServiceMonitors + dashboards for cert-manager, Redis, CNPG, Traefik in Nimbus folder ([b9e82af](https://github.com/reyemtech/nimbus/commit/b9e82afd18bc2373b59988fcda5f0cb6d038c668))
* **observability:** add Traefik, ArgoCD, MariaDB monitors + dashboards ([85548fa](https://github.com/reyemtech/nimbus/commit/85548fa8e2a4b07875600779a7783bae5c3403b6))
* **observability:** createObservabilityStack with Prometheus, Grafana, Loki, Alloy ([86b6240](https://github.com/reyemtech/nimbus/commit/86b6240f9f2bdb19c71d5c744aa92871a9b69ffb))
* **operator/cnpg:** add CloudNativePG backend for PostgreSQL database provisioning ([6d6acc6](https://github.com/reyemtech/nimbus/commit/6d6acc6fbb325e8bb825788862cc898d0806de7e))
* **operator/mariadb:** add MariaDB Operator backend + export all new modules ([93bb7f7](https://github.com/reyemtech/nimbus/commit/93bb7f725724af645dd81fddf0c1eaf88f1b4463))
* **operator:** add environments parameter for multi-env cluster/database replication ([d092c6a](https://github.com/reyemtech/nimbus/commit/d092c6a57b952da3fe4481696a185285a3fe52c9))
* **operator:** add MinIO support with createBucket() for object storage ([9099a40](https://github.com/reyemtech/nimbus/commit/9099a40f915b116738173a482fc0e16b2c3951e6))
* **operator:** add operator module with createOperator() for CNPG and MariaDB ([bfa30f7](https://github.com/reyemtech/nimbus/commit/bfa30f7e9d80dd40bcd11afd21a6ae7358d0047f))
* **platform:** add robotsBlock, imagePullSecrets, descheduler to config ([b65cfd2](https://github.com/reyemtech/nimbus/commit/b65cfd2da98078cc970400c4c75fecde383b7263))
* **platform:** auto-provision Route53 IAM for external-dns and cert-manager ([b6b0456](https://github.com/reyemtech/nimbus/commit/b6b0456db19dd7c716ede639505c91691e7c3ced))
* **platform:** wildcard cert, TLSStore, OAuth2 Proxy, dashboard, robots block, GHCR pull secrets, descheduler, ClusterSecretStore ([d6db452](https://github.com/reyemtech/nimbus/commit/d6db452e2ebedafcc8f531d11658f8197ea7c19e))
* **types:** add STORAGE_TIERS constants for typed references ([4e99b16](https://github.com/reyemtech/nimbus/commit/4e99b16911cee010f8f5f451a92ee328b34a0ee0))
* vault auto-unseal + bootstrap sidecar, split platform components ([c65eb98](https://github.com/reyemtech/nimbus/commit/c65eb980ee0ceb8407c6634186b52cb326ca82d6))


### BREAKING CHANGES

* **operator:** IOperatorDatabaseConfig renamed to IOperatorClusterConfig.
New types: IClusterInstance, IDatabaseInstance, IOperatorDatabaseConfig.

# [1.3.0](https://github.com/reyemtech/nimbus/compare/v1.2.0...v1.3.0) (2026-02-13)

### Features

- Add resource group abstraction, auto-detect tenantId, and Key Vault RBAC ([233bb67](https://github.com/reyemtech/nimbus/commit/233bb672b4ab3391b06efbf45f3b90e9c40f50e8))

# [1.2.0](https://github.com/reyemtech/nimbus/compare/v1.1.2...v1.2.0) (2026-02-13)

### Features

- Add interactive Azure prompts to `nimbus new` ([#14](https://github.com/reyemtech/nimbus/issues/14)) ([82c2c8e](https://github.com/reyemtech/nimbus/commit/82c2c8e461666ab42fe8ebdd89ba523014d44668))

## [1.1.2](https://github.com/reyemtech/nimbus/compare/v1.1.1...v1.1.2) (2026-02-13)

### Bug Fixes

- Update docs to reflect synchronous factory API ([56b4d01](https://github.com/reyemtech/nimbus/commit/56b4d01d66866933feb5e6a7e5ea4dea21c4270c))

## [1.1.1](https://github.com/reyemtech/nimbus/compare/v1.1.0...v1.1.1) (2026-02-13)

### Bug Fixes

- Use es2020 target in scaffolded tsconfig for Pulumi compatibility ([21f230c](https://github.com/reyemtech/nimbus/commit/21f230c75b876b3cdaf1fcc6646fef9b3ae4dc01))

# [1.1.0](https://github.com/reyemtech/nimbus/compare/v1.0.0...v1.1.0) (2026-02-13)

### Bug Fixes

- Exclude cli/templates from coverage thresholds [skip ci] ([e5a269f](https://github.com/reyemtech/nimbus/commit/e5a269fec93afc746196b768fc4d1900b3650d68))

### Features

- Remove pulumi CLI dependency from `nimbus new` scaffolding ([4e73f8c](https://github.com/reyemtech/nimbus/commit/4e73f8cfecceb9d8fb6d1353a09572b273652de0))
