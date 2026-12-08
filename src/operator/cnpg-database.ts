/**
 * Databases inside a CloudNativePG cluster.
 *
 * Provisioning is declarative: a `DatabaseRole` CR owns each login role and its
 * password, and a `Database` CR manages the database, its owner, and its
 * declared extensions. The operator continuously reconciles both resources.
 * A `psql` Job applies privilege grants as the database owner. See
 * {@link createPostgresGrantJob}.
 *
 * @module operator/cnpg-database
 */

import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import {
  CNPG_API_VERSION,
  DATA_NAMESPACE,
  DATABASE_KIND,
  ENSURE_PRESENT,
  claimCnpgRoleName,
  toResourceName,
} from "./cnpg-common.js";
import {
  additionalRoleNaming,
  createCnpgConnectionUri,
  ownerRoleNaming,
  provisionCnpgRole,
  replicateCnpgConnectionSecrets,
} from "./cnpg-roles.js";
import { createPostgresGrantJob } from "./grants/postgres-job.js";
import { assertSupportedPrivileges } from "./grants/postgres-sql.js";
import {
  assertValidDatabaseName,
  assertValidRoleName,
  resolveRoleConfig,
} from "./grants/role-config.js";
import { ENGINE_NAMES, assertNoForeignEngineOptions } from "./database-options.js";
import { AnyCloudError, ERROR_CODES } from "../types/errors.js";
import type { IRoleRegistry } from "./role-registry.js";
import type {
  IDatabaseInstance,
  IDatabaseRole,
  IDatabaseRoleConfig,
  IOperatorDatabaseConfig,
} from "./interfaces.js";

/** Label marking every object this module creates as nimbus-managed. */
const MANAGED_BY_LABEL = "app.kubernetes.io/managed-by";
/** Value of {@link MANAGED_BY_LABEL}. */
const MANAGED_BY_VALUE = "nimbus";

/** Inputs for {@link createSingleCnpgDatabaseInstance}. */
export interface ICnpgDatabaseOptions {
  /** CNPG cluster the database is created in. */
  readonly clusterName: string;
  /** Database name, passed to PostgreSQL verbatim. */
  readonly dbName: string;
  /** Per-database configuration, with environments already resolved away. */
  readonly config: Omit<IOperatorDatabaseConfig, "environments">;
  /** Cluster read-write endpoint. */
  readonly endpoint: pulumi.Output<string>;
  /** Cluster port. */
  readonly port: pulumi.Output<number>;
  /** PostgreSQL major version, used to pick the `psql` image for grant Jobs. */
  readonly pgVersion: string;
  /** The CNPG Cluster CR. */
  readonly cluster: k8s.apiextensions.CustomResource;
  /**
   * Role names already claimed on this cluster, shared by every database on it.
   *
   * PostgreSQL roles are cluster-global, so this cannot be per-database: see
   * {@link IRoleRegistry}.
   */
  readonly roleRegistry: IRoleRegistry;
  /** Kubernetes provider. */
  readonly provider: k8s.Provider;
}

/**
 * Create a single database instance within a CNPG cluster.
 *
 * Both CRs adopt pre-existing objects — CNPG detects the database/role and
 * `ALTER`s it to match the manifest instead of failing — so this is safe to
 * apply on top of databases previously created by the psql bootstrap Job.
 *
 * Connection secrets with the owner's credentials are replicated to the target
 * namespaces, and `config.sql` (if any) is applied by a Job running as the
 * owner. Additional roles are added afterwards via the returned `addRole()`.
 *
 * @param options - Cluster, database name, configuration, and provider
 * @returns The database instance, with `addRole()` bound to it
 * @throws {AnyCloudError} code `INVALID_GRANT` when a role's grant lists no privileges
 * @throws {AnyCloudError} code `UNSUPPORTED_PRIVILEGE` when a grant names a
 *   privilege the SQL compiler cannot emit
 * @throws {AnyCloudError} code `UNSUPPORTED_ROLE_OPTION` when `dbName` or the
 *   resolved owner name is blank, or when `addRole()` is called with a blank
 *   name, with the database owner's own name, with a role name any other
 *   database on the same cluster has already claimed, or with an
 *   `engineOptions` block belonging to another engine
 */
export function createSingleCnpgDatabaseInstance(options: ICnpgDatabaseOptions): IDatabaseInstance {
  const { clusterName, dbName, config, endpoint, port, pgVersion, cluster, provider } = options;
  const { roleRegistry } = options;

  assertValidDatabaseName(dbName);
  const username = config.owner ?? dbName;
  assertValidRoleName(username, dbName);
  // The owner is a cluster-global role like any other, so it claims its name
  // too — otherwise a later addRole() on a *different* database could take it.
  claimCnpgRoleName(roleRegistry, username, dbName);
  const labels = {
    [MANAGED_BY_LABEL]: MANAGED_BY_VALUE,
    "nimbus/cluster": clusterName,
    "nimbus/database": dbName,
  };

  const ownerNaming = ownerRoleNaming(clusterName, dbName);
  const ownerConfig = resolveRoleConfig({
    namespaces: config.namespaces,
    login: true,
    reclaimPolicy: config.reclaimPolicy,
  });

  const owner = provisionCnpgRole({
    clusterName,
    roleName: username,
    naming: ownerNaming,
    resolved: ownerConfig,
    labels,
    cluster,
    provider,
  });

  const extensions = config.extensions?.map(({ name, version, schema }) => ({
    name,
    ensure: ENSURE_PRESENT,
    ...(version === undefined ? {} : { version }),
    ...(schema === undefined ? {} : { schema }),
  }));

  // `spec.name` is the raw PostgreSQL identifier so the CR adopts a database
  // created under that exact name. `metadata.name` is sanitized for DNS-1123.
  const database = new k8s.apiextensions.CustomResource(
    `${clusterName}-${dbName}-database-cr`,
    {
      apiVersion: CNPG_API_VERSION,
      kind: DATABASE_KIND,
      metadata: {
        name: toResourceName(`${clusterName}-${dbName}-db`),
        namespace: DATA_NAMESPACE,
        labels,
      },
      spec: {
        cluster: { name: clusterName },
        name: dbName,
        owner: username,
        ensure: ENSURE_PRESENT,
        databaseReclaimPolicy: ownerConfig.reclaimPolicy,
        ...(extensions === undefined ? {} : { extensions }),
      },
    },
    // The owning role must exist before CREATE DATABASE ... OWNER.
    { provider, dependsOn: [cluster, owner.role] }
  );

  const connectionUri = createCnpgConnectionUri({
    dbName,
    username,
    password: owner.credentials.stablePassword,
    endpoint,
    port,
  });

  const secrets = replicateCnpgConnectionSecrets({
    naming: ownerNaming,
    namespaces: ownerConfig.namespaces,
    dbName,
    username,
    password: owner.credentials.stablePassword,
    connectionUri,
    endpoint,
    port,
    labels,
    provider,
    dependsOn: [database],
  });

  // Owner-scoped Job for `config.sql`. `grants` is omitted rather than passed
  // as `[]`: the owner's privileges are not managed here at all, where `[]`
  // would mean "the owner should hold nothing". Because the role and the owner
  // are the same the compiler emits no revoke preamble either way, so this only
  // ever runs the supplied statements — and creates nothing at all when `sql`
  // is omitted.
  //
  // It is also the head of this database's grant-Job chain: see
  // `previousGrantJob` below.
  const ownerJob = createPostgresGrantJob({
    clusterName,
    databaseName: dbName,
    roleName: username,
    ownerName: username,
    ownerSecretName: ownerNaming.credentialSecret,
    extraSql: config.sql ?? [],
    namespace: DATA_NAMESPACE,
    endpoint,
    pgVersion,
    labels,
    provider,
    dependsOn: [database, owner.role, owner.credentials.userSecret],
  });

  // Last grant Job created for THIS database, or `undefined` until one exists.
  // Each new Job is chained after it so the database's grant transactions run
  // one at a time — see the note on the `dependsOn` passed below, and
  // {@link createPostgresGrantJob}'s own documentation of the requirement.
  let previousGrantJob: k8s.batch.v1.Job | undefined = ownerJob;

  return {
    name: dbName,
    clusterName,
    host: endpoint,
    port,
    database: pulumi.output(dbName),
    connectionUri,
    secrets,
    nativeResource: database,

    addRole(roleName: string, roleConfig?: IDatabaseRoleConfig): IDatabaseRole {
      assertValidRoleName(roleName, dbName);

      // The owner already has a DatabaseRole CR from createDatabase(). Adding
      // it again would create a SECOND CR for the same PostgreSQL role, bound
      // to a different basic-auth Secret, and the two controllers would then
      // fight over the role's password indefinitely — leaving the owner's
      // replicated connection Secrets holding a credential that no longer
      // authenticates. The two CRs have different Pulumi logical names, so
      // `pulumi preview` sees no conflict and this fails only in production.
      if (roleName === username) {
        throw new AnyCloudError(
          `Role "${roleName}" is the owner of database "${dbName}" and is created by ` +
            `createDatabase(); it cannot be added again. Use a different role name, or ` +
            `change the database's "owner".`,
          ERROR_CODES.UNSUPPORTED_ROLE_OPTION
        );
      }

      // A `mariadb` block here names an engine that will never run this role,
      // so its host and connection cap would be dropped while the role
      // provisioned as if they had been applied.
      assertNoForeignEngineOptions({
        roleName,
        databaseName: dbName,
        engineOptions: roleConfig?.engineOptions,
        honoured: "postgresql",
        engine: ENGINE_NAMES.CNPG,
      });

      const resolved = resolveRoleConfig(roleConfig);

      // The grant compiler validates privileges, but it does not run until the
      // grant Job is built further down — long after the claim below. Checking
      // here keeps every rejecting guard ahead of the claim: an unsupported
      // privilege otherwise left the role name claimed for a role that was
      // never provisioned, so correcting it and retrying in the same program
      // run was refused as a duplicate.
      assertSupportedPrivileges(resolved.grants);

      // Same hazard one scope wider: the check above only sees this database's
      // own owner, while a role of this name may already belong to a sibling
      // database on the same cluster — the same role, since PostgreSQL has only
      // one. The registry is what notices.
      //
      // Claimed after the guards above, not before them, so a call they reject
      // leaves no claim behind: nothing was provisioned, so fixing the config
      // must not then fail with a duplicate-name error about a role that never
      // existed.
      claimCnpgRoleName(roleRegistry, roleName, dbName);

      const naming = additionalRoleNaming(clusterName, dbName, roleName);

      const provisioned = provisionCnpgRole({
        clusterName,
        roleName,
        naming,
        resolved,
        postgresOptions: roleConfig?.engineOptions?.postgresql,
        labels,
        cluster,
        provider,
      });

      // Grants are applied as the database owner — never as superuser — so the
      // Job depends on the owner's credential Secret as well as both CRs.
      //
      // It also depends on the previous grant Job for this database, which is
      // what serializes them. Each Job's script revokes and re-grants across
      // every schema of the same database, so two running at once contend for
      // the same catalog rows and can abort with `tuple concurrently updated`.
      // A Job that exhausts its backoffLimit is never retried — the name is
      // content-addressed, so an unchanged spec re-derives the same name and
      // Pulumi diffs it as a no-op — which turns a transient collision into a
      // permanent failure needing a manual `kubectl delete job`. Jobs for
      // OTHER databases are deliberately not chained: they are separate
      // transactions on separate databases and cannot contend.
      const grantJob = createPostgresGrantJob({
        clusterName,
        databaseName: dbName,
        roleName,
        ownerName: username,
        ownerSecretName: ownerNaming.credentialSecret,
        grants: resolved.grants,
        namespace: DATA_NAMESPACE,
        endpoint,
        pgVersion,
        labels,
        provider,
        dependsOn: [
          database,
          provisioned.role,
          owner.credentials.userSecret,
          ...(previousGrantJob ? [previousGrantJob] : []),
        ],
      });

      if (grantJob) {
        previousGrantJob = grantJob;
      }

      // The connection Secret waits on the grant Job so a consumer cannot read
      // working credentials, connect, and hit permission errors before the
      // privileges have landed. There is no Job only when `grants` was omitted
      // entirely; `grants: []` still produces one, which revokes.
      const roleSecrets = replicateCnpgConnectionSecrets({
        naming,
        namespaces: resolved.namespaces,
        dbName,
        username: roleName,
        password: provisioned.credentials.stablePassword,
        endpoint,
        port,
        labels,
        provider,
        dependsOn: grantJob ? [database, provisioned.role, grantJob] : [database, provisioned.role],
      });

      return {
        name: roleName,
        databaseName: dbName,
        clusterName,
        secrets: roleSecrets,
        nativeResource: provisioned.role,
      };
    },
  };
}
