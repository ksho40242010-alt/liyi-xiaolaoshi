# 华为云部署：让小礼真正「在线用模型、离线用知识库」

## 目标架构

```
手机 / 平板 / 电脑
        │  HTTPS
        ▼
华为云 ECS（或容器）
  ├─ server.js        静态页面 + /api/chat 代理 + /api/kb 查询
  ├─ public/          前端（不含任何 Key）
  └─ 环境变量          MAAS_API_KEY 只存在服务器
        │
        ▼
华为云 MaaS（ModelArts Studio）OpenAI 兼容接口
```

Key 只在服务器环境变量里，浏览器永远拿不到；所有设备打开就能用，不用每台贴 Key。

默认行为：

- 打开页面默认用服务器 `.env` 里的 MaaS 模型，浏览器不需要 Key。
- 想用自己的模型：对话页 → 連線設定 → 填 Base / Key / 模型 → 儲存；只影响这台设备。
- 点「改用伺服器預設」会清掉自己的设置，回到服务器默认。
- 服务器有每 IP 每分钟 40 次 + 每日 `DAILY_MODEL_LIMIT`（默认 1000）次模型调用上限，防止公开页把额度跑光。

## 一、在华为云 MaaS 拿到三样东西

ModelArts Studio → 在线推理 → 调用指南：

- `MAAS_BASE_URL`：OpenAI 兼容的 Base URL（华为云 MaaS 用 `/v2`，例如 `https://api.modelarts-maas.com/v2`）
- `MAAS_API_KEY`：调用密钥
- `MAAS_MODEL`：模型名称（以控制台「模型名称」为准）

> 不要凭记忆填地址，一定从控制台「调用指南」复制；不同区域/不同模型的 Base URL 可能不同。

## 二、ECS 直接跑（最快）

1. 买一台 Ubuntu 22.04 / 24.04 ECS，安全组放行 `7860`（或只放行 80/443，用 Nginx 反代）。
2. 安装 Node 24（Node 22 也支持 `node:sqlite`，但 24 最稳）：

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v   # 应该是 v24.x
```

3. 上传项目（或 `git clone`），进入目录，建 `.env`：

```bash
cat > .env <<'EOF'
HOST=0.0.0.0
PORT=7860
MAAS_BASE_URL=https://api.modelarts-maas.com/v2
MAAS_API_KEY=你的Key
MAAS_MODEL=deepseek-v4.1-flash-1017
MAAS_TIMEOUT_MS=45000
EOF
chmod 600 .env
```

4. 先前台试跑：

```bash
node server.js
```

5. 打开 `http://ECS公网IP:7860/`，进「对话」页，状态条应显示「已连线」；问一个知识库外的问题，能回答就是模型通了。

6. 用 systemd 常驻：

```bash
sudo tee /etc/systemd/system/liyi.service >/dev/null <<'EOF'
[Unit]
Description=liyi xiaolaoshi
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/liyi_app
EnvironmentFile=/opt/liyi_app/.env
ExecStart=/usr/bin/node /opt/liyi_app/server.js
Restart=always
RestartSec=3
User=www-data

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now liyi
sudo systemctl status liyi
```

## 三、Docker 跑（可选）

```bash
docker build -t liyi-app .
docker run -d --name liyi \
  --restart unless-stopped \
  -p 7860:7860 \
  --env-file .env \
  liyi-app
```

## 四、Nginx + HTTPS（推荐，正式给老师/家长用）

```nginx
server {
    listen 80;
    server_name your-domain.com;

    location / {
        proxy_pass http://127.0.0.1:7860;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_read_timeout 30s;
    }
}
```

然后用 certbot 申请证书：

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d your-domain.com
```

## 五、验证清单

- `curl http://127.0.0.1:7860/api/health` → `modelConfigured: true`
- 浏览器打开站点 → 对话页状态条「已连线：DeepSeek（…）」或「已连线：代理端點」
- 在线问知识库外的问题（例如「2 加 3 等於多少？」）→ 有模型回答
- 断开网络 → 再问知识库内的问题 → 仍能回答（纯本地 KB，1ms 左右）
- 浏览器 DevTools → Network → 看不到任何 `api.deepseek.com` / MaaS 请求，只有同源 `/api/chat`

## 六、常见问题

- **`modelConfigured: false`**：`.env` 没被读到，或变量名写错；确认 `MAAS_BASE_URL` / `MAAS_API_KEY` / `MAAS_MODEL`。
- **回覆很慢或空白**：deepseek-v4.1-flash-1017 是推理模型，會先思考；程式已自動加大 token 並重試。若仍空白，把 MAAS_TIMEOUT_MS 調到 60000。
- **502 / 超时**：ECS 出网没开，或 MaaS 地址/区域不对；先在 ECS 上 `curl` 一下 Base URL。
- **`node:sqlite` 报错**：Node 版本太低；用 Node 24。
- **手机上还是旧页面**：`sw.js` 是缓存优先，刷新一次；新版 `sw.js` 已对 js/css 用 network-first。
- **不想暴露 7860**：安全组只开 80/443，Nginx 反代到 127.0.0.1:7860。

## 七、換模型（不用重寫人設）

人格、語氣、安全邊界只維護一份：`public/js/persona.js`。
前端與後端都 require 同一份，所以換模型只改伺服器 `.env`：

```bash
MAAS_BASE_URL=新的 Base URL
MAAS_API_KEY=新的 Key
MAAS_MODEL=新的模型名
```

改完 `sudo systemctl restart liyi`，再跑：

```bash
node test_persona.js
curl http://127.0.0.1:7860/api/health
```

只要新模型是 OpenAI 兼容的 `/chat/completions`，不需要改任何前端代碼。
如果不是 OpenAI 兼容，只需在 `lib/chat-core.js` 加一層請求轉換，人格提示詞仍然共用。

## 八、Key 安全

- 不要提交 `.env`（已在 `.gitignore`）。
- 不要把 Key 写进 `public/` 任何文件。
- 定期在华为云控制台轮换 Key；轮换后只改服务器 `.env`，前端无需改动。
- server.js 已内置每 IP 每分钟 40 次限流；公开使用建议再加 Nginx 层限流或 WAF。
