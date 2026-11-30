import { invoke } from "@tauri-apps/api/core";

export interface AppEntry {
  id: number;
  name: string;
  url: string;
  origin: string;
  iconKey: string | null;
  iconData: string | null;
  category: string;
  source: "manual" | "scan" | "docker" | string;
  host: string | null;
  port: number | null;
  container: string | null;
  image: string | null;
  isNew: boolean;
  pinned: boolean;
  sort: number;
  createdAt: number;
}

export type NewApp = Partial<Omit<AppEntry, "id" | "origin" | "sort" | "createdAt" | "pinned">> & {
  name: string;
  url: string;
};

export interface AppPatch {
  name?: string;
  url?: string;
  category?: string;
  iconKey?: string;
  pinned?: boolean;
}

export interface AppStatus {
  online: boolean;
  latencyMs: number | null;
  code: number | null;
  checkedAt: number;
}

export interface Settings {
  sshTarget: string;
  dockerUrlHost: string;
  autoAdd: boolean;
  notify: boolean;
  scanEnabled: boolean;
  scanSelf: boolean;
  scanHosts: string[];
  extraPorts: number[];
  discoveryIntervalMin: number;
  healthIntervalSec: number;
  projectsDir: string;
}

export interface Device {
  name: string;
  dnsName: string;
  ip: string;
  os: string;
  online: boolean;
  isSelf: boolean;
}

export interface Found {
  app: NewApp;
  state: "new" | "existing" | "ignored" | "available";
  device: string;
}

export interface Report {
  startedAt: number;
  finishedAt: number;
  devices: Device[];
  containers: number;
  scannedHosts: string[];
  found: Found[];
  added: number;
  errors: string[];
}

export interface Ignored {
  origin: string;
  name: string | null;
  createdAt: number;
}

export interface Container {
  id: string;
  name: string;
  image: string;
  status: string;
  state: string;
  ports: number[];
  labels: Record<string, string>;
}

export interface Stats {
  cpu: string;
  mem: string;
  memPerc: string;
  net: string;
  status: string;
}

export interface Project {
  name: string;
  repo: string;
  branch: string;
  mode: string; // puerto interno o "static"
  sub: string;
  paused: boolean;
  commit: string;
  committedAt: number | null;
  subject: string;
  failed: boolean;
  state: string;
  tsPort: number | null;
  url: string | null;
  hasEnv: boolean;
  hasKey: boolean;
  hasDockerfile: boolean;
  deploying: boolean;
}

export interface ProjectsStatus {
  tsHost: string;
  hostname: string;
  timerUnit: string;
  dir: string;
  lanIp: string;
  nextPort: number;
  timer: string;
  templates: string[];
  projects: Project[];
}

export interface RepoInfo {
  fullName: string;
  sshUrl: string;
  defaultBranch: string;
  private: boolean;
  description: string;
  hasDockerfile: boolean;
  framework: string;
  suggestedName: string;
}

export interface CreateRequest {
  name: string;
  fullName: string;
  sshUrl: string;
  branch: string;
  port: number | null;
  sub: string | null;
  dockerfile: string | null;
  template: string | null;
  env: string | null;
  deployKey: boolean;
}

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const api = {
  listApps: () => invoke<AppEntry[]>("list_apps"),
  addApp: (newApp: NewApp) => invoke<number>("add_app", { newApp }),
  updateApp: (id: number, patch: AppPatch) => invoke<void>("update_app", { id, patch }),
  deleteApp: (id: number) => invoke<void>("delete_app", { id }),
  reorderApps: (ids: number[]) => invoke<void>("reorder_apps", { ids }),
  markSeen: () => invoke<void>("mark_seen"),
  listIgnored: () => invoke<Ignored[]>("list_ignored"),
  unignore: (origin: string) => invoke<void>("unignore", { origin }),
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
  getStatus: () => invoke<Record<string, AppStatus>>("get_status"),
  refreshStatus: () => invoke<void>("refresh_status"),
  runDiscovery: () => invoke<Report>("run_discovery"),
  getLastReport: () => invoke<Report | null>("get_last_report"),
  isDiscovering: () => invoke<boolean>("is_discovering"),
  tailscaleDevices: () => invoke<Device[]>("tailscale_devices"),
  dockerList: () => invoke<Container[]>("docker_list"),
  dockerAction: (name: string, action: "restart" | "start" | "stop") =>
    invoke<string>("docker_action", { name, action }),
  dockerLogs: (name: string) => invoke<string>("docker_logs", { name }),
  dockerStats: (name: string) => invoke<Stats>("docker_stats", { name }),
  projectsStatus: () => invoke<ProjectsStatus>("projects_status"),
  projectTemplate: (name: string) => invoke<string>("project_template", { name }),
  githubRepoInfo: (url: string) => invoke<RepoInfo>("github_repo_info", { url }),
  projectCreate: (request: CreateRequest) => invoke<number>("project_create", { request }),
  projectDeploy: (name: string) => invoke<boolean>("project_deploy", { name }),
  projectPause: (name: string) => invoke<string>("project_pause", { name }),
  projectResume: (name: string) => invoke<string>("project_resume", { name }),
  projectGetEnv: (name: string) => invoke<string>("project_get_env", { name }),
  projectSetEnv: (name: string, content: string) => invoke<string>("project_set_env", { name, content }),
  projectTimerLog: () => invoke<string>("project_timer_log"),
  projectServerDoctor: () => invoke<string>("project_server_doctor"),
  projectServerInit: (ts: string, ip: string) => invoke<string>("project_server_init", { ts, ip }),
  exportConfig: () => invoke<string>("export_config"),
  importConfig: (json: string, withSettings: boolean) => invoke<number>("import_config", { json, withSettings }),
  tabOpen: (label: string, url: string, bounds: Bounds) => invoke<void>("tab_open", { label, url, bounds }),
  tabSetBounds: (label: string, bounds: Bounds) => invoke<void>("tab_set_bounds", { label, bounds }),
  tabHideAll: () => invoke<void>("tab_hide_all"),
  tabClose: (label: string) => invoke<void>("tab_close", { label }),
  tabNavigate: (label: string, url: string) => invoke<void>("tab_navigate", { label, url }),
  tabNav: (label: string, action: "back" | "forward" | "reload") => invoke<void>("tab_nav", { label, action }),
};

export function errorText(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : JSON.stringify(e);
}

/** Convierte lo que escribe el usuario en una URL navegable. */
export function normalizeUrl(input: string): string | null {
  const s = input.trim();
  if (!s || /\s/.test(s)) return null;
  const withScheme = /^https?:\/\//i.test(s) ? s : `http://${s}`;
  try {
    const u = new URL(withScheme);
    if (!u.hostname.includes(".") && !/:\d+/.test(s) && u.hostname !== "localhost") return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function hostLabel(url: string): string {
  try {
    const u = new URL(url);
    return u.port ? `${u.hostname.split(".")[0]}:${u.port}` : u.hostname;
  } catch {
    return url;
  }
}

/** Error del backend cuando la carpeta de despliegue del servidor aún no está preparada. */
export const NOT_READY = "SERVIDOR_SIN_PREPARAR";
export const isNotReady = (e: unknown) => errorText(e).startsWith(NOT_READY);
