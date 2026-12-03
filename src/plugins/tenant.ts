import mongoose, { Aggregate, PipelineStage, Query, Schema, Types } from "mongoose";
import { TenantViolationError } from "../utils/error";
import { UnscopedReason } from "../utils/enum";
import { IScopedQueryOptions } from "../utils/interface";
import { requestContext } from "../utils/requestContext";
import { BulkWriteKind, QueryOperation } from "./enum";
import {
  IBulkWriteOperation,
  IGraphLookupSpec,
  ILookupSpec,
  IMatchStage,
  INamedModelHolder,
  IQueryWithOperation,
  IUnionWithSpec,
} from "./interface";

// Every query on a tenant model, as Mongoose names them.
const QUERY_OPERATIONS = Object.values(QueryOperation);

const WRITE_OPERATIONS = new Set<QueryOperation>([
  QueryOperation.DeleteMany,
  QueryOperation.DeleteOne,
  QueryOperation.FindOneAndDelete,
  QueryOperation.FindOneAndReplace,
  QueryOperation.FindOneAndUpdate,
  QueryOperation.ReplaceOne,
  QueryOperation.UpdateMany,
  QueryOperation.UpdateOne,
]);

const ALLOWED_REASONS = new Set<string>(Object.values(UnscopedReason));

// Schemas using this plugin, so aggregation can tell which collections are
// tenant collections ($lookup / $unionWith targets).
const tenantSchemas = new WeakSet<Schema>();

const sameId = (value: unknown, organizationId: Types.ObjectId) =>
  (value instanceof Types.ObjectId || typeof value === "string") && String(value) === String(organizationId);

const describe = (modelName: string, operation: string) => `${modelName}.${operation}`;

// An explicit bypass must name a reason from UnscopedReason (07 §1a).
const allowedUnscoped = (options: IScopedQueryOptions | undefined, where: string): boolean => {
  const reason = options?.unscoped;
  if (reason === undefined) return false;
  if (!ALLOWED_REASONS.has(reason)) {
    throw new TenantViolationError(`${where}: "${reason}" is not an allowed unscoped reason.`);
  }
  return true;
};

const organizationFromContext = (where: string): Types.ObjectId => {
  const organizationId = requestContext.getOrganizationId();
  if (!organizationId) {
    throw new TenantViolationError(`${where} ran without an organisation in the request context.`);
  }
  return organizationId;
};

const refuseWriteWhenReadOnly = (where: string) => {
  if (requestContext.get()?.readOnly) {
    throw new TenantViolationError(`${where}: support access is read-only.`);
  }
};

// A filter may name the organisation itself, but only the context's one.
const checkFilter = (filter: Record<string, unknown> | undefined, organizationId: Types.ObjectId, where: string) => {
  if (filter && Object.hasOwn(filter, "organizationId") && !sameId(filter.organizationId, organizationId)) {
    throw new TenantViolationError(`${where}: filter names another organisation.`);
  }
};

// Plain objects and Mongoose documents both expose organizationId this way.
const scopeNewDocument = (document: Record<string, unknown>, organizationId: Types.ObjectId, where: string) => {
  if (document.organizationId == null) {
    document.organizationId = organizationId;
  } else if (!sameId(document.organizationId, organizationId)) {
    throw new TenantViolationError(`${where}: document belongs to another organisation.`);
  }
};

const isTenantCollection = (collectionName: string) =>
  Object.values(mongoose.models).some(
    (model) => tenantSchemas.has(model.schema) && model.collection.collectionName === collectionName,
  );

const firstMatchNamesOrganization = (pipeline: unknown, organizationId: Types.ObjectId) => {
  if (!Array.isArray(pipeline) || pipeline.length === 0) return false;
  const match = (pipeline[0] as IMatchStage).$match;
  return Boolean(match && sameId(match.organizationId, organizationId));
};

// Joins into another tenant collection must carry the same organisation
// match, written in the pipeline form; nested pipelines are checked too.
const checkStages = (pipeline: PipelineStage[], organizationId: Types.ObjectId, where: string) => {
  for (const stage of pipeline) {
    if ("$lookup" in stage) {
      const lookup = stage.$lookup as ILookupSpec;
      if (lookup.from && isTenantCollection(lookup.from) && !firstMatchNamesOrganization(lookup.pipeline, organizationId)) {
        throw new TenantViolationError(`${where}: $lookup into ${lookup.from} needs a pipeline starting with the organisation $match.`);
      }
      if (lookup.pipeline) checkStages(lookup.pipeline, organizationId, where);
    }

    if ("$graphLookup" in stage) {
      const graph = stage.$graphLookup as IGraphLookupSpec;
      if (isTenantCollection(graph.from) && !sameId(graph.restrictSearchWithMatch?.organizationId, organizationId)) {
        throw new TenantViolationError(`${where}: $graphLookup into ${graph.from} needs restrictSearchWithMatch.organizationId.`);
      }
    }

    if ("$unionWith" in stage) {
      const union = stage.$unionWith as string | IUnionWithSpec;
      const coll = typeof union === "string" ? union : union.coll;
      const unionPipeline = typeof union === "string" ? undefined : union.pipeline;
      if (isTenantCollection(coll) && !firstMatchNamesOrganization(unionPipeline, organizationId)) {
        throw new TenantViolationError(`${where}: $unionWith ${coll} needs a pipeline starting with the organisation $match.`);
      }
      if (unionPipeline) checkStages(unionPipeline, organizationId, where);
    }

    if ("$facet" in stage) {
      for (const subPipeline of Object.values(stage.$facet)) {
        checkStages(subPipeline as PipelineStage[], organizationId, where);
      }
    }
  }
};

/**
 * Organisation isolation for every tenant collection (spec §8a.5, 07 §1a).
 * Adds organizationId and, on every way Mongoose reads or writes, takes the
 * organisation from the request context: filters get it added, new
 * documents get it set, and anything naming another organisation, or running
 * with no organisation and no allowed unscoped reason, throws. populate()
 * goes through the same find hooks, so it is scoped too.
 */
export function tenantPlugin(schema: Schema) {
  tenantSchemas.add(schema);

  schema.add({
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      immutable: true,
    },
  });

  schema.pre(QUERY_OPERATIONS, function (this: Query<unknown, unknown>) {
    const operation = (this as unknown as IQueryWithOperation).op;
    const where = describe(this.model.modelName, operation ?? "query");
    if (allowedUnscoped(this.getOptions() as IScopedQueryOptions, where)) return;

    const organizationId = organizationFromContext(where);
    if (WRITE_OPERATIONS.has(operation as QueryOperation)) refuseWriteWhenReadOnly(where);

    checkFilter(this.getFilter(), organizationId, where);
    this.where({ organizationId });

    // A replacement document must stay in the organisation.
    if (operation === QueryOperation.ReplaceOne || operation === QueryOperation.FindOneAndReplace) {
      const replacement = this.getUpdate() as Record<string, unknown> | null;
      if (replacement) scopeNewDocument(replacement, organizationId, where);
    }
  });

  // No filter can be added to it, so it only runs with an allowed reason.
  schema.pre("estimatedDocumentCount", function (this: Query<unknown, unknown>) {
    const where = describe(this.model.modelName, "estimatedDocumentCount");
    if (!allowedUnscoped(this.getOptions() as IScopedQueryOptions, where)) {
      throw new TenantViolationError(`${where} cannot be scoped; use countDocuments.`);
    }
  });

  schema.pre("aggregate", function (this: Aggregate<unknown>) {
    const modelName = (this as unknown as INamedModelHolder)._model?.modelName ?? "Model";
    const where = describe(modelName, "aggregate");
    if (allowedUnscoped(this.options as IScopedQueryOptions, where)) return;

    const organizationId = organizationFromContext(where);
    const pipeline = this.pipeline();
    checkStages(pipeline, organizationId, where);

    const first = pipeline[0] as IMatchStage | undefined;
    if (first?.$match && Object.hasOwn(first.$match, "organizationId")) {
      checkFilter(first.$match, organizationId, where);
    } else {
      pipeline.unshift({ $match: { organizationId } });
    }
  });

  // Mongoose validates before the save hooks run, so a new document gets its
  // organisation here or "organizationId is required" would fire first.
  schema.pre("validate", function () {
    if (!this.isNew) return;
    const where = describe((this.constructor as INamedModelHolder).modelName ?? "Model", "save");
    scopeNewDocument(this as unknown as Record<string, unknown>, organizationFromContext(where), where);
  });

  // create() and save(), new and existing documents.
  schema.pre("save", function () {
    const where = describe((this.constructor as INamedModelHolder).modelName ?? "Model", "save");
    const organizationId = organizationFromContext(where);
    refuseWriteWhenReadOnly(where);

    if (this.isNew) {
      scopeNewDocument(this as unknown as Record<string, unknown>, organizationId, where);
    } else if (!sameId(this.get("organizationId"), organizationId)) {
      throw new TenantViolationError(`${where}: document belongs to another organisation.`);
    }
  });

  // document.deleteOne() and document.updateOne().
  for (const operation of [QueryOperation.DeleteOne, QueryOperation.UpdateOne]) {
    schema.pre(operation, { document: true, query: false }, function () {
      const where = describe((this.constructor as INamedModelHolder).modelName ?? "Model", operation);
      const organizationId = organizationFromContext(where);
      refuseWriteWhenReadOnly(where);
      if (!sameId(this.get("organizationId"), organizationId)) {
        throw new TenantViolationError(`${where}: document belongs to another organisation.`);
      }
    });
  }

  schema.pre("insertMany", function (this: mongoose.Model<unknown>, docs: unknown) {
    const where = describe(this.modelName, "insertMany");
    const organizationId = organizationFromContext(where);
    refuseWriteWhenReadOnly(where);
    for (const doc of Array.isArray(docs) ? docs : [docs]) {
      scopeNewDocument(doc as Record<string, unknown>, organizationId, where);
    }
  });

  schema.pre("bulkWrite", function (this: mongoose.Model<unknown>, operations: unknown) {
    const where = describe(this.modelName, "bulkWrite");
    const organizationId = organizationFromContext(where);
    refuseWriteWhenReadOnly(where);

    for (const operation of operations as IBulkWriteOperation[]) {
      const [kind, body] = Object.entries(operation)[0];
      if (kind === BulkWriteKind.InsertOne) {
        if (body.document) scopeNewDocument(body.document, organizationId, where);
        continue;
      }
      checkFilter(body.filter, organizationId, where);
      body.filter = { ...(body.filter ?? {}), organizationId };
      if (kind === BulkWriteKind.ReplaceOne && body.replacement) scopeNewDocument(body.replacement, organizationId, where);
    }
  });
}
