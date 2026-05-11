#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import axios, { AxiosInstance } from "axios";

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
  async searchText(searchTerm: string, options?: {
    collectionUID?: number;
    page?: number;
    pageSize?: number;
    filter?: string;
  }) {
    await this.ensureAuthenticated();
    const response = await this.client.get("/generalSearch/text", {
      params: { searchTerm, ...options },
    });
    return response.data;
  }

  async searchByUID(uid: string) {
    await this.ensureAuthenticated();
    const response = await this.client.get("/generalSearch/uid", {
      params: { uid },
    });
    return response.data;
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
    return response.data;
  }

  // Fact operations
  async getClassifiedFacts(uid: string, recursive?: boolean) {
    await this.ensureAuthenticated();
    const response = await this.client.get("/fact/classified", {
      params: { uid, recursive },
    });
    return response.data;
  }

  async relateFact(lh_object_uid: number, rel_type_uid: number, rh_object_uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/fact/relate", {
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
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
    const response = await this.client.post("/fact/submit-batch", facts);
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

  async scaffoldModel(domainObject: any) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/model/scaffold", domainObject);
    return response.data;
  }

  async previewModel(modelData: any) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/model/preview", modelData);
    return response.data;
  }

  async persistModel(factDrafts: any) {
    await this.ensureAuthenticated();
    const response = await this.client.post("/model/persist", factDrafts);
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

  async listMethods(uid: number) {
    await this.ensureAuthenticated();
    const response = await this.client.get(`/method/list/${uid}`);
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

// MCP Server
const server = new Server(
  {
    name: "relica-mcp",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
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
        description: "Search entities by text. Returns matching entities from the knowledge graph.",
        inputSchema: {
          type: "object",
          properties: {
            searchTerm: {
              type: "string",
              description: "Text to search for",
            },
            collectionUID: {
              type: "number",
              description: "Optional: Collection UID to search within",
            },
            page: {
              type: "number",
              description: "Page number for pagination",
            },
            pageSize: {
              type: "number",
              description: "Number of results per page",
            },
          },
          required: ["searchTerm"],
        },
      },
      {
        name: "search_by_uid",
        description: "Search for a specific entity by its UID",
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
        description: "Resolve multiple UIDs to get their full entity information",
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
        description: "Get the specialization hierarchy (taxonomy) for an entity, ordered from specific to general",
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
        description: "Get the category classification of an entity",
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
        description: "Get the type of an entity",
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
        description: "Get all entity collections defined in the semantic model",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      // Fact tools
      {
        name: "get_classified_facts",
        description: "Get classification facts for an entity",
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
        description: "Create a relationship fact between two entities using a semantic triple (subject-predicate-object)",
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
          },
          required: ["lh_object_uid", "rel_type_uid", "rh_object_uid"],
        },
      },
      {
        name: "unrelate_fact",
        description: "Delete a relationship fact between two entities",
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
        description: "Get facts related to an entity within a relation type's subtypes cone",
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
        name: "submit_fact_batch",
        description: "Submit a batch of facts to be persisted",
        inputSchema: {
          type: "object",
          properties: {
            facts: {
              type: "array",
              description: "Array of fact objects to persist",
            },
          },
          required: ["facts"],
        },
      },
      {
        name: "get_subtypes",
        description: "Get direct subtype relationships for an entity",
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
        description: "Get the complete subtype hierarchy (cone) for an entity",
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
        description: "Get the semantic model for any entity. Automatically determines entity type and returns appropriate model structure.",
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
        description: "Get the semantic model for an individual entity, including properties, classifications, and relationships",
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
        description: "Get the temporal (location-in-time) model for an individual entity",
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
        description: "Get the semantic model for a kind entity, including properties, relationships, and hierarchical information",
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
        description: "Get all individual entity models classified under a specific kind (including recursive sub-classifications)",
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
        description: "Execute a Pull specification to fetch an entity with a custom shape. Returns shaped object with _taxonomy field included.",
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
        description: "Transform a domain object into fact drafts (without persisting). Useful for previewing transformations.",
        inputSchema: {
          type: "object",
          properties: {
            domainObject: {
              type: "object",
              description: "Domain object to scaffold into facts",
            },
          },
          required: ["domainObject"],
        },
      },
      {
        name: "preview_model",
        description: "Preview facts that would be created from a semantic model without persisting them",
        inputSchema: {
          type: "object",
          properties: {
            modelData: {
              type: "object",
              description: "Model data to preview",
            },
          },
          required: ["modelData"],
        },
      },
      {
        name: "persist_model",
        description: "Persist fact drafts to the database using upsert logic",
        inputSchema: {
          type: "object",
          properties: {
            factDrafts: {
              type: "object",
              description: "Fact drafts to persist",
            },
          },
          required: ["factDrafts"],
        },
      },
      // Kinds tools
      {
        name: "get_kinds",
        description: "Get a paginated list of kinds with optional sorting and filtering",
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
        description: "Get environment information for a user and environment UID",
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
        description: "List all methods available on an entity, including methods inherited from its type hierarchy. Use this to discover method names and parameter signatures before calling invoke_method.",
        inputSchema: {
          type: "object",
          properties: {
            uid: {
              type: "number",
              description: "Entity UID to list methods for",
            },
          },
          required: ["uid"],
        },
      },
      {
        name: "invoke_method",
        description: "Invoke a method on an entity. Methods are computed properties or actions defined on entities in the knowledge graph. Returns the method result or a 422 error with interpreter details if invocation fails.",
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
              description: "Optional collection UID for scoping created facts",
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
                  collectionUID: a.collectionUID,
                  page: a.page,
                  pageSize: a.pageSize,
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
                  a.rh_object_uid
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
                await client.scaffoldModel(a.domainObject),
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
              text: JSON.stringify(await client.previewModel(a.modelData), null, 2),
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
              text: JSON.stringify(await client.listMethods(a.uid), null, 2),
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
