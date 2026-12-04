/**
 * Vault secrets management deployment with auto-unseal and bootstrap sidecar.
 *
 * @module platform/components/vault
 */

import * as aws from "@pulumi/aws";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import { createHash } from "node:crypto";
import type { ICluster } from "../../cluster";
import type {
  IPlatformComponentConfig,
  IVaultConfig,
  IVaultPolicyCapability,
  IVaultPolicyRule,
} from "../interfaces";
import { buildPodDisruptionBudgetSpec, resolvePodDisruptionBudget } from "../../availability";
import { ensureNamespace } from "../../utils/ensure-namespace";
import { chartPodPlacement } from "./scheduling";
import {
  assertVaultRecoveryStorageSupported,
  createAwsVaultRecoveryResources,
  type IVaultRecoveryResources,
} from "./vault-recovery";

/** Number of Vault replicas in HA mode (Raft consensus requires odd count). */
const VAULT_HA_REPLICAS = 3;
const VAULT_POLICY_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const VAULT_POLICY_PATH_PATTERN = /^[A-Za-z0-9_./*-]+$/;
const VAULT_RESERVED_POLICY_NAMES = new Set([
  "default",
  "root",
  "eso",
  "read-all-secrets",
  "user-policy",
  "vault-bootstrap",
  "vault-root-recovery",
]);
const VAULT_POLICY_CAPABILITIES = new Set<IVaultPolicyCapability>([
  "create",
  "read",
  "update",
  "delete",
  "list",
  "sudo",
  "patch",
  "deny",
]);

/**
 * Bootstrap script for the Vault sidecar container.
 *
 * Runs on every pod start. All operations are idempotent:
 * - Init (if first start) → persist recovery keys on the PVC or AWS Secrets Manager
 * - Unseal (if Shamir) → read recovery keys from the PVC
 * - Enable KV-v2 secrets engine
 * - Enable + configure Kubernetes auth
 * - Create restricted bootstrap, ESO, and break-glass recovery policies + roles
 * - Revoke the one-time root token
 * - Create user-policy for human access
 * - Periodically reconcile configured userpass users
 */
const ESO_SERVICE_ACCOUNT = "external-secrets";
const ESO_NAMESPACE = "external-secrets";
const VAULT_SERVICE_ACCOUNT = "vault";
const VAULT_BOOTSTRAP_AUDIENCE = "vault";
const DEFAULT_ESO_AUDIENCE = VAULT_BOOTSTRAP_AUDIENCE;

function validateEsoPaths(paths: ReadonlyArray<string>): void {
  for (const path of paths) {
    const segments = path.split("/");
    const valid =
      path.length > 0 &&
      !path.startsWith("/") &&
      !path.endsWith("/") &&
      segments.every((segment, index) =>
        segment === "*"
          ? index === segments.length - 1 && segments.length > 1
          : /^[A-Za-z0-9._-]+$/.test(segment)
      ) &&
      !segments.includes(".") &&
      !segments.includes("..");
    if (!valid) {
      throw new Error(
        `Invalid Vault ESO path "${path}". Use a relative KV path with optional trailing /*, for example "argocd/ghcr-reyemtech".`
      );
    }
  }
}

function validateSecretMount(mount: string): void {
  if (
    !mount ||
    mount.startsWith("/") ||
    mount.endsWith("/") ||
    mount
      .split("/")
      .some((segment) => !/^[A-Za-z0-9._-]+$/.test(segment) || segment === "." || segment === "..")
  ) {
    throw new Error(
      `Invalid Vault KV-v2 mount "${mount}". Use a relative mount path such as "secret".`
    );
  }
}

function validateUserpassUsers(users: NonNullable<IVaultConfig["userpassUsers"]>): void {
  const seen = new Set<string>();
  for (const user of users) {
    if (
      !/^[A-Za-z0-9_.-]+$/.test(user.username) ||
      user.username.startsWith("-") ||
      user.username.startsWith(".") ||
      user.username.endsWith(".")
    ) {
      throw new Error(`Invalid Vault userpass username "${user.username}".`);
    }
    const normalized = user.username.toLowerCase();
    if (seen.has(normalized))
      throw new Error(`Duplicate Vault userpass username "${user.username}".`);
    seen.add(normalized);
    if (!user.policies.length)
      throw new Error(`Vault userpass user "${user.username}" must specify at least one policy.`);
    if (user.policies.some((policy) => !/^[A-Za-z0-9_.-]+$/.test(policy) || policy === "root")) {
      throw new Error(
        `Vault userpass user "${user.username}" has an invalid or reserved policy name.`
      );
    }
  }
}

function buildEsoPolicy(
  paths: ReadonlyArray<string>,
  secretMount: string,
  readAllSecrets = false
): string {
  if (readAllSecrets) {
    return `path "${secretMount}/data/*" { capabilities = ["read"] }`;
  }
  if (paths.length === 0) {
    return `# No secret reads are granted until esoSecretPaths is configured.\npath "${secretMount}/data/*" { capabilities = ["deny"] }`;
  }
  return paths
    .map((path) => `path "${secretMount}/data/${path}" { capabilities = ["read"] }`)
    .join("\n");
}

/** Validate policy inputs before rendering them into shell and HCL source. */
function renderVaultPolicies(
  policies: Readonly<Record<string, ReadonlyArray<IVaultPolicyRule>>> | undefined
): { readonly commands: string; readonly bootstrapRules: string } {
  if (!policies)
    return { commands: "# No Nimbus custom Vault policies configured", bootstrapRules: "" };

  const entries = Object.entries(policies);
  const seenNames = new Set<string>();
  const rendered = entries.map(([name, rules], index) => {
    if (!VAULT_POLICY_NAME_PATTERN.test(name)) {
      throw new Error(`Invalid Vault policy name: ${name}`);
    }
    const normalizedName = name.toLowerCase();
    if (VAULT_RESERVED_POLICY_NAMES.has(normalizedName)) {
      throw new Error(`Vault policy name is reserved: ${name}`);
    }
    if (seenNames.has(normalizedName)) {
      throw new Error(`Duplicate Vault policy name after case normalization: ${name}`);
    }
    seenNames.add(normalizedName);
    if (!Array.isArray(rules) || rules.length === 0) {
      throw new Error(`Vault policy ${name} must define at least one path rule`);
    }

    const renderedRules = rules.map((rule: IVaultPolicyRule) => {
      if (!rule || typeof rule.path !== "string" || !VAULT_POLICY_PATH_PATTERN.test(rule.path)) {
        throw new Error(`Invalid path in Vault policy ${name}`);
      }
      if (
        rule.path.split("/").some((segment) => segment === "." || segment === "..") ||
        !Array.isArray(rule.capabilities) ||
        rule.capabilities.length === 0 ||
        rule.capabilities.some((capability) => !VAULT_POLICY_CAPABILITIES.has(capability))
      ) {
        throw new Error(`Invalid capabilities or path in Vault policy ${name}`);
      }

      const capabilities = [...new Set(rule.capabilities)];
      return `path "${rule.path}" { capabilities = [${capabilities.map((capability) => `"${capability}"`).join(", ")}] }`;
    });

    // Names and delimiters are constrained; the body contains only validated HCL tokens.
    const delimiter = `NIMBUS_VAULT_POLICY_${index}`;
    const command = [
      `vault policy write ${name} - <<'${delimiter}'`,
      ...renderedRules,
      delimiter,
    ].join("\n");
    return { name, command };
  });

  return {
    commands: rendered.map(({ command }) => command).join("\n\n"),
    bootstrapRules: entries
      .map(
        ([name]) =>
          `path "sys/policies/acl/${name}" { capabilities = ["create", "read", "update"] }`
      )
      .join("\n"),
  };
}

export function buildVaultBootstrapScript(
  esoSecretPaths: ReadonlyArray<string>,
  esoAudience: string,
  vaultServiceAccountName: string,
  secretMount: string,
  userpassUsers: NonNullable<IVaultConfig["userpassUsers"]>,
  secureRecoveryStorage = false,
  userpassPolicies?: Readonly<Record<string, ReadonlyArray<IVaultPolicyRule>>>,
  esoReadAllSecrets = false
): string {
  validateEsoPaths(esoSecretPaths);
  validateSecretMount(secretMount);
  validateUserpassUsers(userpassUsers);
  if (!/^[A-Za-z0-9:/._-]+$/.test(esoAudience)) {
    throw new Error(
      "Vault ESO Kubernetes auth audience must contain only letters, numbers, ':', '/', '.', '_' or '-'."
    );
  }
  if (
    !/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(vaultServiceAccountName) ||
    vaultServiceAccountName.length > 63
  ) {
    throw new Error(`Invalid Vault service account name "${vaultServiceAccountName}".`);
  }
  const esoPolicy = buildEsoPolicy(esoSecretPaths, secretMount, esoReadAllSecrets);
  const vaultPolicies = renderVaultPolicies(userpassPolicies);
  const userpassCommands = userpassUsers
    .map(
      (user, index) => `  if ! vault write "auth/userpass/users/${user.username}" \\
    password=@/vault/userpass/${index}/password \\
    token_policies="${[...new Set(user.policies)].sort().join(",")}" >/dev/null 2>&1; then
    echo "ERROR: failed to reconcile Vault userpass user ${user.username}; password values are not logged."
    return 1
  fi`
    )
    .join("\n");
  const userpassSetup = userpassUsers.length
    ? `# Enable userpass without changing existing auth mounts.\nvault auth list | awk '$1 == "userpass/" { found = 1 } END { exit !found }' || vault auth enable userpass\n\nreconcile_userpass_users() {\n${userpassCommands}\n}`
    : "# No Nimbus-managed userpass users are configured.";
  const userpassLoop = userpassUsers.length
    ? `  # Refresh the projected JWT and mint a short-lived bootstrap token.\n  JWT=$(cat /var/run/vault-bootstrap-token/token)\n  if BOOTSTRAP_TOKEN=$(vault write -field=token auth/kubernetes/login role=vault-bootstrap jwt="$JWT" 2>/dev/null); then\n    export VAULT_TOKEN="$BOOTSTRAP_TOKEN"\n    if ! reconcile_userpass_users; then\n      vault token revoke -self >/dev/null 2>&1 || true\n      unset VAULT_TOKEN BOOTSTRAP_TOKEN\n      exit 1\n    fi\n    vault token revoke -self >/dev/null 2>&1 || true\n    unset VAULT_TOKEN BOOTSTRAP_TOKEN\n  else\n    echo "ERROR: Vault userpass reconciliation could not authenticate; retrying without logging credentials."\n  fi\n`
    : "";
  const recoveryFilePath = secureRecoveryStorage
    ? "/run/vault-recovery/.bootstrap-recovery-keys"
    : "/vault/data/.bootstrap-recovery-keys";
  const recoveryWriterHandshake = secureRecoveryStorage
    ? `
RECOVERY_DIR="/run/vault-recovery/transfer"
mkdir -p "$RECOVERY_DIR"
chmod 2770 "$RECOVERY_DIR"
publish_recovery_shares() {
  if [ -z "$RECOVERY_KEYS" ]; then
    echo "ERROR: Vault recovery shares are unavailable; refusing to continue."
    exit 1
  fi
  KEY_VALUES=$(printf '%s\\n' "$RECOVERY_KEYS" | sed 's/[^,][^,]*/"&"/g')
  KEY_ARRAY="[$KEY_VALUES]"
  printf '{"schemaVersion":1,"sealType":"awskms","recoveryThreshold":3,"recoveryKeysB64":%s}\\n' "$KEY_ARRAY" > "$RECOVERY_DIR/payload.json"
  REQUEST_TOKEN=$(cat /proc/sys/kernel/random/uuid | tr -d '-')
  printf '%s' "$REQUEST_TOKEN" > "$RECOVERY_DIR/request-token"
  chmod 640 "$RECOVERY_DIR/payload.json" "$RECOVERY_DIR/request-token"
  touch "$RECOVERY_DIR/ready"
  echo "Waiting for Vault recovery material to be stored..."
  until [ -f "$RECOVERY_DIR/stored" ]; do sleep 2; done
  rm -f "$RECOVERY_DIR/payload.json" "$RECOVERY_DIR/request-token" "$RECOVERY_DIR/ready" "$RECOVERY_DIR/stored"
  echo "Vault recovery material stored in AWS Secrets Manager."
}`
    : "";
  const initializeVaultCommand = secureRecoveryStorage
    ? "INIT_OUTPUT=$(vault operator init -recovery-shares=5 -recovery-threshold=3 -format=json)"
    : `rm -f "$INIT_OUTPUT_TMP_FILE"
  if [ "$SEAL_TYPE_TEXT" = "shamir" ]; then
    vault operator init -key-shares=5 -key-threshold=3 -format=json > "$INIT_OUTPUT_TMP_FILE"
  else
    # Auto-unseal (awskms, azurekeyvault, gcpckms): use recovery keys
    vault operator init -recovery-shares=5 -recovery-threshold=3 -format=json > "$INIT_OUTPUT_TMP_FILE"
  fi
  chmod 600 "$INIT_OUTPUT_TMP_FILE"
  mv "$INIT_OUTPUT_TMP_FILE" "$INIT_OUTPUT_FILE"
  INIT_OUTPUT=$(cat "$INIT_OUTPUT_FILE")`;
  const recoveryKeyPersistence = secureRecoveryStorage
    ? 'echo "Vault recovery shares staged in process memory"'
    : `echo "$RECOVERY_KEYS" > "$RECOVERY_FILE"
  chmod 600 "$RECOVERY_FILE"
  echo "Vault recovery material stored on PVC"`;
  const recoveryKeyRestore = secureRecoveryStorage
    ? ":"
    : `if [ -n "$RECOVERY_KEYS" ] && [ ! -f "$RECOVERY_FILE" ]; then
    printf '%s\\n' "$RECOVERY_KEYS" > "$RECOVERY_FILE"
    chmod 600 "$RECOVERY_FILE"
  fi`;
  return `#!/bin/sh
set -e
umask 077
export VAULT_ADDR="http://localhost:8200"

# --- Helpers (no jq/curl — vault image is minimal Alpine) ---

# Extract a JSON string field: json_field '{"key":"val"}' key → val
json_field() {
  echo "$1" | sed -n 's/.*"'"$2"'"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' | head -1
}

# Extract a JSON boolean field: json_bool '{"key":true}' key → true
json_bool() {
  echo "$1" | sed -n 's/.*"'"$2"'"[[:space:]]*:[[:space:]]*\\(true\\|false\\).*/\\1/p' | head -1
}

# Extract a JSON string array as comma-separated values, including Vault's
# indented -format=json output where array values span multiple lines.
json_array() {
  printf '%s\n' "$1" | awk -v key="$2" '
    function process_line() {
      if (index(line, "]")) {
        line = substr(line, 1, index(line, "]") - 1)
        finished = 1
      }
      gsub(/["[:space:]]/, "", line)
      sub(/,$/, "", line)
      if (length(line)) values = values (values ? "," : "") line
      if (finished) {
        print values
        exit
      }
    }
    !inside && index($0, key) && index($0, "[") {
      inside = 1
      line = substr($0, index($0, "[") + 1)
      process_line()
      next
    }
    inside {
      line = $0
      process_line()
    }
  '
}

# Short-lived token projected specifically for Vault authentication.
SA_TOKEN=$(cat /var/run/vault-bootstrap-token/token)
API="https://kubernetes.default.svc"

# Transient init handoff permits bootstrap to resume if this sidecar restarts
# after Vault initializes but before the restricted bootstrap role is created.
INIT_OUTPUT_FILE="/vault/data/.bootstrap-init-output.json"
INIT_OUTPUT_TMP_FILE="\${INIT_OUTPUT_FILE}.tmp"
# Legacy root-token location from prior Nimbus versions.
LEGACY_TOKEN_FILE="/vault/data/.bootstrap-token"
RECOVERY_FILE="${recoveryFilePath}"
LEGACY_RECOVERY_FILE="/vault/data/.bootstrap-recovery-keys"
${recoveryWriterHandshake}

# --- Wait for Vault ---

echo "Waiting for Vault..."
until vault status 2>&1 | grep -q "Initialized"; do sleep 2; done
echo "Vault is reachable"

# --- Init or Unseal ---

STATUS_JSON=$(vault status -format=json 2>/dev/null || true)
INITIALIZED=$(json_bool "$STATUS_JSON" initialized)
SEALED=$(json_bool "$STATUS_JSON" sealed)
SEAL_TYPE=$(json_field "$STATUS_JSON" seal_type)

if [ "$INITIALIZED" = "false" ]; then
  # Detect seal type from text output (more reliable when uninitialized)
  SEAL_TYPE_TEXT=$(vault status 2>&1 | grep "Seal Type" | awk '{print $NF}')
  echo "Initializing Vault (seal_type=$SEAL_TYPE_TEXT)..."
  ${initializeVaultCommand}
  ROOT_TOKEN=$(json_field "$INIT_OUTPUT" root_token)

  # Auto-unseal uses recovery_keys_b64; Shamir uses unseal_keys_b64
  RECOVERY_KEYS=$(json_array "$INIT_OUTPUT" recovery_keys_b64)
  if [ -z "$RECOVERY_KEYS" ]; then
    RECOVERY_KEYS=$(json_array "$INIT_OUTPUT" unseal_keys_b64)
  fi

  # Persist recovery material for legacy/Shamir deployments; secure AWS mode
  # sends only the shares through its memory-backed writer volume.
  ${recoveryKeyPersistence}

  # Shamir: manually unseal (auto-unseal handles itself)
  if [ "$SEAL_TYPE" = "shamir" ]; then
    echo "Unsealing (Shamir)..."
    for i in 1 2 3; do
      KEY=$(echo "$RECOVERY_KEYS" | cut -d',' -f$i)
      vault operator unseal "$KEY"
    done
  fi

  export VAULT_TOKEN="$ROOT_TOKEN"
else
  echo "Vault already initialized (seal_type=$SEAL_TYPE, sealed=$SEALED)"

  # Resume interrupted first bootstrap, or migrate a legacy persisted root token.
  ROOT_TOKEN=""
  if [ -f "$LEGACY_TOKEN_FILE" ]; then
    ROOT_TOKEN=$(cat "$LEGACY_TOKEN_FILE")
  elif [ -f "$INIT_OUTPUT_FILE" ]; then
    ROOT_TOKEN=$(json_field "$(cat "$INIT_OUTPUT_FILE")" root_token)
  elif [ -f "$INIT_OUTPUT_TMP_FILE" ]; then
    ROOT_TOKEN=$(json_field "$(cat "$INIT_OUTPUT_TMP_FILE")" root_token)
  fi

  # Recover the seal keys too if the sidecar restarted before saving them.
  RECOVERY_KEYS=""
  if [ -f "$RECOVERY_FILE" ]; then
    RECOVERY_KEYS=$(cat "$RECOVERY_FILE")
  elif [ -f "$LEGACY_RECOVERY_FILE" ]; then
    RECOVERY_KEYS=$(cat "$LEGACY_RECOVERY_FILE")
  elif [ -f "$INIT_OUTPUT_FILE" ]; then
    INIT_OUTPUT=$(cat "$INIT_OUTPUT_FILE")
    RECOVERY_KEYS=$(json_array "$INIT_OUTPUT" recovery_keys_b64)
    if [ -z "$RECOVERY_KEYS" ]; then
      RECOVERY_KEYS=$(json_array "$INIT_OUTPUT" unseal_keys_b64)
    fi
  elif [ -f "$INIT_OUTPUT_TMP_FILE" ]; then
    INIT_OUTPUT=$(cat "$INIT_OUTPUT_TMP_FILE")
    RECOVERY_KEYS=$(json_array "$INIT_OUTPUT" recovery_keys_b64)
    if [ -z "$RECOVERY_KEYS" ]; then
      RECOVERY_KEYS=$(json_array "$INIT_OUTPUT" unseal_keys_b64)
    fi
  fi
  ${recoveryKeyRestore}

  # Shamir: unseal if sealed
  if [ "$SEALED" = "true" ] && [ "$SEAL_TYPE" = "shamir" ] && [ -n "$RECOVERY_KEYS" ]; then
    echo "Unsealing (Shamir)..."
    for i in 1 2 3; do
      KEY=$(echo "$RECOVERY_KEYS" | cut -d',' -f$i)
      vault operator unseal "$KEY"
    done
  fi

  export VAULT_TOKEN="$ROOT_TOKEN"
fi

${secureRecoveryStorage ? 'if [ -n "$RECOVERY_KEYS" ]; then publish_recovery_shares; fi' : ""}

# Wait for unseal (auto-unseal may take a moment)
echo "Waiting for unseal..."
TRIES=0
while [ $TRIES -lt 60 ]; do
  STATUS=$(vault status -format=json 2>/dev/null || true)
  IS_SEALED=$(json_bool "$STATUS" sealed)
  if [ "$IS_SEALED" = "false" ]; then
    break
  fi
  TRIES=$((TRIES + 1))
  sleep 2
done
echo "Vault is unsealed"

if [ -n "$ROOT_TOKEN" ]; then
  export VAULT_TOKEN="$ROOT_TOKEN"
  if ! vault token lookup >/dev/null 2>&1; then
    ROOT_TOKEN=""
  fi
fi

if [ -n "$ROOT_TOKEN" ]; then
  export VAULT_TOKEN="$ROOT_TOKEN"
else
  # Restart/upgrade path: use a short-lived Vault token minted from this pod's
  # rotating Kubernetes service-account token and the dedicated bootstrap role.
  if ! BOOTSTRAP_TOKEN=$(vault write -field=token auth/kubernetes/login \\
    role=vault-bootstrap jwt="$SA_TOKEN" 2>/dev/null); then
    echo "ERROR: Vault bootstrap authentication failed; no secret values were logged."
    exit 1
  fi
  export VAULT_TOKEN="$BOOTSTRAP_TOKEN"
fi

# --- Configure secrets engines + auth ---

# Enable K8s auth (idempotent)
vault auth list | grep -q "kubernetes/" || vault auth enable kubernetes

# Configure K8s auth
vault write auth/kubernetes/config \\
  kubernetes_host="https://kubernetes.default.svc"
echo "K8s auth configured"

# Update the bootstrap policy before using any newly granted operations. This
# also makes upgrades from older Nimbus bootstrap policies idempotent.
vault policy write vault-bootstrap - <<'EOPOLICY'
path "sys/mounts" { capabilities = ["read"] }
path "sys/mounts/${secretMount}" { capabilities = ["create", "read", "update"] }
path "sys/auth" { capabilities = ["read"] }
path "sys/auth/kubernetes" { capabilities = ["create", "read", "update"] }
path "auth/kubernetes/config" { capabilities = ["create", "read", "update"] }
path "auth/kubernetes/role/eso" { capabilities = ["create", "read", "update"] }
path "auth/kubernetes/role/vault-bootstrap" { capabilities = ["create", "read", "update"] }
path "auth/kubernetes/role/vault-root-recovery" { capabilities = ["create", "read", "update"] }
path "sys/policies/acl/eso" { capabilities = ["create", "read", "update"] }
path "sys/policies/acl/user-policy" { capabilities = ["create", "read", "update"] }
path "sys/policies/acl/read-all-secrets" { capabilities = ["create", "read", "update"] }
path "sys/policies/acl/vault-root-recovery" { capabilities = ["create", "read", "update"] }
path "sys/policies/acl/vault-bootstrap" { capabilities = ["create", "read", "update"] }
path "sys/auth/userpass" { capabilities = ["create", "read", "update", "sudo"] }
path "auth/userpass/users/*" { capabilities = ["create", "read", "update"] }
${vaultPolicies.bootstrapRules}
EOPOLICY

# A separate, short-lived role permits only the authenticated root-generation
# ceremony required by Vault 2.x. The recurring bootstrap token does not receive
# these capabilities.
vault policy write vault-root-recovery - <<'EOPOLICY'
path "sys/generate-root/attempt" { capabilities = ["create", "update", "read", "delete"] }
path "sys/generate-root/update" { capabilities = ["create", "update"] }
EOPOLICY

vault write auth/kubernetes/role/vault-root-recovery \\
  bound_service_account_names=${vaultServiceAccountName} \\
  bound_service_account_namespaces=vault \\
  audience=${VAULT_BOOTSTRAP_AUDIENCE} \\
  policies=vault-root-recovery \\
  ttl=15m \\
  token_max_ttl=15m \\
  token_no_default_policy=true

# Enable KV-v2 (idempotent). This follows policy reconciliation so an existing
# bootstrap token can use a newly configured mount path during migration.
vault secrets list | awk '$1 == "${secretMount}/" { found = 1 } END { exit !found }' || vault secrets enable -path="${secretMount}" kv-v2
echo "KV-v2 engine ready"

# ESO policy + role
vault policy write eso - <<'EOPOLICY'
${esoPolicy}
EOPOLICY

vault policy write read-all-secrets - <<'EOPOLICY'
path "${secretMount}/data/*" { capabilities = ["read"] }
path "${secretMount}/metadata" { capabilities = ["list", "read"] }
path "${secretMount}/metadata/*" { capabilities = ["list", "read"] }
EOPOLICY

vault write auth/kubernetes/role/vault-bootstrap \\
  bound_service_account_names=${vaultServiceAccountName} \\
  bound_service_account_namespaces=vault \\
  audience=${VAULT_BOOTSTRAP_AUDIENCE} \\
  policies=vault-bootstrap \\
  ttl=1h

vault write auth/kubernetes/role/eso \\
  bound_service_account_names=${ESO_SERVICE_ACCOUNT} \\
  bound_service_account_namespaces=${ESO_NAMESPACE} \\
  audience=${esoAudience} \\
  policies=eso \\
  ttl=1h
echo "ESO policy and role ready"

# User policy (CRUD for humans; retained for backward compatibility)
vault policy write user-policy - <<'EOPOLICY'
path "${secretMount}/data/*" { capabilities = ["create", "read", "update", "delete", "list"] }
EOPOLICY

${vaultPolicies.commands}

${userpassSetup}

# Revoke any root token used for bootstrap, then remove all transient handoff
# files. If the sidecar restarts between revoke and cleanup, it falls back to the
# already-created restricted bootstrap role and cleans up on the next pass.
if [ -n "$ROOT_TOKEN" ]; then
  vault token revoke -self
fi
rm -f "$LEGACY_TOKEN_FILE" "$INIT_OUTPUT_FILE" "$INIT_OUTPUT_TMP_FILE"
${secureRecoveryStorage ? 'rm -f "$LEGACY_RECOVERY_FILE" "$RECOVERY_FILE"' : ""}
unset ROOT_TOKEN VAULT_TOKEN BOOTSTRAP_TOKEN INIT_OUTPUT RECOVERY_KEYS KEY_VALUES KEY_ARRAY REQUEST_TOKEN SA_TOKEN

echo "Bootstrap complete — entering periodic reconciliation"
while true; do
${userpassLoop}  sleep 300
done
`;
}

/**
 * Build the HCL config string for Vault server.
 *
 * When auto-unseal is configured, includes the seal stanza.
 * Must include listener + storage because setting standalone.config
 * overrides the chart's auto-generated config.
 */
function buildVaultHclConfig(ha: boolean, sealStanza?: string): string {
  const lines = [
    "ui = true",
    "",
    'listener "tcp" {',
    "  tls_disable = 1",
    '  address     = "[::]:8200"',
    '  cluster_address = "[::]:8201"',
    "}",
    "",
  ];

  if (ha) {
    lines.push('storage "raft" {', '  path = "/vault/data"', "}");
  } else {
    lines.push('storage "file" {', '  path = "/vault/data"', "}");
  }

  if (sealStanza) {
    lines.push("", sealStanza);
  }

  return lines.join("\n");
}

/**
 * Build the seal stanza HCL for the given auto-unseal config.
 */
function buildSealStanza(
  config: IVaultConfig["autoUnseal"],
  kmsKeyId?: pulumi.Output<string>
): string | pulumi.Output<string> | undefined {
  if (!config) return undefined;

  switch (config.provider) {
    case "awskms":
      if (!kmsKeyId) throw new Error("KMS key ID required for awskms seal");
      return kmsKeyId.apply(
        (id) => `seal "awskms" {\n  region     = "${config.region}"\n  kms_key_id = "${id}"\n}`
      );

    case "azurekeyvault":
      throw new Error(
        "Azure Key Vault auto-unseal is not yet implemented. Type is defined for future use."
      );

    case "gcpckms":
      throw new Error(
        "GCP Cloud KMS auto-unseal is not yet implemented. Type is defined for future use."
      );
  }
}

function buildKmsPolicy(resources: ReadonlyArray<string>): string {
  return JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Action: ["kms:Encrypt", "kms:Decrypt", "kms:DescribeKey"],
        Resource: resources,
      },
    ],
  });
}

/**
 * Provision AWS KMS resources for Vault auto-unseal.
 *
 * Creates:
 * - KMS key (or uses existing)
 * - IAM user at /nimbus/ path
 * - IAM policy with kms:Encrypt, kms:Decrypt, kms:DescribeKey
 * - IAM access key
 * - K8s Secret with credentials
 *
 * Returns the KMS key ID for the Vault seal stanza.
 */
export function provisionAwsKmsUnseal(
  name: string,
  config: Extract<IVaultConfig["autoUnseal"], { provider: "awskms" }>,
  k8sProvider: k8s.Provider,
  recoveryStorage?: IVaultConfig["recoveryStorage"],
  cluster?: ICluster,
  podIdentityAgent?: pulumi.Resource
): { kmsKeyId: pulumi.Output<string>; recoveryResources?: IVaultRecoveryResources } {
  if (config.retainManagedKeyForRollback && !config.kmsKeyId) {
    throw new Error("retainManagedKeyForRollback requires an explicit kmsKeyId.");
  }

  const awsOpts = { provider: config.awsProvider };

  // KMS key
  let kmsKeyId: pulumi.Output<string>;
  let managedKey: aws.kms.Key | undefined;
  if (!config.kmsKeyId || config.retainManagedKeyForRollback) {
    managedKey = new aws.kms.Key(
      `${name}-vault-unseal-key`,
      {
        description: "Vault auto-unseal key (managed by nimbus)",
        deletionWindowInDays: 7,
        tags: { "managed-by": "nimbus" },
      },
      awsOpts
    );
    kmsKeyId = config.kmsKeyId ? pulumi.output(config.kmsKeyId) : managedKey.keyId;
  } else {
    kmsKeyId = pulumi.output(config.kmsKeyId);
  }

  if (recoveryStorage) {
    if (!cluster) {
      throw new Error("Vault recovery storage requires the target AWS EKS cluster.");
    }
    const kmsKeyIds: pulumi.Input<string>[] = [kmsKeyId];
    if (config.kmsKeyId && config.retainManagedKeyForRollback && managedKey) {
      kmsKeyIds.push(managedKey.keyId);
    }
    const recoveryResources = createAwsVaultRecoveryResources(
      name,
      cluster,
      recoveryStorage,
      kmsKeyIds,
      config.awsProvider,
      podIdentityAgent
    );
    return { kmsKeyId, recoveryResources };
  }

  const externalKeyArn = config.kmsKeyId
    ? pulumi
        .all([kmsKeyId, aws.getCallerIdentityOutput({}, awsOpts).accountId])
        .apply(([id, accountId]) =>
          id.startsWith("arn:") ? id : `arn:aws:kms:${config.region}:${accountId}:key/${id}`
        )
    : undefined;

  // IAM user
  const user = new aws.iam.User(
    `${name}-vault-unseal-user`,
    {
      name: `${name}-vault-unseal`,
      path: "/nimbus/",
      tags: { "managed-by": "nimbus" },
    },
    awsOpts
  );

  // IAM policy
  new aws.iam.UserPolicy(
    `${name}-vault-unseal-policy`,
    {
      user: user.name,
      policy: externalKeyArn
        ? config.retainManagedKeyForRollback && managedKey
          ? pulumi
              .all([externalKeyArn, managedKey.arn])
              .apply(([activeKeyArn, managedKeyArn]) =>
                buildKmsPolicy([activeKeyArn, managedKeyArn])
              )
          : externalKeyArn.apply((activeKeyArn) => buildKmsPolicy([activeKeyArn]))
        : kmsKeyId.apply((id) => buildKmsPolicy([`arn:aws:kms:${config.region}:*:key/${id}`])),
    },
    awsOpts
  );

  // Access key
  const accessKey = new aws.iam.AccessKey(
    `${name}-vault-unseal-access-key`,
    { user: user.name },
    awsOpts
  );

  // K8s Secret with credentials
  new k8s.core.v1.Secret(
    `${name}-vault-unseal-creds`,
    {
      metadata: { name: "vault-unseal-credentials", namespace: "vault" },
      stringData: {
        AWS_ACCESS_KEY_ID: accessKey.id,
        AWS_SECRET_ACCESS_KEY: accessKey.secret,
      },
    },
    { provider: k8sProvider }
  );

  return { kmsKeyId };
}

/**
 * Deploy Vault with optional auto-unseal and bootstrap sidecar.
 */

function addAvailability(
  release: k8s.helm.v3.Release,
  name: string,
  namespace: string,
  provider: k8s.Provider,
  config: IPlatformComponentConfig,
  replicas: number,
  selectors: ReadonlyArray<Record<string, string>>
): void {
  const budget = config.podDisruptionBudget ?? {};
  const replicaCount = config.scheduling?.replicas ?? replicas;
  for (const [index, selector] of selectors.entries()) {
    const spec = buildPodDisruptionBudgetSpec(budget, selector, replicaCount);
    if (spec)
      new k8s.policy.v1.PodDisruptionBudget(
        `${name}-pdb${selectors.length > 1 ? `-${index}` : ""}`,
        {
          metadata: { name: `${name}${selectors.length > 1 ? `-${index}` : ""}`, namespace },
          spec: {
            ...spec.spec,
            selector: {
              matchLabels: {
                ...selector,
                "app.kubernetes.io/instance": release.status.apply((status) => status.name),
              },
            },
          },
        },
        { provider, dependsOn: [release] }
      );
  }
}

function vaultHaBudget(
  config: IVaultConfig,
  replicas: number,
  rawBudget?: unknown
): Record<string, unknown> {
  if (rawBudget !== undefined) {
    if (config.podDisruptionBudget !== undefined) {
      throw new Error("podDisruptionBudget conflicts with Helm values.server.ha.disruptionBudget");
    }
    return rawBudget as Record<string, unknown>;
  }
  const budget = resolvePodDisruptionBudget(config.podDisruptionBudget ?? {}, replicas);
  if (!budget) return { enabled: false };
  if ("maxUnavailable" in budget) {
    if (typeof budget.maxUnavailable !== "number") {
      throw new Error("Vault HA supports only integer maxUnavailable values");
    }
    return { enabled: true, maxUnavailable: budget.maxUnavailable };
  }
  if (typeof budget.minAvailable === "number") {
    if (budget.minAvailable > replicas) {
      throw new Error("Vault HA minAvailable cannot exceed the replica count");
    }
    return { enabled: true, maxUnavailable: replicas - budget.minAvailable };
  }
  throw new Error(
    "Vault HA supports integer PDB values; percentage values cannot map to maxUnavailable"
  );
}

function desiredReplicas(
  typed: number | undefined,
  raw: unknown,
  fallback: number,
  path: string
): number {
  const rawCount =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && /^\d+$/.test(raw)
        ? Number(raw)
        : undefined;
  if (typed !== undefined && rawCount !== undefined && typed !== rawCount) {
    throw new Error(`scheduling.replicas conflicts with Helm values.${path}`);
  }
  return typed ?? rawCount ?? fallback;
}

export function deployVault(
  name: string,
  config: IVaultConfig,
  domain: string,
  provider: k8s.Provider,
  defaultVersion: string | undefined,
  cluster?: ICluster,
  existingPodIdentityAgent?: pulumi.Resource
): k8s.helm.v3.Release {
  const rawValues = config.values ?? {};
  const rawServerValues = (rawValues.server as Record<string, unknown> | undefined) ?? {};
  const rawHaValues = (rawServerValues.ha as Record<string, unknown> | undefined) ?? {};
  if (config.ha === false && (config.scheduling?.replicas ?? 1) > 1) {
    throw new Error("Vault standalone mode supports only one replica; enable HA to scale Vault");
  }
  if (
    config.ha !== undefined &&
    rawHaValues.enabled !== undefined &&
    config.ha !== rawHaValues.enabled
  ) {
    throw new Error("ha conflicts with Helm values.server.ha.enabled");
  }
  if (
    config.scheduling?.replicas !== undefined &&
    rawHaValues.enabled !== undefined &&
    rawHaValues.enabled !== config.scheduling.replicas > 1
  ) {
    throw new Error("scheduling.replicas conflicts with Helm values.server.ha.enabled");
  }
  const ha =
    config.ha ??
    (rawHaValues.enabled as boolean | undefined) ??
    (config.scheduling?.replicas !== undefined && config.scheduling.replicas > 1);
  const replicas = ha
    ? desiredReplicas(
        config.scheduling?.replicas,
        rawHaValues.replicas,
        VAULT_HA_REPLICAS,
        "server.ha.replicas"
      )
    : (config.scheduling?.replicas ?? 1);
  const storageSize = config.storageSize ?? "5Gi";
  const ingressHost = config.ingressHost ?? `vault.${domain}`;
  const certName = domain.replace(/\./g, "-");
  const bootstrap = config.bootstrap ?? true;
  assertVaultRecoveryStorageSupported(config, cluster);
  if (config.recoveryStorage && !bootstrap) {
    throw new Error("Vault recovery storage requires the Vault bootstrap sidecar.");
  }
  if (config.esoReadAllSecrets && !bootstrap) {
    throw new Error("esoReadAllSecrets requires the Vault bootstrap sidecar.");
  }
  const esoSecretPaths = [...new Set(config.esoSecretPaths ?? [])].sort();
  const esoAudience = config.esoKubernetesAuthAudience ?? DEFAULT_ESO_AUDIENCE;
  const secretMount = config.secretMount ?? "secret";
  validateSecretMount(secretMount);
  const userpassUsers = [...(config.userpassUsers ?? [])].sort((a, b) =>
    a.username.localeCompare(b.username)
  );
  const userpassSecretNames = userpassUsers.map((user) => {
    const safeStackName = name
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40);
    const usernameHash = createHash("sha256").update(user.username).digest("hex").slice(0, 8);
    return `${safeStackName || "nimbus"}-vault-userpass-${usernameHash}`;
  });
  validateUserpassUsers(userpassUsers);
  if (userpassUsers.length > 0 && config.bootstrap === false) {
    throw new Error(
      "Vault userpassUsers require the Vault bootstrap sidecar; set bootstrap to true or omit it."
    );
  }
  if (Object.keys(config.userpassPolicies ?? {}).length > 0 && config.bootstrap === false) {
    throw new Error(
      "Vault userpassPolicies require the Vault bootstrap sidecar; set bootstrap to true or omit them."
    );
  }
  const customServerValues = (config.values?.server as Record<string, unknown> | undefined) ?? {};
  const customServiceAccountValues =
    (customServerValues["serviceAccount"] as Record<string, unknown> | undefined) ?? {};
  if (
    typeof customServiceAccountValues["name"] === "string" &&
    customServiceAccountValues["name"] !== VAULT_SERVICE_ACCOUNT
  ) {
    throw new Error(
      `Vault server ServiceAccount name is fixed to "${VAULT_SERVICE_ACCOUNT}" so bootstrap authentication remains available across upgrades.`
    );
  }
  const vaultServiceAccountName = VAULT_SERVICE_ACCOUNT;
  const bootstrapScript = buildVaultBootstrapScript(
    esoSecretPaths,
    esoAudience,
    vaultServiceAccountName,
    secretMount,
    userpassUsers,
    Boolean(config.recoveryStorage),
    config.userpassPolicies,
    config.esoReadAllSecrets
  );
  const bootstrapConfigMapName = `vault-bootstrap-${createHash("sha256").update(bootstrapScript).digest("hex").slice(0, 12)}`;

  // Auto-unseal: provision cloud resources + build seal stanza
  let sealStanza: string | pulumi.Output<string> | undefined;
  const extraSecretEnvVars: Record<string, unknown>[] = [];
  let recoverySecretArn: pulumi.Input<string> | undefined;
  const vaultDependencies: pulumi.Resource[] = [];

  if (config.autoUnseal) {
    switch (config.autoUnseal.provider) {
      case "awskms": {
        const { kmsKeyId, recoveryResources } = provisionAwsKmsUnseal(
          name,
          config.autoUnseal,
          provider,
          config.recoveryStorage,
          cluster,
          existingPodIdentityAgent
        );
        sealStanza = buildSealStanza(config.autoUnseal, kmsKeyId);
        if (recoveryResources) {
          vaultDependencies.push(...recoveryResources.dependsOn);
          recoverySecretArn = recoveryResources.secret.arn;
        } else {
          extraSecretEnvVars.push(
            {
              envName: "AWS_ACCESS_KEY_ID",
              secretName: "vault-unseal-credentials",
              secretKey: "AWS_ACCESS_KEY_ID",
            },
            {
              envName: "AWS_SECRET_ACCESS_KEY",
              secretName: "vault-unseal-credentials",
              secretKey: "AWS_SECRET_ACCESS_KEY",
            }
          );
        }
        break;
      }
      case "azurekeyvault":
        throw new Error("Azure Key Vault auto-unseal is not yet implemented.");
      case "gcpckms":
        throw new Error("GCP Cloud KMS auto-unseal is not yet implemented.");
    }
  }

  // Bootstrap sidecar: ConfigMap + RBAC
  const vaultNamespace = ensureNamespace("vault", provider);
  vaultDependencies.push(vaultNamespace);

  if (bootstrap) {
    const bootstrapConfigMap = new k8s.core.v1.ConfigMap(
      `${name}-vault-bootstrap-script`,
      {
        metadata: { name: bootstrapConfigMapName, namespace: "vault" },
        data: { "bootstrap.sh": bootstrapScript },
      },
      { provider }
    );
    vaultDependencies.push(bootstrapConfigMap);

    userpassUsers.forEach((user, index) => {
      const secretName = userpassSecretNames[index];
      if (!secretName) return;
      const userSecret = new k8s.core.v1.Secret(
        secretName,
        {
          metadata: {
            name: secretName,
            namespace: "vault",
          },
          type: "Opaque",
          stringData: { password: pulumi.secret(user.password) },
        },
        { provider, dependsOn: [vaultNamespace], additionalSecretOutputs: ["data"] }
      );
      vaultDependencies.push(userSecret);
    });

    // Token review delegation (for K8s auth config)
    const authDelegator = new k8s.rbac.v1.ClusterRoleBinding(
      `${name}-vault-auth-delegator`,
      {
        metadata: { name: "vault-auth-delegator" },
        roleRef: {
          apiGroup: "rbac.authorization.k8s.io",
          kind: "ClusterRole",
          name: "system:auth-delegator",
        },
        subjects: [{ kind: "ServiceAccount", name: vaultServiceAccountName, namespace: "vault" }],
      },
      { provider }
    );
    vaultDependencies.push(authDelegator);

    if (!config.recoveryStorage) {
      // Legacy Secret permissions are retained for deployments that use the PVC handoff.
      const secretRole = new k8s.rbac.v1.Role(
        `${name}-vault-secret-manager`,
        {
          metadata: { name: "vault-secret-manager", namespace: "vault" },
          rules: [
            {
              apiGroups: [""],
              resources: ["secrets"],
              verbs: ["get", "create", "update"],
            },
          ],
        },
        { provider }
      );

      new k8s.rbac.v1.RoleBinding(
        `${name}-vault-secret-manager-binding`,
        {
          metadata: { name: "vault-secret-manager", namespace: "vault" },
          roleRef: {
            apiGroup: "rbac.authorization.k8s.io",
            kind: "Role",
            name: "vault-secret-manager",
          },
          subjects: [{ kind: "ServiceAccount", name: vaultServiceAccountName, namespace: "vault" }],
        },
        { provider, dependsOn: [secretRole] }
      );
    }
  }

  // Build server values
  const serverValues: Record<string, unknown> = {
    updateStrategyType: "RollingUpdate",
    standalone: { enabled: !ha },
    ha: ha
      ? {
          enabled: true,
          ...(config.scheduling?.replicas !== undefined ? { replicas } : {}),
          disruptionBudget: vaultHaBudget(config, replicas, rawHaValues.disruptionBudget),
          raft: { enabled: true },
        }
      : { enabled: false },
    dataStorage: { size: storageSize },
    ingress: {
      enabled: true,
      ingressClassName: "traefik",
      hosts: [{ host: ingressHost }],
      annotations: {
        "traefik.ingress.kubernetes.io/router.entrypoints": "websecure",
      },
      tls: [{ hosts: [ingressHost], secretName: `${certName}-wildcard-tls` }],
    },
  };

  // Auto-unseal: inject config + credentials
  if (sealStanza) {
    const configKey = ha ? "ha" : "standalone";
    const configObj = serverValues[configKey] as Record<string, unknown>;
    if (typeof sealStanza === "string") {
      configObj["config"] = buildVaultHclConfig(ha, sealStanza);
    } else {
      // pulumi.Output<string>
      configObj["config"] = sealStanza.apply((seal) => buildVaultHclConfig(ha, seal));
    }
  }

  if (extraSecretEnvVars.length > 0) {
    serverValues["extraSecretEnvironmentVars"] = extraSecretEnvVars;
  }

  // Bootstrap sidecar
  if (bootstrap) {
    const extraContainers: Array<Record<string, unknown>> = [
      {
        name: "bootstrap",
        image: "hashicorp/vault:latest",
        command: ["sh", "/scripts/bootstrap.sh"],
        env: [
          { name: "VAULT_ADDR", value: "http://localhost:8200" },
          ...(recoverySecretArn
            ? [{ name: "NIMBUS_VAULT_RECOVERY_SECRET_ARN", value: recoverySecretArn }]
            : []),
        ],
        volumeMounts: [
          { name: "bootstrap-script", mountPath: "/scripts" },
          { name: "data", mountPath: "/vault/data" },
          {
            name: "vault-bootstrap-token",
            mountPath: "/var/run/vault-bootstrap-token",
            readOnly: true,
          },
          ...(recoverySecretArn
            ? [{ name: "vault-recovery", mountPath: "/run/vault-recovery" }]
            : []),
        ],
        resources: {
          requests: { cpu: "1m", memory: "64Mi" },
          limits: { cpu: "50m", memory: "128Mi" },
        },
      },
    ];
    const volumes: Array<Record<string, unknown>> = [
      {
        name: "bootstrap-script",
        configMap: { name: bootstrapConfigMapName, defaultMode: 493 },
      },
      {
        name: "vault-bootstrap-token",
        projected: {
          sources: [
            {
              serviceAccountToken: {
                audience: VAULT_BOOTSTRAP_AUDIENCE,
                expirationSeconds: 3600,
                path: "token",
              },
            },
          ],
        },
      },
    ];
    if (recoverySecretArn) {
      const recoveryRegion =
        config.autoUnseal?.provider === "awskms" ? config.autoUnseal.region : "";
      const recoveryWriterScript = [
        "set -eu",
        "DIR=/run/vault-recovery/transfer",
        "while true; do",
        '  if [ -f "$DIR/ready" ] && [ ! -f "$DIR/stored" ]; then',
        "    if aws secretsmanager put-secret-value \\",
        '      --secret-id "$NIMBUS_VAULT_RECOVERY_SECRET_ARN" \\',
        '      --secret-string "file://$DIR/payload.json" \\',
        '      --client-request-token "$(cat "$DIR/request-token")" \\',
        '      --region "$AWS_REGION" \\',
        "      --no-cli-pager >/dev/null 2>&1; then",
        '      touch "$DIR/stored"',
        '      echo "Vault recovery material stored in AWS Secrets Manager."',
        "    else",
        '      echo "Unable to store Vault recovery material; retrying."',
        "      sleep 5",
        "    fi",
        "  else",
        "    sleep 2",
        "  fi",
        "done",
      ].join("\n");
      extraContainers.push({
        name: "recovery-writer",
        image: "public.ecr.aws/aws-cli/aws-cli:2.42.7",
        imagePullPolicy: "IfNotPresent",
        command: ["/bin/sh", "-c"],
        args: [recoveryWriterScript],
        env: [
          { name: "NIMBUS_VAULT_RECOVERY_SECRET_ARN", value: recoverySecretArn },
          { name: "AWS_REGION", value: recoveryRegion },
          { name: "AWS_DEFAULT_REGION", value: recoveryRegion },
        ],
        securityContext: {
          runAsNonRoot: true,
          runAsUser: 10001,
          runAsGroup: 1000,
          allowPrivilegeEscalation: false,
          capabilities: { drop: ["ALL"] },
        },
        volumeMounts: [{ name: "vault-recovery", mountPath: "/run/vault-recovery" }],
        resources: {
          requests: { cpu: "5m", memory: "32Mi" },
          limits: { cpu: "50m", memory: "96Mi" },
        },
      });
      volumes.push({
        name: "vault-recovery",
        emptyDir: { medium: "Memory", sizeLimit: "1Mi" },
      });
    }
    serverValues["extraContainers"] = extraContainers;
    serverValues["volumes"] = volumes;
    userpassUsers.forEach((_user, index) => {
      const secretName = userpassSecretNames[index];
      if (!secretName) return;
      (serverValues["volumes"] as Array<Record<string, unknown>>).push({
        name: `userpass-${index}`,
        secret: { secretName },
      });
      (
        serverValues["extraContainers"] as Array<{ volumeMounts: Array<Record<string, unknown>> }>
      )[0]?.volumeMounts.push({
        name: `userpass-${index}`,
        mountPath: `/vault/userpass/${index}`,
        readOnly: true,
      });
    });
  }

  Object.assign(
    serverValues,
    chartPodPlacement(
      config.scheduling?.spread,
      {
        "app.kubernetes.io/name": "vault",
        "app.kubernetes.io/instance": `${name}-vault`,
        "app.kubernetes.io/component": "server",
      },
      rawServerValues,
      "Vault server"
    )
  );

  const instance = `${name}-vault`;
  const finalServerValues: Record<string, unknown> = {
    ...serverValues,
    ...rawServerValues,
  };
  if (recoverySecretArn) {
    finalServerValues["extraContainers"] = [
      ...(Array.isArray(rawServerValues["extraContainers"])
        ? rawServerValues["extraContainers"]
        : []),
      ...((serverValues["extraContainers"] as unknown[] | undefined) ?? []),
    ];
    finalServerValues["volumes"] = [
      ...(Array.isArray(rawServerValues["volumes"]) ? rawServerValues["volumes"] : []),
      ...((serverValues["volumes"] as unknown[] | undefined) ?? []),
    ];
  }
  const values = {
    ...rawValues,
    server: {
      ...finalServerValues,
      serviceAccount: {
        ...customServiceAccountValues,
        name: vaultServiceAccountName,
      },
      ha: {
        ...(serverValues.ha as Record<string, unknown>),
        ...((rawServerValues.ha as Record<string, unknown> | undefined) ?? {}),
        ...(ha
          ? {
              enabled: true,
              ...(config.scheduling?.replicas !== undefined ? { replicas } : {}),
              disruptionBudget: vaultHaBudget(config, replicas, rawHaValues.disruptionBudget),
            }
          : {}),
      },
    },
  };
  const release = new k8s.helm.v3.Release(
    `${name}-vault`,
    {
      chart: "vault",
      repositoryOpts: { repo: "https://helm.releases.hashicorp.com" },
      version: config.version ?? defaultVersion,
      namespace: "vault",
      createNamespace: false,
      values: { injector: { enabled: true }, ...values },
    },
    { provider, dependsOn: vaultDependencies }
  );
  const selector = {
    "app.kubernetes.io/name": "vault",
    "app.kubernetes.io/instance": instance,
    "app.kubernetes.io/component": "server",
  };
  if (!ha) addAvailability(release, instance, "vault", provider, config, replicas, [selector]);
  return release;
}
