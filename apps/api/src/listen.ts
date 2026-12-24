/** Bind address for the API. Defaults to localhost; HOST overrides it. */
export function listenHost(
  env: NodeJS.ProcessEnv = process.env,
): string {
  return env.HOST && env.HOST !== "" ? env.HOST : "127.0.0.1";
}
