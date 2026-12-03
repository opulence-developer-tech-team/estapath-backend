import mongoose, { Schema } from "mongoose";
import { IAuditEvent } from "./interface";
import { AuditAction, AuditEntity, AuditScope } from "./enum";
import { ActorType } from "../utils/enum";
import { appendOnlyPlugin } from "../plugins/appendOnly";
import { auditScopePlugin } from "../plugins/auditScope";

const MAX_DETAILS_BYTES = 8 * 1024;

// Platform-level, append-only (07, correction 4). Written in the same
// transaction as the change it describes.
const auditEventSchema = new Schema<IAuditEvent>(
  {
    scope: {
      type: String,
      enum: Object.values(AuditScope),
      required: true,
    },
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      // An organisation event always names its organisation; a platform
      // event never does.
      required: function (this: IAuditEvent) {
        return this.scope === AuditScope.Organization;
      },
      validate: {
        validator: function (this: IAuditEvent, value: unknown) {
          return this.scope === AuditScope.Organization || value == null;
        },
        message: "Platform audit events have no organisation.",
      },
    },
    actorType: {
      type: String,
      enum: Object.values(ActorType),
      required: true,
    },
    actorId: {
      type: Schema.Types.ObjectId,
    },
    entity: {
      type: String,
      enum: Object.values(AuditEntity),
      required: true,
    },
    entityId: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    action: {
      type: String,
      enum: Object.values(AuditAction),
      required: true,
    },
    details: {
      type: Schema.Types.Mixed,
      validate: {
        validator: (value: unknown) => value == null || Buffer.byteLength(JSON.stringify(value)) <= MAX_DETAILS_BYTES,
        message: "Audit details must be at most 8 KB.",
      },
    },
    requestId: {
      type: String,
      maxlength: 100,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Organisation audit log, newest first.
auditEventSchema.index({ organizationId: 1, createdAt: -1 });
// History of one record.
auditEventSchema.index({ organizationId: 1, entity: 1, entityId: 1, createdAt: -1 });
// What one person did.
auditEventSchema.index({ organizationId: 1, actorId: 1, createdAt: -1 });
// Platform events, for platform admins.
auditEventSchema.index({ scope: 1, createdAt: -1 }, { partialFilterExpression: { scope: AuditScope.Platform } });

auditEventSchema.plugin(appendOnlyPlugin);
auditEventSchema.plugin(auditScopePlugin);

export const AuditEvent = mongoose.model<IAuditEvent>("AuditEvent", auditEventSchema);
