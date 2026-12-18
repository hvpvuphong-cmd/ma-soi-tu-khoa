import fs from 'node:fs';
import path from 'node:path';

const [, , nextVersionArg, changelogArg] = process.argv;

if (!nextVersionArg || !/^\d+\.\d+\.\d+$/.test(nextVersionArg)) {
  console.error(
    'Cách dùng: npm run version:bump -- <x.y.z> "[Ghi chú cập nhật]"',
  );
  console.error('Ví dụ:     npm run version:bump -- 1.1.0 "Thêm 30 cặp từ mới"');
  process.exit(1);
}

const rootDir = process.cwd();
const today = new Date().toISOString().slice(0, 10);
const changelog =
  changelogArg?.trim() || `Bản cập nhật ${nextVersionArg} (${today}).`;

// 1. Đọc versionCode hiện tại từ public/version.json
const versionJsonPath = path.join(rootDir, 'public', 'version.json');
const currentVersionJson = JSON.parse(
  fs.readFileSync(versionJsonPath, 'utf8'),
);
const nextVersionCode = (Number(currentVersionJson.versionCode) || 1) + 1;

// 2. Cập nhật package.json
const pkgPath = path.join(rootDir, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.version = nextVersionArg;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

// 3. Cập nhật src/version.ts
const versionTsPath = path.join(rootDir, 'src', 'version.ts');
fs.writeFileSync(
  versionTsPath,
  `export const APP_VERSION = '${nextVersionArg}';\nexport const APP_VERSION_CODE = ${nextVersionCode};\nexport const APP_RELEASE_DATE = '${today}';\n`,
  'utf8',
);

// 4. Cập nhật public/version.json
const updatedVersionJson = {
  ...currentVersionJson,
  version: nextVersionArg,
  versionCode: nextVersionCode,
  releasedAt: today,
  changelog,
};
fs.writeFileSync(
  versionJsonPath,
  `${JSON.stringify(updatedVersionJson, null, 2)}\n`,
  'utf8',
);

// 5. Cập nhật wrangler.jsonc
const wranglerPath = path.join(rootDir, 'wrangler.jsonc');
let wranglerRaw = fs.readFileSync(wranglerPath, 'utf8');
wranglerRaw = wranglerRaw
  .replace(
    /"APP_LATEST_VERSION":\s*"[^"]*"/,
    `"APP_LATEST_VERSION": "${nextVersionArg}"`,
  )
  .replace(
    /"APP_VERSION_CODE":\s*"[^"]*"/,
    `"APP_VERSION_CODE": "${nextVersionCode}"`,
  )
  .replace(
    /"APP_CHANGELOG":\s*"[^"]*"/,
    `"APP_CHANGELOG": ${JSON.stringify(changelog)}`,
  );
fs.writeFileSync(wranglerPath, wranglerRaw, 'utf8');

// 6. Cập nhật android/app/build.gradle nếu đã tạo dự án Android
const gradlePath = path.join(rootDir, 'android', 'app', 'build.gradle');
if (fs.existsSync(gradlePath)) {
  let gradleRaw = fs.readFileSync(gradlePath, 'utf8');
  gradleRaw = gradleRaw
    .replace(/versionCode\s+\d+/, `versionCode ${nextVersionCode}`)
    .replace(/versionName\s+"[^"]*"/, `versionName "${nextVersionArg}"`);
  fs.writeFileSync(gradlePath, gradleRaw, 'utf8');
}

console.log(
  `Đã nâng cấp phiên bản lên v${nextVersionArg} (versionCode ${nextVersionCode}) trên toàn bộ Web, Worker và Android!`,
);
