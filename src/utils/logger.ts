const DIM = "\x1b[2m", RESET = "\x1b[0m", YELLOW = "\x1b[33m";

/** Logs técnicos vão para stderr, para não poluir a resposta exibida ao cliente. */
export const log = {
  debugEnabled: process.env.DEBUG === "1",
  info: (msg: string) => process.stderr.write(`${DIM}${msg}${RESET}\n`),
  warn: (msg: string) => process.stderr.write(`${YELLOW}${msg}${RESET}\n`),
  debug: (msg: string) => {
    if (log.debugEnabled) process.stderr.write(`${DIM}[debug] ${msg}${RESET}\n`);
  },
};
