/**
 * Operator module interfaces for @reyemtech/nimbus.
 *
 * Models the real-world pattern: install an operator once, create cluster
 * instances, then provision individual databases within each cluster.
 * Each database gets connection secrets replicated to target namespaces.
 *
 * @module operator/interfaces
 */

import type * as pulumi from "@pulumi/pulumi";
import type * as k8s from "@pulumi/kubernetes";
import type { ICluster } from "../cluster";
import type { IBackupTarget } from "../backup";
import type { StorageTier } from "../types/storage-tiers";
import type { IExposedService } from "../types";
import type { IPodDisruptionBudgetConfig, IPodSchedulingConfig } from "../availability";

/** Per-environment config overrides. Keys are environment names (e.g. "dev", "prod"). */
export type EnvironmentOverrides<T> = Record<string, Partial<T>>;

/**
 * End-of-life policy for a declaratively managed database or role.
 *
 * - `"retain"` — the database/role survives deletion of the Kubernetes resource.
 * - `"delete"` — the operator issues `DROP DATABASE` / `DROP ROLE` on deletion.
 */
export type ReclaimPolicy = "retain" | "delete";

/**
 * A privilege grant on a database, portable across engines that model privileges.
 *
 * @example Read-only access to every current and future table in a schema
 * ```typescript
 * { privileges: ["SELECT"], schema: "marts", objects: "all" }
 * ```
 */
export interface IDatabaseGrant {
  /**
   * Privileges to grant (e.g. ["SELECT"], ["SELECT", "INSERT"]).
   *
   * On PostgreSQL a grant that includes `INSERT`, `UPDATE`, or
   * `ALL PRIVILEGES` additionally grants `USAGE, SELECT` on **every current
   * and future sequence in the grant's schema**, because inserting into a
   * `serial`/`identity` column calls `nextval()` on a separate object with its
   * own ACL — without it every such `INSERT` fails with
   * `permission denied for sequence`. The sequence grant is schema-wide even
   * when `objects` names a single table: a sequence's link to its table lives
   * in the catalog, and the compiler emits static SQL. Sequence `UPDATE`
   * (`setval()`) is never granted, and correspondingly never revoked.
   *
   * A read-only grant (`SELECT` alone, `DELETE`, `TRUNCATE`, `REFERENCES`,
   * `TRIGGER`) gets no sequence privileges.
   */
  readonly privileges: string[];
  /**
   * Schema to scope the grant to. PostgreSQL only; ignored by engines without
   * schemas. MariaDB in particular has no schema concept distinct from the
   * database, so this field is dropped there and the grant applies to the
   * database named by the {@link IDatabaseInstance} it was added to.
   */
  readonly schema?: string;
  /** A specific object name, or every current and future object when "all". Default: "all". */
  readonly objects?: string;
}

/** Configuration for a role created via {@link IDatabaseInstance.addRole}. */
export interface IDatabaseRoleConfig {
  /** Namespaces to replicate the credential Secret into. */
  readonly namespaces?: string[];
  /** Whether the role can log in. Default: true. */
  readonly login?: boolean;
  /**
   * Privileges this role holds on the owning database.
   *
   * The field has three states, and the difference between the last two
   * matters:
   *
   * - **omitted** — nimbus does not manage this role's privileges. Nothing is
   *   granted and, on CloudNativePG, nothing is revoked: whatever the role
   *   holds is left exactly as it is.
   * - **`[]`** — this role should hold *no* privileges. This is a real desired
   *   state, not an absence of one: on CloudNativePG the reconciling Job still
   *   runs and revokes everything the role holds. Removing the last entry from
   *   a role's grants therefore actually takes its access away, rather than
   *   freezing it at whatever was granted last.
   * - **a non-empty list** — the role holds exactly these privileges; anything
   *   else it held is revoked.
   *
   * On MariaDB the first two states coincide, since privileges live in `Grant`
   * CRs the operator deletes (and revokes) when they leave the config. Neo4j
   * Community has no RBAC at all, so any value — including `[]` — throws.
   */
  readonly grants?: IDatabaseGrant[];
  /**
   * End-of-life policy for the role. Default: `"retain"`.
   *
   * **CloudNativePG only, and — uniquely among this module's engine-specific
   * options — accepted and ignored elsewhere rather than rejected.** On CNPG it
   * becomes `DatabaseRole.spec.databaseRoleReclaimPolicy`. MariaDB and Neo4j
   * drop it: their role lifecycle is governed by the operator's own default
   * (mariadb-operator's `spec.cleanupPolicy`, left unset) instead.
   *
   * Every other unhonourable option throws `UNSUPPORTED_ROLE_OPTION` at preview.
   * This one cannot, because it is defaulted: `resolveRoleConfig` fills in
   * `"retain"`, so it is always "set" and a guard could not distinguish an
   * explicit value from an omitted one without rejecting every MariaDB and
   * Neo4j role that exists. Adopting `cleanupPolicy` instead would change the
   * deletion semantics of already-running CRs on the next apply. The exemption
   * and its reasoning are recorded at the rule's definition site — see the
   * `operator/database-options` module docblock.
   */
  readonly reclaimPolicy?: ReclaimPolicy;
  /** Engine-specific options that do not port across engines. */
  readonly engineOptions?: {
    readonly postgresql?: {
      /** Existing roles this role becomes a member of (e.g. ["pg_read_all_data"]). */
      readonly inRoles?: string[];
      /** Maximum concurrent connections. Default: unlimited. */
      readonly connectionLimit?: number;
      /** Timestamp after which the password expires. */
      readonly validUntil?: string;
    };
    readonly mariadb?: {
      /**
       * Host pattern the user may connect from. Default: `"%"`.
       *
       * A blank or whitespace-only pattern resolves to the same `"%"` an
       * omitted one does — that is what the account ends up with either way, so
       * it is also the identity nimbus refuses to hand out twice. Two databases
       * asking for `reader` with and without `host: ""` are asking for one
       * MariaDB account, and the second is rejected at preview.
       */
      readonly host?: string;
      /** Maximum concurrent connections. Default: 100. */
      readonly maxUserConnections?: number;
    };
  };
}

/** A role provisioned within a database. */
export interface IDatabaseRole {
  /** Role name as it exists in the database engine. */
  readonly name: string;
  /** Database this role was created for. */
  readonly databaseName: string;
  /** Cluster the database belongs to. */
  readonly clusterName: string;
  /** Secrets created in target namespaces (namespace → secret name). */
  readonly secrets: Record<string, pulumi.Output<string>>;
  /** Underlying Pulumi resource for dependency wiring. */
  readonly nativeResource: pulumi.Resource;
}

/** Supported Kubernetes database operators. */
export type OperatorType = "cloudnative-pg" | "mariadb-operator" | "minio" | "neo4j";

/** Typed constant map for OperatorType string literals. */
export const OPERATOR_TYPES = {
  CLOUDNATIVE_PG: "cloudnative-pg" as const,
  MARIADB_OPERATOR: "mariadb-operator" as const,
  NEO4J: "neo4j" as const,
  MINIO: "minio" as const,
} satisfies Record<string, OperatorType>;

/** Default backup configuration for clusters provisioned by an operator. */
export interface IBackupDefaults {
  /** Backup target (S3 bucket + credentials). */
  readonly target: IBackupTarget;
  /** Cron schedule for scheduled backups (e.g., "0 3 * * *"). */
  readonly schedule?: string;
  /** Number of days to retain backups. */
  readonly retentionDays?: number;
  /** Enable point-in-time recovery. */
  readonly pitr?: boolean;
  /** WAL archive upload interval in seconds (CNPG-specific). Default: 300. */
  readonly pitrIntervalSeconds?: number;
}

/** Configuration for deploying a database operator via Helm. */
export interface IOperatorConfig {
  /** Cluster to deploy the operator to. */
  readonly cluster: ICluster;
  /** Kubernetes namespace for the operator. Defaults to operator-specific namespace. */
  readonly namespace?: string;
  /** Helm chart version. Uses latest if omitted. */
  readonly version?: string;
  /** Additional Helm values to merge. */
  readonly values?: Record<string, unknown>;
  /** Voluntary disruption policy for the operator controller Deployment. */
  readonly podDisruptionBudget?: IPodDisruptionBudgetConfig;
  /** Replica and placement settings for the operator controller Deployment. */
  readonly scheduling?: IPodSchedulingConfig;
  /** Availability settings for the MinIO Tenant pool. Applies only to the MinIO operator. */
  readonly tenant?: Pick<IOperatorClusterConfig, "podDisruptionBudget" | "scheduling">;
  /** Default backup configuration for clusters created by this operator. */
  readonly backup?: IBackupDefaults;
}

/** Per-cluster configuration when creating a database cluster via an operator. */
export interface IOperatorClusterConfig {
  /** Database engine version (e.g., "17" for PostgreSQL, "11.7" for MariaDB). */
  readonly version?: string;
  /** Number of instances/replicas. Default: 1. */
  readonly replicas?: number;
  /**
   * Voluntary disruption policy for database pods.
   *
   * CloudNativePG supports only the enable switch. Nimbus synchronizes MariaDB
   * policy changes on the PDB owned by the MariaDB operator.
   */
  readonly podDisruptionBudget?: IPodDisruptionBudgetConfig;
  /** Placement settings for database pods. Set the replica count with `replicas`. */
  readonly scheduling?: Pick<IPodSchedulingConfig, "spread">;
  /** Storage size in GB. Default: 10. */
  readonly storageGb?: number;
  /** Storage tier for PVC storage class selection. */
  readonly storageTier?: StorageTier;
  /** Override operator-level backup defaults for this cluster. */
  readonly backup?: Partial<IBackupDefaults>;
  /** CPU and memory resource requests/limits. */
  readonly resources?: {
    readonly requests?: { cpu?: string; memory?: string };
    readonly limits?: { cpu?: string; memory?: string };
  };
  /** Database engine parameters (e.g., max_connections, shared_buffers). */
  readonly parameters?: Record<string, string>;
  /** Resource tags (applied as labels). */
  readonly tags?: Record<string, string>;
  /**
   * Expose a network-reachable superuser and publish its credentials Secret
   * (CloudNativePG only). Default: false.
   *
   * Databases and roles are provisioned through the operator's own `Database`
   * and `DatabaseRole` CRDs, which run inside the instance manager and do not
   * need this. Enable it only when something outside nimbus must connect as
   * `postgres` — turning it off makes CNPG set the superuser password to NULL
   * and delete the `{cluster}-superuser` Secret.
   */
  readonly superuserAccess?: boolean;
  /** When set, creates separate clusters per environment with {name}-{env} naming. Per-env values override base config. */
  readonly environments?: EnvironmentOverrides<Omit<IOperatorClusterConfig, "environments">>;
}

/** A PostgreSQL extension managed by the CloudNativePG Database resource. */
export interface IPostgresExtensionConfig {
  /** PostgreSQL extension name, for example `vector` for pgvector. */
  readonly name: string;
  /** Extension version to install or upgrade to. */
  readonly version?: string;
  /** Existing schema in which to install the extension. */
  readonly schema?: string;
}

/** Configuration for creating a database within a cluster. */
export interface IOperatorDatabaseConfig {
  /** Namespaces to replicate the connection secret into. */
  readonly namespaces: string[];
  /**
   * Database owner/username. Default: same as database name.
   *
   * Honoured by CloudNativePG and Neo4j. **Rejected by MariaDB** unless it
   * equals the database name: mariadb-operator treats `User.spec.name` and
   * `Grant.spec.username` as immutable, so on an existing database honouring it
   * would rename only the replicated connection Secrets and leave applications
   * authenticating as an account that was never created. Use `addRole()` to
   * create additional MariaDB accounts.
   */
  readonly owner?: string;
  /**
   * What happens to the PostgreSQL database and its owning role when the
   * Kubernetes resources are deleted (CloudNativePG only). Default: `"retain"`.
   *
   * `"retain"` keeps the data, so removing a database from config — or renaming
   * the Pulumi resource — is never destructive. Set `"delete"` only for
   * databases whose lifecycle should genuinely track the config.
   *
   * **On MariaDB and Neo4j this is accepted and ignored, not rejected** — the
   * single deliberate exception to the rule that an option which cannot be
   * honoured throws `UNSUPPORTED_ROLE_OPTION` at preview. It is exempt because
   * it is defaulted (so it is always "set" and no guard could tell an explicit
   * value from an omitted one), because only CloudNativePG consumes it, and
   * because adopting mariadb-operator's `spec.cleanupPolicy` would silently
   * change the deletion semantics of CRs that already exist. There, the
   * database's lifecycle follows the operator's own default instead. See the
   * `operator/database-options` module docblock for the full reasoning.
   */
  readonly reclaimPolicy?: ReclaimPolicy;
  /**
   * PostgreSQL extensions to install and reconcile in this database.
   * Requires CloudNativePG 1.26 or newer and extension files available to PostgreSQL.
   * Omitting an extension leaves it installed if already present.
   * MariaDB and Neo4j reject this option with `UNSUPPORTED_ROLE_OPTION`.
   *
   * @example
   * ```typescript
   * extensions: [{ name: "vector" }]
   * ```
   */
  readonly extensions?: readonly IPostgresExtensionConfig[];
  /**
   * Raw SQL applied to the database as its owner, after the database and owner
   * role exist. Intended for one-off setup such as seeding a schema. Use
   * `extensions` for declarative extension management.
   *
   * **CloudNativePG only.** It rides along in the same owner-authenticated
   * `psql` Job that reconciles grants; MariaDB (CRs only) and Neo4j (Cypher)
   * have no equivalent path, so both **throw** `UNSUPPORTED_ROLE_OPTION` when
   * this is set rather than accepting statements that would never run.
   *
   * Statements MUST be idempotent — the Job re-runs whenever the content
   * checksum changes, and may be re-applied to a database that already has the
   * result of a previous run.
   *
   * They also run inside the surrounding transaction the applying script opens,
   * not in one of their own, so they must be transaction-safe: statements
   * PostgreSQL refuses inside a transaction block (`CREATE INDEX CONCURRENTLY`,
   * `VACUUM`) will error, and a stray `COMMIT;` closes the transaction early and
   * leaves the script's own trailing `COMMIT;` failing outside any transaction.
   *
   * @example
   * ```typescript
   * sql: ["CREATE SCHEMA IF NOT EXISTS staging;"]
   * ```
   */
  readonly sql?: string[];
  /** When set, creates separate databases per environment with {dbName}-{env} naming. Per-env values override base config. */
  readonly environments?: EnvironmentOverrides<Omit<IOperatorDatabaseConfig, "environments">>;
}

/** A database within a cluster, with connection secrets in target namespaces. */
export interface IDatabaseInstance {
  /** Database name. */
  readonly name: string;
  /** Cluster this database belongs to. */
  readonly clusterName: string;
  /** Database connection endpoint. */
  readonly host: pulumi.Output<string>;
  /** Database connection port. */
  readonly port: pulumi.Output<number>;
  /** Database name on the server. */
  readonly database: pulumi.Output<string>;
  /**
   * Connection URI for this database's owner, as a secret Pulumi output.
   * Populated by CloudNativePG; other engines may leave it undefined.
   * Available during preview without looking up the Kubernetes connection Secret.
   */
  readonly connectionUri?: pulumi.Output<string>;
  /** Secrets created in target namespaces (namespace → secret name). */
  readonly secrets: Record<string, pulumi.Output<string>>;
  /** Underlying Pulumi resource for dependency wiring. */
  readonly nativeResource: pulumi.Resource;
  /**
   * Create an additional role/user on this database with a generated password,
   * replicating a connection Secret into the given namespaces.
   *
   * Implemented by every backend — CloudNativePG, MariaDB, and Neo4j — though
   * not by the same mechanism: CNPG and MariaDB reconcile the account through a
   * CRD, while Neo4j (which has no operator) creates it with a one-shot
   * `cypher-shell` Job. The API is uniform; the guarantees behind it are not.
   *
   * `grants` are reconciled, not merely applied: every privilege the role holds
   * is revoked before the requested grants are re-applied, so removing a grant
   * from config actually removes it — including the last one, since
   * `grants: []` means "hold nothing" rather than "manage nothing" (see
   * {@link IDatabaseRoleConfig.grants}). The database owner is exempt and
   * cannot be passed here at all — an owner's rights over its own objects are
   * ordinary ACL entries, so revoking them would strip the owner's access to
   * the very tables it owns. The owner's role is created by `createDatabase()`.
   *
   * @param name - Role name as it will exist in the database engine
   * @param config - Namespaces, login flag, grants, and engine-specific options
   * @returns The provisioned role with its replicated Secret references
   * @throws {AnyCloudError} with code `UNSUPPORTED_ROLE_OPTION` when `grants` is
   *   passed to an engine that cannot express privileges (Neo4j Community),
   *   when `login: false` is passed to an engine whose every account is a login
   *   account (MariaDB, Neo4j), or when `name` is the database owner's own role
   *   name.
   */
  addRole(name: string, config?: IDatabaseRoleConfig): IDatabaseRole;
}

/** A database cluster instance created by an operator. */
export interface IClusterInstance {
  /** Cluster name. */
  readonly name: string;
  /** Database engine type. */
  readonly engine: "postgresql" | "mariadb" | "neo4j";
  /** Read-write endpoint for the cluster. */
  readonly endpoint: pulumi.Output<string>;
  /** Connection port. */
  readonly port: pulumi.Output<number>;
  /** Underlying CRD resource. */
  readonly nativeResource: pulumi.Resource;
  /**
   * Create a database within this cluster and replicate connection
   * secrets to specified namespaces.
   *
   * Each secret contains: host, port, username, password, database, uri.
   *
   * @param name - Database name
   * @param config - Namespaces for secret replication + optional owner
   * @returns Database instance with secret references
   */
  createDatabase(name: string, config: IOperatorDatabaseConfig): IDatabaseInstance;
  /** Overload: when environments is provided, returns a Record keyed by environment name. */
  createDatabase(
    name: string,
    config: IOperatorDatabaseConfig & Required<Pick<IOperatorDatabaseConfig, "environments">>
  ): Record<string, IDatabaseInstance>;
}

// ---------------------------------------------------------------------------
// MinIO operator interfaces
// ---------------------------------------------------------------------------

/** Configuration for creating a MinIO bucket via the operator. */
export interface IMinIOBucketConfig {
  /** Bucket size in GB. Default: 10. */
  readonly sizeGb?: number;
  /** Enable public read access on the bucket. Default: false. */
  readonly public?: boolean;
  /** Namespaces to replicate the access credentials secret into. */
  readonly namespaces?: string[];
}

/** MinIO ingress configuration for external S3 API access. */
export interface IMinIOIngressConfig {
  /** Base domain (e.g., "reyem.ca"). */
  readonly domain: string;
  /** Subdomain prefix for the S3 API. Default: "s3". */
  readonly subdomain?: string;
  /** TLS secret name. If omitted, derived from domain. */
  readonly tlsSecretName?: string;
}

/** A MinIO bucket with endpoint, credentials, and namespace secrets. */
export interface IMinIOBucket {
  readonly name: string;
  readonly endpoint: pulumi.Output<string>;
  readonly bucketName: pulumi.Output<string>;
  readonly credentials: {
    readonly accessKeyId: pulumi.Output<string>;
    readonly secretAccessKey: pulumi.Output<string>;
  };
  /** Secrets created in target namespaces (namespace → secret name). */
  readonly secrets: Record<string, pulumi.Output<string>>;
  /** Underlying Pulumi resource for dependency wiring. */
  readonly nativeResource: pulumi.Resource;
}

/** A MinIO operator instance with createBucket(). */
export interface IMinIOOperator extends Omit<IOperator, "createCluster"> {
  /** S3 API endpoint URL (internal cluster URL). */
  readonly endpoint: pulumi.Output<string>;
  /** Services to expose via access gateway (console UI). */
  readonly exposedServices: ReadonlyArray<IExposedService>;
  /** Create a bucket on the MinIO deployment and replicate credentials to target namespaces. */
  createBucket(name: string, config?: IMinIOBucketConfig): IMinIOBucket;
}

/** Deployed database operator instance. */
export interface IOperator {
  /** Logical name of the operator. */
  readonly name: string;
  /** Operator type discriminant. */
  readonly type: OperatorType;
  /** Underlying Helm release resource. */
  readonly helmRelease: k8s.helm.v3.Release;
  /**
   * Create a database cluster via the operator.
   *
   * @param name - Cluster name (used for CRD metadata and service names)
   * @param config - Per-cluster configuration (when environments is set, returns a Record keyed by environment name)
   * @returns Cluster instance with createDatabase() for per-database provisioning
   */
  createCluster(name: string, config?: IOperatorClusterConfig): IClusterInstance;
  /** Overload: when environments is provided, returns a Record keyed by environment name. */
  createCluster(
    name: string,
    config: IOperatorClusterConfig & Required<Pick<IOperatorClusterConfig, "environments">>
  ): Record<string, IClusterInstance>;
}
