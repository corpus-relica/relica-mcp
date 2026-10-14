#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import axios, { AxiosInstance } from "axios";
import { readFileSync } from "node:fs";
import {
  buildHybridSearchParams,
  SearchTextOptions,
  toSearchResult,
  unwrapPortal,
} from "./search.js";
import { buildPreviewBody, describeModelType, MODEL_TYPES } from "./modelling.js";
import { buildCommitBody, buildScriptBody, MAX_SCRIPT_STEPS } from "./methods.js";

// Configuration interface
interface RelicaConfig {
  baseUrl: string;
  email?: string;
  password?: string;
  apiToken?: string;
}

// API Client class
class RelicaAPIClient {
  private client: AxiosInstance;
  private config: RelicaConfig;
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private isRefreshing = false;
  private pendingRequests: Array<{
    resolve: (token: string) => void;
    reject: (error: any) => void;
  }> = [];

  constructor(config: RelicaConfig) {
    this.config = config;
    this.client = axios.create({
      baseURL: config.baseUrl,
      headers: {
        "Content-Type": "application/json",
      },
    });

    this.client.interceptors.request.use((reqConfig) => {
      if (this.accessToken) {
        reqConfig.headers.Authorization = `Bearer ${this.accessToken}`;
      }
      return reqConfig;
    });

    this.client.interceptors.response.use(
      (response) => response,
      async (error) => {
        const originalRequest = error.config;

        if (
          error.response?.status !== 401 ||
          originalRequest._retry ||
          originalRequest.url === "/auth/refresh" ||
          originalRequest.url === "/auth/login"
        ) {
          return Promise.reject(error);
        }

        originalRequest._retry = true;

        if (this.isRefreshing) {
          return new Promise((resolve, reject) => {
            this.pendingRequests.push({ resolve, reject });
          }).then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return this.client(originalRequest);
          });
        }

        this.isRefreshing = true;

        try {
          const token = await this.refreshAccessToken();
          this.replayPendingRequests(token);
          originalRequest.headers.Authorization = `Bearer ${token}`;
          return this.client(originalRequest);
        } catch (refreshError) {
          this.rejectPendingRequests(refreshError);
          return Promise.reject(refreshError);
        } finally {
          this.isRefreshing = false;
        }
      }
    );
  }

  private async refreshAccessToken(): Promise<string> {
    if (this.refreshToken) {
      try {
        const response = await this.client.post("/auth/refresh", {
          refresh_token: this.refreshToken,
        });
        this.accessToken = response.data.access_token;
        this.refreshToken = response.data.refresh_token;
        return this.accessToken!;
      } catch {
        // Refresh failed — fall through to full re-auth
      }
    }

    this.accessToken = null;
    this.refreshToken = null;
    await this.authenticate();
    return this.accessToken!;
  }

  private replayPendingRequests(token: string) {
    this.pendingRequests.forEach(({ resolve }) => resolve(token));
    this.pendingRequests = [];
  }

  private rejectPendingRequests(error: any) {
    this.pendingRequests.forEach(({ reject }) => reject(error));
    this.pendingRequests = [];
  }

  private async authenticate(): Promise<void> {
    if (!this.config.email || !this.config.password) {
      throw new Error("Email and password required for authentication");
    }

    const response = await this.client.post("/auth/login", {
      username: this.config.email,
      password: this.config.password,
    });

    this.accessToken = response.data.access_token;
    this.refreshToken = response.data.refresh_token;
  }

  async ensureAuthenticated(): Promise<void> {
    if (this.accessToken) return;

    if (this.config.apiToken) {
      this.accessToken = this.config.apiToken;
      return;
    }

    await this.authenticate();
  }

  // Search operations
  async searchText(searchTerm: string, options?: SearchTextOptions) {
    const params = buildHybridSearchParams(searchTerm, options);
    await this.ensureAuthenticated();
    const response = await this.client.get("/generalSearch/hybrid", {
      params,
    });
    return toSearchResult(unwrapPortal(response.data));
  }

  async searchByUID(uid: string) {
    await this.ensureAuthenticated();
    const response = await this.client.get("/generalSearch/uid", {
      params: { uid },
    });
    return unwrapPortal(response.data);
  }

  // Entity operations
  async resolveEntities(uids: number[]) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/concept/entities", { uids });
    return response.data;
  }

  async deleteEntities(uids: number[]) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/concept/entities/delete", { uids });
    return response.data;
  }

  async getSpecializationHierarchy(uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.get(`/concept/specialization-hierarchy/${uid}`);
    return response.data;
  }

  async getEntityCategory(uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.get("/retrieveEntity/category", {
      params: { uid },
    });
    return response.data;
  }

  async getEntityType(uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.get("/retrieveEntity/type", {
      params: { uid },
    });
    return response.data;
  }

  async getEntityCollections() {
    await this.ensureAuthenticated();
    const response = await this.client.get("/retrieveEntity/collections");
    return unwrapPortal(response.data);
  }

  // Owned collections (#1288); refusals are HTTP 400/403/404/409/422
  async createCollection(name: string, description?: string) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/api/collections", {
      name,
      ...(description !== undefined && { description }),
    });
    return unwrapPortal(response.data);
  }

  async getCollectionReferences(uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.get(`/api/collections/${uid}/references`);
    return unwrapPortal(response.data);
  }

  async emptyCollection(uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.post(`/api/collections/${uid}/empty`);
    return unwrapPortal(response.data);
  }

  async dropCollection(uid: number, confirmReferences?: boolean) {
    await this.ensureAuthenticated();
    const response = await this.client.delete(`/api/collections/${uid}`, {
      params: confirmReferences ? { confirmReferences: "true" } : undefined,
    });
    return unwrapPortal(response.data);
  }

  // Fact operations
  async getClassifiedFacts(uid: string, recursive?: boolean) {
    await this.ensureAuthenticated();
    const response = await this.client.get("/fact/classified", {
      params: { uid, recursive },
    });
    return response.data;
  }

  async relateFact(
    lh_object_uid: number,
    rel_type_uid: number,
    rh_object_uid: number,
    options?: {
      partial_definition?: string;
      full_definition?: string;
      collection_uid?: number;
      collection_name?: string;
    }
  ) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/fact/relate", {
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
      ...options,
    });
    return response.data;
  }

  async unrelateFact(lh_object_uid: number, rel_type_uid: number, rh_object_uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/fact/unrelate", {
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
    });
    return response.data;
  }

  async getRelatedSubtypesCone(lh_object_uid: number, rel_type_uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.get("/fact/related-subtypes-cone", {
      params: { lh_object_uid, rel_type_uid },
    });
    return response.data;
  }

  async submitFactBatch(facts: any[]) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/fact/submit-batch", {
      facts,
    });
    return unwrapPortal(response.data);
  }

  async getAllRelatedFacts(uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.get("/fact/all-related", {
      params: { uid },
    });
    return response.data;
  }

  async getFactsRelatingEntities(uid1: number, uid2: number) {
    await this.ensureAuthenticated();
    const response = await this.client.get("/fact/between", {
      params: { uid1, uid2 },
    });
    return response.data;
  }

  async getSubtypes(uid: string) {
    await this.ensureAuthenticated();
    const response = await this.client.get("/fact/subtypes", {
      params: { uid },
    });
    return response.data;
  }

  async getSubtypesCone(uid: string) {
    await this.ensureAuthenticated();
    const response = await this.client.get("/fact/subtypes-cone", {
      params: { uid },
    });
    return response.data;
  }

  // Model operations
  async getModel(uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.get(`/model/${uid}`);
    return response.data;
  }

  async getIndividualModel(uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.get(`/model/individual/${uid}`);
    return response.data;
  }

  async getTemporalModel(uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.get(`/model/individual/location-in-time/${uid}`);
    return response.data;
  }

  async getKindModel(uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.get(`/model/kind/${uid}`);
    return response.data;
  }

  async getModelsClassifiedAs(uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.get(`/model/kinds/classified-as/${uid}`);
    return response.data;
  }

  async pullModel(rootUid: number, spec: any) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/model/pull", {
      rootUid,
      spec,
    });
    return response.data;
  }

  async scaffoldModel(spec: any, payload: any, options?: any) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/model/scaffold", {
      spec,
      payload,
      options,
    });
    return response.data;
  }

  async previewModel(modelType: unknown, payload: unknown) {
    const body = buildPreviewBody(modelType, payload);
    await this.ensureAuthenticated();
    const response = await this.client.post("/model/preview", body);
    return unwrapPortal(response.data);
  }

  async persistModel(factDrafts: any[]) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/model/persist", {
      drafts: factDrafts,
    });
    return response.data;
  }

  // Kinds operations
  async getKinds(options?: {
    sort?: [string, string];
    range?: [number, number];
    filter?: any;
  }) {
    await this.ensureAuthenticated();
    const params: any = {};
    if (options?.sort) params.sort = JSON.stringify(options.sort);
    if (options?.range) params.range = JSON.stringify(options.range);
    if (options?.filter) params.filter = JSON.stringify(options.filter);
    
    const response = await this.client.get("/kinds", { params });
    return response.data;
  }

  // Query operations
  async executeQuery(query: string, options?: { page?: number; pageSize?: number }) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/query/execute", {
      query,
      ...options,
    });
    return response.data;
  }

  async validateQuery(query: string) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/query/validate", { query });
    return response.data;
  }

  // Method operations
  async invokeMethod(entityUid: number, methodName: string, params?: Record<string, unknown>, collectionUid?: number) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/method/invoke", {
      entityUid,
      methodName,
      ...(params && { params }),
      ...(collectionUid !== undefined && { collectionUid }),
    });
    return response.data;
  }

  async dryRunMethod(entityUid: number, methodName: string, params?: Record<string, unknown>, collectionUid?: number) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/method/dry-run", {
      entityUid,
      methodName,
      ...(params && { params }),
      ...(collectionUid !== undefined && { collectionUid }),
    });
    return unwrapPortal(response.data);
  }

  // Method scripts: a failing step or a refused commit is data (201), not an error
  async dryRunScript(steps: unknown, collectionUid?: unknown) {
    await this.ensureAuthenticated();
    const response = await this.client.post(
      "/method/dry-run-script",
      buildScriptBody(steps, collectionUid)
    );
    return unwrapPortal(response.data);
  }

  async commitScript(steps: unknown, collectionUid: unknown, key: unknown) {
    await this.ensureAuthenticated();
    const response = await this.client.post(
      "/method/commit-script",
      buildCommitBody(steps, collectionUid, key)
    );
    return unwrapPortal(response.data);
  }

  async listMethods(uid: number, forIndividuals?: boolean) {
    await this.ensureAuthenticated();
    const response = await this.client.get(`/method/list/${uid}`, {
      params: forIndividuals ? { forIndividuals: "true" } : undefined,
    });
    return unwrapPortal(response.data);
  }

  async listAllMethods() {
    await this.ensureAuthenticated();
    const response = await this.client.get("/method/all");
    return response.data;
  }

  // Environment operations
  async getEnvironment(userId: number, uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.get("/environment/retrieve", {
      params: { userId, uid },
    });
    return response.data;
  }

  // Health check
  async healthCheck() {
    const response = await this.client.get("/health");
    return response.data;
  }
}

// A script's steps, as Portal's MethodScriptStepSchema takes them
const SCRIPT_STEPS_SCHEMA = {
  type: "array",
  minItems: 1,
  maxItems: MAX_SCRIPT_STEPS,
  description: "Method calls, run in order",
  items: {
    type: "object",
    properties: {
      let: {
        type: "string",
        description: "Optional name for this step's return values, read by later steps as $name / $name.key",
      },
      target: {
        type: ["integer", "string"],
        description: "UID of the entity to call the method on, or a reference: $name or $name.key",
      },
      method: {
        type: "string",
        description: "Method name (from list_methods)",
      },
      args: {
        type: "object",
        description: "Optional arguments by param name; a value may be a reference ($name, $name.key; $$ for a literal $)",
      },
    },
    required: ["target", "method"],
  },
};

// Reported to clients; read from package.json (one level above dist/) so it can't drift
const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8")
);

// MCP Server
const server = new Server(
  {
    name: "relica-mcp",
    version,
  },
  {
    capabilities: {
      tools: {},
    },
    instructions: `RELICA is a semantic knowledge graph built on Gellish. All knowledge is stored as facts (subject-predicate-object triples). Relations and aspects are full entities with their own UIDs, not edge labels or key-value pairs.

STRUCTURE: Kind hierarchy (taxonomic spine) via relation 1146 (specialization). Root is 730000 (anything). Individuals attach to kinds via 1225 (classification). All other relations are lateral connections.

QUINTESSENTIAL TYPES — six roots that determine method dispatch:
  730044 physical object | 790229 aspect | 193671 occurrence
  160170 role | 2850 relation | 790123 state
Inferred via the 1146/1225 chain; get_entity_category retrieves it ('information' 970002 is reported separately but dispatches as aspect).

KIND vs INDIVIDUAL: 1146 fact → kind (type/class). 1225 fact → individual (instance). Use get_entity_type to check.

KEY PREDICATES: 1146 specialization (kind→parent) | 1225 classification (individual→kind) | 1727 aspect possession (entity→aspect)

TRAVERSAL PATTERN: search_text (find UIDs; one ranked hit per thing with nature, category, parents; values like colours/units only via valuesOf) → get_entity_category (quintessential type) → get_model (full structure) → list_methods (what it offers). get_specialization_hierarchy walks the taxonomy. get_all_related_facts: lateral facts (no 1146; [] if taxonomy-only). get_facts_relating_entities connects two entities.

WRITING INDIVIDUALS: list_methods (forIndividuals on the kind) → dry_run_script → review → commit_script. invoke_method = one step, unreviewed.

SELF-DESCRIBING: unsure what a UID means? Look it up: search_by_uid or get_model.

ASPECTS: Properties are entities, not key-value pairs. A qualified aspect (color=blue) is: entity →1727→ aspect-entity →1225→ color-kind →5020→ blue-value. Quantified aspects use 5025 with a unit-of-measure.

RELATIONS: Relation kinds define role-1 (4731) and role-2 (4733) positions. Relations may have synonyms (1981) and inverse phrases (1986) that reverse LH/RH.`,
  }
);

// Get config from environment
const config: RelicaConfig = {
  baseUrl: process.env.RELICA_BASE_URL || "http://localhost:2204",
  email: process.env.RELICA_EMAIL,
  password: process.env.RELICA_PASSWORD,
  apiToken: process.env.RELICA_API_TOKEN,
};

const client = new RelicaAPIClient(config);

// Register tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      // Search tools
      {
        name: "search_text",
        description: "Find things by name or meaning. Start here when you have a term but no UID. Ranked, typo-tolerant search over every name a thing has (own name, synonym, abbreviation, code, symbol), plus things whose meaning is close to the term: a description or related word ('a vehicle for passengers', 'worker') can find a thing none of whose names match (car, employee). Name matches come first, then meaning matches. Answers one hit per thing, best first: {hits: [{uid, name, matchedName, matchedVia, score, nature, category, definition, parents}], retrieval: {vectors}}.\n- retrieval.vectors: used | skipped | unavailable. Unavailable: meaning search couldn't run this time, so only names were searched and a miss proves less.\n- matchedName/matchedVia: the name that matched and the relation carrying it (1146/1225/1726 own name, 1981 synonym, 5523 symbol); for a meaning match, the thing's own name.\n- nature: kind | individual | qualification (a value) | anything. category: quintessential type.\n- parents: a kind's supertypes (via 1146), an individual's kind (1225), a value's kind (1726). Use them to tell homonyms apart ('table': list, symbol or artefact).\n- definition: partial definition, \"\" if none.\nVALUES ARE HIDDEN: qualitative and quantitative values (colours, units, currencies) never appear unless valuesOf names the kind they qualify or quantify, e.g. 'blue' with valuesOf 550003 (colour); units with valuesOf 1733 (scale).\nNumbers match only by their exact name; dates, points and periods in time never match.\nScope is your collections; collectionUID narrows matching to one. kindUID gives kinds only; use individualsOf for instances (e.g. someone's car).",
        inputSchema: {
          type: "object",
          properties: {
            searchTerm: {
              type: "string",
              description: "Any name of the thing (its own name, a synonym, abbreviation, code or symbol), or a short description of it. Typos are tolerated.",
            },
            limit: {
              type: "integer",
              description: "How many hits, best first (default 10, max 100)",
            },
            kindUID: {
              type: "integer",
              description: "Only this kind and its subtypes (kinds, not individuals), e.g. 730044 physical object. Not with individualsOf.",
            },
            individualsOf: {
              type: "integer",
              description: "Only individuals classified under this kind or its subtypes. Not with kindUID.",
            },
            valuesOf: {
              type: "integer",
              description: "Search the values of this kind and its subtypes (values are hidden otherwise), e.g. 1733 for units of measure",
            },
            collectionUID: {
              type: "integer",
              description: "Only names stored in this collection match (global/library names drop out). Must be one of your collections, or the call errors.",
            },
          },
          required: ["searchTerm"],
        },
      },
      {
        name: "search_by_uid",
        description: "Look up a specific entity by its UID. Use when you already have a UID and need to confirm it exists, get its name, or see its definition. Faster than search_text when the UID is known.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "string",
              description: "UID to search for",
            },
          },
          required: ["uid"],
        },
      },
      // Entity tools
      {
        name: "resolve_entities",
        description: "Batch-resolve multiple UIDs to their full entity records. Use when you have several UIDs from query results or traversal and need to hydrate them all at once. More efficient than calling search_by_uid repeatedly.",
        inputSchema: {
          type: "object",
          properties: {
            uids: {
              type: "array",
              items: { type: "number" },
              description: "Array of entity UIDs to resolve",
            },
          },
          required: ["uids"],
        },
      },
      {
        name: "get_specialization_hierarchy",
        description: "Get the full supertype chain (taxonomy) for an entity, ordered from most specific to most general (ending near 730000 'anything'). Use to understand where a kind sits in the ontology and to discover inherited structure via 1146 (specialization) relations.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "number",
              description: "Entity UID",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "get_entity_category",
        description: "Determine which quintessential type an entity belongs to. Returns one of: 'physical object' (730044), 'aspect' (790229), 'information' (970002, a refinement of aspect — documents/notes/datasets), 'occurrence' (193671), 'role' (160170), 'relation' (2850), 'state' (790123), or 'anything' (no match). Walks the classification/specialization chain to find the root branch. Note: 'information' and 'role' are both ⊂ aspect but reported as their own category; for method dispatch they still resolve as aspect. Use to orient yourself before choosing traversal tools.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "number",
              description: "Entity UID",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "get_entity_type",
        description: "Determine whether an entity is a 'kind' (has 1146 specialization fact), 'individual' (has 1225 classification fact), or 'qualification' (has 1726 fact). Distinct from get_entity_category which returns the ontological root bucket. Use to decide between get_kind_model and get_individual_model.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "number",
              description: "Entity UID",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "get_entity_collections",
        description: "List the collections you can see (uid, name, description, factCount), each marked: isOwned (yours), isDefault (your default), isPublic (readable by everyone), writable (you may create facts there). Where methods write: collectionUid on invoke_method, dry_run_script and commit_script must be your isDefault or an isOwned collection, not merely writable (an admin sees writable on collections they don't own). Who may empty_collection or drop_collection: a non-admin only one that is isOwned, not isPublic and not isDefault; an admin also a public one, never their own default. Also the place to pick meta.collection for preview_model.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "create_collection",
        description: "Create a private collection you own: a place to try things that can be thrown away. Answers {uid, name, description}; it is isOwned in get_entity_collections at once. Pass its uid as collectionUid to invoke_method or commit_script to write there. Dropping or emptying it later undoes only what was ADDED in it: a rename, a reclassification, a method's deprecate: or any other change to things outside it stays. Keep experiments meant to be dropped additive.",
        inputSchema: {
          type: "object",
          properties: {
            name: {
              type: "string",
              description: "Collection name (non-empty)",
            },
            description: {
              type: "string",
              description: "Optional description",
            },
          },
          required: ["name"],
        },
      },
      {
        name: "collection_references",
        description: "What dropping or emptying a collection would leave dangling: facts in OTHER collections (that you can see) using things defined only in this one, i.e. every defining 1146/1225/1726 fact of the thing sits here. Answers {uid, count, examples} (up to 10 facts, lowest fact UID first, with lh/rel/rh names). Look before drop_collection with confirmReferences, and before empty_collection, which doesn't check. Allowed on a collection you own (an admin: any you can see), your default included.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "number",
              description: "Collection UID",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "empty_collection",
        description: "Delete every fact in a collection but keep the collection (its classification and memberships). Who may: a non-admin only a collection that is isOwned, not isPublic and not isDefault (see get_entity_collections); an admin also a public one, never their own default. NO reference check, unlike drop_collection: facts in other collections that use things defined here are left dangling, so call collection_references first. Undoes only what was ADDED in the collection; changes to things outside it stay. Answers {uid, name, deletedFactCount}.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "number",
              description: "Collection UID",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "drop_collection",
        description: "Delete a collection and all its facts. Who may: a non-admin only a collection that is isOwned, not isPublic and not isDefault (see get_entity_collections); an admin also a public one, never their own default. Refused (409) when facts in other collections use things defined only in this one, unless confirmReferences is true: call collection_references first and confirm only if leaving those facts dangling is acceptable. Undoes only what was ADDED in the collection: a rename, a reclassification, a method's deprecate: or any other change to things outside it stays. Answers deletedCollection {uid, name} and affectedFacts {count}.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "number",
              description: "Collection UID",
            },
            confirmReferences: {
              type: "boolean",
              description: "Drop even though facts in other collections use things defined only in it",
            },
          },
          required: ["uid"],
        },
      },
      // Fact tools
      {
        name: "get_classified_facts",
        description: "Get all individuals classified under a kind via 1225 (classification) facts. For example, get all pump instances classified under the 'pump' kind. Set recursive=true to include instances of all sub-kinds in the hierarchy.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "string",
              description: "Entity UID",
            },
            recursive: {
              type: "boolean",
              description: "Include all subtypes of the entity",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "relate_fact",
        description: "Create a single fact (subject-predicate-object triple). The rel_type_uid must be a valid relation UID — use search_text or get_subtypes_cone on 2850 to discover relation types. Core bootstrapping predicates: 1146 (specialization), 1225 (classification), 1727 (aspect possession). Use submit_fact_batch instead when asserting multiple facts.",
        inputSchema: {
          type: "object",
          properties: {
            lh_object_uid: {
              type: "number",
              description: "Left-hand object UID (subject)",
            },
            rel_type_uid: {
              type: "number",
              description: "Relation type UID (predicate)",
            },
            rh_object_uid: {
              type: "number",
              description: "Right-hand object UID (object)",
            },
            partial_definition: {
              type: "string",
              description: "Optional partial definition of this relationship",
            },
            full_definition: {
              type: "string",
              description: "Optional full definition of this relationship",
            },
            collection_uid: {
              type: "number",
              description: "Optional collection UID to scope this fact to",
            },
            collection_name: {
              type: "string",
              description: "Optional collection name",
            },
          },
          required: ["lh_object_uid", "rel_type_uid", "rh_object_uid"],
        },
      },
      {
        name: "unrelate_fact",
        description: "Delete an existing fact (subject-predicate-object triple). Use get_model or get_classified_facts first to confirm the fact exists before deleting. Requires the exact lh_object_uid, rel_type_uid, and rh_object_uid of the fact to remove.",
        inputSchema: {
          type: "object",
          properties: {
            lh_object_uid: {
              type: "number",
              description: "Left-hand object UID",
            },
            rel_type_uid: {
              type: "number",
              description: "Relation type UID",
            },
            rh_object_uid: {
              type: "number",
              description: "Right-hand object UID",
            },
          },
          required: ["lh_object_uid", "rel_type_uid", "rh_object_uid"],
        },
      },
      {
        name: "get_related_subtypes_cone",
        description: "Get facts where the relation type matches rel_type_uid OR any of its subtypes (the full subtype cone). Use for polymorphic queries — e.g., find all 'has as part' variants including specialized part-of relations. Equivalent to a subtype-inclusive relation filter.",
        inputSchema: {
          type: "object",
          properties: {
            lh_object_uid: {
              type: "number",
              description: "Left-hand object UID",
            },
            rel_type_uid: {
              type: "number",
              description: "Relation type UID",
            },
          },
          required: ["lh_object_uid", "rel_type_uid"],
        },
      },
      {
        name: "get_all_related_facts",
        description: "Retrieve the ontological/instance-model facts where an entity participates, as either subject (LH) or object (RH) — classifications, aspects, involvements, and other lateral relations. NOTE: taxonomic facts (1146 specialization and its subtypes) are excluded by design, since an entity may have very many direct subtypes; an entity whose only facts are specializations will return an empty list here even though it exists. Use get_specialization_hierarchy for the supertype chain and get_subtypes / get_subtypes_cone for subtypes. For facts filtered by a specific relation type, use get_related_subtypes_cone instead.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "number",
              description: "Entity UID to retrieve all related facts for",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "get_facts_relating_entities",
        description: "Find all facts that connect two specific entities. Returns facts where uid1 and uid2 both participate, regardless of which is subject (LH) or object (RH). Use this to understand the relationship between two known entities — for example, how a pump and its impeller are connected.",
        inputSchema: {
          type: "object",
          properties: {
            uid1: {
              type: "number",
              description: "First entity UID",
            },
            uid2: {
              type: "number",
              description: "Second entity UID",
            },
          },
          required: ["uid1", "uid2"],
        },
      },
      {
        name: "submit_fact_batch",
        description:
          "Persist multiple facts at once. Use instead of repeated relate_fact calls when asserting several triples. Each fact requires lh_object_uid, rel_type_uid, rh_object_uid; optional fields (partial_definition, collection_uid, etc.) mirror relate_fact. Example: facts: [{ lh_object_uid: 101, rel_type_uid: 1225, rh_object_uid: 730044 }, { lh_object_uid: 102, rel_type_uid: 1146, rh_object_uid: 730044 }]. UIDs 1-100 are temporary: each becomes one new UID across the batch. To write a preview_model preview, pass its facts as-is.",
        inputSchema: {
          type: "object",
          properties: {
            facts: {
              type: "array",
              description: "Array of fact objects to persist",
              items: {
                type: "object",
                required: [
                  "lh_object_uid",
                  "rel_type_uid",
                  "rh_object_uid",
                ],
                properties: {
                  lh_object_uid: {
                    type: "number",
                    description: "Subject entity UID",
                  },
                  rel_type_uid: {
                    type: "number",
                    description: "Relation type UID (predicate)",
                  },
                  rh_object_uid: {
                    type: "number",
                    description: "Object entity UID",
                  },
                  lh_object_name: {
                    type: "string",
                    description:
                      "Subject name (auto-resolved if omitted)",
                  },
                  rel_type_name: {
                    type: "string",
                    description:
                      "Relation name (auto-resolved if omitted)",
                  },
                  rh_object_name: {
                    type: "string",
                    description:
                      "Object name (auto-resolved if omitted)",
                  },
                  partial_definition: {
                    type: "string",
                    description: "Short definition of this relationship",
                  },
                  full_definition: {
                    type: "string",
                    description: "Full definition",
                  },
                  collection_uid: {
                    type: "number",
                    description: "Collection UID to scope this fact",
                  },
                  collection_name: {
                    type: "string",
                    description: "Collection name",
                  },
                  language_uid: {
                    type: "number",
                    description: "Language UID",
                  },
                  language: {
                    type: "string",
                    description: "Language name",
                  },
                  approval_status: {
                    type: "string",
                    description:
                      "Approval status (default: accepted)",
                  },
                  author: {
                    type: "string",
                    description:
                      "Author (injected from auth token if omitted)",
                  },
                  remarks: {
                    type: "string",
                    description: "Free-text remarks",
                  },
                  effective_from: {
                    type: "string",
                    description:
                      "Effective-from date (ISO 8601)",
                  },
                },
              },
            },
          },
          required: ["facts"],
        },
      },
      {
        name: "get_subtypes",
        description: "Get direct children (depth=1) of a kind via 1146 (specialization). Returns only immediate subtypes, not the full tree. Use get_subtypes_cone for the complete recursive hierarchy.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "string",
              description: "Entity UID",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "get_subtypes_cone",
        description: "Get the complete recursive subtype tree rooted at a kind. Equivalent to the 'v' (subtype cone) operator in GEL queries. Use to enumerate all specializations of a concept — e.g., all subtypes of 2850 (relation) to discover available relation types.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "string",
              description: "Entity UID",
            },
          },
          required: ["uid"],
        },
      },
      // Model tools
      {
        name: "get_model",
        description: "Get the semantic model for any entity, auto-detecting whether it is a kind or individual. Use this when you don't know the entity's type — it runs the type detection waterfall (1146=kind, 1225=individual, 1726=aspect) and dispatches to the appropriate model retriever. Use get_kind_model or get_individual_model directly when you already know the entity type to skip detection.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "number",
              description: "Entity UID",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "get_individual_model",
        description: "Get the semantic model for an individual entity (one that has a 1225 classification fact). Returns classifications, aspects, and relationships. Use when you know the entity is an individual — otherwise use get_model for auto-detection. See also get_models_classified_as for the inverse (all individuals of a kind).",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "number",
              description: "Individual entity UID",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "get_temporal_model",
        description: "Get time-related attributes for an individual entity (occurrence/event). Returns location-in-time data such as start/end dates and temporal relationships. Use for entities in the occurrence quintessential type (193671) that have time-based structure.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "number",
              description: "Individual temporal entity UID",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "get_kind_model",
        description: "Get the semantic model for a kind entity (one that has a 1146 specialization fact). Returns supertype chain, subtypes, defined aspects, and relationships. Use when you know the entity is a kind — otherwise use get_model for auto-detection.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "number",
              description: "Kind entity UID",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "get_models_classified_as",
        description: "Get all individual models classified under a kind (via 1225), including instances of sub-kinds. The inverse of get_individual_model — given a kind UID, returns all its instances. Use to enumerate concrete entities of a type (e.g., all pumps, all sensors).",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "number",
              description: "Kind UID to get classified models for",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "pull_model",
        description: "Fetch an entity with a custom-shaped projection defined by a Pull spec. Use when get_model returns too much or too little data and you need specific relation paths traversed. The spec parameter is a nested object describing which relations to follow and what fields to return. The _taxonomy field is always included in results. For standard full models, prefer get_model instead.",
        inputSchema: {
          type: "object",
          properties: {
            rootUid: {
              type: "number",
              description: "UID of the root entity to pull",
            },
            spec: {
              type: "object",
              description: "Pull specification defining the desired data shape",
            },
          },
          required: ["rootUid", "spec"],
        },
      },
      {
        name: "scaffold_model",
        description:
          "Step 1 of the raw-draft path (for typed modelling forms use preview_model instead): transforms a domain object into fact drafts without persisting. Requires `spec` (PullSpec defining structure) and `payload` (values + entity UIDs). New entities need `_uid` in range 1-99 (temp, resolved at persist). Use `spec._type: [relUid, targetUid]` to set the root classification/specialization fact. KIND CREATION: spec `{ _type: [1146, 730044], name: { _field: \"lh_object_name\" } }` with payload `{ _uid: 1, name: \"note\" }` produces a specialization-of-physical-object draft. INDIVIDUAL CREATION: use `_type: [1225, kindUid]`. Common parent UIDs: 730044 (physical object), 790229 (aspect), 193671 (occurrence). Commit the drafts with persist_model.",
        inputSchema: {
          type: "object",
          properties: {
            spec: {
              type: "object",
              description:
                "PullSpec defining the structure. Use _type: [relUid, targetUid] for root fact. Use _field to map payload keys to fact fields.",
            },
            payload: {
              type: "object",
              description:
                "Values for the spec. Must include _uid (1-99 for new entities). Keys match _field references in the spec.",
            },
            options: {
              type: "object",
              description:
                "Optional. Supports useUidService (boolean), placeholderStart/placeholderEnd (number), rootUid (number).",
            },
          },
          required: ["spec", "payload"],
        },
      },
      {
        name: "describe_model_type",
        description:
          "Shapes of the modelling form payloads preview_model takes. Without modelType: every type with a one-line summary (define a kind of physical object, classify an individual, add a name, relate two things...). With modelType: its JSON Schema plus a description of what the form makes and what each field means. Call before building a preview_model payload.",
        inputSchema: {
          type: "object",
          properties: {
            modelType: {
              type: "string",
              enum: MODEL_TYPES,
              description: "The payload type to describe; omit to list them all.",
            },
          },
        },
      },
      {
        name: "preview_model",
        description:
          "Preview what a modelling form payload would write, without writing anything. Takes a modelType and its payload, the typed shapes Viewfinder's modelling forms send. Get the shape and field meanings from describe_model_type first: Clarity2 refuses a payload that doesn't match its schema, naming each bad field.\n" +
          "Answers {modelType, facts, validation, factCheck}:\n" +
          "- facts: the rows that would be written.\n" +
          "- validation: Clarity2's errors and warnings, e.g. 'Pick the relation.'; errors block the write and leave facts empty.\n" +
          "- factCheck: Archivist's dry run, only once validation passes (status checked | unavailable); rejected rows carry reasons.\n" +
          "PAYLOADS: every payload needs meta: {collection: {uid, name}}, the collection the facts go to (list yours with get_entity_collections). New things take temp UIDs 1-100; a UID of 0 is a pick left empty. Refer to existing things by UID; their names come from the graph.\n" +
          "TO WRITE: pass the preview's facts as-is to submit_fact_batch, which resolves the temp UIDs. scaffold_model / persist_model are a separate raw-draft path.",
        inputSchema: {
          type: "object",
          properties: {
            modelType: {
              type: "string",
              enum: MODEL_TYPES,
              description: "Which form payload this is.",
            },
            payload: {
              type: "object",
              description:
                "The payload for modelType, as describe_model_type gives it (modelType inside it may be omitted).",
            },
          },
          required: ["modelType", "payload"],
        },
      },
      {
        name: "persist_model",
        description:
          "Step 2 of the raw-draft path: commit scaffold_model's fact drafts using upsert logic. This is a write operation — facts become part of the knowledge graph. To write a preview_model preview, use submit_fact_batch instead.",
        inputSchema: {
          type: "object",
          properties: {
            factDrafts: {
              type: "array",
              items: { type: "object" },
              description:
                "Array of fact draft objects to persist (the facts array from scaffold_model output, not preview_model's).",
            },
          },
          required: ["factDrafts"],
        },
      },
      // Kinds tools
      {
        name: "get_kinds",
        description: "Browse the taxonomy — returns a paginated list of kind entities (those with 1146 specialization facts). Use sort/filter to find concept UIDs by name when search_text returns too many results. Useful for exploring the ontological structure.",
        inputSchema: {
          type: "object",
          properties: {
            sort: {
              type: "array",
              items: { type: "string" },
              description: "Sort parameters as [field, order], e.g. ['lh_object_name', 'ASC']",
            },
            range: {
              type: "array",
              items: { type: "number" },
              description: "Pagination range as [skip, pageSize], e.g. [0, 10]",
            },
            filter: {
              type: "object",
              description: "Filter parameters",
            },
          },
        },
      },
      // Environment tools
      {
        name: "get_environment",
        description: "Get a user's working-memory environment from the Aperture service. Environments are session-scoped contexts that track a user's current working state. Requires both a userId and an environment UID.",
        inputSchema: {
          type: "object",
          properties: {
            userId: {
              type: "number",
              description: "User ID",
            },
            uid: {
              type: "number",
              description: "Environment UID",
            },
          },
          required: ["userId", "uid"],
        },
      },
      // Query tools
      {
        name: "execute_query",
        description: `Execute a GEL (Gellish Expression Language) query against the knowledge graph.

GEL syntax reference:
- Core pattern: LH > REL > RH (subject > predicate > object)
- Entities: UID.TERM (e.g. 101.Pump A) or just UID (e.g. 101)
- Query unknowns: ? for anonymous, N.? for named placeholders (e.g. 1.?, 2.?)
- Supertype lineage: ^UID (e.g. ^40043.pump — all supertypes of pump)
- Subtype cone: vUID (e.g. v40043.pump — all subtypes of pump)
  - Depth limit: v1.UID (direct only), v1-3.UID (levels 1-3)
- Exact match: =UID (e.g. 101 > =4800 > ? — relation 4800 only, NO subtype
  expansion; by default every concrete UID also matches its subtype cone).
  Valid in any position; essential when results feed a destructive step.
- Boolean: | for statement OR, || for block OR, implicit AND between lines
- Metadata: @KEY=VALUE prefix (e.g. @INTENTION=question)
- Nested: LH > REL > (RH1, RH2, RH3) expands to three facts
- Values: UID.value with unit, "string", 2023-04-15 date, true/false

Query examples:
  101.Pump A > 1190.has as part > ?          — what parts does Pump A have?
  ? > 1190.has as part > 201.Impeller        — what has Impeller as part?
  101 > 1190 > 1.?                           — parts of 101, named as placeholder 1
  1.? > 5935 > 40043.bearing                 — is placeholder 1 classified as bearing?
  ^40043.pump                                — supertype hierarchy of pump
  v1.40043.pump > 1190 > ?                   — parts of direct pump subtypes`,
        inputSchema: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: "GEL query string",
            },
            page: {
              type: "number",
              description: "Page number (1-indexed, default: 1)",
            },
            pageSize: {
              type: "number",
              description: "Results per page (default: 50)",
            },
          },
          required: ["query"],
        },
      },
      {
        name: "validate_query",
        description: "Validate GEL query syntax without executing. Use this to check a query for syntax errors before running execute_query. Returns whether the query is valid and any error messages.",
        inputSchema: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: "GEL query string to validate",
            },
          },
          required: ["query"],
        },
      },
      // Method tools
      {
        name: "list_methods",
        description: "List the methods an entity offers: each with name, params (name, type, required), returns (the keys a script reads as $name.key), definedOn and inherited. Sides: a kind is offered only its OWN methods (create, createKind, getSubtypes, rename …); what its individuals are offered (makePartOf, addQualifiedAspect, getParts …) is listed with forIndividuals: true on the kind, the menu for a thing you are about to create. An individual is offered its kind's individual methods. A call on the wrong side is refused (422), naming where the method belongs. A method is offered on the kind it is mounted on and that kind's subtypes, and it is mounted on the kind it is ABOUT (drives on social entity, connect on connection assembly), so a thing isn't offered methods that don't fit it. Call this before invoke_method, dry_run_method or a script.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "number",
              description: "Entity UID to list methods for",
            },
            forIndividuals: {
              type: "boolean",
              description: "On a kind: list what its individuals are offered instead of the kind's own methods",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "list_all_methods",
        description: "List all registered method definitions across the entire knowledge graph. Unlike list_methods (which shows methods available on a specific entity), this returns the full global registry of every method definition. Use to discover what methods exist before targeting a specific entity. Each entry has the method's entityUid, name, params, returns, dsl, the kind it is mounted on (kindUid, kindName) and its side, wiringType: static = a method of the kind itself, instance = a method of the kind's individuals (see list_methods' forIndividuals).",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "dry_run_method",
        description: "Try one method call without writing anything: takes invoke_method's input and answers what the call would do: wouldCreate and wouldDelete (the facts), returnMap (its return values, hydrated) and validation (what Submit's check says about wouldCreate; a report only). A method that fails is a tool error (422), as with invoke_method, e.g. a call on the wrong side (see list_methods). UIDs a dry run mints are burned: invoke_method then makes the new things with different UIDs. For several calls, or to commit exactly what you reviewed, use dry_run_script and commit_script.",
        inputSchema: {
          type: "object",
          properties: {
            entityUid: {
              type: "number",
              description: "UID of the entity to call the method on",
            },
            methodName: {
              type: "string",
              description: "Name of the method (from list_methods)",
            },
            params: {
              type: "object",
              description: "Optional arguments, by param name",
            },
            collectionUid: {
              type: "number",
              description: "Optional collection the facts would go to: your default or one you own (isDefault / isOwned in get_entity_collections)",
            },
          },
          required: ["entityUid", "methodName"],
        },
      },
      {
        name: "dry_run_script",
        description: "Dry-run several method calls as one script; nothing is written. CHECK ok IN THE ANSWER, not the status: a failing step is data (ok: false, failedStep {index, let, target, method, message}), not a tool error. Steps run in order. A step's target is a UID or a reference to an earlier named step: $name (its first return value) or $name.key (a named one, from list_methods' returns); args values may be references too, and $$ is a literal $. A reference to an unknown or later step is refused (422) before anything runs; a malformed step is 400; at most 500 steps. Answers each step's wouldCreate, wouldDelete, values (UIDs) and returnMap (hydrated), the netted wouldCreate / wouldDelete, validation (Submit's check on them: a report here, enforced by the commit) and, when ok, a key. To write it, send the SAME steps and collectionUid with that key to commit_script. UIDs a dry run mints are burned: the commit makes the new things with different UIDs.",
        inputSchema: {
          type: "object",
          properties: {
            steps: SCRIPT_STEPS_SCHEMA,
            collectionUid: {
              type: "number",
              description: "Optional collection to write to: your default (when omitted) or one you own (isDefault / isOwned in get_entity_collections)",
            },
          },
          required: ["steps"],
        },
      },
      {
        name: "commit_script",
        description: "Commit a script you dry-ran: the SAME steps and collectionUid, plus the key dry_run_script answered. The steps run again in one transaction that commits only if every step runs, they write what the dry run showed (same key) and Submit's check passes. CHECK outcome IN THE ANSWER (the status is a success either way):\n- committed: written; created, deleted, each step's values and returnMap, validation.\n- refused: NOTHING was written. reason: failed-step; changed (the graph or the script moved since the dry run: dry-run again and review); invalid (Submit's check refused it); timeout; busy (one script commit runs at a time: try again shortly).\n- uncertain: it may or may not have been written. CHECK THE GRAPH (e.g. search_text for the names it creates) BEFORE COMMITTING AGAIN: a blind retry makes every new thing twice.\nCan take up to 120 s. A missing key or a malformed step is a tool error (400).",
        inputSchema: {
          type: "object",
          properties: {
            steps: SCRIPT_STEPS_SCHEMA,
            collectionUid: {
              type: "number",
              description: "The dry run's collectionUid, if it had one",
            },
            key: {
              type: "string",
              description: "The key from dry_run_script's answer for these same steps",
            },
          },
          required: ["steps", "key"],
        },
      },
      {
        name: "invoke_method",
        description: "Call a method on an entity and WRITE what it does. Methods are defined in the graph and found with list_methods (mind the side: a kind's own methods, or forIndividuals for its individuals'). Try it first with dry_run_method; for several calls use dry_run_script then commit_script (a single invoke_method is a one-step script without the review).\n- All or nothing: it writes everything or nothing, nested invokes included.\n- Checked like Submit: the facts it would write go through Submit's check first; a refusal is a 422 \"Submit's check refuses what this method would write. Nothing was written.\" with one lh / rel / rh: reason line per fact.\n- Kind-taking methods check the kind's category: create refuses a role or relation kind.\n- Methods that remove a relation take the thing at the other end, never a fact UID: disconnect(targetUid), removePart(wholeUid), takeOut(containerUid), removeFromLocation(locationUid), unrelateCause(causeUid), removeCauseBeginOf / removeCauseEndOf(stateUid), removeAspect(aspectUid; also deletes the aspect, and its number if nothing else uses it). Each deprecates only its own relation's fact between the two, and does nothing when there is none; all but removeFromLocation answer removed, the facts deleted ([] when nothing matched).\n- Arguments may be text; dates take numbers: setDate(year, month, day).\n- collectionUid: your default (when omitted) or one you own (isDefault / isOwned in get_entity_collections), not merely writable.\nAny other failure is a 422 with the interpreter's message.",
        inputSchema: {
          type: "object",
          properties: {
            entityUid: {
              type: "number",
              description: "UID of the entity to invoke the method on",
            },
            methodName: {
              type: "string",
              description: "Name of the method to invoke",
            },
            params: {
              type: "object",
              description: "Optional parameters to pass to the method",
            },
            collectionUid: {
              type: "number",
              description: "Optional collection to write to: your default (when omitted) or one you own",
            },
          },
          required: ["entityUid", "methodName"],
        },
      },
      // System tools
      {
        name: "health_check",
        description: "Check if the Relica API is healthy and accessible",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
    ],
  };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    const { name, arguments: args } = request.params;
    const a = args as any; // Type helper

    switch (name) {
      // Search tools
      case "search_text":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.searchText(a.searchTerm, {
                  limit: a.limit,
                  kindUID: a.kindUID,
                  individualsOf: a.individualsOf,
                  valuesOf: a.valuesOf,
                  collectionUID: a.collectionUID,
                }),
                null,
                2
              ),
            },
          ],
        };

      case "search_by_uid":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.searchByUID(a.uid), null, 2),
            },
          ],
        };

      // Entity tools
      case "resolve_entities":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.resolveEntities(a.uids), null, 2),
            },
          ],
        };

      case "get_specialization_hierarchy":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.getSpecializationHierarchy(a.uid),
                null,
                2
              ),
            },
          ],
        };

      case "get_entity_category":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.getEntityCategory(a.uid), null, 2),
            },
          ],
        };

      case "get_entity_type":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.getEntityType(a.uid), null, 2),
            },
          ],
        };

      case "get_entity_collections":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.getEntityCollections(), null, 2),
            },
          ],
        };

      case "create_collection":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.createCollection(a.name, a.description), null, 2),
            },
          ],
        };

      case "collection_references":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.getCollectionReferences(a.uid), null, 2),
            },
          ],
        };

      case "empty_collection":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.emptyCollection(a.uid), null, 2),
            },
          ],
        };

      case "drop_collection":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.dropCollection(a.uid, a.confirmReferences), null, 2),
            },
          ],
        };

      // Fact tools
      case "get_classified_facts":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.getClassifiedFacts(a.uid, a.recursive),
                null,
                2
              ),
            },
          ],
        };

      case "relate_fact":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.relateFact(
                  a.lh_object_uid,
                  a.rel_type_uid,
                  a.rh_object_uid,
                  {
                    partial_definition: a.partial_definition,
                    full_definition: a.full_definition,
                    collection_uid: a.collection_uid,
                    collection_name: a.collection_name,
                  }
                ),
                null,
                2
              ),
            },
          ],
        };

      case "unrelate_fact":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.unrelateFact(
                  a.lh_object_uid,
                  a.rel_type_uid,
                  a.rh_object_uid
                ),
                null,
                2
              ),
            },
          ],
        };

      case "get_related_subtypes_cone":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.getRelatedSubtypesCone(
                  a.lh_object_uid,
                  a.rel_type_uid
                ),
                null,
                2
              ),
            },
          ],
        };

      case "get_all_related_facts":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.getAllRelatedFacts(a.uid),
                null,
                2
              ),
            },
          ],
        };

      case "get_facts_relating_entities":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.getFactsRelatingEntities(a.uid1, a.uid2),
                null,
                2
              ),
            },
          ],
        };

      case "submit_fact_batch":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.submitFactBatch(a.facts), null, 2),
            },
          ],
        };

      case "get_subtypes":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.getSubtypes(a.uid), null, 2),
            },
          ],
        };

      case "get_subtypes_cone":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.getSubtypesCone(a.uid), null, 2),
            },
          ],
        };

      // Model tools
      case "get_model":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.getModel(a.uid), null, 2),
            },
          ],
        };

      case "get_individual_model":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.getIndividualModel(a.uid), null, 2),
            },
          ],
        };

      case "get_temporal_model":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.getTemporalModel(a.uid), null, 2),
            },
          ],
        };

      case "get_kind_model":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.getKindModel(a.uid), null, 2),
            },
          ],
        };

      case "get_models_classified_as":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.getModelsClassifiedAs(a.uid),
                null,
                2
              ),
            },
          ],
        };

      case "pull_model":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.pullModel(a.rootUid, a.spec),
                null,
                2
              ),
            },
          ],
        };

      case "scaffold_model":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.scaffoldModel(a.spec, a.payload, a.options),
                null,
                2
              ),
            },
          ],
        };

      case "preview_model":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.previewModel(a.modelType, a.payload),
                null,
                2
              ),
            },
          ],
        };

      case "describe_model_type":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(describeModelType(a.modelType), null, 2),
            },
          ],
        };

      case "persist_model":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.persistModel(a.factDrafts), null, 2),
            },
          ],
        };

      // Kinds tools
      case "get_kinds":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.getKinds({
                  sort: a.sort,
                  range: a.range,
                  filter: a.filter,
                }),
                null,
                2
              ),
            },
          ],
        };

      // Environment tools
      case "get_environment":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.getEnvironment(a.userId, a.uid),
                null,
                2
              ),
            },
          ],
        };

      // Query tools
      case "execute_query":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.executeQuery(a.query, {
                  page: a.page,
                  pageSize: a.pageSize,
                }),
                null,
                2
              ),
            },
          ],
        };

      case "validate_query":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.validateQuery(a.query), null, 2),
            },
          ],
        };

      // Method tools
      case "list_methods":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.listMethods(a.uid, a.forIndividuals), null, 2),
            },
          ],
        };

      case "list_all_methods":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.listAllMethods(), null, 2),
            },
          ],
        };

      case "dry_run_method":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.dryRunMethod(a.entityUid, a.methodName, a.params, a.collectionUid),
                null,
                2
              ),
            },
          ],
        };

      case "dry_run_script":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.dryRunScript(a.steps, a.collectionUid), null, 2),
            },
          ],
        };

      case "commit_script":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.commitScript(a.steps, a.collectionUid, a.key), null, 2),
            },
          ],
        };

      case "invoke_method":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                await client.invokeMethod(
                  a.entityUid,
                  a.methodName,
                  a.params,
                  a.collectionUid
                ),
                null,
                2
              ),
            },
          ],
        };

      // System tools
      case "health_check":
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(await client.healthCheck(), null, 2),
            },
          ],
        };

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (error: any) {
    return {
      content: [
        {
          type: "text",
          text: `Error: ${error.message}\n${error.response?.data ? JSON.stringify(error.response.data, null, 2) : ""}`,
        },
      ],
      isError: true,
    };
  }
});

// Start server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Relica MCP server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
