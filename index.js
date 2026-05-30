const express = require("express");
const app = express();
const axios = require("axios");
const os = require("os");
const fs = require("fs");
const path = require("path");
const { promisify } = require("util");
const exec = promisify(require("child_process").exec);
const { execSync } = require("child_process");

// --- Configuration from environment variables (no hardcoded secrets) ---
const UPLOAD_URL = process.env.UPLOAD_URL || "";
const PROJECT_URL = process.env.PROJECT_URL || "";
const AUTO_ACCESS = process.env.AUTO_ACCESS || false;
const FILE_PATH = process.env.FILE_PATH || "./tmp";
const SUB_PATH = process.env.SUB_PATH || "sub";
const PORT = process.env.SERVER_PORT || process.env.PORT || 3000;
const NEZHA_SERVER = process.env.NEZHA_SERVER || "";
const NEZHA_PORT = process.env.NEZHA_PORT || "";
const NEZHA_KEY = process.env.NEZHA_KEY || "";
const ARGO_PORT = process.env.ARGO_PORT || 8001;
const CFPORT = process.env.CFPORT || 443;
const NAME = process.env.NAME || "SUN";
const AUTO_ACCESS_URL = process.env.AUTO_ACCESS_URL || "";
const LOG_LEVEL = process.env.LOG_LEVEL || "warning";

// REQUIRED secrets — must be provided via environment variables
const UUID = process.env.UUID;
if (!UUID) {
  console.error("FATAL: UUID environment variable is required. Generate one with: uuidgen");
  process.exit(1);
}

const ARGO_AUTH = process.env.ARGO_AUTH || "";
const ARGO_DOMAIN = process.env.ARGO_DOMAIN || "";
const CFIP = process.env.CFIP || "";

if (!fs.existsSync(FILE_PATH)) {
  fs.mkdirSync(FILE_PATH, { recursive: true });
  console.log(FILE_PATH + " is created");
} else {
  console.log(FILE_PATH + " already exists");
}

function generateRandomName() {
  const chars = "abcdefghijklmnopqrstuvwxyz";
  let name = "";
  for (let i = 0; i < 6; i++) {
    name += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return name;
}

const npmName = generateRandomName();
const webName = generateRandomName();
const botName = generateRandomName();
const phpName = generateRandomName();
let npmPath = path.join(FILE_PATH, npmName);
let phpPath = path.join(FILE_PATH, phpName);
let webPath = path.join(FILE_PATH, webName);
let botPath = path.join(FILE_PATH, botName);
let subPath = path.join(FILE_PATH, "sub.txt");
let listPath = path.join(FILE_PATH, "list.txt");
let bootLogPath = path.join(FILE_PATH, "boot.log");
let configPath = path.join(FILE_PATH, "config.json");

function deleteNodes() {
  try {
    if (!UPLOAD_URL) {
      return;
    }
    if (!fs.existsSync(subPath)) {
      return;
    }
    let subContent;
    try {
      subContent = fs.readFileSync(subPath, "utf-8");
    } catch {
      return null;
    }
    const decoded = Buffer.from(subContent, "base64").toString("utf-8");
    const nodeLines = decoded
      .split("\n")
      .filter((line) =>
        /(vless|vmess|trojan|hysteria2|tuic):\/\//.test(line)
      );
    if (nodeLines.length === 0) {
      return;
    }
    axios
      .post(
        UPLOAD_URL + "/api/delete-nodes",
        JSON.stringify({ nodes: nodeLines }),
        { headers: { "Content-Type": "application/json" } }
      )
      .catch(() => null);
    return null;
  } catch {
    return null;
  }
}

function cleanupOldFiles() {
  try {
    const files = fs.readdirSync(FILE_PATH);
    files.forEach((file) => {
      const filePath = path.join(FILE_PATH, file);
      try {
        const stat = fs.statSync(filePath);
        if (stat.isFile()) {
          fs.unlinkSync(filePath);
        }
      } catch {}
    });
  } catch {}
}

app.get("/", function (_req, res) {
  res.send("Hello world!");
});

async function generateConfig() {
  const vlessMainInbound = {
    port: ARGO_PORT,
    protocol: "vless",
    settings: {
      clients: [{ id: UUID, flow: "xtls-rprx-vision" }],
      decryption: "none",
      fallbacks: [
        { dest: 3001 },
        { path: "/vless-argo", dest: 3002 },
        { path: "/vmess-argo", dest: 3003 },
        { path: "/trojan-argo", dest: 3004 },
      ],
    },
    streamSettings: { network: "tcp" },
  };

  const vlessTcpInbound = {
    port: 3001,
    listen: "127.0.0.1",
    protocol: "vless",
    settings: {
      clients: [{ id: UUID }],
      decryption: "none",
    },
    streamSettings: { network: "tcp", security: "none" },
  };

  const vlessWsInbound = {
    port: 3002,
    listen: "127.0.0.1",
    protocol: "vless",
    settings: {
      clients: [{ id: UUID, level: 0 }],
      decryption: "none",
    },
    streamSettings: {
      network: "ws",
      security: "none",
      wsSettings: { path: "/vless-argo" },
    },
    sniffing: {
      enabled: true,
      destOverride: ["http", "tls", "quic"],
      metadataOnly: false,
    },
  };

  const vmessInbound = {
    port: 3003,
    listen: "127.0.0.1",
    protocol: "vmess",
    settings: {
      clients: [{ id: UUID, alterId: 0 }],
    },
    streamSettings: {
      network: "ws",
      wsSettings: { path: "/vmess-argo" },
    },
    sniffing: {
      enabled: true,
      destOverride: ["http", "tls", "quic"],
      metadataOnly: false,
    },
  };

  const trojanInbound = {
    port: 3004,
    listen: "127.0.0.1",
    protocol: "trojan",
    settings: {
      clients: [{ password: UUID }],
    },
    streamSettings: {
      network: "ws",
      security: "none",
      wsSettings: { path: "/trojan-argo" },
    },
    sniffing: {
      enabled: true,
      destOverride: ["http", "tls", "quic"],
      metadataOnly: false,
    },
  };

  const config = {
    log: {
      access: "/dev/null",
      error: "",
      loglevel: LOG_LEVEL,
    },
    inbounds: [
      vlessMainInbound,
      vlessTcpInbound,
      vlessWsInbound,
      vmessInbound,
      trojanInbound,
    ],
    dns: {
      servers: ["https+local://8.8.8.8/dns-query"],
    },
    outbounds: [
      { protocol: "freedom", tag: "direct" },
      { protocol: "blackhole", tag: "block" },
    ],
  };

  fs.writeFileSync(
    path.join(FILE_PATH, "config.json"),
    JSON.stringify(config, null, 2)
  );
}

function getSystemArchitecture() {
  const arch = os.arch();
  if (arch === "arm" || arch === "arm64" || arch === "aarch64") {
    return "arm";
  }
  return "amd";
}

function downloadFile(filePath, fileUrl, callback) {
  if (!fs.existsSync(FILE_PATH)) {
    fs.mkdirSync(FILE_PATH, { recursive: true });
  }
  const writer = fs.createWriteStream(filePath);
  axios({ method: "get", url: fileUrl, responseType: "stream" })
    .then((response) => {
      response.data.pipe(writer);
      writer.on("finish", () => {
        writer.close();
        console.log("Download " + path.basename(filePath) + " successfully");
        callback(null, filePath);
      });
      writer.on("error", (err) => {
        fs.unlink(filePath, () => {});
        const msg =
          "Download " + path.basename(filePath) + " failed: " + err.message;
        console.error(msg);
        callback(msg);
      });
    })
    .catch((err) => {
      const msg =
        "Download " + path.basename(filePath) + " failed: " + err.message;
      console.error(msg);
      callback(msg);
    });
}

async function downloadFilesAndRun() {
  const arch = getSystemArchitecture();
  const files = getFilesForArchitecture(arch);
  if (files.length === 0) {
    console.log("Can't find a file for the current architecture");
    return;
  }

  const downloads = files.map((file) => {
    return new Promise((resolve, reject) => {
      downloadFile(file.fileName, file.fileUrl, (err, result) => {
        if (err) reject(err);
        else resolve(result);
      });
    });
  });

  try {
    await Promise.all(downloads);
  } catch (err) {
    console.error("Error downloading files:", err);
    return;
  }

  function setPermissions(paths) {
    const mode = 0o775;
    paths.forEach((p) => {
      if (fs.existsSync(p)) {
        fs.chmod(p, mode, (err) => {
          if (err) {
            console.error("Empowerment failed for " + p + ": " + err);
          } else {
            console.log("Empowerment success for " + p + ": " + mode.toString(8));
          }
        });
      }
    });
  }

  const binaries = NEZHA_PORT
    ? [npmPath, webPath, botPath]
    : [phpPath, webPath, botPath];
  setPermissions(binaries);

  if (NEZHA_SERVER && NEZHA_KEY) {
    if (!NEZHA_PORT) {
      const serverPort = NEZHA_SERVER.includes(":")
        ? NEZHA_SERVER.split(":").pop()
        : "";
      const tlsPorts = new Set(["443", "8443", "2096", "2087", "2083", "2053"]);
      const useTls = tlsPorts.has(serverPort) ? "true" : "false";
      const yamlConfig =
        "\nclient_secret: " + NEZHA_KEY +
        "\ndebug: false" +
        "\ndisable_auto_update: true" +
        "\ndisable_command_execute: false" +
        "\ndisable_force_update: true" +
        "\ndisable_nat: false" +
        "\ndisable_send_query: false" +
        "\ngpu: false" +
        "\ninsecure_tls: false" +
        "\nip_report_period: 1800" +
        "\nreport_delay: 4" +
        "\nserver: " + NEZHA_SERVER +
        "\nskip_connection_count: true" +
        "\nskip_procs_count: true" +
        "\ntemperature: false" +
        "\ntls: " + useTls +
        "\nuse_gitee_to_upgrade: false" +
        "\nuse_ipv6_country_code: false" +
        "\nuuid: " + UUID;
      fs.writeFileSync(path.join(FILE_PATH, "config.yaml"), yamlConfig);
      const cmd =
        "nohup " + phpPath + ' -c "' + FILE_PATH + '/config.yaml" >/dev/null 2>&1 &';
      try {
        await exec(cmd);
        console.log(phpName + " is running");
        await new Promise((r) => setTimeout(r, 1000));
      } catch (err) {
        console.error("php running error: " + err);
      }
    } else {
      let tlsFlag = "";
      const tlsPorts = ["443", "8443", "2096", "2087", "2083", "2053"];
      if (tlsPorts.includes(NEZHA_PORT)) {
        tlsFlag = "--tls";
      }
      const cmd =
        "nohup " + npmPath + " -s " + NEZHA_SERVER + ":" + NEZHA_PORT +
        " -p " + NEZHA_KEY + " " + tlsFlag +
        " --disable-auto-update --report-delay 4 --skip-conn --skip-procs >/dev/null 2>&1 &";
      try {
        await exec(cmd);
        console.log(npmName + " is running");
        await new Promise((r) => setTimeout(r, 1000));
      } catch (err) {
        console.error("npm running error: " + err);
      }
    }
  } else {
    console.log("NEZHA variable is empty, skip running");
  }

  const webCmd =
    "nohup " + webPath + " -c " + FILE_PATH + "/config.json >/dev/null 2>&1 &";
  try {
    await exec(webCmd);
    console.log(webName + " is running");
    await new Promise((r) => setTimeout(r, 1000));
  } catch (err) {
    console.error("web running error: " + err);
  }

  if (fs.existsSync(botPath)) {
    let argoCmd;
    if (ARGO_AUTH.match(/^[A-Z0-9a-z=]{120,250}$/)) {
      argoCmd =
        "tunnel --edge-ip-version auto --no-autoupdate --protocol http2 run --token " +
        ARGO_AUTH;
    } else if (ARGO_AUTH.match(/TunnelSecret/)) {
      argoCmd =
        "tunnel --edge-ip-version auto --config " +
        FILE_PATH +
        "/tunnel.yml run";
    } else {
      argoCmd =
        "tunnel --edge-ip-version auto --no-autoupdate --protocol http2 --logfile " +
        FILE_PATH +
        "/boot.log --loglevel info --url http://localhost:" +
        ARGO_PORT;
    }
    try {
      await exec("nohup " + botPath + " " + argoCmd + " >/dev/null 2>&1 &");
      console.log(botName + " is running");
      await new Promise((r) => setTimeout(r, 2000));
    } catch (err) {
      console.error("Error executing command: " + err);
    }
  }

  await new Promise((r) => setTimeout(r, 5000));
}

function getFilesForArchitecture(arch) {
  let files;
  if (arch === "arm") {
    files = [
      { fileName: webPath, fileUrl: "https://arm64.ssss.nyc.mn/web" },
      { fileName: botPath, fileUrl: "https://arm64.ssss.nyc.mn/bot" },
    ];
  } else {
    files = [
      { fileName: webPath, fileUrl: "https://amd64.ssss.nyc.mn/web" },
      { fileName: botPath, fileUrl: "https://amd64.ssss.nyc.mn/bot" },
    ];
  }

  if (NEZHA_SERVER && NEZHA_KEY) {
    if (NEZHA_PORT) {
      const agentUrl =
        arch === "arm"
          ? "https://arm64.ssss.nyc.mn/agent"
          : "https://amd64.ssss.nyc.mn/agent";
      files.unshift({ fileName: npmPath, fileUrl: agentUrl });
    } else {
      const v1Url =
        arch === "arm"
          ? "https://arm64.ssss.nyc.mn/v1"
          : "https://amd64.ssss.nyc.mn/v1";
      files.unshift({ fileName: phpPath, fileUrl: v1Url });
    }
  }

  return files;
}

function argoType() {
  if (!ARGO_AUTH || !ARGO_DOMAIN) {
    console.log("ARGO_DOMAIN or ARGO_AUTH variable is empty, use quick tunnels");
    return;
  }
  if (ARGO_AUTH.includes("TunnelSecret")) {
    fs.writeFileSync(path.join(FILE_PATH, "tunnel.json"), ARGO_AUTH);
    const tunnelYml =
      "\n  tunnel: " +
      ARGO_AUTH.split('"')[11] +
      "\n  credentials-file: " +
      path.join(FILE_PATH, "tunnel.json") +
      "\n  protocol: http2\n  \n  ingress:\n    - hostname: " +
      ARGO_DOMAIN +
      "\n      service: http://localhost:" +
      ARGO_PORT +
      "\n      originRequest:\n        noTLSVerify: true\n    - service: http_status:404\n  ";
    fs.writeFileSync(path.join(FILE_PATH, "tunnel.yml"), tunnelYml);
  } else {
    console.log("ARGO_AUTH mismatch TunnelSecret, use token connect to tunnel");
  }
}

argoType();

async function extractDomains() {
  let domain;
  if (ARGO_AUTH && ARGO_DOMAIN) {
    domain = ARGO_DOMAIN;
    console.log("ARGO_DOMAIN:", domain);
    await generateSubConfig(domain);
  } else {
    try {
      const logContent = fs.readFileSync(
        path.join(FILE_PATH, "boot.log"),
        "utf-8"
      );
      const lines = logContent.split("\n");
      const domains = [];
      lines.forEach((line) => {
        const match = line.match(/https?:\/\/([^ ]*trycloudflare\.com)\/?/);
        if (match) {
          domains.push(match[1]);
        }
      });
      if (domains.length > 0) {
        domain = domains[0];
        console.log("ArgoDomain:", domain);
        await generateSubConfig(domain);
      } else {
        console.log(
          "ArgoDomain not found, re-running bot to obtain ArgoDomain"
        );
        fs.unlinkSync(path.join(FILE_PATH, "boot.log"));
        async function killBot() {
          try {
            if (process.platform === "win32") {
              await exec("taskkill /f /im " + botName + ".exe > nul 2>&1");
            } else {
              await exec(
                'pkill -f "[' +
                  botName.charAt(0) +
                  "]" +
                  botName.substring(1) +
                  '" > /dev/null 2>&1'
              );
            }
          } catch {}
        }
        killBot();
        await new Promise((r) => setTimeout(r, 3000));
        const argoCmd =
          "tunnel --edge-ip-version auto --no-autoupdate --protocol http2 --logfile " +
          FILE_PATH +
          "/boot.log --loglevel info --url http://localhost:" +
          ARGO_PORT;
        try {
          await exec(
            "nohup " + botPath + " " + argoCmd + " >/dev/null 2>&1 &"
          );
          console.log(botName + " is running");
          await new Promise((r) => setTimeout(r, 3000));
          await extractDomains();
        } catch (err) {
          console.error("Error executing command: " + err);
        }
      }
    } catch (err) {
      console.error("Error reading boot.log:", err);
    }
  }

  async function generateSubConfig(argoDomain) {
    let metaInfo = "";
    try {
      metaInfo = execSync(
        "curl -sm 5 https://speed.cloudflare.com/meta | awk -F\\\" '{print $26\"-\"$18}' | sed -e 's/ /_/g'",
        { encoding: "utf-8" }
      ).trim();
    } catch {
      metaInfo = "unknown";
    }
    const displayName = NAME ? NAME + "-" + metaInfo : metaInfo;

    return new Promise((resolve) => {
      setTimeout(() => {
        const vmessConfig = {
          v: "2",
          ps: displayName,
          add: CFIP,
          port: CFPORT,
          id: UUID,
          aid: "0",
          scy: "none",
          net: "ws",
          type: "none",
          host: argoDomain,
          path: "/vmess-argo?ed=2560",
          tls: "tls",
          sni: argoDomain,
          alpn: "",
          fp: "firefox",
        };

        const subContent =
          "\nvless://" + UUID + "@" + CFIP + ":" + CFPORT +
          "?encryption=none&security=tls&sni=" + argoDomain +
          "&fp=firefox&type=ws&host=" + argoDomain +
          "&path=%2Fvless-argo%3Fed%3D2560#" + displayName +
          "\n  \nvmess://" +
          Buffer.from(JSON.stringify(vmessConfig)).toString("base64") +
          "\n  \ntrojan://" + UUID + "@" + CFIP + ":" + CFPORT +
          "?security=tls&sni=" + argoDomain +
          "&fp=firefox&type=ws&host=" + argoDomain +
          "&path=%2Ftrojan-argo%3Fed%3D2560#" + displayName +
          "\n    ";

        console.log(Buffer.from(subContent).toString("base64"));
        fs.writeFileSync(subPath, Buffer.from(subContent).toString("base64"));
        console.log(FILE_PATH + "/sub.txt saved successfully");
        uploadNodes();

        app.get("/" + SUB_PATH, (_req, res) => {
          const encoded = Buffer.from(subContent).toString("base64");
          res.set("Content-Type", "text/plain; charset=utf-8");
          res.send(encoded);
        });

        resolve(subContent);
      }, 2000);
    });
  }
}

async function uploadNodes() {
  if (UPLOAD_URL && PROJECT_URL) {
    const subUrl = PROJECT_URL + "/" + SUB_PATH;
    try {
      const response = await axios.post(
        UPLOAD_URL + "/api/add-subscriptions",
        { subscription: [subUrl] },
        { headers: { "Content-Type": "application/json" } }
      );
      if (response && response.status === 200) {
        console.log("Subscription uploaded successfully");
        return response;
      }
      return null;
    } catch (err) {
      if (err.response && err.response.status === 400) {
        // already exists
      }
      return null;
    }
  } else if (UPLOAD_URL) {
    if (!fs.existsSync(listPath)) {
      return;
    }
    const content = fs.readFileSync(listPath, "utf-8");
    const nodeLines = content
      .split("\n")
      .filter((line) =>
        /(vless|vmess|trojan|hysteria2|tuic):\/\//.test(line)
      );
    if (nodeLines.length === 0) {
      return;
    }
    try {
      const response = await axios.post(
        UPLOAD_URL + "/api/add-nodes",
        JSON.stringify({ nodes: nodeLines }),
        { headers: { "Content-Type": "application/json" } }
      );
      if (response && response.status === 200) {
        console.log("Nodes uploaded successfully");
        return response;
      }
      return null;
    } catch {
      return null;
    }
  }
}

function cleanFiles() {
  setTimeout(() => {
    const filesToClean = [bootLogPath, configPath, webPath, botPath];
    if (NEZHA_PORT) {
      filesToClean.push(npmPath);
    } else if (NEZHA_SERVER && NEZHA_KEY) {
      filesToClean.push(phpPath);
    }
    if (process.platform === "win32") {
      exec(
        "del /f /q " + filesToClean.join(" ") + " > nul 2>&1",
        () => {
          console.clear();
          console.log("App is running");
          console.log("Thank you for using this script, enjoy!");
        }
      );
    } else {
      exec(
        "rm -rf " + filesToClean.join(" ") + " >/dev/null 2>&1",
        () => {
          console.clear();
          console.log("App is running");
          console.log("Thank you for using this script, enjoy!");
        }
      );
    }
  }, 90000);
}

cleanFiles();

async function AddVisitTask() {
  if (!AUTO_ACCESS || !PROJECT_URL) {
    console.log("Skipping adding automatic access task");
    return;
  }
  if (!AUTO_ACCESS_URL) {
    console.log("AUTO_ACCESS_URL not set, skipping automatic access task");
    return;
  }
  try {
    const response = await axios.post(
      AUTO_ACCESS_URL,
      { url: PROJECT_URL },
      { headers: { "Content-Type": "application/json" } }
    );
    console.log("automatic access task added successfully");
    return response;
  } catch (err) {
    console.error("Add automatic access task failed: " + err.message);
    return null;
  }
}

async function startserver() {
  try {
    deleteNodes();
    cleanupOldFiles();
    await generateConfig();
    await downloadFilesAndRun();
    await extractDomains();
    await AddVisitTask();
  } catch (err) {
    console.error("Error in startserver:", err);
  }
}

startserver().catch((err) => {
  console.error("Unhandled error in startserver:", err);
});

app.listen(PORT, () =>
  console.log("http server is running on port:" + PORT + "!")
);
