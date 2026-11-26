'use strict';
/* 华为云 FunctionGraph 函数入口（HTTP 触发器）
   上传方式：把本文件与 lib/chat-core.js 一起打包，代码入口设为 index.handler
   环境变量：MAAS_BASE_URL / MAAS_API_KEY / MAAS_MODEL
   注意：不同控制台版本的 HTTP 事件结构略有差异，首次部署后用测试事件确认 body 字段。 */

const { handleChat } = require('../lib/chat-core');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST,OPTIONS',
  'Content-Type': 'application/json; charset=utf-8'
};

exports.handler = async function (event) {
  // 预检
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS, body: '' };
  }

  let body = {};
  try {
    body = typeof event.body === 'string' ? JSON.parse(event.body) : (event.body || {});
    if (event.isBase64Encoded && typeof event.body === 'string') {
      body = JSON.parse(Buffer.from(event.body, 'base64').toString('utf8'));
    }
  } catch (e) {
    return { statusCode: 400, headers: CORS, body: JSON.stringify({ error: 'bad-json' }) };
  }

  const out = await handleChat(body);
  return { statusCode: 200, headers: CORS, body: JSON.stringify(out) };
};
