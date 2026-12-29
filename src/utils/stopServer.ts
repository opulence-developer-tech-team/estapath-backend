import { Server } from "http";

// Resolves when every answer that was begun has been sent. A connection stays
// open for the next question; without the header, a visitor (or the proxy) who
// keeps asking would hold the server open until it is killed.
export const stopServer = (server: Server) =>
  new Promise<void>((resolve) => {
    server.prependListener("request", (_req, res) => res.setHeader("Connection", "close"));
    server.close(() => resolve());
  });
