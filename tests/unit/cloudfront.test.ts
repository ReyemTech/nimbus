/** Unit tests for trusted CloudFront distribution provisioning. */
/* eslint-disable @typescript-eslint/no-extraneous-class -- Pulumi resource constructors are test doubles. */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { Buffer } from "node:buffer";
import { runInNewContext } from "node:vm";
import * as aws from "@pulumi/aws";
import type * as PulumiModule from "@pulumi/pulumi";

interface IConstructedResource {
  readonly name: string;
  readonly args: Record<string, unknown>;
  readonly opts?: unknown;
}

const originRequestPolicies: IConstructedResource[] = [];
const responseHeadersPolicies: IConstructedResource[] = [];
const certificates: IConstructedResource[] = [];
const certificateValidations: IConstructedResource[] = [];
const validationRecords: IConstructedResource[] = [];
const cloudFrontFunctions: IConstructedResource[] = [];
const distributions: IConstructedResource[] = [];
const aliases: IConstructedResource[] = [];
const vpcOrigins: Array<IConstructedResource & { resource: unknown }> = [];
const securityGroupRules: Array<IConstructedResource & { resource: unknown }> = [];

const mockPulumi = vi.hoisted(() => {
  const unwrap = (value: unknown): unknown =>
    typeof value === "object" && value !== null && "__mockOutput" in value
      ? (value as unknown as { value: unknown }).value
      : value;
  const output = (value: unknown) => ({
    __mockOutput: true,
    value,
    apply: (fn: (value: unknown) => unknown) => {
      const unwrapped = unwrap(value);
      const applied =
        unwrapped instanceof Promise
          ? unwrapped.then((resolved) => fn(unwrap(resolved)))
          : fn(unwrapped);
      return output(applied instanceof Promise ? applied : unwrap(applied));
    },
  });
  return {
    output,
    secret: (value: unknown) => ({ ...output(unwrap(value)), __mockSecret: true }),
    all: (values: ReadonlyArray<unknown>) => {
      const unwrapped = values.map(unwrap);
      return output(
        unwrapped.some((value) => value instanceof Promise) ? Promise.all(unwrapped) : unwrapped
      );
    },
  };
});

const mockAwsState = vi.hoisted(() => ({
  alb: {
    arn: "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/private/abc",
    dnsName: "internal-traefik-123.us-east-1.elb.amazonaws.com",
    loadBalancerType: "application",
    ipAddressType: "ipv4",
    internal: true,
    region: "us-east-1",
    subnets: ["subnet-a", "subnet-b"],
    securityGroups: ["sg-alb-a", "sg-alb-b"],
    vpcId: "vpc-123",
  },
  subnet: {
    availabilityZoneId: "use1-az1",
    availableIpAddressCount: 20,
    mapPublicIpOnLaunch: false,
    vpcId: "vpc-123",
  },
  routeTable: {
    routes: [{ cidrBlock: "10.0.0.0/16", ipv6CidrBlock: "", gatewayId: "local" }],
  },
  routeTables: {
    explicitIds: ["rtb-explicit"],
    queries: [] as Array<{ filters?: Array<{ name: string; values: string[] }>; vpcId?: string }>,
    lookups: [] as Array<{
      filters?: Array<{ name: string; values: string[] }>;
      region?: string;
      routeTableId?: string;
      vpcId?: string;
    }>,
  },
  internetGateway: { attachments: [{ vpcId: "vpc-123", state: "available" }] },
  managedSecurityGroups: { ids: ["sg-cloudfront-vpc-origin"] },
}));

const mockElbv2State = vi.hoisted(() => ({
  requests: [] as Array<{ region: string; marker?: string; loadBalancerArn: string }>,
  pages: [
    {
      Listeners: [
        { ListenerArn: "listener-http", Port: 80, Protocol: "TCP" },
        { ListenerArn: "listener-https-tcp", Port: 443, Protocol: "TCP" },
      ],
      NextMarker: "next-page",
    },
    { Listeners: [{ ListenerArn: "listener-http-alt", Port: 8080, Protocol: "TCP" }] },
  ] as Array<{
    Listeners?: Array<{ ListenerArn: string; Port: number; Protocol: string }>;
    NextMarker?: string;
  }>,
}));

vi.mock("@aws-sdk/client-elastic-load-balancing-v2", () => ({
  ElasticLoadBalancingV2Client: class {
    private readonly region: string;

    constructor(config: { region: string }) {
      this.region = config.region;
    }

    async send(command: { input: { LoadBalancerArn: string; Marker?: string } }) {
      mockElbv2State.requests.push({
        region: this.region,
        marker: command.input.Marker,
        loadBalancerArn: command.input.LoadBalancerArn,
      });
      return command.input.Marker ? mockElbv2State.pages[1] : mockElbv2State.pages[0];
    }
  },
  DescribeListenersCommand: class {
    constructor(readonly input: { LoadBalancerArn: string; Marker?: string }) {}
  },
}));

vi.mock("@pulumi/pulumi", async (importOriginal) => ({
  ...(await importOriginal<typeof PulumiModule>()),
  ...mockPulumi,
}));

vi.mock("@pulumi/aws", () => ({
  lb: {
    getLoadBalancerOutput: vi.fn(() => mockPulumi.output(mockAwsState.alb)),
  },
  ec2: {
    getSubnetOutput: vi.fn(({ id }: { id: string }) =>
      mockPulumi.output({ ...mockAwsState.subnet, id })
    ),
    getRouteTablesOutput: vi.fn(
      (args: { filters?: Array<{ name: string; values: string[] }>; vpcId?: string }) => {
        mockAwsState.routeTables.queries.push(args);
        return mockPulumi.output({ ids: mockAwsState.routeTables.explicitIds });
      }
    ),
    getRouteTableOutput: vi.fn(
      (args: {
        filters?: Array<{ name: string; values: string[] }>;
        region?: string;
        routeTableId?: string;
        vpcId?: string;
      }) => {
        mockAwsState.routeTables.lookups.push(args);
        return mockPulumi.output(mockAwsState.routeTable);
      }
    ),
    getInternetGatewayOutput: vi.fn(() => mockPulumi.output(mockAwsState.internetGateway)),
    getSecurityGroupsOutput: vi.fn(() => mockPulumi.output(mockAwsState.managedSecurityGroups)),
    SecurityGroupRule: class {
      constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
        securityGroupRules.push({ name, args, opts, resource: this });
      }
    },
  },
  acm: {
    Certificate: class {
      readonly arn = mockPulumi.output("managed-certificate-arn");
      readonly domainValidationOptions: unknown;

      constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
        certificates.push({ name, args, opts });
        this.domainValidationOptions = mockPulumi.output(
          [args.domainName as string, ...(args.subjectAlternativeNames as string[])]
            .reverse()
            .map((domainName) => ({
              domainName,
              resourceRecordName: `_validation.${domainName.replace(/^\*\./, "")}.`,
              resourceRecordType: "CNAME",
              resourceRecordValue: "_token.acm-validations.aws.",
            }))
        );
      }
    },
    CertificateValidation: class {
      readonly certificateArn = mockPulumi.output("validated-certificate-arn");

      constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
        certificateValidations.push({ name, args, opts });
      }
    },
  },
  cloudfront: {
    Function: class {
      readonly arn: string;

      constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
        this.arn = `arn:aws:cloudfront::123456789012:function/${String(args.name)}`;
        cloudFrontFunctions.push({ name, args, opts });
      }
    },
    OriginRequestPolicy: class {
      readonly id: string;

      constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
        this.id = name === "prod-origin-request" ? "origin-request-policy-id" : name + "-id";
        originRequestPolicies.push({ name, args, opts });
      }
    },
    ResponseHeadersPolicy: class {
      readonly id: string;

      constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
        this.id = name + "-id";
        responseHeadersPolicies.push({ name, args, opts });
      }
    },
    Distribution: class {
      readonly domainName = "distribution.cloudfront.net";

      constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
        distributions.push({ name, args, opts });
      }
    },
    VpcOrigin: class {
      readonly id = mockPulumi.output("vo-123");

      constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
        vpcOrigins.push({ name, args, opts, resource: this });
      }
    },
  },
  route53: {
    Record: class {
      readonly fqdn: unknown;

      constructor(name: string, args: Record<string, unknown>, opts?: unknown) {
        this.fqdn = args.name;
        (args.aliases ? aliases : validationRecords).push({ name, args, opts });
      }
    },
  },
}));

import { createAwsCloudFront, getNlbListeners } from "../../src/aws/cloudfront";
import { createCdn } from "../../src/factories/cdn";
import type {
  CloudFrontVpcOriginSecurityGroupIngress,
  ICdnConfig,
  IEdgeVpcNlbOriginConfig,
} from "../../src/cdn";

const typedNlbOrigin: NonNullable<ICdnConfig["vpcOrigin"]> = {
  type: "nlb-vpc",
  nlbArn: "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/net/private/abc",
  originProtocolPolicy: "http-only",
  httpPort: 80,
};
void typedNlbOrigin;

beforeEach(() => {
  vi.clearAllMocks();
  originRequestPolicies.length = 0;
  responseHeadersPolicies.length = 0;
  certificates.length = 0;
  certificateValidations.length = 0;
  validationRecords.length = 0;
  cloudFrontFunctions.length = 0;
  distributions.length = 0;
  aliases.length = 0;
  vpcOrigins.length = 0;
  securityGroupRules.length = 0;
  mockAwsState.alb.loadBalancerType = "application";
  mockAwsState.alb.ipAddressType = "ipv4";
  mockAwsState.alb.internal = true;
  mockAwsState.alb.region = "us-east-1";
  mockAwsState.alb.subnets = ["subnet-a", "subnet-b"];
  mockAwsState.alb.securityGroups = ["sg-alb-a", "sg-alb-b"];
  mockAwsState.subnet.availabilityZoneId = "use1-az1";
  mockAwsState.subnet.availableIpAddressCount = 20;
  mockAwsState.subnet.mapPublicIpOnLaunch = false;
  mockAwsState.routeTable.routes = [
    { cidrBlock: "10.0.0.0/16", ipv6CidrBlock: "", gatewayId: "local" },
  ];
  mockAwsState.routeTables.explicitIds = ["rtb-explicit"];
  mockAwsState.routeTables.queries.length = 0;
  mockAwsState.routeTables.lookups.length = 0;
  mockAwsState.internetGateway.attachments = [{ vpcId: "vpc-123", state: "available" }];
  mockAwsState.managedSecurityGroups.ids = ["sg-cloudfront-vpc-origin"];
  mockElbv2State.requests.length = 0;
  mockElbv2State.pages = [
    {
      Listeners: [
        { ListenerArn: "listener-http", Port: 80, Protocol: "TCP" },
        { ListenerArn: "listener-https-tcp", Port: 443, Protocol: "TCP" },
      ],
      NextMarker: "next-page",
    },
    { Listeners: [{ ListenerArn: "listener-http-alt", Port: 8080, Protocol: "TCP" }] },
  ];
});

describe("createAwsCloudFront", () => {
  const nlbArn = "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/net/private/def";
  const makeNlbConfig = (vpcOrigin: Partial<IEdgeVpcNlbOriginConfig> = {}): ICdnConfig => ({
    cloud: "aws",
    hostedZoneId: "Z0123456789EXAMPLE",
    originSecretHeader: "X-Reyem-Origin-Trial",
    originSecretValue: "origin-secret",
    vpcOrigin: { type: "nlb-vpc", nlbArn, ...vpcOrigin },
    distributions: [
      {
        hostname: "app1.example.com",
        aliases: ["app2.example.com"],
        certificateArn: "arn:aws:acm:us-east-1:123456789012:certificate/example",
      },
    ],
  });

  const publicDistribution = {
    hostname: "www.reyem.tech",
    originDomainName: "origin.reyem.tech",
    certificateArn: "arn:aws:acm:us-east-1:123456789012:certificate/example",
    orderedCacheBehaviors: [
      {
        pathPattern: "/booking-confirmed*",
        cachePolicyId: "4135ea2d-6df8-44a3-9df3-4b5e77f2f582",
        originRequestPolicyId: "0887d865-4f00-4e99-a2c8-5c2e2b8ee5a7",
      },
    ],
  };
  const config = {
    cloud: "aws" as const,
    hostedZoneId: "Z0123456789EXAMPLE",
    webAclArn: "arn:aws:wafv2:us-east-1:123456789012:global/webacl/shared/example",
    originSecretHeader: "X-Reyem-Origin-Trial",
    originSecretValue: "origin-secret",
    distributions: [publicDistribution],
  };

  it.each([
    [false, "658327ea-f89d-4fab-a63d-7e88639e58f6"],
    [true, "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"],
  ])(
    "keeps legacy root resource names and cache defaults (private: %s)",
    (isPrivate, cachePolicyId) => {
      createCdn("prod", {
        ...config,
        vpcOrigin: isPrivate
          ? { type: "alb-vpc", albArn: mockAwsState.alb.arn, albSecurityGroupIds: ["sg-alb-a"] }
          : undefined,
      });

      const resources = [
        ...originRequestPolicies,
        ...distributions,
        ...aliases,
        ...vpcOrigins,
        ...cloudFrontFunctions,
        ...securityGroupRules,
      ];
      expect(resources.map(({ name }) => name)).toEqual([
        "prod-origin-request",
        "prod-www-reyem-tech",
        "prod-www-reyem-tech-a",
        "prod-www-reyem-tech-aaaa",
        ...(isPrivate
          ? ["prod-vpc-origin", "prod-client-host", "prod-cloudfront-origin-0-443"]
          : []),
      ]);
      for (const { opts } of resources) {
        expect(opts ?? {}).not.toHaveProperty("parent");
        expect((opts as { provider?: unknown } | undefined)?.provider).toBeUndefined();
      }
      expect(distributions[0]?.args.defaultCacheBehavior).toMatchObject({ cachePolicyId });
      expect((distributions[0]?.args.origins as Array<{ originId: string }>)[0]?.originId).toBe(
        "prod-www-reyem-tech-origin"
      );
      expect(distributions[0]?.args.defaultCacheBehavior).toMatchObject({
        targetOriginId: "prod-www-reyem-tech-origin",
      });
      expect(distributions[0]?.args.orderedCacheBehaviors).toMatchObject([
        { targetOriginId: "prod-www-reyem-tech-origin" },
      ]);
      if (isPrivate) {
        expect(vpcOrigins[0]?.args.vpcOriginEndpointConfig).toMatchObject({
          name: "prod-vpc-origin",
        });
      }
    }
  );

  it("rejects distinct primary hostnames that collide after resource slug derivation", () => {
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        distributions: [
          { ...publicDistribution, hostname: "a-b.example.com" },
          { ...publicDistribution, hostname: "a.b-example.com" },
        ],
      })
    ).toThrow(/derived resource name collision/);
    expect(distributions).toHaveLength(0);
    expect(originRequestPolicies).toHaveLength(0);
    expect(aliases).toHaveLength(0);
    expect(certificates).toHaveLength(0);
    expect(vpcOrigins).toHaveLength(0);
  });

  it("rejects alias hostnames that collide after resource slug derivation", () => {
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        distributions: [
          { ...publicDistribution, hostname: "one.example.com", aliases: ["a-b.example.com"] },
          { ...publicDistribution, hostname: "two.example.com", aliases: ["a.b-example.com"] },
        ],
      })
    ).toThrow(/derived resource name collision/);
    expect(distributions).toHaveLength(0);
    expect(originRequestPolicies).toHaveLength(0);
    expect(aliases).toHaveLength(0);
  });

  it("applies root logical names, resource protection and providers for a private origin", () => {
    const cloudFront = { ref: "edge" } as unknown as aws.Provider;
    const origin = { ref: "regional" } as unknown as aws.Provider;
    const route53 = { ref: "dns" } as unknown as aws.Provider;
    createCdn("prod", {
      ...config,
      providers: { cloudFront, origin, route53 },
      vpcOrigin: {
        type: "alb-vpc",
        albArn: mockAwsState.alb.arn,
        albSecurityGroupIds: ["sg-alb-a"],
        endpointName: "reyemtech-public-signudoc-vpc-origin",
      },
      vpcOriginProtect: true,
      tags: { Application: "nimbus-edge" },
      resourceNames: {
        vpcOrigin: "adopt-origin",
        originRequestPolicy: "adopt-policy",
        clientHostFunction: "adopt-host-function",
      },
      distributions: [
        {
          ...publicDistribution,
          protect: true,
          originId: "signudoc-cac-1-traefik-origin",
          resourceNames: {
            distribution: "adopt-distribution",
            dnsRecords: { "www.reyem.tech": { a: "adopt-a", aaaa: "adopt-aaaa" } },
          },
        },
      ],
    });

    const expectedResources = [
      [vpcOrigins[0], "adopt-origin", cloudFront],
      [originRequestPolicies[0], "adopt-policy", cloudFront],
      [cloudFrontFunctions[0], "adopt-host-function", cloudFront],
      [distributions[0], "adopt-distribution", cloudFront],
      [securityGroupRules[0], "prod-cloudfront-origin-0-443", origin],
      [aliases[0], "adopt-a", route53],
      [aliases[1], "adopt-aaaa", route53],
    ] as const;
    for (const [resource, name, provider] of expectedResources) {
      expect(resource).toMatchObject({ name, opts: { provider } });
      expect(resource?.opts).not.toHaveProperty("parent");
    }
    expect(vpcOrigins[0]?.opts).toMatchObject({ protect: true });
    expect(vpcOrigins[0]?.args).toMatchObject({
      tags: { Application: "nimbus-edge" },
      vpcOriginEndpointConfig: { name: "reyemtech-public-signudoc-vpc-origin" },
    });
    expect(distributions[0]?.args.origins).toMatchObject([
      { originId: "signudoc-cac-1-traefik-origin" },
    ]);
    expect(distributions[0]?.args.defaultCacheBehavior).toMatchObject({
      targetOriginId: "signudoc-cac-1-traefik-origin",
    });
    expect(distributions[0]?.args.orderedCacheBehaviors).toMatchObject([
      { targetOriginId: "signudoc-cac-1-traefik-origin" },
    ]);
    expect(distributions[0]?.opts).toMatchObject({ protect: true });
    for (const lookup of [
      aws.lb.getLoadBalancerOutput,
      aws.ec2.getSubnetOutput,
      aws.ec2.getRouteTablesOutput,
      aws.ec2.getRouteTableOutput,
      aws.ec2.getInternetGatewayOutput,
      aws.ec2.getSecurityGroupsOutput,
    ]) {
      expect(lookup).toHaveBeenCalled();
      for (const [, opts] of vi.mocked(lookup).mock.calls) {
        expect(opts?.provider).toBe(origin);
      }
    }
  });

  it.each(["", "invalid*endpoint", "name with spaces", "name/with/slash"])(
    "rejects invalid explicit VPC Origin endpoint names %j",
    (endpointName) => {
      expect(() =>
        createAwsCloudFront("prod", {
          ...config,
          vpcOrigin: {
            type: "alb-vpc",
            albArn: mockAwsState.alb.arn,
            albSecurityGroupIds: ["sg-alb-a"],
            endpointName,
          },
        })
      ).toThrow(/vpcOrigin.endpointName/);
      expect(vpcOrigins).toHaveLength(0);
      expect(distributions).toHaveLength(0);
    }
  );

  it("passes a valid explicit VPC Origin endpoint name over 64 characters unchanged", () => {
    const endpointName = "long-endpoint-".repeat(7);
    expect(endpointName.length).toBeGreaterThan(64);
    createAwsCloudFront("prod", {
      ...config,
      vpcOrigin: {
        type: "alb-vpc",
        albArn: mockAwsState.alb.arn,
        albSecurityGroupIds: ["sg-alb-a"],
        endpointName,
      },
    });

    expect(vpcOrigins[0]?.args.vpcOriginEndpointConfig).toMatchObject({ name: endpointName });
  });

  it("keeps legacy truncation for an omitted endpoint name with a long stack name", () => {
    const name = "stack".repeat(18);
    createAwsCloudFront(name, {
      ...config,
      vpcOrigin: {
        type: "alb-vpc",
        albArn: mockAwsState.alb.arn,
        albSecurityGroupIds: ["sg-alb-a"],
      },
    });

    expect(vpcOrigins[0]?.args.vpcOriginEndpointConfig).toMatchObject({
      name: `${name}-vpc-origin`.slice(0, 64),
    });
  });

  it("requires a listener lookup when an NLB has an explicit origin provider", () => {
    const origin = { ref: "regional" } as unknown as aws.Provider;
    mockAwsState.alb.arn = nlbArn;
    mockAwsState.alb.loadBalancerType = "network";
    mockAwsState.alb.securityGroups = ["sg-nlb"];

    expect(() => createCdn("prod", { ...makeNlbConfig(), providers: { origin } })).toThrow(
      /listenerLookup.*providers\.origin/
    );
    expect(vpcOrigins).toHaveLength(0);
    expect(mockElbv2State.requests).toEqual([]);
  });

  it.each([
    {
      name: "TCP on the configured port",
      listeners: [{ port: 8080, protocol: "TCP" }],
    },
    {
      name: "TLS on another port",
      listeners: [
        { port: 8080, protocol: "TCP" },
        { port: 8443, protocol: "TLS" },
      ],
      error: /TLS listener.*8443/,
    },
    {
      name: "no TCP on the configured port",
      listeners: [
        { port: 8080, protocol: "UDP" },
        { port: 80, protocol: "TCP" },
      ],
      error: /must have a TCP listener on HTTP port 8080/,
    },
  ])(
    "validates an explicit-provider NLB with $name using its complete listener list",
    async ({ listeners, error }) => {
      mockAwsState.alb.arn = nlbArn;
      mockAwsState.alb.loadBalancerType = "network";
      mockAwsState.alb.securityGroups = ["sg-nlb"];
      const origin = { ref: "regional" } as unknown as aws.Provider;
      const listenerLookup = vi.fn().mockResolvedValue(listeners);
      createCdn("prod", {
        ...makeNlbConfig({ httpPort: 8080, listenerLookup }),
        providers: { origin },
      });

      const endpoint = vpcOrigins[0]?.args.vpcOriginEndpointConfig as {
        arn: { value: string | Promise<string> };
      };
      expect(listenerLookup).toHaveBeenCalledExactlyOnceWith("us-east-1", nlbArn);
      expect(mockElbv2State.requests).toEqual([]);
      const endpointArn = Promise.resolve(endpoint.arn.value);
      if (error) {
        await expect(endpointArn).rejects.toThrow(error);
      } else {
        await expect(endpointArn).resolves.toBe(nlbArn);
      }
    }
  );

  it("permits a private origin without origin authentication", () => {
    createCdn("prod", {
      ...config,
      originSecretHeader: undefined,
      originSecretValue: undefined,
      vpcOrigin: {
        type: "alb-vpc",
        albArn: mockAwsState.alb.arn,
        albSecurityGroupIds: ["sg-alb-a"],
      },
    });
    expect(distributions[0]?.args.origins).toMatchObject([{ customHeaders: [] }]);
  });

  it("sets the explicit origin auth header with a secret Pulumi input", () => {
    const value = mockPulumi.output("origin-secret") as unknown as PulumiModule.Output<string>;
    createCdn("prod", {
      ...config,
      originSecretHeader: undefined,
      originSecretValue: undefined,
      originAuth: { headerName: "X-Origin-Auth", value },
    });
    expect(distributions[0]?.args.origins).toMatchObject([
      {
        customHeaders: [
          { name: "X-Origin-Auth", value: { value: "origin-secret", __mockSecret: true } },
          { name: "X-Reyem-Client-Host", value: "www.reyem.tech" },
        ],
      },
    ]);
  });

  it.each([
    [{ originSecretHeader: undefined, originSecretValue: undefined }, /originAuth/],
    [{ originSecretValue: undefined }, /supplied together/],
    [{ originAuth: { headerName: "X-Origin-Auth", value: "other-secret" } }, /mutually exclusive/],
  ])("rejects invalid public origin authentication", (overrides, error) => {
    expect(() => createCdn("prod", { ...config, ...overrides })).toThrow(error);
    expect(distributions).toHaveLength(0);
  });

  it.each([
    [undefined, "x-reyem-client-host"],
    ["X-Custom-Host", "x-custom-host"],
  ])(
    "rejects explicit auth that conflicts with the client-host header (%s)",
    (clientHostHeader, headerName) => {
      expect(() =>
        createCdn("prod", {
          ...config,
          clientHostHeader,
          originSecretHeader: undefined,
          originSecretValue: undefined,
          originAuth: { headerName, value: "origin-secret" },
        })
      ).toThrow(/originAuth.headerName.*clientHostHeader/);
      expect(distributions).toHaveLength(0);
    }
  );

  it("preserves legacy auth when the headers share a name", () => {
    expect(() =>
      createCdn("prod", { ...config, clientHostHeader: config.originSecretHeader })
    ).not.toThrow();
  });

  it("requires either a public domain origin or shared VPC origin", () => {
    const privateOriginConfig = {
      cloud: "aws" as const,
      hostedZoneId: "Z0123456789EXAMPLE",
      originSecretHeader: "X-Reyem-Origin-Trial",
      originSecretValue: "origin-secret",
      vpcOrigin: {
        type: "alb-vpc",
        albArn: "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/private/abc",
      },
      distributions: [
        {
          hostname: "app1.example.com",
          aliases: ["app2.example.com"],
          certificateArn: "arn:aws:acm:us-east-1:123456789012:certificate/example",
        },
      ],
    } satisfies ICdnConfig;

    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        distributions: [
          {
            hostname: "www.reyem.tech",
            certificateArn: "arn:aws:acm:us-east-1:123456789012:certificate/example",
          },
        ],
      })
    ).toThrow(/originDomainName|vpcOrigin/);

    expect(privateOriginConfig.vpcOrigin.type).toBe("alb-vpc");
  });

  it("creates one private ALB VPC Origin and ingress from its managed security group", () => {
    const privateOriginConfig = {
      ...config,
      vpcOrigin: {
        type: "alb-vpc" as const,
        albArn: "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/private/abc",
        originProtocolPolicy: "http-only" as const,
        albSecurityGroupIds: ["sg-alb-a", "sg-alb-b"],
      },
      distributions: [
        {
          hostname: "app1.example.com",
          aliases: ["app2.example.com"],
          certificateArn: "arn:aws:acm:us-east-1:123456789012:certificate/example",
        },
      ],
    };

    createAwsCloudFront("prod", privateOriginConfig);

    expect(vpcOrigins).toHaveLength(1);
    expect(vpcOrigins[0]?.args.vpcOriginEndpointConfig).toMatchObject({
      arn: expect.objectContaining({ value: mockAwsState.alb.arn }),
      httpPort: 80,
      httpsPort: 443,
      originProtocolPolicy: "http-only",
      originSslProtocols: { items: ["TLSv1.2"], quantity: 1 },
    });
    expect(securityGroupRules).toHaveLength(2);
    expect(securityGroupRules[0]?.args).toMatchObject({
      type: "ingress",
      protocol: "tcp",
      fromPort: 80,
      toPort: 80,
      securityGroupId: "sg-alb-a",
      sourceSecurityGroupId: expect.objectContaining({ value: "sg-cloudfront-vpc-origin" }),
    });
  });

  it.each([{}, { securityGroupIngress: { mode: "managed" } }] as const)(
    "creates the same managed ALB ingress rule with configuration %j",
    (ingressConfig) => {
      const origin = { ref: "regional" } as unknown as aws.Provider;

      createAwsCloudFront("prod", {
        ...config,
        providers: { origin },
        vpcOrigin: {
          type: "alb-vpc",
          albArn: mockAwsState.alb.arn,
          albSecurityGroupIds: ["sg-alb-a"],
          ...ingressConfig,
        },
      });

      expect(aws.ec2.getSecurityGroupsOutput).toHaveBeenCalledTimes(1);
      expect(securityGroupRules).toHaveLength(1);
      expect(securityGroupRules[0]).toMatchObject({
        name: "prod-cloudfront-origin-0-443",
        args: {
          type: "ingress",
          protocol: "tcp",
          fromPort: 443,
          toPort: 443,
          securityGroupId: "sg-alb-a",
          sourceSecurityGroupId: { value: "sg-cloudfront-vpc-origin" },
          description: "Allow CloudFront VPC Origin traffic to the private ALB",
        },
        opts: { provider: origin, dependsOn: [vpcOrigins[0]?.resource] },
      });
      const { dependsOn } = distributions[0]?.opts as { dependsOn: PulumiModule.Resource[] };
      expect(dependsOn).toHaveLength(2);
      expect(dependsOn[0]).toBe(vpcOrigins[0]?.resource);
      expect(dependsOn[1]).toBe(securityGroupRules[0]?.resource);
    }
  );

  it.each([{ mode: "externl" }, {}, null])(
    "rejects an invalid ingress ownership config before registering resources (%j)",
    (ingressConfig) => {
      expect(() =>
        createAwsCloudFront("prod", {
          ...config,
          vpcOrigin: {
            type: "alb-vpc",
            albArn: mockAwsState.alb.arn,
            albSecurityGroupIds: ["sg-alb-a"],
            securityGroupIngress: ingressConfig as CloudFrontVpcOriginSecurityGroupIngress,
          },
        })
      ).toThrow(/securityGroupIngress\.mode must be "managed" or "external"/);

      expect(aws.lb.getLoadBalancerOutput).not.toHaveBeenCalled();
      expect(vpcOrigins).toHaveLength(0);
      expect(securityGroupRules).toHaveLength(0);
      expect(distributions).toHaveLength(0);
    }
  );

  it("uses caller-owned ALB ingress rules as dependencies for every distribution", () => {
    const albSecurityGroupIds = ["sg-alb-a", "sg-alb-b"];
    const dependencies = albSecurityGroupIds.flatMap((securityGroupId) =>
      [80, 443].map(
        (port) =>
          new aws.ec2.SecurityGroupRule(`ingress-${securityGroupId}-${port}`, {
            type: "ingress",
            protocol: "tcp",
            fromPort: port,
            toPort: port,
            securityGroupId,
            sourceSecurityGroupId: "sg-cloudfront-vpc-origin",
          })
      )
    );

    createAwsCloudFront("prod", {
      ...config,
      resourceNames: { vpcOrigin: "adopt-origin" },
      vpcOrigin: {
        type: "alb-vpc",
        albArn: mockAwsState.alb.arn,
        albSecurityGroupIds,
        originProtocolPolicy: "match-viewer",
        endpointName: "adopt-endpoint",
        securityGroupIngress: { mode: "external", dependencies },
      },
      distributions: [
        {
          ...publicDistribution,
          originId: "adopt-origin-id",
          resourceNames: { distribution: "adopt-distribution" },
        },
        {
          ...publicDistribution,
          hostname: "app.example.com",
          resourceNames: { distribution: "adopt-app-distribution" },
        },
      ],
    });

    expect(aws.ec2.getSecurityGroupsOutput).not.toHaveBeenCalled();
    expect(securityGroupRules).toHaveLength(dependencies.length);
    expect(vpcOrigins).toHaveLength(1);
    expect(vpcOrigins[0]).toMatchObject({
      name: "adopt-origin",
      args: { vpcOriginEndpointConfig: { name: "adopt-endpoint" } },
    });
    expect(distributions.map(({ name }) => name)).toEqual([
      "adopt-distribution",
      "adopt-app-distribution",
    ]);
    expect(distributions[0]?.args.origins).toMatchObject([{ originId: "adopt-origin-id" }]);
    for (const distribution of distributions) {
      const { dependsOn } = distribution.opts as { dependsOn: PulumiModule.Resource[] };
      expect(dependsOn).toHaveLength(1 + dependencies.length);
      expect(dependsOn[0]).toBe(vpcOrigins[0]?.resource);
      dependencies.forEach((dependency, index) => {
        expect(dependsOn[index + 1]).toBe(dependency);
      });
    }
  });

  it("supports an NLB with pre-provisioned external ingress and no dependency resources", async () => {
    mockAwsState.alb.arn = nlbArn;
    mockAwsState.alb.loadBalancerType = "network";
    mockAwsState.alb.securityGroups = ["sg-nlb"];

    createAwsCloudFront("prod", makeNlbConfig({ securityGroupIngress: { mode: "external" } }));

    expect(aws.ec2.getSecurityGroupsOutput).not.toHaveBeenCalled();
    expect(securityGroupRules).toHaveLength(0);
    expect(vpcOrigins).toHaveLength(1);
    expect(vpcOrigins[0]).toMatchObject({
      name: "prod-vpc-origin",
      args: { vpcOriginEndpointConfig: { name: "prod-vpc-origin" } },
    });
    const endpoint = vpcOrigins[0]?.args.vpcOriginEndpointConfig as {
      arn: { value: Promise<unknown> };
    };
    await expect(endpoint.arn.value).resolves.toBe(nlbArn);
    expect(distributions[0]?.name).toBe("prod-app1-example-com");
    const { dependsOn } = distributions[0]?.opts as { dependsOn: PulumiModule.Resource[] };
    expect(dependsOn).toHaveLength(1);
    expect(dependsOn[0]).toBe(vpcOrigins[0]?.resource);
  });

  it.each([
    [
      "wrong load balancer type",
      () => (mockAwsState.alb.loadBalancerType = "network"),
      /Application Load Balancer/,
    ],
    [
      "public subnet",
      () =>
        (mockAwsState.routeTable.routes = [
          { cidrBlock: "0.0.0.0/0", ipv6CidrBlock: "", gatewayId: "igw-123" },
        ]),
      /must be private/,
    ],
    [
      "unattached security group",
      () => (mockAwsState.alb.securityGroups = ["sg-alb-b"]),
      /not attached to the ALB/,
    ],
  ])("rejects an ineligible external ALB origin (%s)", (_caseName, configure, message) => {
    configure();

    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        vpcOrigin: {
          type: "alb-vpc",
          albArn: mockAwsState.alb.arn,
          albSecurityGroupIds: ["sg-alb-a"],
          securityGroupIngress: { mode: "external" },
        },
      })
    ).toThrow(message);
  });

  it("rejects an empty security group ID in an external ALB origin", () => {
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        vpcOrigin: {
          type: "alb-vpc",
          albArn: mockAwsState.alb.arn,
          albSecurityGroupIds: ["", "sg-unattached"],
          securityGroupIngress: { mode: "external" },
        },
      })
    ).toThrow(/security group "" is not attached to the ALB/);

    expect(distributions).toHaveLength(0);
  });

  it.each([undefined, "managed"] as const)(
    "creates one private HTTP NLB VPC Origin and routes aliases through Traefik (ingress mode: %s)",
    async (ingressMode) => {
      mockAwsState.alb.arn = nlbArn;
      mockAwsState.alb.loadBalancerType = "network";
      mockAwsState.alb.internal = true;
      mockAwsState.alb.ipAddressType = "ipv4";
      mockAwsState.alb.securityGroups = ["sg-nlb"];

      createAwsCloudFront(
        "prod",
        makeNlbConfig({
          originProtocolPolicy: "http-only",
          httpPort: 80,
          ...(ingressMode ? { securityGroupIngress: { mode: ingressMode } } : {}),
        })
      );

      expect(vpcOrigins).toHaveLength(1);
      expect(vpcOrigins[0]?.args.vpcOriginEndpointConfig).toMatchObject({
        httpPort: 80,
        originProtocolPolicy: "http-only",
      });
      const endpoint = vpcOrigins[0]?.args.vpcOriginEndpointConfig as {
        arn: { value: unknown };
      };
      await expect(Promise.resolve(endpoint.arn.value)).resolves.toBe(nlbArn);
      expect(securityGroupRules).toHaveLength(1);
      expect(securityGroupRules[0]?.args).toMatchObject({
        type: "ingress",
        protocol: "tcp",
        fromPort: 80,
        toPort: 80,
        securityGroupId: expect.objectContaining({ value: "sg-nlb" }),
        sourceSecurityGroupId: expect.objectContaining({ value: "sg-cloudfront-vpc-origin" }),
      });
      expect(originRequestPolicies[0]?.args.headersConfig).toEqual({ headerBehavior: "allViewer" });
      expect(distributions[0]?.args.aliases).toEqual(["app1.example.com", "app2.example.com"]);
      const origins = distributions[0]?.args.origins as Array<Record<string, unknown>>;
      expect(origins[0]).toMatchObject({
        domainName: expect.objectContaining({ value: mockAwsState.alb.dnsName }),
        vpcOriginConfig: { vpcOriginId: expect.objectContaining({ value: "vo-123" }) },
      });
      expect(securityGroupRules[0]?.name).toBe("prod-cloudfront-origin-0-80");
    }
  );

  it("derives the private client-host header from viewer Host for every cache behavior", () => {
    mockAwsState.alb.loadBalancerType = "network";
    const config = makeNlbConfig({ nlbSecurityGroupIds: ["sg-alb-a"] });
    const firstDistribution = config.distributions[0];
    if (!firstDistribution) {
      throw new Error("Expected NLB fixture distribution");
    }
    createAwsCloudFront("prod", {
      ...config,
      distributions: [
        {
          ...firstDistribution,
          orderedCacheBehaviors: [{ pathPattern: "/api/*" }],
        },
      ],
    });

    expect(cloudFrontFunctions).toHaveLength(1);
    expect(cloudFrontFunctions[0]?.args).toMatchObject({
      code: expect.stringContaining(
        'request.headers["x-reyem-client-host"] = { value: request.headers.host.value }'
      ),
      runtime: "cloudfront-js-2.0",
      publish: true,
    });
    const distribution = distributions[0]?.args as {
      defaultCacheBehavior: { functionAssociations: Array<{ eventType: string }> };
      orderedCacheBehaviors: Array<{ functionAssociations: Array<{ eventType: string }> }>;
    };
    expect(distribution.defaultCacheBehavior.functionAssociations).toEqual([
      {
        eventType: "viewer-request",
        functionArn: "arn:aws:cloudfront::123456789012:function/prod-client-host",
      },
    ]);
    expect(distribution.orderedCacheBehaviors[0]?.functionAssociations).toHaveLength(1);
  });

  it("uses the configured NLB HTTP port for the CloudFront ingress rule", () => {
    mockAwsState.alb.arn = nlbArn;
    mockAwsState.alb.loadBalancerType = "network";
    mockAwsState.alb.securityGroups = ["sg-nlb"];

    createAwsCloudFront("prod", makeNlbConfig({ httpPort: 8080 }));

    expect(vpcOrigins[0]?.args.vpcOriginEndpointConfig).toMatchObject({
      httpPort: 8080,
      originProtocolPolicy: "http-only",
    });
    expect(securityGroupRules[0]?.args).toMatchObject({ fromPort: 8080, toPort: 8080 });
  });

  it.each([
    ["internet-facing", () => (mockAwsState.alb.internal = false), /must be internal/],
    ["non-NLB", () => (mockAwsState.alb.loadBalancerType = "application"), /Network Load Balancer/],
    ["dual-stack", () => (mockAwsState.alb.ipAddressType = "dualstack"), /IPv4/],
    [
      "no security group",
      () => (mockAwsState.alb.securityGroups = []),
      /at least one security group/,
    ],
    ["unsupported region", () => (mockAwsState.alb.region = "moon-1"), /not supported/],
    [
      "unavailable AZ",
      () => (mockAwsState.subnet.availabilityZoneId = "use1-az3"),
      /unavailable CloudFront VPC Origin AZ/,
    ],
    ["no free IPv4", () => (mockAwsState.subnet.availableIpAddressCount = 0), /available IPv4/],
    [
      "missing VPC internet gateway",
      () => (mockAwsState.internetGateway.attachments = []),
      /internet gateway/,
    ],
    [
      "public subnet",
      () =>
        (mockAwsState.routeTable.routes = [
          { cidrBlock: "0.0.0.0/0", ipv6CidrBlock: "", gatewayId: "igw-123" },
        ]),
      /must be private/,
    ],
  ])("rejects an ineligible NLB origin (%s)", (_caseName, configure, message) => {
    mockAwsState.alb.arn = nlbArn;
    mockAwsState.alb.loadBalancerType = "network";
    mockAwsState.alb.internal = true;
    mockAwsState.alb.ipAddressType = "ipv4";
    mockAwsState.alb.securityGroups = ["sg-nlb"];
    (configure as () => void)();

    expect(() => createAwsCloudFront("prod", makeNlbConfig())).toThrow(message as RegExp);
  });

  it("requires a selected attached NLB security group when several are attached", () => {
    mockAwsState.alb.arn = nlbArn;
    mockAwsState.alb.loadBalancerType = "network";
    mockAwsState.alb.securityGroups = ["sg-nlb-a", "sg-nlb-b"];

    expect(() => createAwsCloudFront("prod", makeNlbConfig())).toThrow(
      /provide nlbSecurityGroupIds/
    );
    expect(() =>
      createAwsCloudFront("prod", makeNlbConfig({ nlbSecurityGroupIds: ["sg-unattached"] }))
    ).toThrow(/not attached to the NLB/);

    expect(() =>
      createAwsCloudFront(
        "prod",
        makeNlbConfig({
          nlbSecurityGroupIds: ["", "sg-unattached"],
          securityGroupIngress: { mode: "external" },
        })
      )
    ).toThrow(/security group "" is not attached to the NLB/);

    createAwsCloudFront("prod", makeNlbConfig({ nlbSecurityGroupIds: ["sg-nlb-b"] }));
    expect(securityGroupRules.at(-1)?.args.securityGroupId).toBe("sg-nlb-b");
  });

  it("rejects NLB configurations that request origin HTTPS", () => {
    expect(() =>
      createAwsCloudFront(
        "prod",
        makeNlbConfig({ originProtocolPolicy: "https-only" as "http-only" })
      )
    ).toThrow(/must use http-only/);
  });

  it("rejects an NLB with a TLS listener on any port", async () => {
    mockAwsState.alb.arn = nlbArn;
    mockAwsState.alb.loadBalancerType = "network";
    mockAwsState.alb.securityGroups = ["sg-nlb"];
    mockElbv2State.pages[1] = {
      Listeners: [{ ListenerArn: "listener-tls", Port: 8443, Protocol: "TLS" }],
    };

    createAwsCloudFront("prod", makeNlbConfig());

    const endpoint = vpcOrigins[0]?.args.vpcOriginEndpointConfig as {
      arn: { value: Promise<unknown> };
    };
    await expect(endpoint.arn.value).rejects.toThrow(/TLS listener.*8443/);
  });

  it.each([undefined, "external"] as const)(
    "requires an NLB TCP listener on the configured HTTP port (ingress mode: %s)",
    async (ingressMode) => {
      mockAwsState.alb.arn = nlbArn;
      mockAwsState.alb.loadBalancerType = "network";
      mockAwsState.alb.securityGroups = ["sg-nlb"];
      mockElbv2State.pages = [
        {
          Listeners: [{ ListenerArn: "listener-tcp-443", Port: 443, Protocol: "TCP" }],
          NextMarker: "next-page",
        },
        { Listeners: [{ ListenerArn: "listener-tcp-8080", Port: 8080, Protocol: "TCP" }] },
      ];

      createAwsCloudFront(
        "prod",
        makeNlbConfig({
          httpPort: 80,
          ...(ingressMode ? { securityGroupIngress: { mode: ingressMode } } : {}),
        })
      );

      const endpoint = vpcOrigins[0]?.args.vpcOriginEndpointConfig as {
        arn: { value: Promise<unknown> };
      };
      await expect(endpoint.arn.value).rejects.toThrow(/TCP listener on HTTP port 80/);
    }
  );

  it("uses the shared private origin for aliases and disables caching by default", () => {
    const cdn = createAwsCloudFront("prod", {
      ...config,
      vpcOrigin: {
        type: "alb-vpc",
        albArn: mockAwsState.alb.arn,
        originProtocolPolicy: "http-only",
        albSecurityGroupIds: ["sg-alb-a"],
      },
      distributions: [
        {
          hostname: "app1.example.com",
          aliases: ["app2.example.com"],
          certificateArn: "arn:aws:acm:us-east-1:123456789012:certificate/example",
        },
      ],
    });

    expect(distributions[0]?.args).toMatchObject({
      aliases: ["app1.example.com", "app2.example.com"],
      origins: [
        {
          domainName: expect.objectContaining({ value: mockAwsState.alb.dnsName }),
          vpcOriginConfig: { vpcOriginId: expect.objectContaining({ value: "vo-123" }) },
          customHeaders: [{ name: "X-Reyem-Origin-Trial", value: "origin-secret" }],
        },
      ],
      defaultCacheBehavior: {
        cachePolicyId: "4135ea2d-6df8-44a3-9df3-4b5a84be39ad",
      },
    });
    expect(originRequestPolicies[0]?.args.headersConfig).toEqual({
      headerBehavior: "allViewer",
    });
    expect(distributions[0]?.opts).toMatchObject({ dependsOn: [{}, {}] });
    expect(aliases.filter(({ args }) => args.type === "A").map(({ args }) => args.name)).toEqual([
      "app1.example.com",
      "app2.example.com",
    ]);
    expect(Object.keys(cdn.distributions).sort()).toEqual(["app1.example.com", "app2.example.com"]);
  });

  it("uses the VPC main route table for subnets without explicit route-table associations", () => {
    mockAwsState.alb.loadBalancerType = "network";
    mockAwsState.routeTables.explicitIds = [];

    expect(() =>
      createAwsCloudFront("prod", makeNlbConfig({ nlbSecurityGroupIds: ["sg-alb-a"] }))
    ).not.toThrow();
    expect(mockAwsState.routeTables.queries).toContainEqual({
      filters: [{ name: "association.subnet-id", values: ["subnet-a"] }],
      vpcId: "vpc-123",
      region: "us-east-1",
    });
    expect(mockAwsState.routeTables.lookups).toContainEqual({
      filters: [{ name: "association.main", values: ["true"] }],
      vpcId: "vpc-123",
      region: "us-east-1",
    });
  });

  it("allows policy and method overrides on default and path behaviors", () => {
    createAwsCloudFront("prod", {
      ...config,
      distributions: [
        {
          ...publicDistribution,
          cachePolicyId: "default-cache",
          originRequestPolicyId: "default-origin-request",
          allowedMethods: ["GET", "HEAD", "OPTIONS", "POST"],
          cachedMethods: ["GET", "HEAD"],
          viewerProtocolPolicy: "https-only",
          orderedCacheBehaviors: [
            {
              pathPattern: "/api/*",
              cachePolicyId: "api-cache-disabled",
              originRequestPolicyId: "api-origin-request",
              allowedMethods: ["GET", "HEAD", "POST"],
              cachedMethods: ["GET", "HEAD"],
              viewerProtocolPolicy: "https-only",
            },
          ],
        },
      ],
    });

    expect(distributions[0]?.args.defaultCacheBehavior).toMatchObject({
      cachePolicyId: "default-cache",
      originRequestPolicyId: "default-origin-request",
      allowedMethods: ["GET", "HEAD", "OPTIONS", "POST"],
      cachedMethods: ["GET", "HEAD"],
      viewerProtocolPolicy: "https-only",
    });
    expect(distributions[0]?.args.orderedCacheBehaviors).toMatchObject([
      {
        cachePolicyId: "api-cache-disabled",
        originRequestPolicyId: "api-origin-request",
        allowedMethods: ["GET", "HEAD", "POST"],
        cachedMethods: ["GET", "HEAD"],
        viewerProtocolPolicy: "https-only",
      },
    ]);
  });

  it("preserves explicit distribution settings and ordered behavior compression", () => {
    createAwsCloudFront("prod", {
      ...config,
      tags: { Name: "global-edge", Environment: "production" },
      distributions: [
        {
          ...publicDistribution,
          comment: "reyemtech production edge for www.reyem.tech",
          compress: true,
          tags: { Name: "reyemtech-cloudfront-distribution", Owner: "platform" },
          orderedCacheBehaviors: [
            { pathPattern: "/api/*", compress: false },
            { pathPattern: "/static/*", compress: true },
          ],
        },
      ],
    });

    expect(distributions[0]?.args).toMatchObject({
      comment: "reyemtech production edge for www.reyem.tech",
      tags: {
        Name: "reyemtech-cloudfront-distribution",
        Environment: "production",
        Owner: "platform",
      },
      defaultCacheBehavior: { compress: true },
      orderedCacheBehaviors: [{ compress: false }, { compress: true }],
    });
  });

  it("omits unset adoption settings and keeps the generated distribution Name tag", () => {
    createAwsCloudFront("prod", config);

    expect(distributions[0]?.args).not.toHaveProperty("comment");
    expect(distributions[0]?.args.defaultCacheBehavior).not.toHaveProperty("compress");
    expect(distributions[0]?.args).not.toHaveProperty("orderedCacheBehaviors.0.compress");
    expect(distributions[0]?.args.tags).toEqual({ Name: "prod-www-reyem-tech" });
  });

  it("inherits distribution policies and creates behavior-specific response policies", () => {
    const responsePolicy = {
      corsConfig: { accessControlAllowCredentials: false, accessControlMaxAgeSec: 0 },
    } as unknown as aws.cloudfront.ResponseHeadersPolicyArgs;
    createAwsCloudFront("prod", {
      ...config,
      distributions: [
        {
          ...publicDistribution,
          responseHeadersPolicy: responsePolicy,
          orderedCacheBehaviors: [
            {
              pathPattern: "/api/*",
              responseHeadersPolicy: responsePolicy,
              originRequestPolicy: typedOriginRequestPolicy,
              cachePolicyId: "api-cache-disabled",
              allowedMethods: ["GET", "HEAD", "POST"],
              cachedMethods: ["GET", "HEAD"],
            },
          ],
        },
      ],
    });
    expect(originRequestPolicies.map(({ name }) => name)).toContain(
      "prod-www-reyem-tech-1-origin-request"
    );
    expect(responseHeadersPolicies.map(({ name }) => name)).toEqual([
      "prod-www-reyem-tech-response-headers",
      "prod-www-reyem-tech-1-response-headers",
    ]);
    expect(distributions[0]?.args.orderedCacheBehaviors).toMatchObject([
      {
        cachePolicyId: "api-cache-disabled",
        originRequestPolicyId: "prod-www-reyem-tech-1-origin-request-id",
        responseHeadersPolicyId: "prod-www-reyem-tech-1-response-headers-id",
      },
    ]);
  });

  it("rejects mutually exclusive typed policy and ID options on ordered behaviors", () => {
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        distributions: [
          {
            ...publicDistribution,
            orderedCacheBehaviors: [
              {
                pathPattern: "/api/*",
                originRequestPolicy: typedOriginRequestPolicy,
                originRequestPolicyId: "external-origin",
              },
            ],
          },
        ],
      })
    ).toThrow(/mutually exclusive/);
  });

  it("creates no viewer IP function unless configured", () => {
    createAwsCloudFront("prod", config);
    expect(cloudFrontFunctions).toHaveLength(0);
  });

  it("creates a stable custom viewer-request function for the default and ordered behaviors", () => {
    const code = `if (request.headers.host.value === "www.hivepipe.ai") {
  return {
    statusCode: 301,
    statusDescription: "Moved Permanently",
    headers: { location: { value: "https://hivepipe.ai" + request.uri } },
  };
}`;
    createAwsCloudFront("prod", {
      ...config,
      distributions: [
        {
          ...publicDistribution,
          viewerRequestFunction: {
            code,
            comment: "Redirect to canonical hostname",
            name: "existing-edge-function",
          },
          resourceNames: { viewerRequestFunction: "adopt-viewer-request" },
          orderedCacheBehaviors: [{ pathPattern: "/api/*" }],
        },
      ],
    });

    expect(cloudFrontFunctions).toHaveLength(1);
    expect(cloudFrontFunctions[0]?.name).toBe("adopt-viewer-request");
    expect(cloudFrontFunctions[0]?.args).toMatchObject({
      name: "existing-edge-function",
      comment: "Redirect to canonical hostname",
      runtime: "cloudfront-js-2.0",
      publish: true,
    });
    const functionCode = cloudFrontFunctions[0]?.args.code as string;
    const customLogicIndex = functionCode.indexOf(
      'request.headers.host.value === "www.hivepipe.ai"'
    );
    expect(customLogicIndex).toBeGreaterThanOrEqual(0);
    expect(customLogicIndex).toBeLessThan(
      functionCode.indexOf("if (customResponse && customResponse.statusCode !== undefined)")
    );
    expect(functionCode).toContain('statusDescription: "Moved Permanently"');
    const defaultAssociations = (
      distributions[0]?.args.defaultCacheBehavior as { functionAssociations: unknown[] }
    ).functionAssociations;
    const orderedAssociations = (
      distributions[0]?.args.orderedCacheBehaviors as Array<{ functionAssociations: unknown[] }>
    )[0]?.functionAssociations;
    expect(defaultAssociations).toEqual([
      {
        eventType: "viewer-request",
        functionArn: "arn:aws:cloudfront::123456789012:function/existing-edge-function",
      },
    ]);
    expect(orderedAssociations).toEqual(defaultAssociations);
  });

  it("preserves percent escapes and repeated values in a viewer-request redirect", () => {
    const code = `if (request.headers.host.value === "www.hivepipe.ai") {
  var queryParts = [];
  Object.keys(request.querystring).forEach(function (name) {
    var query = request.querystring[name];
    var values = query.multiValue || [query];
    values.forEach(function (value) {
      queryParts.push(name + "=" + value.value);
    });
  });
  var location = "https://hivepipe.ai" + request.uri;
  if (queryParts.length > 0) location += "?" + queryParts.join("&");
  return {
    statusCode: 301,
    statusDescription: "Moved Permanently",
    headers: { location: { value: location } },
  };
}`;
    createAwsCloudFront("prod", {
      ...config,
      distributions: [{ ...publicDistribution, viewerRequestFunction: { code } }],
    });
    const functionCode = cloudFrontFunctions[0]?.args.code as string;
    const handler = runInNewContext(`${functionCode}\nhandler`) as (event: unknown) => {
      statusCode: number;
      headers: { location: { value: string } };
    };

    const response = handler({
      request: {
        headers: { host: { value: "www.hivepipe.ai" } },
        uri: "/search",
        querystring: {
          q: {
            value: "a%20b",
            multiValue: [{ value: "a%20b" }, { value: "c%2Bd" }],
          },
          flag: { value: "" },
        },
      },
    });

    expect(response.statusCode).toBe(301);
    expect(response.headers.location.value).toBe(
      "https://hivepipe.ai/search?q=a%20b&q=c%2Bd&flag="
    );
  });

  it("composes custom code with private-origin client host and viewer-IP headers", () => {
    const code = 'var value = `first\nsecond`;\nrequest.uri = request.uri + "-rewritten";';
    createAwsCloudFront("prod", {
      ...config,
      vpcOrigin: {
        type: "alb-vpc",
        albArn: mockAwsState.alb.arn,
        albSecurityGroupIds: ["sg-alb-a"],
      },
      distributions: [
        {
          ...publicDistribution,
          viewerRequestFunction: { code },
          viewerIpHeader: "X-Reyem-Viewer-IP",
          orderedCacheBehaviors: [{ pathPattern: "/api/*" }],
        },
      ],
    });

    expect(cloudFrontFunctions).toHaveLength(1);
    const functionCode = cloudFrontFunctions[0]?.args.code as string;
    expect(functionCode).toContain(code);
    expect(functionCode).toContain('request.uri = request.uri + "-rewritten";');
    expect(functionCode).toContain(
      'request.headers["x-reyem-client-host"] = { value: request.headers.host.value };'
    );
    expect(functionCode).toContain(
      'request.headers["x-reyem-viewer-ip"] = { value: event.viewer.ip };'
    );
    expect(functionCode.indexOf("customResponse && customResponse.statusCode")).toBeLessThan(
      functionCode.indexOf('request.headers["x-reyem-client-host"]')
    );
    expect(functionCode.indexOf('request.headers["x-reyem-client-host"]')).toBeLessThan(
      functionCode.indexOf('request.headers["x-reyem-viewer-ip"]')
    );
    expect(
      (
        distributions[0]?.args.orderedCacheBehaviors as Array<{ functionAssociations: unknown[] }>
      )[0]?.functionAssociations
    ).toEqual(
      (distributions[0]?.args.defaultCacheBehavior as { functionAssociations: unknown[] })
        .functionAssociations
    );
  });

  it("rejects an empty custom viewer-request function body", () => {
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        distributions: [{ ...publicDistribution, viewerRequestFunction: { code: "  \n  " } }],
      })
    ).toThrow(/viewerRequestFunction.code must not be empty/);
  });

  it("rejects duplicate explicit CloudFront Function physical names before creating resources", () => {
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        distributions: [
          {
            ...publicDistribution,
            viewerRequestFunction: { code: "return;", name: "shared-edge-name" },
          },
          {
            ...publicDistribution,
            hostname: "api.reyem.tech",
            viewerRequestFunction: { code: "return;", name: "shared-edge-name" },
          },
        ],
      })
    ).toThrow(
      /physical name "shared-edge-name" is shared by .*distribution "www\.reyem\.tech".*distribution "api\.reyem\.tech"/
    );
    expect(cloudFrontFunctions).toHaveLength(0);
    expect(distributions).toHaveLength(0);
  });

  it("rejects a custom physical name colliding with another distribution's generated function", () => {
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        distributions: [
          { ...publicDistribution, viewerIpHeader: "X-Reyem-Viewer-IP" },
          {
            ...publicDistribution,
            hostname: "api.reyem.tech",
            viewerRequestFunction: {
              code: "return;",
              name: "prod-www-reyem-tech-viewer-ip",
            },
          },
        ],
      })
    ).toThrow(
      /physical name "prod-www-reyem-tech-viewer-ip" is shared by .*distribution "www\.reyem\.tech".*distribution "api\.reyem\.tech"/
    );
    expect(cloudFrontFunctions).toHaveLength(0);
  });

  it("rejects a custom physical name colliding with the shared private client-host function", () => {
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        vpcOrigin: {
          type: "alb-vpc",
          albArn: mockAwsState.alb.arn,
          albSecurityGroupIds: ["sg-alb-a"],
        },
        distributions: [
          publicDistribution,
          {
            ...publicDistribution,
            hostname: "api.reyem.tech",
            viewerRequestFunction: { code: "return;", name: "prod-client-host" },
          },
        ],
      })
    ).toThrow(
      /physical name "prod-client-host" is shared by the shared private client-host function and the viewer-request function for distribution "api\.reyem\.tech"/
    );
    expect(cloudFrontFunctions).toHaveLength(0);
    expect(vpcOrigins).toHaveLength(0);
  });

  it("accepts composed viewer-request code exactly at CloudFront's 10 KB limit", () => {
    const baseCode = "return;";
    createAwsCloudFront("prod", {
      ...config,
      distributions: [{ ...publicDistribution, viewerRequestFunction: { code: baseCode } }],
    });
    const baseComposedCode = cloudFrontFunctions[0]?.args.code as string;
    const wrapperBytes =
      Buffer.byteLength(baseComposedCode, "utf8") - Buffer.byteLength(baseCode, "utf8");
    const exactSizeBody = `/*${"x".repeat(10 * 1024 - wrapperBytes - 4)}*/`;

    createAwsCloudFront("prod", {
      ...config,
      distributions: [{ ...publicDistribution, viewerRequestFunction: { code: exactSizeBody } }],
    });

    expect(Buffer.byteLength(cloudFrontFunctions[1]?.args.code as string, "utf8")).toBe(10 * 1024);
  });

  it("rejects composed viewer-request code over 10 KB including generated headers", () => {
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        vpcOrigin: {
          type: "alb-vpc",
          albArn: mockAwsState.alb.arn,
          albSecurityGroupIds: ["sg-alb-a"],
        },
        distributions: [
          {
            ...publicDistribution,
            viewerIpHeader: "X-Reyem-Viewer-IP",
            viewerRequestFunction: { code: "x".repeat(10 * 1024 - 100) },
          },
        ],
      })
    ).toThrow(
      /composed viewer-request function is .* bytes; CloudFront allows at most 10240 bytes/
    );
  });

  it("injects viewer IP from CloudFront and forwards it without changing X-Forwarded-For", () => {
    createAwsCloudFront("prod", {
      ...config,
      distributions: [
        {
          ...publicDistribution,
          viewerIpHeader: "X-Reyem-Viewer-IP",
          orderedCacheBehaviors: [{ pathPattern: "/api/*" }],
        },
      ],
    });
    expect(cloudFrontFunctions).toHaveLength(1);
    expect(cloudFrontFunctions[0]?.args.code).toContain("event.viewer.ip");
    expect(cloudFrontFunctions[0]?.args.code).not.toContain("x-forwarded-for");
    expect(originRequestPolicies[0]?.args.headersConfig).toMatchObject({
      headerBehavior: "allExcept",
      headers: { items: ["Host"] },
    });
    expect(distributions[0]?.args.defaultCacheBehavior).toMatchObject({
      functionAssociations: expect.arrayContaining([
        expect.objectContaining({ eventType: "viewer-request" }),
      ]),
    });
    expect(
      (
        distributions[0]?.args.orderedCacheBehaviors as Array<{ functionAssociations: unknown[] }>
      )[0]?.functionAssociations
    ).toHaveLength(1);
  });

  it.each([
    "X-Forwarded-For",
    "X-Reyem-Client-Host",
    "X-Reyem-Origin-Trial",
    "Bad Header",
    "Content-Length",
  ])("rejects invalid or colliding viewer IP header %s", (viewerIpHeader) => {
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        distributions: [{ ...publicDistribution, viewerIpHeader }],
      })
    ).toThrow();
  });

  it.each([
    "Connection",
    "Expect",
    "Keep-Alive",
    "Proxy-Authenticate",
    "Proxy-Authorization",
    "Proxy-Connection",
    "Trailer",
    "Upgrade",
    "X-Accel-Buffering",
    "X-Accel-Charset",
    "X-Accel-Limit-Rate",
    "X-Accel-Redirect",
    "X-Amz-Cf-Anything",
    "X-Amzn-Auth",
    "X-Amzn-Cf-Billing",
    "X-Amzn-Cf-Id",
    "X-Amzn-Cf-Xff",
    "X-Amzn-Errortype",
    "X-Amzn-Fle-Profile",
    "X-Amzn-Header-Count",
    "X-Amzn-Header-Order",
    "X-Amzn-Lambda-Integration-Tag",
    "X-Amzn-RequestId",
    "X-Cache",
    "X-Edge-Custom",
    "X-Forwarded-Proto",
    "X-Real-IP",
    "CloudFront-Viewer-Cert-PEM",
    "Client-Cert",
    "Client-Cert-Chain",
    "CDN-Loop",
    "Content-Length",
    "Host",
    "Transfer-Encoding",
    "Via",
  ])("rejects CloudFront-disallowed viewer IP header %s", (viewerIpHeader) => {
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        distributions: [{ ...publicDistribution, viewerIpHeader }],
      })
    ).toThrow(/reserved/);
  });

  it("rejects a viewer IP header that would exceed the origin policy header quota", () => {
    const tenHeaders = Array.from({ length: 10 }, (_, index) => `Header-${index}`);
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        distributions: [
          {
            ...publicDistribution,
            viewerIpHeader: "X-Reyem-Viewer-IP",
            originRequestPolicy: {
              ...typedOriginRequestPolicy,
              headersConfig: { headerBehavior: "whitelist", headers: { items: tenHeaders } },
            },
          },
        ],
      })
    ).toThrow(/10-header limit/);
  });

  it("keeps a long viewer-IP function name valid without changing its logical name", () => {
    const stackName = "stack".repeat(9);
    const hostname = `${"viewer".repeat(6)}.${"service".repeat(4)}.example.com`;
    createAwsCloudFront(stackName, {
      ...config,
      distributions: [{ ...publicDistribution, hostname, viewerIpHeader: "X-Reyem-Viewer-IP" }],
    });
    const functionResource = cloudFrontFunctions[0];
    expect(functionResource?.name).toBe(`${stackName}-${hostname.replaceAll(".", "-")}-viewer-ip`);
    expect(functionResource?.args.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
  });

  it("rejects duplicate host aliases and cached methods outside allowed methods", () => {
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        distributions: [
          {
            ...publicDistribution,
            aliases: ["www.reyem.tech"],
          },
        ],
      })
    ).toThrow(/configured more than once/);
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        distributions: [
          {
            ...publicDistribution,
            allowedMethods: ["GET"],
            cachedMethods: ["GET", "HEAD"],
          },
        ],
      })
    ).toThrow(/cached methods must be included in allowed methods/);
  });

  it.each([
    [
      "public ALB",
      () => {
        mockAwsState.alb.internal = false;
      },
      /must be internal/,
    ],
    [
      "non-application load balancer",
      () => {
        mockAwsState.alb.loadBalancerType = "network";
      },
      /Application Load Balancer/,
    ],
    [
      "unsupported region",
      () => {
        mockAwsState.alb.region = "moon-1";
      },
      /not supported in ALB region/,
    ],
    [
      "excluded AZ in us-east-1",
      () => {
        mockAwsState.subnet.availabilityZoneId = "use1-az3";
      },
      /unavailable CloudFront VPC Origin AZ/,
    ],
    [
      "excluded AZ in us-west-1",
      () => {
        mockAwsState.alb.region = "us-west-1";
        mockAwsState.subnet.availabilityZoneId = "usw1-az2";
      },
      /unavailable CloudFront VPC Origin AZ/,
    ],
    [
      "excluded AZ in ap-northeast-1",
      () => {
        mockAwsState.alb.region = "ap-northeast-1";
        mockAwsState.subnet.availabilityZoneId = "apne1-az3";
      },
      /unavailable CloudFront VPC Origin AZ/,
    ],
    [
      "excluded AZ in ca-central-1",
      () => {
        mockAwsState.alb.region = "ca-central-1";
        mockAwsState.subnet.availabilityZoneId = "cac1-az3";
      },
      /unavailable CloudFront VPC Origin AZ/,
    ],
    [
      "full subnet",
      () => {
        mockAwsState.subnet.availableIpAddressCount = 0;
      },
      /available IPv4/,
    ],
    [
      "public subnet route",
      () => {
        mockAwsState.routeTable.routes = [
          { cidrBlock: "0.0.0.0/0", ipv6CidrBlock: "", gatewayId: "igw-123" },
        ];
      },
      /must be private/,
    ],
    [
      "missing VPC internet gateway",
      () => {
        mockAwsState.internetGateway.attachments = [];
      },
      /internet gateway/,
    ],
    [
      "missing managed security group",
      () => {
        mockAwsState.managedSecurityGroups.ids = [];
      },
      /CloudFront-VPCOrigins-Service-SG/,
    ],
    [
      "missing ALB security group",
      () => {
        mockAwsState.alb.securityGroups = [];
      },
      /at least one security group/,
    ],
  ])("rejects an ineligible ALB origin (%s)", (_caseName, configure, message) => {
    (configure as () => void)();
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        vpcOrigin: {
          type: "alb-vpc",
          albArn: mockAwsState.alb.arn,
          originProtocolPolicy: "http-only",
          albSecurityGroupIds: ["sg-alb-a"],
        },
      })
    ).toThrow(message as RegExp);
  });

  it("requires explicit IDs for multiple ALB security groups and rejects unattached IDs", () => {
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        vpcOrigin: { type: "alb-vpc", albArn: mockAwsState.alb.arn },
      })
    ).toThrow(/provide albSecurityGroupIds/);

    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        vpcOrigin: {
          type: "alb-vpc",
          albArn: mockAwsState.alb.arn,
          albSecurityGroupIds: ["sg-not-attached"],
        },
      })
    ).toThrow(/not attached to the ALB/);
  });

  it("opens both listener ports for match-viewer and validates configured ports", () => {
    createAwsCloudFront("prod", {
      ...config,
      vpcOrigin: {
        type: "alb-vpc",
        albArn: mockAwsState.alb.arn,
        albSecurityGroupIds: ["sg-alb-a"],
        originProtocolPolicy: "match-viewer",
      },
    });
    expect(securityGroupRules.map(({ args }) => args.fromPort)).toEqual([80, 443]);

    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        vpcOrigin: {
          type: "alb-vpc",
          albArn: mockAwsState.alb.arn,
          securityGroupPort: 0,
        },
      })
    ).toThrow(/securityGroupPort must be an integer from 1 to 65535/);
  });

  it("excludes Host while preserving CloudFront viewer headers", () => {
    createAwsCloudFront("prod", config);

    expect(originRequestPolicies).toEqual([
      {
        name: "prod-origin-request",
        args: {
          cookiesConfig: { cookieBehavior: "all" },
          headersConfig: {
            headerBehavior: "allExcept",
            headers: { items: ["Host"] },
          },
          queryStringsConfig: { queryStringBehavior: "all" },
        },
      },
    ]);
  });

  it("adds the origin secret and static client-host headers", () => {
    createAwsCloudFront("prod", config);

    expect(distributions).toHaveLength(1);
    expect(cloudFrontFunctions).toHaveLength(0);
    expect(distributions[0]?.args).toMatchObject({
      aliases: ["www.reyem.tech"],
      webAclId: "arn:aws:wafv2:us-east-1:123456789012:global/webacl/shared/example",
      defaultCacheBehavior: {
        allowedMethods: ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"],
        cachedMethods: ["GET", "HEAD"],
      },
      orderedCacheBehaviors: [
        {
          allowedMethods: ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"],
          cachedMethods: ["GET", "HEAD"],
          cachePolicyId: "4135ea2d-6df8-44a3-9df3-4b5e77f2f582",
          originRequestPolicyId: "0887d865-4f00-4e99-a2c8-5c2e2b8ee5a7",
          pathPattern: "/booking-confirmed*",
          targetOriginId: "prod-www-reyem-tech-origin",
          viewerProtocolPolicy: "redirect-to-https",
        },
      ],
      origins: [
        {
          domainName: "origin.reyem.tech",
          customHeaders: [
            { name: "X-Reyem-Origin-Trial", value: "origin-secret" },
            { name: "X-Reyem-Client-Host", value: "www.reyem.tech" },
          ],
          customOriginConfig: { originProtocolPolicy: "https-only" },
        },
      ],
    });
  });

  it("creates IPv4 and IPv6 Route 53 aliases for every distribution", () => {
    createAwsCloudFront("prod", config);

    expect(aliases).toEqual([
      {
        name: "prod-www-reyem-tech-a",
        args: {
          zoneId: "Z0123456789EXAMPLE",
          name: "www.reyem.tech",
          type: "A",
          aliases: [
            {
              name: "distribution.cloudfront.net",
              zoneId: "Z2FDTNDATAQYW2",
              evaluateTargetHealth: false,
            },
          ],
        },
      },
      {
        name: "prod-www-reyem-tech-aaaa",
        args: {
          zoneId: "Z0123456789EXAMPLE",
          name: "www.reyem.tech",
          type: "AAAA",
          aliases: [
            {
              name: "distribution.cloudfront.net",
              zoneId: "Z2FDTNDATAQYW2",
              evaluateTargetHealth: false,
            },
          ],
        },
      },
    ]);
  });

  it("preserves the existing ARN, distribution names, and alias outputs without creating ACM resources", () => {
    const cdn = createCdn("prod", {
      ...config,
      distributions: [{ ...publicDistribution, aliases: ["legacy.example.net"] }],
    });

    expect(distributions[0]?.args.viewerCertificate).toMatchObject({
      acmCertificateArn: publicDistribution.certificateArn,
    });
    expect(certificates).toHaveLength(0);
    expect(validationRecords).toHaveLength(0);
    expect(cdn.distributions).toEqual({
      "www.reyem.tech": "distribution.cloudfront.net",
      "legacy.example.net": "distribution.cloudfront.net",
    });
    expect(cdn.aliases).toEqual({
      "www.reyem.tech": { a: "www.reyem.tech", aaaa: "www.reyem.tech" },
      "legacy.example.net": { a: "legacy.example.net", aaaa: "legacy.example.net" },
    });
    expect(cdn.nativeDistributions?.["legacy.example.net"]).toBe(
      cdn.nativeDistributions?.["www.reyem.tech"]
    );
    expect(cdn.nativeDistributions?.["www.reyem.tech"]).toMatchObject({
      domainName: "distribution.cloudfront.net",
    });
    expect(cdn.nativeDnsRecords?.["legacy.example.net"]?.aaaa).toMatchObject({
      fqdn: "legacy.example.net",
    });
    expect(cdn.nativePolicies?.["www.reyem.tech"]?.originRequestPolicy).toBe(cdn.nativeResource);
  });

  it("validates a certificate for the primary hostname and aliases in their explicit zones", () => {
    const cloudFront = { ref: "edge" } as unknown as aws.Provider;
    const route53 = { ref: "default-zone-account" } as unknown as aws.Provider;
    const aliasProvider = { ref: "alias-zone-account" } as unknown as aws.Provider;
    const cdn = createCdn("prod", {
      ...config,
      hostedZoneId: undefined,
      providers: { cloudFront, route53 },
      route53Zones: {
        main: { hostedZoneId: "ZMAIN" },
        alternate: { hostedZoneId: "ZOTHER", provider: aliasProvider },
      },
      tags: { Environment: "test" },
      distributions: [
        {
          ...publicDistribution,
          certificateArn: undefined,
          aliases: ["alias.example.net"],
          dns: { publish: false },
          managedCertificate: {
            validationZones: { "www.reyem.tech": "main", "alias.example.net": "alternate" },
            protect: true,
          },
          resourceNames: {
            managedCertificate: "adopt-certificate",
            certificateValidation: "adopt-validation",
            certificateValidationRecords: { "www.reyem.tech": "adopt-validation-record" },
          },
        },
      ],
    });

    expect(certificates).toEqual([
      {
        name: "adopt-certificate",
        args: {
          domainName: "www.reyem.tech",
          subjectAlternativeNames: ["alias.example.net"],
          validationMethod: "DNS",
          region: "us-east-1",
          tags: { Environment: "test" },
        },
        opts: { provider: cloudFront, protect: true },
      },
    ]);
    expect(validationRecords).toMatchObject([
      {
        name: "adopt-validation-record",
        args: {
          zoneId: "ZMAIN",
          name: { value: "_validation.www.reyem.tech." },
          type: "CNAME",
          records: [{ value: "_token.acm-validations.aws." }],
        },
        opts: { provider: route53 },
      },
      {
        name: "prod-www-reyem-tech-certificate-dns-alias-example-net",
        args: { zoneId: "ZOTHER", name: { value: "_validation.alias.example.net." } },
        opts: { provider: aliasProvider },
      },
    ]);
    const handles = cdn.nativeCertificates?.["www.reyem.tech"];
    expect(handles?.certificate).toMatchObject({ arn: { value: "managed-certificate-arn" } });
    expect(handles?.validation).toMatchObject({
      certificateArn: { value: "validated-certificate-arn" },
    });
    expect(certificateValidations).toMatchObject([
      {
        name: "adopt-validation",
        args: {
          certificateArn: { value: "managed-certificate-arn" },
          validationRecordFqdns: [
            { value: "_validation.www.reyem.tech." },
            { value: "_validation.alias.example.net." },
          ],
          region: "us-east-1",
        },
        opts: {
          provider: cloudFront,
          dependsOn: [
            handles?.validationRecords?.["www.reyem.tech"],
            handles?.validationRecords?.["alias.example.net"],
          ],
        },
      },
    ]);
    expect(distributions[0]?.args.viewerCertificate).toMatchObject({
      acmCertificateArn: { value: "validated-certificate-arn" },
    });
    expect(handles?.arn).toBe(handles?.validation?.certificateArn);
    expect(aliases).toHaveLength(0);
    for (const resource of [...certificates, ...validationRecords, ...certificateValidations]) {
      expect(resource.opts).not.toHaveProperty("parent");
    }
  });

  it.each(["*.reyem.tech", "*.REYEM.TECH"])(
    "rejects two managed certificates claiming the same ACM validation record for %s",
    (secondWildcard) => {
      const zoneKey = "main";
      const domains = [
        { hostname: "www.reyem.tech", wildcard: "*.reyem.tech" },
        { hostname: "app.reyem.tech", wildcard: secondWildcard },
      ];
      expect(() =>
        createCdn("prod", {
          ...config,
          route53Zones: { [zoneKey]: { hostedZoneId: "ZMAIN" } },
          distributions: domains.map(({ hostname, wildcard }) => ({
            ...publicDistribution,
            hostname,
            certificateArn: undefined,
            managedCertificate: {
              subjectAlternativeNames: [wildcard],
              validationZones: { [hostname]: zoneKey, [wildcard]: zoneKey },
            },
          })),
        })
      ).toThrow(/reyem\.tech.*www\.reyem\.tech.*app\.reyem\.tech/);

      expect(certificates).toHaveLength(0);
      expect(validationRecords).toHaveLength(0);
      expect(distributions).toHaveLength(0);
      expect(originRequestPolicies).toHaveLength(0);
    }
  );

  it("honors explicit certificate names and creates one CNAME for a wildcard and its base domain", () => {
    const cdn = createCdn("prod", {
      ...config,
      route53Zones: { main: { hostedZoneId: "ZMAIN" } },
      distributions: [
        {
          ...publicDistribution,
          certificateArn: undefined,
          aliases: ["other.reyem.tech"],
          managedCertificate: {
            primaryDomain: "reyem.tech",
            subjectAlternativeNames: ["*.reyem.tech"],
            validationZones: { "reyem.tech": "main", "*.reyem.tech": "main" },
          },
        },
      ],
    });

    expect(certificates[0]?.args).toMatchObject({
      domainName: "reyem.tech",
      subjectAlternativeNames: ["*.reyem.tech"],
      region: "us-east-1",
    });
    expect(validationRecords).toHaveLength(1);
    expect(validationRecords[0]?.args).toMatchObject({
      name: { value: "_validation.reyem.tech." },
    });
    const records = cdn.nativeCertificates?.["www.reyem.tech"]?.validationRecords;
    expect(records?.["reyem.tech"]).toBeDefined();
    expect(records?.["reyem.tech"]).toBe(records?.["*.reyem.tech"]);
  });

  it.each([
    ["missing validation zone", {}, "validationZones"],
    ["unknown validation zone", { "www.reyem.tech": "unknown" }, "unknown"],
  ])(
    "rejects a managed certificate with a %s before registering resources",
    (_, validationZones, error) => {
      expect(() =>
        createCdn("prod", {
          ...config,
          distributions: [
            {
              ...publicDistribution,
              certificateArn: undefined,
              managedCertificate: { validationZones },
            },
          ],
        })
      ).toThrow(error);

      expect(certificates).toHaveLength(0);
      expect(originRequestPolicies).toHaveLength(0);
    }
  );

  it("rejects explicit certificate SANs that leave an alias uncovered", () => {
    expect(() =>
      createCdn("prod", {
        ...config,
        route53Zones: { main: { hostedZoneId: "ZMAIN" } },
        distributions: [
          {
            ...publicDistribution,
            aliases: ["deep.app.reyem.tech"],
            certificateArn: undefined,
            managedCertificate: {
              subjectAlternativeNames: ["*.reyem.tech"],
              validationZones: { "www.reyem.tech": "main", "*.reyem.tech": "main" },
            },
          },
        ],
      })
    ).toThrow(/deep\.app\.reyem\.tech/);

    expect(certificates).toHaveLength(0);
  });

  it("rejects wildcard and base domain validation records configured for different zones", () => {
    expect(() =>
      createCdn("prod", {
        ...config,
        route53Zones: { main: { hostedZoneId: "ZMAIN" }, alternate: { hostedZoneId: "ZOTHER" } },
        distributions: [
          {
            ...publicDistribution,
            hostname: "reyem.tech",
            aliases: ["www.reyem.tech"],
            certificateArn: undefined,
            managedCertificate: {
              subjectAlternativeNames: ["*.reyem.tech"],
              validationZones: { "reyem.tech": "main", "*.reyem.tech": "alternate" },
            },
          },
        ],
      })
    ).toThrow(/validationZones/);

    expect(certificates).toHaveLength(0);
  });

  it.each([false, true])("requires exactly one certificate mode (both: %s)", (both) => {
    expect(() =>
      createCdn("prod", {
        ...config,
        distributions: [
          {
            ...publicDistribution,
            certificateArn: both ? publicDistribution.certificateArn : undefined,
            managedCertificate: both ? { validationZones: {} } : undefined,
          },
        ],
      })
    ).toThrow(/certificateArn.*managedCertificate/);
  });

  it("publishes host overrides with the selected zone, types, provider, and inherited protection", () => {
    const route53 = { ref: "global" } as unknown as aws.Provider;
    const alternate = { ref: "alternate" } as unknown as aws.Provider;
    const direct = { ref: "direct" } as unknown as aws.Provider;
    const cdn = createCdn("prod", {
      ...config,
      hostedZoneId: undefined,
      providers: { route53 },
      route53Zones: {
        main: { hostedZoneId: "ZMAIN" },
        alternate: { hostedZoneId: "ZOTHER", provider: alternate },
      },
      distributions: [
        {
          ...publicDistribution,
          aliases: ["alias.example.net", "direct.example.org", "excluded.example.org"],
          dns: {
            zoneKey: "main",
            recordTypes: ["A"],
            protect: true,
            records: {
              "alias.example.net": { zoneKey: "alternate", recordTypes: ["AAAA"], protect: false },
              "direct.example.org": { hostedZoneId: "ZDIRECT", provider: direct },
              "excluded.example.org": { publish: false },
            },
          },
        },
      ],
    });

    expect(aliases.map(({ args, opts }) => [args.name, args.type, args.zoneId, opts])).toEqual([
      ["www.reyem.tech", "A", "ZMAIN", { provider: route53, protect: true }],
      ["alias.example.net", "AAAA", "ZOTHER", { provider: alternate, protect: false }],
      ["direct.example.org", "A", "ZDIRECT", { provider: direct, protect: true }],
    ]);
    expect(cdn.aliases).toEqual({
      "www.reyem.tech": { a: "www.reyem.tech" },
      "alias.example.net": { aaaa: "alias.example.net" },
      "direct.example.org": { a: "direct.example.org" },
    });
    expect(cdn.nativeDnsRecords?.["alias.example.net"]?.aaaa).toMatchObject({
      fqdn: "alias.example.net",
    });
  });

  it("allows an A-only logical DNS record name override", () => {
    const cdn = createCdn("prod", {
      ...config,
      distributions: [
        {
          ...publicDistribution,
          resourceNames: { dnsRecords: { "www.reyem.tech": { a: "adopt-a-only" } } },
          dns: { recordTypes: ["A"] },
        },
      ],
    });

    expect(aliases.map(({ name, args }) => [name, args.type])).toEqual([["adopt-a-only", "A"]]);
    expect(cdn.nativeDnsRecords?.["www.reyem.tech"]?.aaaa).toBeUndefined();
  });

  it("rejects a misspelled hostname override before creating any resources", () => {
    expect(() =>
      createCdn("prod", {
        ...config,
        distributions: [
          {
            ...publicDistribution,
            aliases: ["app.reyem.tech"],
            dns: { records: { "ap.reyem.tech": { publish: false } } },
          },
        ],
      })
    ).toThrow(/ap\.reyem\.tech.*hostname or alias/);

    expect(aliases).toHaveLength(0);
    expect(distributions).toHaveLength(0);
    expect(originRequestPolicies).toHaveLength(0);
  });

  it("opts an individual alias into publication when the distribution defaults to disabled", () => {
    createCdn("prod", {
      ...config,
      distributions: [
        {
          ...publicDistribution,
          aliases: ["alias.reyem.tech"],
          dns: { publish: false, records: { "alias.reyem.tech": { publish: true } } },
        },
      ],
    });

    expect(aliases.map(({ args }) => [args.name, args.type, args.zoneId])).toEqual([
      ["alias.reyem.tech", "A", "Z0123456789EXAMPLE"],
      ["alias.reyem.tech", "AAAA", "Z0123456789EXAMPLE"],
    ]);
  });

  it.each([undefined, { zoneKey: "unknown" }])(
    "requires a usable zone for an alias published with %j",
    (dns) => {
      expect(() =>
        createCdn("prod", {
          ...config,
          hostedZoneId: undefined,
          distributions: [{ ...publicDistribution, dns }],
        })
      ).toThrow(/zoneKey|hostedZoneId/);
      expect(distributions).toHaveLength(0);
    }
  );

  const typedOriginRequestPolicy = {
    headersConfig: { headerBehavior: "whitelist", headers: { items: ["hOsT", "Accept"] } },
    cookiesConfig: { cookieBehavior: "none" },
    queryStringsConfig: { queryStringBehavior: "all" },
  };
  const typedResponseHeadersPolicy = {
    removeHeadersConfig: { items: [{ header: "Server" }] },
  };

  it("attaches typed default policies and returns the created handles", () => {
    const cloudFront = { ref: "edge" } as unknown as aws.Provider;
    const cdn = createCdn("prod", {
      ...config,
      vpcOrigin: {
        type: "alb-vpc",
        albArn: mockAwsState.alb.arn,
        albSecurityGroupIds: ["sg-alb-a"],
      },
      providers: { cloudFront },
      distributions: [
        {
          ...publicDistribution,
          originRequestPolicy: typedOriginRequestPolicy,
          responseHeadersPolicy: typedResponseHeadersPolicy,
          resourceNames: {
            originRequestPolicy: "adopt-origin-policy",
            responseHeadersPolicy: "adopt-response-policy",
          },
        },
      ],
    });

    expect(originRequestPolicies[1]).toMatchObject({
      name: "adopt-origin-policy",
      args: {
        headersConfig: {
          value: {
            ...typedOriginRequestPolicy.headersConfig,
            headers: { items: ["hOsT", "Accept", "X-Reyem-Client-Host"] },
          },
        },
        cookiesConfig: typedOriginRequestPolicy.cookiesConfig,
      },
      opts: { provider: cloudFront },
    });
    expect(responseHeadersPolicies[0]).toMatchObject({
      name: "adopt-response-policy",
      args: typedResponseHeadersPolicy,
      opts: { provider: cloudFront },
    });
    expect(distributions[0]?.args.defaultCacheBehavior).toMatchObject({
      originRequestPolicyId: "adopt-origin-policy-id",
      responseHeadersPolicyId: "adopt-response-policy-id",
      cachePolicyId: "4135ea2d-6df8-44a3-9df3-4b5a84be39ad",
    });
    expect(cdn.nativePolicies?.["www.reyem.tech"]?.originRequestPolicy).toMatchObject({
      id: "adopt-origin-policy-id",
    });
    expect(cdn.nativePolicies?.["www.reyem.tech"]?.responseHeadersPolicy).toMatchObject({
      id: "adopt-response-policy-id",
    });
  });

  it("attaches explicit policy IDs without constructing extra policies", () => {
    createCdn("prod", {
      ...config,
      distributions: [
        {
          ...publicDistribution,
          originRequestPolicyId: "reference-origin",
          responseHeadersPolicyId: "reference-response",
        },
      ],
    });

    expect(originRequestPolicies).toHaveLength(1);
    expect(responseHeadersPolicies).toHaveLength(0);
    expect(distributions[0]?.args.defaultCacheBehavior).toMatchObject({
      originRequestPolicyId: "reference-origin",
      responseHeadersPolicyId: "reference-response",
    });
  });

  it.each([
    { originRequestPolicy: typedOriginRequestPolicy, originRequestPolicyId: "reference" },
    { responseHeadersPolicy: typedResponseHeadersPolicy, responseHeadersPolicyId: "reference" },
  ])("rejects simultaneous policy definitions and IDs", (policy) => {
    expect(() =>
      createCdn("prod", {
        ...config,
        distributions: [{ ...publicDistribution, ...policy }],
      })
    ).toThrow(/policy|Policy/);
    expect(originRequestPolicies).toHaveLength(0);
  });

  it.each(["none", "whitelist", "allExcept"])(
    "protects private Host forwarding for %s policies",
    (headerBehavior) => {
      expect(() =>
        createCdn("prod", {
          ...config,
          vpcOrigin: {
            type: "alb-vpc",
            albArn: mockAwsState.alb.arn,
            albSecurityGroupIds: ["sg-alb-a"],
          },
          distributions: [
            {
              ...publicDistribution,
              originRequestPolicy: {
                ...typedOriginRequestPolicy,
                headersConfig: {
                  headerBehavior,
                  headers: { items: [headerBehavior === "allExcept" ? "HOST" : "Accept"] },
                },
              },
            },
          ],
        })
      ).toThrow(/Host/);
    }
  );

  it("preserves the configured client-host header in private whitelist policies", () => {
    createAwsCloudFront("prod", {
      ...config,
      clientHostHeader: "X-Reyem-Verified-Host",
      vpcOrigin: {
        type: "alb-vpc",
        albArn: mockAwsState.alb.arn,
        albSecurityGroupIds: ["sg-alb-a"],
      },
      distributions: [
        {
          ...publicDistribution,
          originRequestPolicy: {
            ...typedOriginRequestPolicy,
            headersConfig: { headerBehavior: "whitelist", headers: { items: ["Host"] } },
          },
        },
      ],
    });

    expect((originRequestPolicies[1]?.args.headersConfig as { value: unknown }).value).toEqual({
      headerBehavior: "whitelist",
      headers: { items: ["Host", "X-Reyem-Verified-Host"] },
    });
  });

  it("removes the client-host header from private allExcept exclusions", () => {
    createAwsCloudFront("prod", {
      ...config,
      vpcOrigin: {
        type: "alb-vpc",
        albArn: mockAwsState.alb.arn,
        albSecurityGroupIds: ["sg-alb-a"],
      },
      distributions: [
        {
          ...publicDistribution,
          originRequestPolicy: {
            ...typedOriginRequestPolicy,
            headersConfig: {
              headerBehavior: "allExcept",
              headers: { items: ["X-Reyem-Client-Host", "Accept"] },
            },
          },
        },
      ],
    });

    expect((originRequestPolicies[1]?.args.headersConfig as { value: unknown }).value).toEqual({
      headerBehavior: "allExcept",
      headers: { items: ["Accept"] },
    });
  });

  it("rejects headers CloudFront or Traefik cannot safely carry", () => {
    expect(() =>
      createAwsCloudFront("prod", { ...config, clientHostHeader: "X-Forwarded-Host" })
    ).toThrow(/must not use/);
    expect(() =>
      createAwsCloudFront("prod", { ...config, originSecretHeader: "X-Edge-Origin-Secret" })
    ).toThrow(/must not use/);
  });

  it("rejects duplicate aliases before CloudFront rejects the deployment", () => {
    expect(() =>
      createAwsCloudFront("prod", {
        ...config,
        distributions: [
          ...config.distributions,
          {
            hostname: "www.reyem.tech",
            originDomainName: "origin.reyem.tech",
            certificateArn: "arn:aws:acm:us-east-1:123456789012:certificate/example",
          },
        ],
      })
    ).toThrow(/configured more than once/);
  });
});

describe("createCdn", () => {
  it("accepts AWS as the only supported CDN provider", () => {
    const cdn = createCdn("prod", {
      cloud: "aws",
      hostedZoneId: "Z0123456789EXAMPLE",
      originSecretHeader: "X-Reyem-Origin-Trial",
      originSecretValue: "origin-secret",
      distributions: [
        {
          hostname: "www.reyem.tech",
          originDomainName: "origin.reyem.tech",
          certificateArn: "arn:aws:acm:us-east-1:123456789012:certificate/example",
        },
      ],
    });

    expect(cdn.cloud.provider).toBe("aws");
  });

  it("rejects unsupported and multi-cloud CDN configurations", () => {
    const config = {
      hostedZoneId: "Z0123456789EXAMPLE",
      originSecretHeader: "X-Reyem-Origin-Trial",
      originSecretValue: "origin-secret",
      distributions: [
        {
          hostname: "www.reyem.tech",
          originDomainName: "origin.reyem.tech",
          certificateArn: "arn:aws:acm:us-east-1:123456789012:certificate/example",
        },
      ],
    };

    expect(() => createCdn("prod", { ...config, cloud: "azure" })).toThrow(/cdn/);
    expect(() => createCdn("prod", { ...config, cloud: ["aws", "azure"] })).toThrow(/multi-cloud/);
  });
});

describe("getNlbListeners", () => {
  it("returns listeners from every page using the NLB region", async () => {
    mockElbv2State.pages[1] = {
      Listeners: [{ ListenerArn: "listener-tls", Port: 8443, Protocol: "TLS" }],
    };
    const listeners = await getNlbListeners(
      "ca-central-1",
      "arn:aws:elasticloadbalancing:ca-central-1:123456789012:loadbalancer/net/private/abc"
    );

    expect(listeners).toEqual([
      { protocol: "TCP", port: 80 },
      { protocol: "TCP", port: 443 },
      { protocol: "TLS", port: 8443 },
    ]);
    expect(mockElbv2State.requests).toEqual([
      {
        region: "ca-central-1",
        marker: undefined,
        loadBalancerArn:
          "arn:aws:elasticloadbalancing:ca-central-1:123456789012:loadbalancer/net/private/abc",
      },
      {
        region: "ca-central-1",
        marker: "next-page",
        loadBalancerArn:
          "arn:aws:elasticloadbalancing:ca-central-1:123456789012:loadbalancer/net/private/abc",
      },
    ]);
  });
});
