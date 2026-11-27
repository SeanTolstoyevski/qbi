import * as Service from "../bindings/qbi/service.js";
import { Events } from "@wailsio/runtime";

// Map low-level Go/Kubernetes error strings to short, actionable messages.
// Raw client-go errors ("Forbidden", "context deadline exceeded") are cryptic
// for a screen-reader user and generate support noise.
function friendlyError(e) {
  const msg = String(e?.message ?? e ?? "");
  const low = msg.toLowerCase();
  if (/forbidden|unauthorized/.test(low)) {
    return "You don't have permission to access this resource. Check your cluster role.";
  }
  if (/context deadline exceeded|deadline exceeded/.test(low)) {
    return "The request timed out. The cluster may be slow or unreachable.";
  }
  if (
    /connection refused|no such host|network is unreachable|dial tcp/.test(low)
  ) {
    return "Cannot reach the cluster. Check your connection.";
  }
  if (/not found|doesn't exist|does not exist/.test(low)) {
    return "The resource was not found. It may have been deleted.";
  }
  if (/metrics-server|metrics.*not available/.test(low)) {
    return "Live usage metrics are unavailable (metrics-server not installed or starting).";
  }
  return msg;
}

// Wrap one generated binding so every caller gets friendly errors from this
// single choke point instead of each component mapping raw strings.
function wrap(fn) {
  return (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch((e) => {
        throw new Error(friendlyError(e));
      });
}

// camelCase aliases over the generated PascalCase bindings; this is the
// stable surface components import. Adding a backend method = one line.
export const api = {
  kubeconfig: wrap(Service.Kubeconfig),
  selectKubeconfig: wrap(Service.SelectKubeconfig),
  setKubeconfig: wrap(Service.SetKubeconfig),
  listContexts: wrap(Service.ListContexts),
  connect: wrap(Service.Connect),
  listKubeconfigSources: wrap(Service.ListKubeconfigSources),
  addKubeconfigFiles: wrap(Service.AddKubeconfigFiles),
  addKubeconfigPath: wrap(Service.AddKubeconfigPath),
  removeKubeconfigSource: wrap(Service.RemoveKubeconfigSource),
  listClusters: wrap(Service.ListClusters),
  connectCluster: wrap(Service.ConnectCluster),
  reconnectCluster: wrap(Service.ReconnectCluster),
  disconnectCluster: wrap(Service.DisconnectCluster),
  updateClusterPrefs: wrap(Service.UpdateClusterPrefs),
  listNamespaces: wrap(Service.ListNamespaces),
  deleteNamespace: wrap(Service.DeleteNamespace),
  listNodes: wrap(Service.ListNodes),
  listNodeMetrics: wrap(Service.ListNodeMetrics),
  getPodMetrics: wrap(Service.GetPodMetrics),
  listPods: wrap(Service.ListPods),
  deletePod: wrap(Service.DeletePod),
  getPod: wrap(Service.GetPod),
  getPodNetworkFiles: wrap(Service.GetPodNetworkFiles),
  openShell: wrap(Service.OpenShell),
  listSecrets: wrap(Service.ListSecrets),
  getSecret: wrap(Service.GetSecret),
  updateSecret: wrap(Service.UpdateSecret),
  createSecret: wrap(Service.CreateSecret),
  deleteSecret: wrap(Service.DeleteSecret),
  getSecretYaml: wrap(Service.GetSecretYAML),
  createSecretFromYaml: wrap(Service.CreateSecretFromYAML),
  updateSecretFromYaml: wrap(Service.UpdateSecretFromYAML),
  listServices: wrap(Service.ListServices),
  createService: wrap(Service.CreateService),
  deleteService: wrap(Service.DeleteService),
  renderServiceYaml: wrap(Service.RenderServiceYAML),
  listIngresses: wrap(Service.ListIngresses),
  getIngressDetail: wrap(Service.IngressDetail),
  deleteIngress: wrap(Service.DeleteIngress),
  listIngressClasses: wrap(Service.ListIngressClasses),
  renderIngressYaml: wrap(Service.RenderIngressYAML),
  createIngress: wrap(Service.CreateIngress),
  ingressEdit: wrap(Service.IngressEdit),
  updateIngress: wrap(Service.UpdateIngress),
  listEvents: wrap(Service.ListEvents),
  history: wrap(Service.History),
  listConfigMaps: wrap(Service.ListConfigMaps),
  getConfigMap: wrap(Service.GetConfigMap),
  listWorkloads: wrap(Service.ListWorkloads),
  createDeployment: wrap(Service.CreateDeployment),
  renderDeploymentYaml: wrap(Service.RenderDeploymentYAML),
  listJobs: wrap(Service.ListJobs),
  listCronJobs: wrap(Service.ListCronJobs),
  getCronJobDetail: wrap(Service.GetCronJobDetail),
  createCronJob: wrap(Service.CreateCronJob),
  updateCronJob: wrap(Service.UpdateCronJob),
  restartWorkload: wrap(Service.RestartWorkload),
  deleteWorkload: wrap(Service.DeleteWorkload),
  scaleWorkload: wrap(Service.ScaleWorkload),
  listWorkloadRevisions: wrap(Service.ListWorkloadRevisions),
  rollbackWorkload: wrap(Service.RollbackWorkload),
  getResourceYaml: wrap(Service.GetResourceYAML),
  startLogStream: wrap(Service.StartLogStream),
  followLogStream: wrap(Service.FollowLogStream),
  stopLogStream: wrap(Service.StopLogStream),
  saveLogs: wrap(Service.SaveLogs),
  startPortForward: wrap(Service.StartPortForward),
  stopPortForward: wrap(Service.StopPortForward),
  listPortForwards: wrap(Service.ListPortForwards),
  getSettings: wrap(Service.GetSettings),
  acknowledgeWelcome: wrap(Service.AcknowledgeWelcome),
  setAutoRefresh: wrap(Service.SetAutoRefresh),
  setExperimental: wrap(Service.SetExperimental),
  setWatchNamespace: wrap(Service.SetWatchNamespace),
  getLogTemplateSettings: wrap(Service.GetLogTemplateSettings),
  saveLogTemplate: wrap(Service.SaveLogTemplate),
  deleteLogTemplate: wrap(Service.DeleteLogTemplate),
  setActiveLogTemplate: wrap(Service.SetActiveLogTemplate),
  buildInfo: wrap(Service.BuildInfo),
};

export function onEvent(name, handler) {
  // Wails v3 delivers a WailsEvent { name, data, sender } and returns an
  // unsubscribe function directly. Unwrap ev.data so callers receive the raw
  // payload.
  try {
    return Events.On(name, (ev) => handler(ev?.data));
  } catch {
    return () => {};
  }
}
