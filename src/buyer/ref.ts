import { Types } from "mongoose";
import { IBuyer, IBuyerRef } from "./interface";

export const buyerRef = (id: Types.ObjectId, buyer?: Pick<IBuyer, "name" | "removedAt">): IBuyerRef => ({ id: String(id), name: buyer?.name ?? "", ...(buyer?.removedAt && { isRemoved: true }) });
