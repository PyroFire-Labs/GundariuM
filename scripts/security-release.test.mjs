import nodeTest from "node:test";
import { Redis } from "@upstash/redis";
import { withRedisTestServer } from "./lib/redis-test-server.mjs";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import sharp from "sharp";
import { encodeEventTopics, encodeAbiParameters, parseEventLogs } from "viem";
import { REROLL_BURNER_ABI } from "../src/lib/contracts/abis/RerollBurner.ts";
import { getContracts } from "../src/lib/contracts/addresses.ts";

// Exercise the actual handlers, replacing only external services. Node runs
// this file in its own test process. No network, wallet or provider credentials.
const walletAddress = "0x"+"a".repeat(40);
const mocks = {
  "@/lib/mintIssuer": "export const issuanceReady = async () => globalThis.ready; export const verifiedIssuer = async () => async (_,recipient) => ({ recipient })",
  "@upstash/redis": "export const Redis = class { static fromEnv(){return globalThis.db} constructor(){return globalThis.db} }",
  "@/lib/kitbash/generate": "export class NoGeneratedImage extends Error {} export const generateKitbashImage = async () => globalThis.generate()",
  "@/lib/pinata/upload": "export const uploadImage = (...args) => globalThis.pin(...args); export const uploadMetadata = (...args) => globalThis.metadata(...args); export const recoverPin = id => globalThis.pinned.get(id)",
  viem: `
    export class TransactionReceiptNotFoundError extends Error {}
    export const parseEventLogs = globalThis.parseLogs;
    export const http = () => null;
    export const createPublicClient = () => ({
      verifyMessage: async ({message, signature}) => globalThis.paid && signature === "0x01" && message.startsWith("Reroll with tx "),
      getTransactionReceipt: async () => globalThis.receipt,
    });
  `,
};
registerHooks({
  resolve(key, ctx, next) {
    if (Object.hasOwn(mocks, key)) return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(mocks[key]) };
    if (key === "next/server") return next("next/server.js", ctx);
    if (key.startsWith("@/")) return next(new URL("../src/" + key.slice(2) + ".ts", import.meta.url).href, ctx);
    if (key === "./factionBias") return next("./factionBias.ts", ctx);
    return next(key, ctx);
  },
});

process.env.NEXT_PUBLIC_CHAIN_ID = "8453";
globalThis.parseLogs = parseEventLogs;
const log = {
  address: getContracts(8453).rerollBurner,
  topics: encodeEventTopics({abi:REROLL_BURNER_ABI, eventName:"Rerolled", args:{user:"0x"+"a".repeat(40)}}),
  data: encodeAbiParameters(Array(3).fill({type:"uint256"}), [1n,1n,1n]),
};
process.env.MINT_DAILY_GENERATION_LIMIT = "100";
process.env.TURNSTILE_SECRET_KEY = "fixture";
process.env.UPSTASH_REDIS_REST_URL = "https://fixture.invalid";
process.env.UPSTASH_REDIS_REST_TOKEN = "fixture";
process.env.NEXT_PUBLIC_PINATA_GATEWAY = "gateway.invalid";

// Use the installed Upstash serializer with a disposable Unix-socket Redis.
let command, unavailable, fault;
globalThis.db = new Redis({
  async request({body}) {
    if (unavailable) throw Error("storage unavailable");
    if (fault?.(body, "before")) throw Error("checkpoint interrupted");
    const result = await command(...body);
    if (fault?.(body, "after")) throw Error("acknowledgement lost");
    return {result};
  },
});
function test(name, body) {
  nodeTest(name, t => withRedisTestServer(async redis => {
    globalThis.fetch = challenge;
    command = redis.command;
    unavailable = false;
    fault = undefined;
    globalThis.paid = false;
    globalThis.ready = true;
    globalThis.receipt = { status:"success", logs:[log] };
    globalThis.pinned = new Map();
    await body(t);
  }));
}

const png = await sharp({create:{width:8,height:8,channels:3,background:"cyan"}}).png().toBuffer();
const imageBase64 = png.toString("base64");
let generations = 0, pins = 0, metadataCalls = 0;
globalThis.generate = () => {
  generations++;
  return { imageBase64, mimeType: "image/png" };
};
globalThis.pin = async file => {
  assert.equal(file.type, "image/png");
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), png);
  pins++;
  return "image";
};
let verified = { success: true, hostname: "gundarium.xyz", action: "mint" };
const challenge = async url => {
  assert.equal(url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
  return Response.json(verified);
};
const { POST: generate } = await import("../src/app/api/generate-kitbash/route.ts");
const { POST: upload } = await import("../src/app/api/mint-metadata/route.ts");
const { POST: legacy } = await import("../src/app/api/analyze-gunpla/route.ts");
const { getSessionAddress } = await import("../src/lib/auth.ts");
const { loadCardArtwork } = await import("../src/lib/cardArtwork.ts");
const { raster } = await import("../src/lib/raster.ts");
const request = body => new Request("https://fixture.invalid", {
  method: "POST", headers: {"content-type":"application/json"}, body: JSON.stringify(body),
});
const free = { turnstileToken: "challenge", faction: "EFSF" };

test("retired photo, absent challenge, wrong action/hostname, misconfiguration and quota outages make no paid calls", async () => {
  assert.equal(legacy().status, 410);
  assert.equal((await generate(request({}))).status, 403);
  assert.equal((await generate(request({faction:"x".repeat(33000)}))).status, 413);
  for (const change of [{action:"other"}, {hostname:"other.invalid"}, {success:false}]) {
    const original = verified;
    verified = {...original, ...change};
    assert.equal((await generate(request(free))).status, 403);
    verified = original;
  }
  delete process.env.TURNSTILE_SECRET_KEY;
  assert.equal((await generate(request(free))).status, 403);
  process.env.TURNSTILE_SECRET_KEY = "fixture";
  unavailable = true;
  assert.equal((await generate(request(free))).status, 429);
  unavailable = false;
  await db.set("gen:global:day", 100);
  assert.equal((await generate(request(free))).status, 429);

  assert.equal(generations, 0);
});

test("only the matching generation may pin, retries reuse the image and completed metadata", async () => {
  const result = await generate(request(free));
  assert.equal(result.status, 200);
  const {grant, traits} = await result.json();
  const payload = {walletAddress,grant, imageBase64, name:"Test-Runner"};
  assert.equal((await upload(new Request("https://fixture.invalid",{method:"POST",body:new FormData()}))).status, 415);
  for (const change of [{grant:"0".repeat(64)}, {imageBase64:"AAAA"}, {traits}, {name:"*"}]) {
    assert.ok((await upload(request({...payload,...change}))).status >= 400);
  }
  unavailable = true;
  assert.equal((await upload(request(payload))).status, 503);
  unavailable = false;
  assert.equal(pins, 0);
  globalThis.metadata = async (actual, image, id) => {
    assert.deepEqual(actual, {...traits, name:payload.name});
    metadataCalls++;
    pinned.set(id, "metadata");
    throw Error("provider-private");
  };
  const failure = await upload(request(payload));
  assert.equal(failure.status, 503);
  assert.doesNotMatch(await failure.text(), /provider-private/);
  const results = await Promise.all([upload(request(payload)), upload(request(payload))]);
  assert.deepEqual(results.map(r => r.status).sort(), [200,409]);
  assert.equal((await upload(request(payload))).status, 200);
  assert.equal((await upload(request({...payload,name:"Other"}))).status, 400);
  assert.equal((await upload(request({...payload,walletAddress:"0x"+"b".repeat(40)}))).status, 403);
  assert.equal(pins, 1);
  assert.equal(metadataCalls, 1);
});

test("paid generation requires verified payment, concurrent duplicates spend once", async () => {
  const burn = {walletAddress:"0x"+"a".repeat(40),rerollTxHash:"0x"+"b".repeat(64),signature:"0x01"};
  const before = generations;
  assert.equal((await generate(request(burn))).status, 402);
  assert.equal(generations, before);
  globalThis.paid = true;
  globalThis.receipt = {status:"success",logs:[{...log,address:"0x"+"f".repeat(40)}]};
  assert.equal((await generate(request(burn))).status, 402);
  globalThis.receipt = {status:"reverted",logs:[log]};
  assert.equal((await generate(request(burn))).status, 402);
  globalThis.receipt = {status:"success",logs:[log]};
  const results = await Promise.all([generate(request(burn)),generate(request(burn))]);
  assert.deepEqual(results.map(r => r.status).sort(), [200,409]);
  assert.equal(generations, before+1);
  const original = await results.find(r=>r.ok).json();
  assert.ok(original.grant);
  const retry = await generate(request(burn));
  assert.deepEqual(await retry.json(), original);
  assert.equal(generations, before+1);
  assert.equal((await generate(request({...burn,walletAddress:"0x"+"d".repeat(40)}))).status,402);
  globalThis.paid = false;
  assert.equal((await generate(request(burn))).status,402);
  globalThis.paid = true;
  await db.del("reroll:consumed:"+burn.rerollTxHash+":result");
  assert.equal((await generate(request(burn))).status,402);
  assert.equal(generations, before+1);
});

test("failed paid generation releases the reservation and preserves the burn for retry", async t => {
  const { isRerollTxConsumed } = await import("../src/lib/rerollStore.ts");
  const burn = {walletAddress:"0x"+"a".repeat(40),rerollTxHash:"0x"+"c".repeat(64),signature:"0x01"};
  globalThis.paid = true;
  const { NoGeneratedImage } = await import("@/lib/kitbash/generate");
  const mock = t.mock.method(globalThis,"generate",()=>{ throw new NoGeneratedImage(); });
  assert.equal((await generate(request(burn))).status, 500);
  mock.mock.restore();
  assert.equal(await isRerollTxConsumed(burn.rerollTxHash), false);
  assert.equal((await generate(request(burn))).status, 200);
  assert.equal(await isRerollTxConsumed(burn.rerollTxHash), true);
  unavailable = true;
  await assert.rejects(isRerollTxConsumed(burn.rerollTxHash));
  unavailable = false;
});

test("session failures disclose neither the session nor the Redis error", async t => {
  const log = t.mock.method(console,"error",()=>{});
  unavailable = true;
  assert.equal(await getSessionAddress("sensitive-fixture"), null);
  unavailable = false;
  assert.equal(log.mock.callCount(), 1);
  const args = log.mock.calls[0].arguments;
  assert.doesNotMatch(JSON.stringify(args), /sensitive-fixture/);
  assert.equal(args.some(a=>a instanceof Error), false);
  assert.ok(args[1].incident);
});

test("safe IPFS retrieval rejects arbitrary destinations and bounds responses before rendering legacy artwork", async () => {
  const cid = "Qm"+"a".repeat(44);
  const uri = "https://legacy.invalid/ipfs/"+cid+"/card.json";
  const calls = [];
  let mode = "valid";
  globalThis.fetch = async (url, opts) => {
    calls.push({url,opts});
    if (mode === "redirect") return Response.redirect("https://other.invalid");
    if (mode === "large") return new Response(Buffer.alloc(100001));
    if (url.endsWith(".json")) return Response.json({name:"Legacy",image_url:mode==="remote" ? "https://other.invalid/file" : "ipfs://ipfs/"+cid});
    return new Response(png);
  };
  for (const bad of ["https://other.invalid/file","ipfs://invalid","ipfs://"+cid+"/../file"]) {
    assert.equal(await loadCardArtwork(bad,"arena"),null);
  }
  assert.equal(calls.length,0);
  for (mode of ["redirect","large","remote"]) assert.equal(await loadCardArtwork(uri,"card"),null);
  mode = "valid";
  for (const layout of ["card","arena","dossier"]) {
    const result = await loadCardArtwork(uri,layout);
    assert.equal(result.metadata.name,"Legacy");
    assert.match(result.imageUrl,/^data:image\/jpeg;base64,/);
  }
  for (const {url,opts} of calls) {
    assert.ok(["ipfs.io","dweb.link"].includes(new URL(url).hostname));
    assert.equal(opts.redirect,"error");
    assert.ok(opts.signal instanceof AbortSignal);
  }
  await assert.rejects(raster(Buffer.from("<svg/>")));
  await assert.rejects(raster(await sharp({create:{width:8200,height:1,channels:3,background:"red"}}).png().toBuffer()));
});

test("quota windows repair missing TTL, never slide, deny invalid replies and reopen after expiry", async t => {
  const { checkRateLimit } = await import("../src/lib/rateLimit.ts");
  const key = "quota";
  await db.set(key, 1);
  const hit = () => checkRateLimit(key, 3, 60000);
  const results = await Promise.all(Array.from({length: 8}, hit));
  assert.equal(results.filter(r => r.allowed).length, 2);
  assert.ok(await db.pttl(key) > 0);
  await db.pexpire(key, 5000);
  const limited = await hit();
  assert.equal(limited.allowed, false);
  assert.ok(limited.retryAfterMs > 0 && limited.retryAfterMs <= 5000);
  await db.pexpire(key, 1);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(await hit(), {allowed:true, remaining:2, retryAfterMs:0});
  for (const reply of [[1,-1],[1,0],[1],[1,60001],["1",10]]) {
    const mock = t.mock.method(db, "eval", async () => reply);
    assert.equal((await hit()).allowed, false);
    mock.mock.restore();
  }
});

test("paid checkpoints tolerate lost acknowledgements and lease expiry without reissuing a grant", async t => {
  const burn = {walletAddress:"0x"+"a".repeat(40),rerollTxHash:"0x"+"d".repeat(64),signature:"0x01"};
  globalThis.paid = true;
  let calls = 0, losses = 0;
  t.mock.method(globalThis, "generate", async () => {
    calls++;
    await db.del("mint:reroll:"+burn.rerollTxHash);
    return {imageBase64, mimeType:"image/png"};
  });
  fault = (body, phase) => body[0] === "eval" && body[2] === 4 && phase === "after" && ++losses <= 2;
  assert.equal((await generate(request(burn))).status, 500);
  assert.equal(losses, 2);
  fault = undefined;
  const replay = await generate(request(burn));
  assert.equal(replay.status, 200);
  const {grant} = await replay.json();
  assert.ok(await db.pttl("mint:grant:"+grant) > 0);
  assert.equal(await db.pttl("reroll:consumed:"+burn.rerollTxHash), -1);
  assert.equal(calls, 1);
});

test("a failed payment checkpoint retains the intent across retries and an expired lease", async t => {
  const burn = {walletAddress:"0x"+"a".repeat(40),rerollTxHash:"0x"+"e".repeat(64),signature:"0x01"};
  globalThis.paid = true;
  let calls = 0;
  t.mock.method(globalThis, "generate", async () => {
    calls++;
    await db.del("mint:reroll:"+burn.rerollTxHash);
    if (calls === 1) assert.equal((await generate(request(burn))).status, 409);
    return {imageBase64, mimeType:"image/png"};
  });
  fault = (body, phase) => body[0] === "eval" && body[2] === 4 && phase === "before";
  assert.equal((await generate(request(burn))).status, 500);
  fault = undefined;
  assert.equal((await generate(request(burn))).status, 409);
  assert.equal(await db.pttl("reroll:consumed:"+burn.rerollTxHash+":intent"), -1);
  assert.equal(calls, 1);
});

test("an image pin survives a lost checkpoint with no duplicate upload or name change", async t => {
  const {grant} = await (await generate(request(free))).json();
  const payload = {walletAddress,grant, name:"Test-Runner", imageBase64};
  let count = 0;
  t.mock.method(globalThis, "pin", async (_, id) => {
    count++;
    pinned.set(id, "image");
    await db.del("mint:grant:"+grant+":lock");
    fault = (body, phase) => body[0] === "eval" && body[1].includes("KEEPTTL") && phase === "before";
    return "image";
  });
  t.mock.method(globalThis, "metadata", async () => "metadata");
  assert.equal((await upload(request(payload))).status, 503);
  fault = undefined;
  assert.equal((await upload(request({...payload,name:"Other"}))).status, 400);
  assert.deepEqual(await (await upload(request(payload))).json(), {imageHash:"image",metadataUri:"ipfs://metadata",authorization:{recipient:walletAddress}});
  assert.equal(count, 1);
  assert.ok(await db.pttl("mint:grant:"+grant) > 0);
});

test("rejects animation, malformed images and excess concurrent renders", async () => {
  const control = Buffer.from("000000086163544c000000020000000000000000", "hex");
  await assert.rejects(raster(Buffer.concat([png.subarray(0,33),control,png.subarray(33)])), /Animated/);
  await assert.rejects(raster(Buffer.from("RIFF0000WEBPVP8X0000\x02","latin1")), /Animated/);
  await assert.rejects(raster(png.subarray(0,15)));
  const uri = "ipfs://Qm"+"a".repeat(44);
  let active = 0, peak = 0;
  globalThis.fetch = async url => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--;
    return url.endsWith("json") ? Response.json({image:uri}) : new Response(png);
  };
  const results = await Promise.all(Array.from({length:16}, () => loadCardArtwork(uri+"/card.json","dossier")));
  assert.equal(peak, 4);
  assert.equal(results.filter(Boolean).length, 4);
  assert.ok(await loadCardArtwork(uri+"/card.json","arena"));
});

test("deployment alerts require a configured secret and a valid signature over the original bytes", async t => {
  const { createHmac } = await import("node:crypto");
  const { POST } = await import("../src/app/api/webhooks/vercel/route.ts");
  const body = JSON.stringify({type:"deployment.error", payload:{project:{name:"<b>untrusted</b>"}}});
  const signed = createHmac("sha1","fixture").update(body).digest("hex");
  const send = (sig, data = body) => POST(new Request("https://fixture.invalid",{
    method:"POST", headers:{"content-type":"application/json","x-vercel-signature":sig}, body:data,
  }));
  const names = ["VERCEL_WEBHOOK_SECRET","TELEGRAM_BOT_TOKEN","TELEGRAM_CHAT_ID"];
  const prior = Object.fromEntries(names.map(name => [name, process.env[name]]));
  t.after(() => {
    for (const name of names) {
      if (prior[name] === undefined) delete process.env[name];
      else process.env[name] = prior[name];
    }
  });
  delete process.env.VERCEL_WEBHOOK_SECRET;
  process.env.TELEGRAM_BOT_TOKEN = "fixture";
  process.env.TELEGRAM_CHAT_ID = "fixture";
  const messages = [];
  globalThis.fetch = async (_, init) => { messages.push(JSON.parse(init.body)); return new Response(); };
  assert.equal((await send(signed)).status,503);
  process.env.VERCEL_WEBHOOK_SECRET = "fixture";
  assert.equal((await send("")).status,401);
  assert.equal((await send(signed, body+" ")).status,401);
  assert.equal((await send(signed, " ".repeat(262145))).status,413);
  assert.equal(messages.length,0);
  assert.equal((await send(signed)).status,200);
  assert.equal(messages.length,1);
  assert.doesNotMatch(messages[0].text,/untrusted/);
  assert.equal(messages[0].parse_mode,undefined);
});

test("missing issuer blocks both free and paid generation without consuming the burn", async () => {
  globalThis.ready = false;
  globalThis.paid = true;
  const before = generations;
  const paid = {walletAddress,rerollTxHash:"0x"+"f".repeat(64),signature:"0x01"};
  assert.equal((await generate(request(free))).status,503);
  assert.equal((await generate(request(paid))).status,503);
  assert.equal(generations,before);
  globalThis.ready = true;
  const result = await generate(request(paid));
  assert.equal(result.status,200);
  const {grant} = await result.json();
  const other = {walletAddress:"0x"+"b".repeat(40),grant,name:"Other",imageBase64};
  assert.equal((await upload(request(other))).status,403);
});
