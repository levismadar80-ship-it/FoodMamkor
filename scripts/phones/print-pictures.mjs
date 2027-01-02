// Prints the pictures of the phone round into the job's log, small: a cloud
// session can read a log and not a run's artifacts. Run it from frontend/,
// where sharp comes with Next.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const sharp = createRequire(path.resolve("package.json"))("sharp");
const root = path.resolve(process.argv[2] || "../phones-out");

for (const phone of fs.existsSync(root) ? fs.readdirSync(root) : []) {
  const pictures = fs.readdirSync(path.join(root, phone)).filter((name) => name.endsWith(".png"));
  for (const name of pictures) {
    const small = await sharp(path.join(root, phone, name)).resize(390).jpeg({ quality: 60 }).toBuffer();
    const lines = small.toString("base64").replace(/.{3000}/g, "$&\n");
    console.log(`@@PIC ${phone}/${name.replace(/png$/, "jpg")}\n${lines}\n@@END`);
  }
}
