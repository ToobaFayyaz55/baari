import { useSyncExternalStore } from "react";
import { isAddress } from "viem";
import { DevTools } from "./components/DevTools";
import { Header } from "./components/Header";
import { CommitteePage } from "./pages/CommitteePage";
import { Create } from "./pages/Create";
import { Deploy } from "./pages/Deploy";
import { Home } from "./pages/Home";
import { isLocal } from "./wagmi";

/** Hash addresses (#/new) work on GitHub Pages without server rules. */
function useRoute() {
  const hash = useSyncExternalStore(
    (notify) => {
      window.addEventListener("hashchange", notify);
      return () => window.removeEventListener("hashchange", notify);
    },
    () => window.location.hash,
  );
  return hash.replace(/^#\/?/, "").split("/");
}

export function App() {
  const [page, param] = useRoute();
  return (
    <>
      <Header />
      <main>
        {page === "new" ? (
          <Create />
        ) : page === "deploy" ? (
          <Deploy />
        ) : page === "c" && param && isAddress(param) ? (
          <CommitteePage key={param} address={param} />
        ) : (
          <Home />
        )}
      </main>
      <footer>
        Baari runs on a test network. Test rupees have no value.{" "}
        <a href="https://github.com/ToobaFayyaz55/baari">Source code</a>
      </footer>
      {isLocal && <DevTools />}
    </>
  );
}
