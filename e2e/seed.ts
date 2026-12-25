import { execSync } from "node:child_process";

export default function seed() {
  execSync("npm run seed", { stdio: "inherit" });
}
