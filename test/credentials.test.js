import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { resolveCredentials } from "../src/credentials.js";

test("resolveCredentials accepts direct username and password options", async () => {
  const credentials = await resolveCredentials({
    options: {
      username: "alice",
      password: "secret"
    }
  });

  assert.deepEqual(credentials, {
    username: "alice",
    password: "secret",
    source: "cli"
  });
});

test("resolveCredentials accepts password from stdin", async () => {
  const stdin = Readable.from(["secret\n"]);
  const credentials = await resolveCredentials({
    stdin,
    options: {
      username: "alice",
      passwordStdin: true
    }
  });

  assert.deepEqual(credentials, {
    username: "alice",
    password: "secret",
    source: "stdin"
  });
});

test("resolveCredentials errors when no credential source is available", async () => {
  await assert.rejects(
    () => resolveCredentials({ site: {} }),
    /credentials required/
  );
});
