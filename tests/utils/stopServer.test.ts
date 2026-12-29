import http from "http";
import { AddressInfo } from "net";
import { afterEach, describe, expect, it } from "vitest";
import { stopServer } from "../../src/utils/stopServer";

// Doc 18, correction 10: the API stopped while people are still asking.
describe("stopping the server", () => {
  let agent: http.Agent;
  let server: http.Server;
  afterEach(() => {
    agent.destroy();
    server.closeAllConnections();
  });

  it("finishes what was asked, and isn't held open by a visitor who keeps asking", async () => {
    server = http.createServer((_req, res) => void setTimeout(() => res.end("whole"), 50));
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const ask = () =>
      new Promise<string>((resolve, reject) => {
        const request = http.get({ port, agent }, (res) => {
          let body = "";
          res.on("data", (part) => (body += part));
          res.on("end", () => resolve(body));
          res.on("error", reject);
        });
        request.on("error", reject);
      });
    const answers: string[] = [];
    let isStopped = false;
    const visitor = (async () => {
      while (!isStopped) {
        const answer = await ask().catch(() => null);
        if (answer === null) return;
        answers.push(answer);
      }
    })();
    await expect.poll(() => answers.length).toBeGreaterThan(1);
    const before = answers.length;
    const result = await Promise.race([stopServer(server).then(() => "stopped"), new Promise((resolve) => setTimeout(() => resolve("still open"), 3000))]);
    isStopped = true;
    expect(result).toBe("stopped");
    await visitor;
    // The one being answered when it was told to stop came whole.
    expect(answers.length).toBeGreaterThan(before);
    expect(new Set(answers)).toEqual(new Set(["whole"]));
  });
});
