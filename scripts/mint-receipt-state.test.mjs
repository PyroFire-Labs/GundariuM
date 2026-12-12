import assert from "node:assert/strict";
import test from "node:test";

const STORAGE_KEY = "gundarium-mint-state";
const HASH = `0x${"ab".repeat(32)}`;

test("confirmation persists token and transaction together and keeps legacy success displays readable", async () => {
  const storage = new Map([
    [STORAGE_KEY, JSON.stringify({ state: { step: "success", mintedTokenId: "42" }, version: 2 })],
  ]);
  const browserGlobals = {
    window: {},
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  };
  const previous = Object.keys(browserGlobals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);

  try {
    for (const [key, value] of Object.entries(browserGlobals)) {
      Object.defineProperty(globalThis, key, { configurable: true, value });
    }

    const { useMintStore: store } = await import("../src/store/useMintStore.ts");
    assert.equal(store.getState().step, "success");
    assert.equal(store.getState().mintedTokenId, 42n);
    assert.equal(store.getState().mintReceipt, null);

    store.getState().completeMint({ tokenId: 81n, chainId: 8453, hash: HASH });
    const { state } = JSON.parse(storage.get(STORAGE_KEY));
    assert.equal(state.step, "success");
    assert.equal(state.mintedTokenId, "81");
    assert.deepEqual(state.mintReceipt, { hash: HASH, chainId: 8453 });

    store.setState({ mintReceipt: null }, false);
    storage.set(STORAGE_KEY, JSON.stringify({ state, version: 2 }));
    await store.persist.rehydrate();
    assert.equal(store.getState().mintedTokenId, 81n);
    assert.deepEqual(store.getState().mintReceipt, { hash: HASH, chainId: 8453 });

    store.getState().reset();
    assert.equal(store.getState().mintedTokenId, null);
    const paidPreview = { hash:HASH, walletAddress:"0x"+"a".repeat(40), chainId:8453 };
    store.getState().setPendingReroll(paidPreview);
    store.getState().setGenerationResult({traits:{name:"Test"}, grant:"private", imageBase64:"bytes", paidPreview});
    assert.equal(store.getState().pendingReroll, null);
    store.getState().goTo("confirming");
    const retry = JSON.parse(storage.get(STORAGE_KEY)).state;
    assert.equal(retry.step, "reveal");
    assert.deepEqual(retry.pendingReroll, paidPreview);
    assert.equal(retry.grant, undefined);
    assert.equal(retry.generatedImageBase64, undefined);
    const authorization = {id:HASH, recipient:paidPreview.walletAddress, chainId:8453,
      deadline:Math.floor(Date.now()/1000)+3600, signature:"0x"+"01".repeat(65)};
    store.getState().setMetadataUri("ipfs://complete",authorization);
    const pinned = storage.get(STORAGE_KEY);
    store.setState({authorization:null},false);
    storage.set(STORAGE_KEY,pinned);
    await store.persist.rehydrate();
    assert.deepEqual(store.getState().authorization,authorization);
    assert.equal(JSON.parse(pinned).state.grant,undefined);
    assert.equal(JSON.parse(storage.get(STORAGE_KEY)).state.pendingReroll, null);
    store.getState().reset();
    assert.equal(store.getState().mintReceipt, null);
    assert.equal(store.getState().authorization, null);
  } finally {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
