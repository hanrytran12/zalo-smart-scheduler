import { z } from "zod";

export const REQUIRED_PERMISSIONS = [
  "storage",
  "identity",
  "identity.email",
  "contextMenus"
] as const;

// Chrome MV3 evaluates host_permissions at origin granularity and ignores URL paths.
// Exact path allowlists are enforced in application code via src/domain/endpoint-allowlist.ts.
export const REQUIRED_HOST_PERMISSIONS = [
  "https://chat.zalo.me/*",
  "https://generativelanguage.googleapis.com/*",
  "https://www.googleapis.com/*",
  "https://oauth2.googleapis.com/*"
] as const;

export const REQUIRED_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events.owned"
] as const;

export const EXTENSION_CSP =
  "script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none';";

export const SYNTHETIC_DEV_CLIENT_ID =
  "000000000000-syntheticexampleclientid.apps.googleusercontent.com";

// Prefix must start and end with an alphanumeric character and cannot be dot-only.
const GOOGLE_CLIENT_ID_RE =
  /^[a-zA-Z0-9](?:[a-zA-Z0-9_-]*[a-zA-Z0-9])?\.apps\.googleusercontent\.com$/;
const BASE64_PUBLIC_KEY_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const ManifestBuildEnvSchema = z
  .object({
    oauthClientId: z.string().trim().regex(GOOGLE_CLIENT_ID_RE, "Invalid Google OAuth client_id format"),
    extensionPublicKey: z.string().trim().optional()
  })
  .strict();

export interface ManifestBuildInput {
  readonly oauthClientId?: string;
  readonly extensionPublicKey?: string;
}

export interface ExtensionManifest {
  readonly manifest_version: 3;
  readonly name: string;
  readonly version: string;
  readonly description: string;
  readonly key?: string;
  readonly permissions: readonly string[];
  readonly host_permissions: readonly string[];
  readonly oauth2: {
    readonly client_id: string;
    readonly scopes: readonly string[];
  };
  readonly background: {
    readonly service_worker: string;
    readonly type: "module";
  };
  readonly content_scripts: readonly {
    readonly matches: readonly string[];
    readonly js: readonly string[];
    readonly run_at: "document_idle";
  }[];
  readonly action: {
    readonly default_title: string;
    readonly default_popup: string;
  };
  readonly options_page: string;
  readonly content_security_policy: {
    readonly extension_pages: string;
  };
}

export function buildExtensionManifest(input: ManifestBuildInput = {}): ExtensionManifest {
  const clientId =
    input.oauthClientId === undefined ? SYNTHETIC_DEV_CLIENT_ID : input.oauthClientId;
  const parsed = ManifestBuildEnvSchema.parse({
    oauthClientId: clientId,
    extensionPublicKey: input.extensionPublicKey
  });

  const normalizedKey = parsed.extensionPublicKey ?? "";
  if (
    normalizedKey.length > 0 &&
    (normalizedKey.length % 4 !== 0 || !BASE64_PUBLIC_KEY_RE.test(normalizedKey))
  ) {
    throw new Error("Invalid VITE_EXTENSION_PUBLIC_KEY: must be valid single-line Base64");
  }

  const baseManifest: ExtensionManifest = {
    manifest_version: 3,
    name: "Zalo Smart Scheduler",
    version: "1.0.0",
    description:
      "Detects Vietnamese schedule intent in opted-in Zalo Web chats and creates user-confirmed Google Calendar events.",
    permissions: [...REQUIRED_PERMISSIONS],
    host_permissions: [...REQUIRED_HOST_PERMISSIONS],
    oauth2: {
      client_id: parsed.oauthClientId,
      scopes: [...REQUIRED_OAUTH_SCOPES]
    },
    background: {
      service_worker: "background/service-worker.js",
      type: "module"
    },
    content_scripts: [
      {
        matches: ["https://chat.zalo.me/*"],
        js: ["content/content-entry.js"],
        run_at: "document_idle"
      }
    ],
    action: {
      default_title: "Zalo Smart Scheduler",
      default_popup: "src/ui/popup/index.html"
    },
    options_page: "src/ui/options/index.html",
    content_security_policy: {
      extension_pages: EXTENSION_CSP
    }
  };

  if (normalizedKey.length > 0) {
    return { ...baseManifest, key: normalizedKey };
  }
  return baseManifest;
}
