import chalk from "chalk";
import config from "../config";
import { LogFormat, LogLevel } from "./enum";
import { requestContext } from "./requestContext";

const LEVEL_ORDER: Record<LogLevel, number> = {
  [LogLevel.Debug]: 10,
  [LogLevel.Info]: 20,
  [LogLevel.Warn]: 30,
  [LogLevel.Error]: 40,
};

const COLOURS: Record<LogLevel, chalk.Chalk> = {
  [LogLevel.Debug]: chalk.gray,
  [LogLevel.Info]: chalk.blue,
  [LogLevel.Warn]: chalk.yellow,
  [LogLevel.Error]: chalk.red,
};

// onaaga's Logging.info/warn/error API (deviation D5): JSON lines with the
// request id in production, coloured text in development. Phone numbers and
// emails go through mask() before they reach a log line; message bodies and
// receipts are logged only at debug level.
export default class Logging {
  public static log = (args: unknown) => this.write(LogLevel.Info, args);
  public static debug = (args: unknown) => this.write(LogLevel.Debug, args);
  public static info = (args: unknown) => this.write(LogLevel.Info, args);
  public static warn = (args: unknown) => this.write(LogLevel.Warn, args);
  public static error = (args: unknown) => this.write(LogLevel.Error, args);

  // "+2348031234567" → "+234******4567"; "ada@example.com" → "a***@example.com".
  public static mask(value: string | undefined | null): string {
    if (!value) return "";
    if (value.includes("@")) {
      const [name, domain] = value.split("@");
      return `${name.slice(0, 1)}***@${domain}`;
    }
    if (value.length <= 6) return "***";
    return `${value.slice(0, 4)}${"*".repeat(Math.max(value.length - 8, 3))}${value.slice(-4)}`;
  }

  private static write(level: LogLevel, args: unknown) {
    if (LEVEL_ORDER[level] < (LEVEL_ORDER[config.logging.level] ?? LEVEL_ORDER[LogLevel.Info])) return;
    const message = args instanceof Error ? args.message : args;
    const isText = typeof message === "string";

    if (config.logging.format === LogFormat.Json) {
      const line = {
        level,
        time: new Date().toISOString(),
        requestId: requestContext.get()?.requestId,
        msg: isText ? message : undefined,
        data: isText ? undefined : message,
      };
      process.stdout.write(`${JSON.stringify(line)}\n`);
      return;
    }

    const colour = COLOURS[level];
    console.log(colour(`[${new Date().toLocaleString()}][${level.toUpperCase()}]`), isText ? colour(message) : message);
  }
}
