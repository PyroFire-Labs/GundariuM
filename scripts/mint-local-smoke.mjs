// Disposable Anvil chain only. All calls use a private IPC socket. No remote RPC.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerHooks } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { createPublicClient, createWalletClient, encodeFunctionData, hashTypedData, isAddressEqual } from "viem";
import { ipc } from "viem/node";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { CONTRACT_ADDRESSES } from "../src/lib/contracts/addresses.ts";
import { MINT_ABI } from "../src/lib/contracts/abis/MintAuthorization.ts";

const out = process.argv[2] ?? "contracts/out";
const artifact = async name => JSON.parse(await readFile(join(out, name+".sol", name+".json"), "utf8"));
const [mock,legacy,v2,proxy] = await Promise.all(["MockERC20","GunplaCard","GunplaCardV2","ERC1967Proxy"].map(artifact));
const dir = await mkdtemp(join(tmpdir(),"gnrm-"));
const path = join(dir,"local.ipc");
const processChain = spawn("anvil",["--host","127.0.0.1","--port","0","--no-cors","--ipc",path,
  "--chain-id",String(baseSepolia.id),"--silent"],{stdio:"ignore",env:{PATH:process.env.PATH, HOME:dir}});
const stopped = new Promise(resolve => processChain.once("close",resolve));
processChain.on("error",()=>{});
try {
  for(let i=0;i<100 && !await stat(path).catch(()=>null);i++) await wait(50);
  assert.ok((await stat(path)).isSocket());
  const transport = ipc(path,{retryCount:0,timeout:5000,reconnect:false});
  const chain = baseSepolia;
  const client = createPublicClient({chain,transport});
  assert.equal(await client.getChainId(),chain.id);
  const wallet = createWalletClient({chain,transport});
  const [owner, buyer] = await wallet.getAddresses();
  const mined = async hash => {
    const receipt = await client.waitForTransactionReceipt({hash,timeout:8000});
    assert.equal(receipt.status,"success");
    return receipt;
  };
  async function deploy(contract,args=[]) {
    return (await mined(await wallet.deployContract({account:owner,abi:contract.abi,bytecode:contract.bytecode.object,args}))).contractAddress;
  }
  const write = async (address,abi,account,functionName,args) =>
    mined(await wallet.writeContract({address,abi,account,functionName,args}));
  const token = await deploy(mock,["Mock","TST",10000000n,buyer]);
  const implementation = await deploy(legacy);
  const init = encodeFunctionData({abi:legacy.abi,functionName:"initialize",args:[owner,token,1000000n,2000000n]});
  const card = await deploy(proxy,[implementation,init]);
  const upgrade = await deploy(v2);
  process.env.NEXT_PUBLIC_CHAIN_ID = String(chain.id);
  process.env.MINT_ATTESTATION_KEY = generatePrivateKey();
  delete process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC;
  CONTRACT_ADDRESSES[chain.id].gunplaCard = card;
  globalThis.localMintTransport = transport;
  registerHooks({resolve(id,ctx,next) {
    if (id === "server-only") return { shortCircuit:true, url:"data:text/javascript,export%20%7B%7D%3B" };
    if (id === "viem" && ctx.parentURL?.endsWith("/mintIssuer.ts")) {
      const url = import.meta.resolve("viem");
      return { shortCircuit:true, url:"data:text/javascript,"+encodeURIComponent(
        `export * from "${url}"; export const http = () => globalThis.localMintTransport;`) };
    }
    if (id.startsWith("@/")) return next(new URL("../src/"+id.slice(2)+".ts",import.meta.url).href,ctx);
    if (id.startsWith(".") && ctx.parentURL?.endsWith("/mintAuthorization.ts")) return next(id+".ts",ctx);
    return next(id,ctx);
  }});
  const { verifiedIssuer } = await import("../src/lib/mintIssuer.ts");
  const { mintTypedData,traitsToOnchain } = await import("../src/lib/contracts/mintAuthorization.ts");
  await assert.rejects(verifiedIssuer());
  const signer = privateKeyToAccount(process.env.MINT_ATTESTATION_KEY);
  const setup = encodeFunctionData({abi:v2.abi,functionName:"initializeV2",args:[signer.address]});
  await write(card,legacy.abi,owner,"upgradeToAndCall",[upgrade,setup]);
  await write(card,v2.abi,owner,"setMintPhase",[2]);
  const issue = await verifiedIssuer();
  const traits = { name:"Test 01",series:"Test",faction:"EFSF",pilotName:"AI",rarity:"Rare",armorType:"Standard",hp:800,
    primaryWeapon:"A",primaryDamage:100,secondaryWeapon:"B",secondaryDamage:90,tertiaryWeapon:"C",tertiaryDamage:70,
    specialAttack:"D",specialDamage:200 };
  const uri = "ipfs://test";
  const permit = await issue("12".repeat(32),buyer,uri,traits);
  const digest = await client.readContract({address:card,abi:MINT_ABI,functionName:"mintDigest",
    args:[buyer,uri,traitsToOnchain(traits),permit.id,BigInt(permit.deadline)]});
  assert.equal(digest,hashTypedData(mintTypedData(card,uri,traits,permit)));
  await write(token,mock.abi,buyer,"approve",[card,1000000n]);
  const args = [uri,traitsToOnchain(traits),{...permit,deadline:BigInt(permit.deadline)},0,0,[],1000000n];
  const call = {address:card,abi:MINT_ABI,account:buyer,functionName:"mintAuthorized",args};
  await client.simulateContract(call);
  await mined(await wallet.writeContract(call));
  assert.ok(isAddressEqual(buyer,await client.readContract({address:card,abi:v2.abi,functionName:"ownerOf",args:[1n]})));
  assert.equal(await client.readContract({address:token,abi:mock.abi,functionName:"balanceOf",args:[buyer]}),9000000n);
  await assert.rejects(client.simulateContract(call));
  await write(card,v2.abi,owner,"setMintSigner",[buyer]);
  await assert.rejects(verifiedIssuer(),/Issuer mismatch/);
  console.log("PASS local wallet, proxy upgrade, TypeScript/Solidity digest, approval, mint, ownership, charge, replay and signer rotation");
} finally {
  processChain.kill("SIGTERM");
  await stopped;
  await rm(dir,{force:true,recursive:true});
}
