import { expect, test, type Page } from "@playwright/test";

const accounts = [
  "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
];

const as = async (page: Page, account: number) => {
  const button = page.getByRole("button", { name: `Account ${account}`, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
};
const click = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).click();
const state = (page: Page) => page.getByTestId("state");

/** Creates a committee of three and lets everyone join. */
async function startCommittee(page: Page, name: string) {
  await page.goto("/");
  await as(page, 1);
  await page.getByRole("link", { name: "Start a committee" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByLabel(/^Wallet addresses/).fill(accounts.slice(1).join("\n"));
  await expect(page.getByText("Rs 15,000")).toBeVisible();
  await click(page, "Create committee");
  await expect(state(page)).toHaveText("Waiting for members");
  for (const account of [1, 2, 3]) {
    await as(page, account);
    await click(page, "Join and lock Rs 5,000");
    await expect(page.getByRole("button", { name: /^Join/ })).toBeHidden();
  }
  await expect(state(page)).toHaveText("Ready for the draw");
  await click(page, "Mine 3 blocks");
  await click(page, "Draw the turns");
  await expect(state(page)).toHaveText("Round 1 of 3");
}

/** Account numbers in turn order, read from the register. */
async function turnOrder(page: Page) {
  const titles = await page.locator(".register tbody th").evaluateAll((cells) => cells.map((c) => c.getAttribute("title")));
  return titles.map((address) => accounts.indexOf(address!) + 1);
}

async function pay(page: Page, account: number) {
  await as(page, account);
  await click(page, "Pay Rs 5,000");
  await expect(page.getByRole("button", { name: "Pay Rs 5,000" })).toBeHidden();
}

test("a committee runs from start to finish and everyone breaks even", async ({ page }) => {
  test.setTimeout(90_000);
  await startCommittee(page, "Honest group");
  for (let round = 1; round <= 3; round++) {
    for (const account of [1, 2, 3]) await pay(page, account);
    await click(page, "Close the round");
    await expect(state(page)).toHaveText(round < 3 ? `Round ${round + 1} of 3` : "Completed");
  }
  for (const account of [1, 2, 3]) {
    await as(page, account);
    await click(page, "Withdraw Rs 20,000"); // pot of 15,000 and deposit of 5,000
    await expect(page.getByRole("button", { name: /^Withdraw/ })).toBeHidden();
  }
});

test("a missed payment uses the deposit first and then becomes a debt", async ({ page }) => {
  test.setTimeout(90_000);
  await startCommittee(page, "Late payer");
  const [first, second, third] = await turnOrder(page);
  await pay(page, first);
  await pay(page, second);
  await pay(page, third);
  await click(page, "Close the round");
  await expect(state(page)).toHaveText("Round 2 of 3");
  await as(page, first);
  await click(page, "Withdraw Rs 15,000");
  await expect(page.getByRole("button", { name: /^Withdraw/ })).toBeHidden();

  // The first member stops paying after taking the pot.
  for (const round of [2, 3]) {
    await pay(page, second);
    await pay(page, third);
    await expect(page.getByRole("button", { name: "Close the round" })).toBeHidden();
    // Round 1 was closed early, so round 2 keeps its original deadline, two months after the start.
    for (let month = round; month <= 3; month++) await click(page, "Skip 30 days");
    await click(page, "Close the round");
    await expect(state(page)).toHaveText(round === 2 ? "Round 3 of 3" : "Completed");
  }
  const row = page.getByRole("row").filter({ hasText: accounts[first - 1].slice(-4) });
  await expect(row.getByText("Missed, taken from the member’s own money")).toBeAttached();
  await expect(row.getByText("owes Rs 5,000")).toBeVisible();

  await as(page, first);
  await click(page, "Settle debt of Rs 5,000");
  await expect(row.getByText("owes Rs 5,000")).toBeHidden();
  await expect(row.getByText("Missed, repaid later")).toBeAttached();
});

test("the form explains what is wrong before anything is sent", async ({ page }) => {
  await page.goto("/");
  await as(page, 1);
  await page.goto("/#/new");
  await click(page, "Create committee");
  await expect(page.getByRole("alert")).toHaveText("Give the committee a name.");
  await page.getByLabel("Name").fill("Test");
  await click(page, "Create committee");
  await expect(page.getByRole("alert")).toHaveText("Add at least one more member.");
  await page.getByLabel(/^Wallet addresses/).fill("0x123");
  await click(page, "Create committee");
  await expect(page.getByRole("alert")).toHaveText("This is not a valid address: 0x123");
});

test("contracts can be deployed from the browser", async ({ page }) => {
  await page.goto("/");
  await as(page, 1);
  await page.goto("/#/deploy");
  await click(page, "Deploy both contracts");
  await expect(page.getByTestId("addresses")).toHaveText(/31337: \{\s+token: "0x\w{40}",\s+factory: "0x\w{40}",/);
});

test("an account can connect through a browser wallet", async ({ page }) => {
  // A stand-in for MetaMask: it approves everything and passes requests on to the local chain.
  await page.addInitScript((account) => {
    const request = async ({ method, params = [] }: { method: string; params?: unknown[] }) => {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [account];
      if (method.startsWith("wallet_")) return [{ parentCapability: "eth_accounts", caveats: [{ type: "restrictReturnedAccounts", value: [account] }] }];
      const response = await fetch("http://127.0.0.1:8545", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      const { result, error } = await response.json();
      if (error) throw error;
      return result;
    };
    Object.assign(window, { ethereum: { request, on() {}, removeListener() {} } });
  }, accounts[1]);

  await page.goto("/");
  await page.getByRole("banner").getByRole("button", { name: "Connect wallet" }).click();
  await expect(page.getByText("0x7099…79C8")).toBeVisible();
  const balance = page.getByTestId("balance");
  const amount = async () => Number((await balance.textContent())!.replace(/\D/g, ""));
  const before = await amount();
  await click(page, "Get test rupees");
  await expect.poll(amount).toBe(before + 100_000);
});

test("visitors without a wallet see the explanation and can open a committee", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A savings committee with nobody holding the money");
  await as(page, 1);
  const link = await page.getByRole("link", { name: /Hostel friends/ }).getAttribute("href");
  await click(page, "Disconnect");
  await page.goto(`/${link}`);
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Pay|Join|Withdraw)/ })).toHaveCount(0);
});
