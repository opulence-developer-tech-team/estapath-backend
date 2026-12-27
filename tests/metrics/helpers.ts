import { Organization } from "../../src/organization/entity";
import { Role } from "../../src/user/enum";
import { asPlatform } from "../helpers/context";
import { Types } from "mongoose";
import { Dataset } from "./dataset";
import { Who } from "./expected";

// The company and the people as a request gives them to a service.
export const companyOf = async (organizationId: Types.ObjectId) => (await asPlatform(() => Organization.findById(organizationId).lean()))!;
export const ownerOf = (world: Dataset["world"]) => ({ _id: world.actor._id, role: Role.OwnerAdmin });
export const repUser = (id: Types.ObjectId) => ({ _id: id, role: Role.SalesRep });

// The address's userId for each column of §13.5.
export const userIdFor = (data: Dataset, who: Who) => (who === Who.Company ? undefined : who === Who.NoRep ? "none" : String(data.users[who]));
