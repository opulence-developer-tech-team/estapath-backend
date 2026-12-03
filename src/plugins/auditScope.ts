import { Query, Schema } from "mongoose";
import { TenantViolationError } from "../utils/error";
import { ContextScope } from "../utils/enum";
import { requestContext } from "../utils/requestContext";
import { AuditScope } from "../auditEvent/enum";
import { QueryOperation } from "./enum";
import { IQueryWithOperation } from "./interface";

const READ_OPERATIONS = [
  QueryOperation.CountDocuments,
  QueryOperation.Distinct,
  QueryOperation.Find,
  QueryOperation.FindOne,
];

const sameId = (value: unknown, expected: unknown) => value != null && String(value) === String(expected);

/**
 * AuditEvent's own access rule (correction 4). It cannot use the tenant
 * plugin because platform events have no organisation. Organisation requests
 * read only their organisation's events; platform admin requests read only
 * platform events (scope "platform"); anything else throws.
 */
export function auditScopePlugin(schema: Schema) {
  schema.pre(READ_OPERATIONS, function (this: Query<unknown, unknown>) {
    const context = requestContext.get();
    const filter = this.getFilter();
    const where = `AuditEvent.${(this as unknown as IQueryWithOperation).op}`;

    if (context?.scope === ContextScope.Organization && context.organizationId) {
      if (filter.scope === AuditScope.Platform) {
        throw new TenantViolationError(`${where}: organisation requests cannot read platform events.`);
      }
      if (Object.hasOwn(filter, "organizationId") && !sameId(filter.organizationId, context.organizationId)) {
        throw new TenantViolationError(`${where}: filter names another organisation.`);
      }
      this.where({ organizationId: context.organizationId });
      return;
    }

    if (context?.scope === ContextScope.Platform && filter.scope === AuditScope.Platform) return;

    throw new TenantViolationError(`${where}: needs an organisation context, or a platform context reading scope "platform".`);
  });

  schema.pre("aggregate", function () {
    throw new TenantViolationError("AuditEvent.aggregate is not allowed; use find with the scope rule.");
  });
}
