import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = pkg.version || '1.0.0';

const releaseDir = path.join(rootDir, 'release');
const portableDir = path.join(rootDir, 'portable');
const distDir = path.join(rootDir, 'dist');
const publicPortableDir = path.join(rootDir, 'public', 'portable');

function run(cmd) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { cwd: rootDir, stdio: 'inherit' });
}

function createZip(sourceGlobOrDir, destZip) {
  if (fs.existsSync(destZip)) {
    fs.unlinkSync(destZip);
  }
  if (process.platform === 'win32') {
    const psCmd = `Compress-Archive -Path '${sourceGlobOrDir.replace(/'/g, "''")}' -DestinationPath '${destZip.replace(/'/g, "''")}' -Force`;
    execSync(`powershell -NoProfile -Command "${psCmd}"`, { cwd: rootDir, stdio: 'inherit' });
  } else {
    const isWildcard = sourceGlobOrDir.endsWith('*');
    const targetDir = isWildcard ? path.dirname(sourceGlobOrDir) : sourceGlobOrDir;
    execSync(`cd "${targetDir}" && zip -r "${destZip}" .`, { stdio: 'inherit' });
  }
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

console.log(`Packaging OpsFlow 360 v${version}...`);

run('npm run lint');
run('npm run build');
run('npm run build:portable');

fs.rmSync(releaseDir, { recursive: true, force: true });
fs.mkdirSync(releaseDir, { recursive: true });

const portableHtmlSrc = path.join(portableDir, 'OpsFlow_360_Portable.html');
const portableHtmlDest = path.join(releaseDir, 'OpsFlow_360_Portable.html');
fs.copyFileSync(portableHtmlSrc, portableHtmlDest);

const portableZipName = `OpsFlow-360-v${version}-Portable.zip`;
const portableZipDest = path.join(releaseDir, portableZipName);
createZip(path.join(portableDir, '*'), portableZipDest);

// Keep public/portable/OpsFlow_360_Portable.zip synced for in-app downloads
fs.mkdirSync(publicPortableDir, { recursive: true });
fs.copyFileSync(portableZipDest, path.join(publicPortableDir, 'OpsFlow_360_Portable.zip'));

const webZipName = `OpsFlow-360-v${version}-Web-PWA.zip`;
const webZipDest = path.join(releaseDir, webZipName);
createZip(path.join(distDir, '*'), webZipDest);

const artifacts = [portableHtmlDest, portableZipDest, webZipDest];
const checksumLines = artifacts.map((file) => `${sha256File(file)}  ${path.basename(file)}`);
fs.writeFileSync(path.join(releaseDir, 'SHA256SUMS.txt'), checksumLines.join('\n') + '\n', 'utf8');

console.log('\nRelease artifacts created in release/:');
for (const line of checksumLines) {
  console.log(`  ${line}`);
}
