// Beží na stránkach agentov. Na prihlasovacích stránkach Google skryje
// vlastnosti, ktoré má len Chromium, aby identita sedela s hlavičkou (Firefox).
const { contextBridge } = require("electron");

const host = location.hostname;
const googleSignIn =
  /^accounts\.google\.[a-z.]+$/.test(host) || host === "accounts.youtube.com" || host === "myaccount.google.com";

if (googleSignIn && contextBridge.executeInMainWorld) {
  try {
    contextBridge.executeInMainWorld({
      func: () => {
        try {
          delete Navigator.prototype.userAgentData;
        } catch {}
        try {
          Object.defineProperty(Navigator.prototype, "vendor", { get: () => "", configurable: true });
        } catch {}
        try {
          delete window.chrome;
        } catch {}
      },
    });
  } catch {}
}
