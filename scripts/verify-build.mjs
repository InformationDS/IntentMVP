import { spawnSync } from "node:child_process";

for (const script of ["typecheck", "test:unit", "test:integration", "build"]) {
  const result = spawnSync("cmd.exe", ["/c", `set CI=true&& pnpm.cmd run ${script}`], { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
