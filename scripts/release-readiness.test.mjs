import assert from "node:assert/strict";
import test from "node:test";
import { createConfig } from "wagmi";
import { mock } from "wagmi/connectors";
import { connect, disconnect, getConnection, reconnect } from "wagmi/actions";
import { base } from "viem/chains";
import { custom } from "viem";
import { generatePrivateKey } from "viem/accounts";
import { createGuardedWrite } from "../src/lib/contracts/guardedWrite.ts";
import { releaseIssues } from "./check-release-config.mjs";

const address = "0x"+"a".repeat(40);
function config(features) {
  return createConfig({
    chains:[base], connectors:[mock({accounts:[address],features})], storage:null,
    transports:{[base.id]:custom({request:async()=>{throw Error("No RPC allowed");}})},
  });
}

test("Wagmi handles pairing rejection, reconnect and disconnect without a real wallet",async () => {
  const rejected = config({connectError:true});
  await assert.rejects(connect(rejected,{connector:rejected.connectors[0]}),/reject/i);
  assert.equal(getConnection(rejected).isConnected,false);
  const connected = config({defaultConnected:true,reconnect:true});
  await reconnect(connected);
  assert.equal(getConnection(connected).address.toLowerCase(),address);
  await disconnect(connected);
  assert.equal(getConnection(connected).isConnected,false);
  await connect(connected,{connector:connected.connectors[0]});
  assert.equal(getConnection(connected).chainId,8453);
  await disconnect(connected);
});

test("missing, changed and unverified wallet networks cannot submit writes",async () => {
  let calls = 0;
  const write = async () => { calls++; throw Error("User rejected"); };
  for (const connector of [undefined,{getChainId:async()=>84532},{getChainId:async()=>{throw Error("offline");}}]) {
    await assert.rejects(createGuardedWrite({address,connector},8453,write)({}),/wallet/i);
  }
  assert.equal(calls,0);
  const getChainId = async () => 8453;
  for (const accounts of [[],["0x"+"b".repeat(40),address]]) {
    const connector = { getChainId, getAccounts: async () => accounts };
    await assert.rejects(createGuardedWrite({address,connector},8453,write)({}),/account changed/);
  }
  assert.equal(calls,0);
  const guarded = createGuardedWrite({address,connector:{getChainId,getAccounts:async()=>[address]}},8453,write);
  await assert.rejects(guarded({}),/User rejected/);
  assert.equal(calls,1);
});

test("release preflight rejects missing configuration, testnet, public credentials and invalid callbacks",()=>{
  const fixture = Object.fromEntries(("GOOGLE_AI_API_KEY PINATA_JWT NEXT_PUBLIC_TURNSTILE_SITE_KEY "+
    "TURNSTILE_SECRET_KEY NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID X_CLIENT_ID X_CLIENT_SECRET X_BEARER_TOKEN "+
    "CRON_SECRET VERCEL_WEBHOOK_SECRET UPSTASH_REDIS_REST_TOKEN").split(" ").map(k=>[k,"fixture"]));
  const env = {...fixture,NEXT_PUBLIC_MINT_ENABLED:"true",NEXT_PUBLIC_CHAIN_ID:"8453",GUNDARIUM_PUBLIC_DEMO:"1",
    GUNDARIUM_ARENA_ROSTER_ADDRESS:address,MINT_ATTESTATION_KEY:generatePrivateKey(),
    PINATA_GATEWAY:"fixture.mypinata.cloud",NEXT_PUBLIC_PINATA_GATEWAY:"fixture.mypinata.cloud",
    BASE_RPC_URL:"https://fixture.invalid",UPSTASH_REDIS_REST_URL:"https://fixture.invalid",
    X_DOSSIER_REDIRECT_URI:"https://gundarium.xyz/api/dossier/x-share/callback"};
  assert.deepEqual(releaseIssues(env),[]);
  for(const key of Object.keys(env)) assert.ok(releaseIssues({...env,[key]:undefined}).length,key);
  for(const change of [{MINT_ATTESTATION_KEY:"0x"+"f".repeat(64)},{NEXT_PUBLIC_CHAIN_ID:"84532"},{NEXT_PUBLIC_MINT_ATTESTATION_KEY:"private-value"},
    {NEXT_PUBLIC_PINATA_GATEWAY:"wrong.invalid"},{PINATA_GATEWAY:"https://test.pinata.cloud/path"},
    {X_DOSSIER_REDIRECT_URI:"https://example.com/callback"},{MINT_DAILY_GENERATION_LIMIT:"-1"}]){
    const issues=releaseIssues({...env,...change});
    assert.ok(issues.length);
    assert.doesNotMatch(JSON.stringify(issues),/private-value/);
  }
});
