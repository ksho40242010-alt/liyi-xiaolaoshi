# 齊做禮儀小老師 · 雲端鏡像
# Node 24 才有穩定的 node:sqlite（知識庫用）
FROM node:24-alpine

WORKDIR /app

# 零依賴：不需要 npm install
COPY . .

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=7860

EXPOSE 7860

# 健康檢查：/api/health 會回報模型是否配置好
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:7860/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
