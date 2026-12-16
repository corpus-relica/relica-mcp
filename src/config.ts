// How the server finds Portal and signs in, read from the environment.

export const DEFAULT_BASE_URL = "http://localhost:2204";

export interface RelicaConfig {
  baseUrl: string;
  username?: string;
  password?: string;
  apiToken?: string;
}

type Env = Record<string, string | undefined>;

function setting(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

/**
 * The settings in `env`. Portal signs in by username: RELICA_USERNAME, or
 * RELICA_EMAIL, its older name, when RELICA_USERNAME isn't set.
 */
export function readConfig(env: Env): RelicaConfig {
  return {
    baseUrl: setting(env, "RELICA_BASE_URL") ?? DEFAULT_BASE_URL,
    username: setting(env, "RELICA_USERNAME") ?? setting(env, "RELICA_EMAIL"),
    password: setting(env, "RELICA_PASSWORD"),
    apiToken: setting(env, "RELICA_API_TOKEN"),
  };
}

export const NO_CREDENTIALS_MESSAGE =
  "Relica needs credentials: set RELICA_API_TOKEN (an srt_ token made on Viewfinder's Settings page), or RELICA_USERNAME and RELICA_PASSWORD.";
