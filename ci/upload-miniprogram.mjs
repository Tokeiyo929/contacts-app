// 用 miniprogram-ci 做本地编译检查或上传小程序开发版
// 用法：node ci/upload-miniprogram.mjs --private-key-path ci/profiles/private.wxd40973d90aa34b31.key
// 说明：appid/密钥与 outfit-scorer 共用（同一小程序后台）
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith("--")) throw new Error("Unknown argument: " + key);
    const value = argv[i + 1];
    result[key.slice(2)] = value && !value.startsWith("--") ? value : "";
    i += 1;
  }
  return result;
}

function gitCommit() {
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
  } catch (_) {
    return "nogit";
  }
}

function loadMiniprogramCi() {
  try {
    return createRequire(import.meta.url)("miniprogram-ci");
  } catch (_) {
    const globalRoot = execSync("npm root -g", { encoding: "utf8" }).trim();
    return createRequire(path.join(globalRoot, "noop.js"))("miniprogram-ci");
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const projectPath = path.resolve(__dirname, "..", "miniprogram");
  const config = JSON.parse(fs.readFileSync(path.join(projectPath, "project.config.json"), "utf8"));
  const appid = config.appid;
  const keyArg = args["private-key-path"] || "";
  const privateKeyPath = keyArg ? path.resolve(keyArg) : "";
  if (!appid) throw new Error("appid missing in miniprogram/project.config.json");
  const setting = { es6: true, es7: true, minify: true, autoPrefixWXSS: true };
  const projectOptions = { appid, type: "miniProgram", projectPath, ignores: ["node_modules/**/*"] };
  if (process.argv.includes("--check")) {
    const ci = loadMiniprogramCi();
    // 本地检查使用编译器默认项目配置，无需读取上传密钥或请求线上项目属性。
    const project = new ci.Project({
      ...projectOptions, privateKey: "offline", attr: async () => ci.DefaultProjectAttr,
    });
    const files = await ci.getCompiledResult({ project, setting, threads: 2 });
    console.log(`小程序离线编译通过，共 ${Object.keys(files).length} 个文件`);
    // miniprogram-ci 的编译子进程会保持 IPC 连接。
    process.exit(0);
  }
  if (!privateKeyPath || !fs.existsSync(privateKeyPath) || !fs.statSync(privateKeyPath).isFile()) {
    throw new Error(
      "WeChat upload private key not found. Pass --private-key-path (小程序后台 → 开发管理 → 开发设置 → 小程序代码上传)"
    );
  }

  const ci = loadMiniprogramCi();
  const version = args.version || "1.0." + Date.now();
  const robot = Number(args.robot || "1");
  if (!Number.isInteger(robot) || robot < 1 || robot > 30) throw new Error("robot must be 1-30");
  const desc = args.desc || "contacts-app " + gitCommit();

  const project = new ci.Project({ ...projectOptions, privateKeyPath });

  console.log(`UPLOAD_START appid=${appid} version=${version} robot=${robot} commit=${gitCommit()}`);
  const result = await ci.upload({
    project,
    version,
    desc,
    robot,
    setting,
    onProgressUpdate: (p) => console.log(typeof p === "string" ? p : JSON.stringify(p)),
  });
  console.log(`UPLOAD_RESULT ${JSON.stringify(result || {})}`);
  console.log("UPLOAD_SUCCESS");
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
});
