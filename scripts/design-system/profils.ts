import { readFileSync, writeFileSync } from "node:fs";
import {
  readWebSystem,
  proSystem,
  brandSystem,
} from "../../app/domain/brand-system";
import { rapportComposants } from "./composants";
import { constats } from "../../app/domain/regles";

const path = new URL("../../app/data/site-brand.json", import.meta.url);
if (process.argv.includes("--web")) {
  const web = readWebSystem(JSON.parse(readFileSync(0, "utf8")));
  const content = JSON.stringify(web, null, 2) + "\n";
  if (process.argv.includes("--check")) {
    if (content !== readFileSync(path, "utf8"))
      throw new Error("Export du site à actualiser");
  } else {
    writeFileSync(path, content);
  }
} else {
  const pro = brandSystem.parse(
    proSystem(rapportComposants(), {}, constats({}).length),
  );
  process.stdout.write(JSON.stringify(pro, null, 2) + "\n");
}
