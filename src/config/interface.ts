// The parts of MongoDB's connectionStatus (showPrivileges) answer the
// start-up privilege check reads.
export interface IPrivilegeResource {
  db?: string;
  collection?: string;
  anyResource?: boolean;
  cluster?: boolean;
}

export interface IPrivilege {
  resource: IPrivilegeResource;
  actions: string[];
}

export interface IConnectionStatus {
  authInfo?: {
    authenticatedUsers?: { user: string; db: string }[];
    authenticatedUserPrivileges?: IPrivilege[];
  };
}
