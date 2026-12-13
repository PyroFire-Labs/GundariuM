import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { shortCircuit: true, url: "data:text/javascript,export%20{}" };
    if (specifier === "@vercel/oidc") {
      return {
        shortCircuit: true,
        url: `data:text/javascript,${encodeURIComponent('export const getVercelOidcToken = async () => "vercel-fixture";')}`,
      };
    }
    return nextResolve(specifier, context);
  },
});

const { readRuntimeSecrets } = await import("../src/lib/dopplerRuntime.ts");

function setEnv(context, values) {
  for (const [name, value] of Object.entries(values)) {
    const previous = process.env[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
    context.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
}

test("non-production uses the existing environment without calling Doppler", async (context) => {
  setEnv(context, { VERCEL_ENV: "preview", MINT_ATTESTATION_KEY: "local-fixture" });
  const fetch = context.mock.method(globalThis, "fetch");
  assert.deepEqual(await readRuntimeSecrets(["MINT_ATTESTATION_KEY"]), { MINT_ATTESTATION_KEY: "local-fixture" });
  assert.equal(fetch.mock.callCount(), 0);
});

test("production exchanges the Vercel identity and requests only the named secrets from prd", async (context) => {
  setEnv(context, {
    VERCEL_ENV: "production", DOPPLER_IDENTITY_ID: "identity-fixture", MINT_ATTESTATION_KEY: "local-fixture",
  });
  const fetch = context.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://api.doppler.com");
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    if (url.pathname === "/v3/auth/oidc") {
      assert.equal(options.method, "POST");
      assert.deepEqual(JSON.parse(options.body), { identity: "identity-fixture", token: "vercel-fixture" });
      return Response.json({ token: "doppler-fixture" });
    }
    assert.equal(url.pathname, "/v3/configs/config/secrets");
    assert.equal(url.searchParams.get("project"), "gundarium");
    assert.equal(url.searchParams.get("config"), "prd");
    assert.equal(url.searchParams.get("secrets"), "MINT_ATTESTATION_KEY");
    assert.equal(options.headers.Authorization, "Bearer doppler-fixture");
    return Response.json({ secrets: {
      MINT_ATTESTATION_KEY: { computed: "production-fixture", raw: "unexpanded-fixture" },
      X_CLIENT_SECRET: { computed: "unrequested-fixture" },
    } });
  });
  assert.deepEqual(await readRuntimeSecrets(["MINT_ATTESTATION_KEY"]), { MINT_ATTESTATION_KEY: "production-fixture" });
  assert.equal(fetch.mock.callCount(), 2);
});

test("production never falls back to a Vercel environment credential when Doppler is unavailable", async (context) => {
  setEnv(context, {
    VERCEL_ENV: "production", DOPPLER_IDENTITY_ID: undefined, MINT_ATTESTATION_KEY: "local-fixture",
  });
  await assert.rejects(readRuntimeSecrets(["MINT_ATTESTATION_KEY"]), /identity is missing/);
  process.env.DOPPLER_IDENTITY_ID = "identity-fixture";
  context.mock.method(globalThis, "fetch", async () => new Response("private upstream response", { status: 403 }));
  await assert.rejects(readRuntimeSecrets(["MINT_ATTESTATION_KEY"]), {
    message: "Doppler production secrets unavailable",
  });
});
