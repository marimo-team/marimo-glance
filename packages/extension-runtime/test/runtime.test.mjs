import assert from "node:assert/strict";
import test from "node:test";

import { createRuntime } from "../dist/index.js";
import { installDom, makeHost, NOTEBOOK_SOURCE, seedCodePage } from "./dom.mjs";

function iframes() {
  return globalThis.document.querySelectorAll("iframe");
}

function pill() {
  return globalThis.document.querySelector(".mv-switcher");
}

function pillButton() {
  return globalThis.document.querySelector(".mv-switcher__button");
}

function label() {
  return globalThis.document.querySelector(".mv-switcher__label")?.textContent;
}

test("on detection it stays on the original code and floats an opt-in pill", async () => {
  installDom();
  const { code } = seedCodePage();
  const runtime = createRuntime(makeHost());

  await runtime.syncNow();

  assert.equal(code.style.display, "", "original code is left visible");
  assert.equal(iframes().length, 0, "no iframe is mounted until the user opts in");
  assert.ok(pill(), "a floating switcher is shown");
  assert.match(label(), /interactive marimo notebook/i);
  runtime.stop();
});

test("clicking the pill lazily mounts the notebook and flips the label", async () => {
  installDom();
  const { code } = seedCodePage();
  const runtime = createRuntime(makeHost());
  await runtime.syncNow();

  pillButton().click();

  assert.equal(iframes().length, 1, "the notebook iframe is mounted on click");
  assert.equal(code.style.display, "none", "original code is hidden");
  assert.equal(label(), "See original");
  assert.equal(globalThis.sessionStorage.getItem("mv-view"), "notebook");
  runtime.stop();
});

test("toggling back to original reuses the iframe instead of rebooting", async () => {
  installDom();
  const { code } = seedCodePage();
  const runtime = createRuntime(makeHost());
  await runtime.syncNow();

  pillButton().click(); // -> notebook
  pillButton().click(); // -> original

  assert.equal(code.style.display, "", "original code is shown again");
  assert.equal(iframes().length, 1, "the iframe is kept, only hidden");
  assert.match(label(), /interactive marimo notebook/i);
  assert.equal(globalThis.sessionStorage.getItem("mv-view"), "original");
  runtime.stop();
});

test("a persisted notebook preference mounts straight into the notebook", async () => {
  installDom();
  globalThis.sessionStorage.setItem("mv-view", "notebook");
  const { code } = seedCodePage();
  const runtime = createRuntime(makeHost());

  await runtime.syncNow();

  assert.equal(iframes().length, 1, "notebook is mounted from the persisted choice");
  assert.equal(code.style.display, "none");
  assert.equal(label(), "See original");
  runtime.stop();
});

test("a CSP block restores the original view and reports it", async () => {
  installDom();
  const { code } = seedCodePage();
  const warnings = [];
  const realWarn = console.warn;
  console.warn = (message) => warnings.push(message);

  const runtime = createRuntime(makeHost());
  try {
    await runtime.syncNow();
    pillButton().click(); // opt in, mounting the iframe under a CSP guard
    assert.equal(code.style.display, "none");

    const violation = new globalThis.Event("securitypolicyviolation");
    Object.assign(violation, {
      blockedURI: "https://marimo.app/",
      effectiveDirective: "frame-src",
      violatedDirective: "frame-src",
    });
    globalThis.document.dispatchEvent(violation);

    assert.equal(code.style.display, "", "original view is restored");
    assert.equal(warnings.length, 1, "the failure is logged loudly");
    assert.equal(globalThis.sessionStorage.getItem("mv-view"), "original");
  } finally {
    console.warn = realWarn;
    runtime.stop();
  }
});

test("leaves non-marimo Python untouched", async () => {
  installDom();
  seedCodePage();
  const runtime = createRuntime(makeHost({ getSource: async () => "print('just a script')\n" }));

  await runtime.syncNow();

  assert.equal(pill(), null, "no switcher for a plain script");
  assert.equal(iframes().length, 0);
  runtime.stop();
});

test("does nothing when the host does not match the URL", async () => {
  installDom("https://github.com/o/r/blob/main/README.md");
  seedCodePage();
  const runtime = createRuntime(makeHost());

  await runtime.syncNow();

  assert.equal(pill(), null);
  runtime.stop();
});

test("retries a later tick when the anchor is not ready yet", async () => {
  installDom();
  const runtime = createRuntime(makeHost()); // no code page seeded yet

  await runtime.syncNow();
  assert.equal(pill(), null, "nothing to anchor against");

  seedCodePage();
  await runtime.syncNow();
  assert.ok(pill(), "the switcher appears once the anchor exists");
  runtime.stop();
});

test("tears down the injection when the anchor leaves the DOM", async () => {
  installDom();
  const { code } = seedCodePage();
  const runtime = createRuntime(makeHost());
  await runtime.syncNow();
  pillButton().click();
  assert.equal(iframes().length, 1);

  code.remove(); // a same-page re-render detaches our injection point
  await runtime.syncNow();

  assert.equal(pill(), null, "the switcher is removed");
  assert.equal(iframes().length, 0, "the notebook is removed");
  runtime.stop();
});

test("stop() removes the switcher and the notebook", async () => {
  installDom();
  const { code } = seedCodePage();
  const runtime = createRuntime(makeHost());
  await runtime.syncNow();
  pillButton().click();

  runtime.stop();

  assert.equal(pill(), null);
  assert.equal(iframes().length, 0);
  assert.equal(code.style.display, "", "original code is restored");
});

test("an in-flight sync after stop() does not inject", async () => {
  installDom();
  seedCodePage();
  const { promise: gate, resolve: release } = Promise.withResolvers();
  const runtime = createRuntime(
    makeHost({
      getSource: async () => {
        await gate;
        return NOTEBOOK_SOURCE;
      },
    }),
  );

  const pending = runtime.syncNow();
  runtime.stop();
  release();
  await pending;

  assert.equal(pill(), null, "a stopped runtime never injects");
});

test("overlapping syncs across a navigation inject once without a reboot", async () => {
  const dom = installDom("https://github.com/o/r/blob/main/a.py");
  seedCodePage();
  globalThis.sessionStorage.setItem("mv-view", "notebook");

  let calls = 0;
  const runtime = createRuntime(
    makeHost({
      getSource: async () => {
        calls += 1;
        return NOTEBOOK_SOURCE;
      },
    }),
  );

  const first = runtime.syncNow(); // captures path a.py, suspends on getSource
  dom.reconfigure({ url: "https://github.com/o/r/blob/main/b.py" });
  const second = runtime.syncNow(); // captures path b.py, suspends on getSource
  await Promise.all([first, second]);

  await runtime.syncNow(); // a stale pass must not have cleared the live claim

  assert.equal(iframes().length, 1, "exactly one iframe is mounted");
  assert.equal(calls, 2, "no redundant re-fetch of the settled page");
  runtime.stop();
});

test("same-page ticks during the fetch are skipped, and it injects once", async () => {
  installDom();
  seedCodePage();
  globalThis.sessionStorage.setItem("mv-view", "notebook");

  const { promise: gate, resolve: release } = Promise.withResolvers();
  let calls = 0;
  const runtime = createRuntime(
    makeHost({
      getSource: async () => {
        calls += 1;
        await gate;
        return NOTEBOOK_SOURCE;
      },
    }),
  );

  const first = runtime.syncNow(); // suspends on getSource for this URL
  const second = runtime.syncNow(); // an observer tick on the same URL, mid-fetch
  release();
  await Promise.all([first, second]);

  assert.equal(iframes().length, 1, "the overlap does not strand the page unhandled");
  assert.equal(calls, 1, "a busy page does not restart the fetch on every tick");
  runtime.stop();
});

test("a fetch from before leaving and returning cannot void the fresh one", async () => {
  const dom = installDom("https://github.com/o/r/blob/main/a.py");
  seedCodePage();
  globalThis.sessionStorage.setItem("mv-view", "notebook");

  const fetches = [];
  const runtime = createRuntime(
    makeHost({ getSource: () => new Promise((resolve) => fetches.push(resolve)) }),
  );

  const stale = runtime.syncNow();
  dom.reconfigure({ url: "https://github.com/o/r" });
  await runtime.syncNow(); // leaving the notebook resets the runtime
  dom.reconfigure({ url: "https://github.com/o/r/blob/main/a.py" });
  const fresh = runtime.syncNow();
  fetches[0](null); // the stale fetch fails
  fetches[1](NOTEBOOK_SOURCE);
  await Promise.all([stale, fresh]);

  assert.equal(iframes().length, 1, "the fresh fetch still mounts the notebook");
  runtime.stop();
});

test("a navigation during the fetch that the observer never reports is still handled", async () => {
  const dom = installDom("https://github.com/o/r/blob/main/a.py");
  seedCodePage();
  globalThis.sessionStorage.setItem("mv-view", "notebook");

  const { promise: gate, resolve: release } = Promise.withResolvers();
  const fetched = [];
  const runtime = createRuntime(
    makeHost({
      getSource: async (url) => {
        fetched.push(url.pathname);
        if (fetched.length === 1) await gate;
        return NOTEBOOK_SOURCE;
      },
    }),
  );

  const pending = runtime.syncNow();
  dom.window.history.pushState({}, "", "/o/r/blob/main/b.py");
  release();
  await pending;

  assert.deepEqual(fetched, ["/o/r/blob/main/a.py", "/o/r/blob/main/b.py"]);
  assert.equal(iframes().length, 1, "the page now shown is rendered");
  runtime.stop();
});

test("a file swapped in at the same URL during the fetch gets its own source", async () => {
  installDom("https://gist.github.com/o/abc.py");
  const { code: first } = seedCodePage();
  globalThis.sessionStorage.setItem("mv-view", "notebook");

  const { promise: gate, resolve: release } = Promise.withResolvers();
  const fetchedFor = [];
  const runtime = createRuntime(
    makeHost({
      getSource: async () => {
        const anchor = globalThis.document.querySelector("#code");
        fetchedFor.push(anchor.textContent);
        if (fetchedFor.length === 1) await gate;
        return NOTEBOOK_SOURCE;
      },
    }),
  );

  const pending = runtime.syncNow();
  first.remove();
  const { code: second } = seedCodePage();
  second.textContent = "file B";
  await runtime.syncNow(); // the observer tick for the swap, while A's fetch is held
  release();
  await pending;

  assert.deepEqual(fetchedFor, ["original source", "file B"]);
  assert.equal(second.style.display, "none", "the notebook replaces file B's code");
  assert.equal(iframes().length, 1);
  runtime.stop();
});

test("a transient fetch failure is retried on a later tick", async () => {
  installDom();
  seedCodePage();
  globalThis.sessionStorage.setItem("mv-view", "notebook");

  let call = 0;
  const runtime = createRuntime(
    makeHost({
      getSource: async () => (call++ === 0 ? null : NOTEBOOK_SOURCE),
    }),
  );

  await runtime.syncNow(); // fetch fails; must stay retryable
  assert.equal(iframes().length, 0, "nothing mounts on a failed fetch");

  await runtime.syncNow(); // retry succeeds
  assert.equal(iframes().length, 1, "the notebook mounts once the fetch recovers");
  runtime.stop();
});

test("observer ticks schedule a reconcile pass", async () => {
  installDom();
  seedCodePage();
  const scheduled = [];
  const runtime = createRuntime(makeHost(), {
    schedule: (callback) => scheduled.push(callback),
  });

  runtime.start();
  globalThis.document.body.append(globalThis.document.createElement("div"));
  await Promise.resolve();

  assert.equal(scheduled.length >= 1, true, "a mutation scheduled a pass");
  runtime.stop();
});
