import {
  createAccessGateway,
  type IClusterWithFluentOperations,
  type IAccessGatewayConfig,
  type IWireGuardGatewayConfig,
} from "../../src";

declare const cluster: IClusterWithFluentOperations;
declare const uncertain: IAccessGatewayConfig;
declare const wireguard: IWireGuardGatewayConfig;
void createAccessGateway("vpn", wireguard).helmRelease.urn;
const tailscale = { oauthClientId: "id", oauthClientSecret: "secret", routes: [] };
const direct = createAccessGateway("vpn", { cluster, provider: "tailscale", tailscale });
void direct.helmRelease.urn;
const argo = createAccessGateway("vpn", {
  cluster,
  provider: "tailscale",
  tailscale: {
    ...tailscale,
    delivery: {
      mode: "argocd",
      stage: "ready",
      oauthSecretName: "oauth",
      argocdRelease: direct.helmRelease,
    },
  },
});
void argo.argoApplication.urn;
// @ts-expect-error Argo has no Helm release
void argo.helmRelease.urn;
const unknown = createAccessGateway("vpn", uncertain);
// @ts-expect-error A general config may select Argo
void unknown.helmRelease.urn;
void cluster.createAccessGateway("vpn", { provider: "tailscale", tailscale }).helmRelease.urn;
const fluentArgo = cluster.createAccessGateway("vpn", {
  provider: "tailscale",
  tailscale: {
    ...tailscale,
    delivery: {
      mode: "argocd",
      stage: "ready",
      oauthSecretName: "oauth",
      argocdRelease: direct.helmRelease,
    },
  },
});
void fluentArgo.argoApplication.urn;
// @ts-expect-error Argo has no Helm release
void fluentArgo.helmRelease.urn;
