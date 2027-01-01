import { GoogleTestService } from "../helpers/googleTestService";

// THE TEST GOOGLE SERVICE on its own, for a walkthrough or a design shot on
// the Docker stack (RUNBOOK §4). It stands in for Google and is never Google.
// The API in its container and the browser on this computer know it by two
// different addresses, so it gives the browser its own.
const port = Number(process.env.GOOGLE_TEST_PORT || 4300);
const url = `http://localhost:${port}`;
void new GoogleTestService(url).start(port).then(() => process.stdout.write(`The test Google service is on ${url}. It is never Google.\n`));
