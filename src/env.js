import fs from "node:fs";
import path from "node:path";

export function loadEnv(file = ".env") {
  const resolved = path.resolve(process.cwd(), file);
  if (!fs.existsSync(resolved)) return false;
  process.loadEnvFile(resolved);
  return true;
}
