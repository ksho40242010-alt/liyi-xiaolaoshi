# 小禮的 AI 代理（Cloudflare Worker）

網站是純靜態（GitHub Pages），沒有後端，所以 **API Key 不能直接放在網頁裡**：
一來任何人打開原始碼就看到 key，二來 DeepSeek 不允許瀏覽器跨域直連。
這個 Worker 就是那個「中間人」：key 存在 Cloudflare 那邊，網頁只拿到一個網址。

## 部署（大約 3 分鐘，免費方案夠用）

1. 登入 <https://dash.cloudflare.com> → **Workers & Pages** → **Create** → **Create Worker**
2. 隨便取個名字，例如 `liyi-chat`，建立後點 **Edit code**
3. 把 `liyi-chat-worker.js` 的內容整份貼上去，**Deploy**
4. 回到 Worker → **Settings → Variables and Secrets**，加入：
   - `DEEPSEEK_API_KEY` = 你的 DeepSeek key（選 **Secret**，不要用 plaintext）
   - 可選：`DEEPSEEK_BASE_URL` = `https://api.deepseek.com/v1`
   - 可選：`DEEPSEEK_MODEL` = `deepseek-chat`
   - 可選：`ALLOW_ORIGIN` = `https://ksho40242010-alt.github.io`（限定只有你的網站能呼叫）
5. 複製 Worker 網址，例如 `https://liyi-chat.你的帳號.workers.dev`

## 接到網站上

1. 打開網站 → 分頁「對話」→ 底部「⚙️ 連線設定（老師用）」
2. 把 Worker 網址貼進 **代理端點**，按儲存
3. 之後小朋友問的問題會走：
   - 先查打包在網頁裡的離線知識庫（90 條，斷網也能答）
   - 查不到 → 送到 Worker → DeepSeek
   - 都不行 → 用溫和的話兜底，不會卡住

## 自己測試

```bash
curl -X POST https://你的worker.workers.dev \
  -H "Content-Type: application/json" \
  -d '{"mode":"free","childInput":"同學搶我的玩具怎麼辦"}'
```

回傳 `{"reply":"...","source":"worker"}` 就代表通了。

## 注意

- Worker 免費方案每天 10 萬次請求，課堂用完全足夠
- 有限流：同一 IP 每分鐘 30 次
- 系統提示詞固定在 Worker 裡（小禮的人格、字數、語氣、安全邊界），前端改不了，孩子也改不了
