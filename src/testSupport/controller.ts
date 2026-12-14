import { Request, Response } from "express";
import { utils } from "../utils";
import { MessageResponse, RequestSource } from "../utils/enum";
import { IServerFaultsInput, ITestOutboxQuery } from "./interface";
import { serverFaultService } from "./service";
import { emailOutbox } from "../utils/email";

const CODE = /\b(\d{6})\b/;
const LINK = /href="([^"]+accept-invite[^"]+)"/;

// Mounted only when ENABLE_TEST_OUTBOX is on (never in production): lets the
// end-to-end tests read the codes and links that would have been emailed.
class TestSupportController {
  public async latestEmail(_req: Request, res: Response) {
    const { email } = utils.input<ITestOutboxQuery>(res, RequestSource.Query);
    const latest = emailOutbox.latestFor(email);

    return utils.customResponse({
      status: latest ? 200 : 404,
      res,
      message: latest ? MessageResponse.Success : MessageResponse.Error,
      description: latest ? "Latest email." : "No email for this address.",
      data: latest
        ? {
            subject: latest.subject,
            sentAt: latest.sentAt,
            code: latest.emailTemplate.match(CODE)?.[1] ?? null,
            link: latest.emailTemplate.match(LINK)?.[1]?.replace(/&amp;/g, "&") ?? null,
          }
        : null,
    });
  }

  // Doc 10 §8.11: the web server's next calls to these paths fail, slow down
  // or drop (TestSupportMiddleware.serverFaults applies them).
  public async setServerFaults(_req: Request, res: Response) {
    const { faults } = utils.input<IServerFaultsInput>(res, RequestSource.Body);
    serverFaultService.replace(faults);
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Server faults set.", data: { faults: faults.length } });
  }

  public async clearServerFaults(_req: Request, res: Response) {
    serverFaultService.clear();
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Server faults cleared.", data: null });
  }
}

export const testSupportController = new TestSupportController();
