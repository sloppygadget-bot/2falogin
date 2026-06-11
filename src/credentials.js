export class CredentialError extends Error {
  constructor(message) {
    super(message);
    this.name = "CredentialError";
  }
}

function readAllStdin(stdin = process.stdin) {
  return new Promise((resolve, reject) => {
    let data = "";
    stdin.setEncoding("utf8");
    stdin.on("data", (chunk) => {
      data += chunk;
    });
    stdin.on("end", () => {
      resolve(data.replace(/\r?\n$/, ""));
    });
    stdin.on("error", reject);
  });
}

function readEnv(name) {
  if (!name) return undefined;
  return process.env[name];
}

export async function resolveCredentials({ site, options = {}, stdin = process.stdin } = {}) {
  const username = options.username ?? readEnv(options.usernameEnv);
  let password = options.password ?? readEnv(options.passwordEnv);

  if (options.passwordStdin) {
    password = await readAllStdin(stdin);
  }

  if (username && password) {
    return { username, password, source: options.passwordStdin ? "stdin" : "cli" };
  }

  throw new CredentialError(
    "credentials required: provide --username and --password, --username with --password-stdin, or --username-env/--password-env"
  );
}
