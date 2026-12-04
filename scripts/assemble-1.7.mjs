import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import JSZip from "jszip";

const root = path.resolve(".");
const releaseExe = path.join(root, "src-tauri/target/release/lanterna.exe");
const setupSrc = path.join(root, "src-tauri/target/release/bundle/nsis/Lanterna_1.7.0_x64-setup.exe");
const productExe = path.join(root, "Lanterna.exe");
const productSetup = path.join(root, "Lanterna_1.7.0_x64-setup.exe");
const productZip = path.join(root, "Lanterna-1.7.0-portable-win64.zip");
const suiteRoot = path.resolve("..");
const license = path.join(root, "LICENSE");

fs.copyFileSync(releaseExe, productExe);
fs.copyFileSync(setupSrc, productSetup);

const zip = new JSZip();
zip.file("Lanterna.exe", fs.readFileSync(releaseExe));
zip.file("LICENSE", fs.readFileSync(license));
const zipBuf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
fs.writeFileSync(productZip, zipBuf);

const sha = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").toUpperCase();
const exeSha = sha(productExe);
const setupSha = sha(productSetup);
const zipSha = sha(productZip);

const size = (f) => fs.statSync(f).size;
console.log(JSON.stringify({
  exe: { bytes: size(productExe), sha: exeSha },
  setup: { bytes: size(productSetup), sha: setupSha },
  zip: { bytes: size(productZip), sha: zipSha },
}, null, 2));

// product sha: exe single line
fs.writeFileSync(path.join(root, "release-1.7.0.sha256"), `${exeSha}  Lanterna.exe\n`);

// root sha: three lines
const rootSha = [
  `${exeSha}  Lanterna.exe`,
  `${setupSha}  Lanterna_1.7.0_x64-setup.exe`,
  `${zipSha}  Lanterna-1.7.0-portable-win64.zip`,
].join("\n") + "\n";
fs.writeFileSync(path.join(suiteRoot, "release-lanterna-1.7.0.sha256"), rootSha);

// copy four artifacts to suite root
fs.copyFileSync(productExe, path.join(suiteRoot, "Lanterna.exe"));
fs.copyFileSync(productSetup, path.join(suiteRoot, "Lanterna_1.7.0_x64-setup.exe"));
fs.copyFileSync(productZip, path.join(suiteRoot, "Lanterna-1.7.0-portable-win64.zip"));

// remove superseded 1.6 binaries and their sha
for (const p of [
  path.join(root, "Lanterna_1.6.0_x64-setup.exe"),
  path.join(root, "Lanterna-1.6.0-portable-win64.zip"),
  path.join(root, "release-1.6.0.sha256"),
  path.join(suiteRoot, "Lanterna_1.6.0_x64-setup.exe"),
  path.join(suiteRoot, "Lanterna-1.6.0-portable-win64.zip"),
  path.join(suiteRoot, "release-lanterna-1.6.0.sha256"),
]) {
  fs.rmSync(p, { force: true });
}
